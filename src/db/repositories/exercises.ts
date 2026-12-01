import type { LocalDatabase, SqlConnection } from '../sqlite/connection';
import { insertRecord, markPending, tombstone } from './shared';
import type { CustomExerciseInput, Exercise, RepositoryRuntime } from './types';

export const CUSTOM_EXERCISE_NAME_MAX = 60;
const DAY_NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

function cleanName(raw: string) {
  const name = raw.trim().replace(/\s+/g, ' ');
  if (!name) throw new Error('Give your exercise a name');
  if (name.length > CUSTOM_EXERCISE_NAME_MAX) {
    throw new Error(`Keep the name under ${CUSTOM_EXERCISE_NAME_MAX} characters`);
  }
  return name;
}

async function rejectDuplicate(
  db: SqlConnection,
  name: string,
  muscleGroup: string,
  exceptId: string | null,
) {
  const duplicate = await db.getFirstAsync<{ name: string }>(
    `SELECT name FROM exercises WHERE deleted_at IS NULL
    AND lower(name) = lower(?) AND muscle_group = ? AND id IS NOT ?`,
    name,
    muscleGroup,
    exceptId,
  );
  if (duplicate) {
    throw new Error(`${duplicate.name} is already in your ${muscleGroup} list`);
  }
}

export class ExerciseRepository {
  constructor(
    private local: LocalDatabase,
    private runtime: RepositoryRuntime,
  ) {}

  /** Cache cloud UUIDs; do not generate different IDs for the same seeded exercise. */
  cache(exercises: Exercise[]) {
    return this.local.write(async (db) => {
      for (const exercise of exercises) {
        // Only library rows come from this download; never overwrite a custom one.
        await db.runAsync(
          `INSERT INTO exercises
          (id, name, muscle_group, image_url, tracking_type, default_weight_type, deleted_at)
          VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET
          name = excluded.name, muscle_group = excluded.muscle_group, image_url = excluded.image_url,
          tracking_type = excluded.tracking_type, default_weight_type = excluded.default_weight_type,
          deleted_at = excluded.deleted_at WHERE exercises.is_custom = 0`,
          exercise.id,
          exercise.name,
          exercise.muscle_group,
          exercise.image_url,
          exercise.tracking_type,
          exercise.default_weight_type,
          exercise.deleted_at,
        );
      }
    });
  }

  list(search = '', muscleGroup: string | null = null) {
    return this.local.read((db) =>
      db.getAllAsync<Exercise>(
        `SELECT * FROM exercises
      WHERE deleted_at IS NULL AND (? IS NULL OR muscle_group = ?)
      AND instr(lower(name), lower(?)) > 0 ORDER BY muscle_group, name`,
        muscleGroup,
        muscleGroup,
        search,
      ),
    );
  }

  /** Save the user's own exercise locally; it syncs like any other change. */
  createCustom(input: CustomExerciseInput) {
    const name = cleanName(input.name);
    const muscleGroup = input.muscleGroup.trim();
    if (!muscleGroup) throw new Error('Choose a body part');
    if (!['reps', 'duration'].includes(input.trackingType)) {
      throw new Error('Choose reps or time');
    }
    if (!['weighted', 'bodyweight'].includes(input.weightType)) {
      throw new Error('Choose weighted or bodyweight');
    }
    return this.local.write(async (db) => {
      await rejectDuplicate(db, name, muscleGroup, null);
      const now = this.runtime.now().toISOString();
      const exercise = {
        id: this.runtime.uuid(),
        name,
        muscle_group: muscleGroup,
        image_url: null,
        tracking_type: input.trackingType,
        default_weight_type: input.weightType,
        is_custom: 1,
        created_by: this.local.userId,
        created_at: now,
        updated_at: now,
        deleted_at: null,
      };
      await insertRecord(db, 'exercises', exercise);
      return exercise satisfies Exercise;
    });
  }

  private async requireOwnCustom(db: SqlConnection, id: string) {
    const exercise = await db.getFirstAsync<Exercise>(
      `SELECT * FROM exercises WHERE id = ? AND is_custom = 1
      AND created_by = ? AND deleted_at IS NULL`,
      id,
      this.local.userId,
    );
    if (!exercise) throw new Error('Only your own exercises can be changed');
    return exercise;
  }

  /**
   * Rename a custom exercise. Finished workouts keep the name they were logged
   * with; a workout still in progress picks up the new name.
   */
  renameCustom(id: string, rawName: string) {
    const name = cleanName(rawName);
    return this.local.write(async (db) => {
      const exercise = await this.requireOwnCustom(db, id);
      if (exercise.name === name) return exercise;
      await rejectDuplicate(db, name, exercise.muscle_group, id);
      const now = this.runtime.now().toISOString();
      await db.runAsync('UPDATE exercises SET name = ?, updated_at = ? WHERE id = ?', name, now, id);
      await markPending(db, 'exercises', id);
      const live = await db.getAllAsync<{ id: string }>(
        `SELECT e.id FROM session_exercises e
        JOIN workout_sessions s ON s.id = e.session_id
        WHERE e.exercise_id = ? AND e.deleted_at IS NULL AND s.status = 'active'
        AND s.user_id = ?`,
        id,
        this.local.userId,
      );
      for (const row of live) {
        await db.runAsync(
          'UPDATE session_exercises SET exercise_name = ?, updated_at = ? WHERE id = ?',
          name,
          now,
          row.id,
        );
        await markPending(db, 'session_exercises', row.id);
      }
      return { ...exercise, name, updated_at: now };
    });
  }

  /**
   * Delete a custom exercise and take it out of the saved plan. Past workouts
   * keep their sets. Refused when it is a plan day's only exercise for its body
   * part, because that day would be left with nothing to train.
   */
  deleteCustom(id: string) {
    return this.local.write(async (db) => {
      const exercise = await this.requireOwnCustom(db, id);
      const stranded = await db.getFirstAsync<{ day_of_week: number }>(
        `SELECT d.day_of_week FROM workout_day_exercises w
        JOIN workout_days d ON d.id = w.workout_day_id AND d.deleted_at IS NULL
        JOIN workout_plans p ON p.id = d.plan_id AND p.is_active = 1 AND p.deleted_at IS NULL
        WHERE w.exercise_id = ? AND w.deleted_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM workout_day_exercises o JOIN exercises e ON e.id = o.exercise_id
          WHERE o.workout_day_id = w.workout_day_id AND o.deleted_at IS NULL
          AND e.deleted_at IS NULL AND o.exercise_id <> w.exercise_id AND e.muscle_group = ?)
        ORDER BY d.day_of_week LIMIT 1`,
        id,
        exercise.muscle_group,
      );
      if (stranded) {
        const day = DAY_NAMES[stranded.day_of_week - 1];
        throw new Error(
          `${exercise.name} is your only ${exercise.muscle_group} exercise on ${day}. ` +
            `Add another ${exercise.muscle_group} exercise to ${day} and save your plan first.`,
        );
      }
      const now = this.runtime.now().toISOString();
      const mappings = await db.getAllAsync<{ id: string }>(
        'SELECT id FROM workout_day_exercises WHERE exercise_id = ? AND deleted_at IS NULL',
        id,
      );
      for (const mapping of mappings) {
        await tombstone(db, 'workout_day_exercises', mapping.id, now);
      }
      await tombstone(db, 'exercises', id, now);
    });
  }
}
