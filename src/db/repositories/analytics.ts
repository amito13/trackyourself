import type { LocalDatabase } from '../sqlite/connection';

export interface AnalyticsRow {
  session_id: string;
  workout_date: string;
  started_at: string;
  completed_at: string | null;
  exercise_id: string | null;
  exercise_name: string | null;
  muscle_group: string | null;
  volume: number;
  heaviest: number | null;
  /** Reps of the heaviest weighted rep set (ties broken by most reps). */
  top_reps: number | null;
  /** Best estimated one-rep max (Epley) across weighted rep sets. */
  e1rm: number | null;
  /** Most reps in one bodyweight rep set. */
  bw_reps: number | null;
  completed_sets: number;
}

export interface ExerciseBest {
  exercise_id: string;
  heaviest: number | null;
  e1rm: number | null;
  bw_reps: number | null;
}

const WEIGHTED_REPS = `t.weight_type = 'weighted' AND t.tracking_type = 'reps'`;
const VOLUME = `COALESCE(SUM(CASE WHEN ${WEIGHTED_REPS} THEN t.weight_kg * t.reps ELSE 0 END), 0)`;
const E1RM = `MAX(CASE WHEN ${WEIGHTED_REPS} THEN t.weight_kg * (1 + t.reps / 30.0) END)`;
const BW_REPS = `MAX(CASE WHEN t.weight_type = 'bodyweight' AND t.tracking_type = 'reps' THEN t.reps END)`;
const EXERCISES = `JOIN session_exercises e ON e.session_id = s.id AND e.user_id = s.user_id
    AND e.status = 'completed' AND e.deleted_at IS NULL`;
const SETS = `JOIN exercise_sets t ON t.session_exercise_id = e.id AND t.user_id = s.user_id
    AND t.completed = 1 AND t.deleted_at IS NULL`;

// Aggregate in SQLite so the screen never loads individual sets or paginated history.
export const ANALYTICS_SQL = `
  SELECT s.id AS session_id, s.workout_date, s.started_at, s.completed_at,
    e.exercise_id, e.exercise_name, e.muscle_group,
    ${VOLUME} AS volume,
    MAX(CASE WHEN t.weight_type = 'weighted' THEN t.weight_kg END) AS heaviest,
    (SELECT x.reps FROM exercise_sets x
      WHERE x.session_exercise_id = e.id AND x.user_id = s.user_id AND x.completed = 1
        AND x.deleted_at IS NULL AND x.weight_type = 'weighted' AND x.tracking_type = 'reps'
      ORDER BY x.weight_kg DESC, x.reps DESC LIMIT 1) AS top_reps,
    ${E1RM} AS e1rm,
    ${BW_REPS} AS bw_reps,
    COUNT(t.id) AS completed_sets
  FROM workout_sessions s
  LEFT ${EXERCISES}
  LEFT ${SETS}
  WHERE s.user_id = ? AND s.status = 'completed'
    AND s.workout_date >= ? AND s.workout_date <= ?
  GROUP BY s.id, e.exercise_id
  ORDER BY s.workout_date, s.started_at, e.sort_order`;

/** All-time bests strictly before a date, so records in a period are real improvements. */
export const BESTS_SQL = `
  SELECT e.exercise_id,
    MAX(CASE WHEN t.weight_type = 'weighted' THEN t.weight_kg END) AS heaviest,
    ${E1RM} AS e1rm,
    ${BW_REPS} AS bw_reps
  FROM workout_sessions s
  ${EXERCISES}
  ${SETS}
  WHERE s.user_id = ? AND s.status = 'completed' AND s.workout_date < ?
  GROUP BY e.exercise_id`;

export const DAILY_VOLUME_SQL = `
  SELECT s.workout_date, ${VOLUME} AS volume
  FROM workout_sessions s
  LEFT ${EXERCISES}
  LEFT ${SETS}
  WHERE s.user_id = ? AND s.status = 'completed'
    AND s.workout_date >= ? AND s.workout_date <= ?
  GROUP BY s.workout_date
  ORDER BY s.workout_date`;

export const MUSCLE_LAST_TRAINED_SQL = `
  SELECT e.muscle_group, MAX(s.workout_date) AS last_date
  FROM workout_sessions s
  ${EXERCISES}
  WHERE s.user_id = ? AND s.status = 'completed' AND s.workout_date <= ?
  GROUP BY e.muscle_group`;

export class AnalyticsRepository {
  constructor(private local: LocalDatabase) {}

  trainingDates(end: string) {
    return this.local.read((db) => db.getAllAsync<{ workout_date: string }>(
      `SELECT DISTINCT workout_date FROM workout_sessions
       WHERE user_id = ? AND status = 'completed' AND workout_date <= ?
       ORDER BY workout_date`, this.local.userId, end,
    ));
  }

  range(start: string, end: string) {
    return this.local.read((db) =>
      db.getAllAsync<AnalyticsRow>(ANALYTICS_SQL, this.local.userId, start, end),
    );
  }

  bestsBefore(date: string) {
    return this.local.read((db) =>
      db.getAllAsync<ExerciseBest>(BESTS_SQL, this.local.userId, date),
    );
  }

  dailyVolume(start: string, end: string) {
    return this.local.read((db) =>
      db.getAllAsync<{ workout_date: string; volume: number }>(DAILY_VOLUME_SQL, this.local.userId, start, end),
    );
  }

  muscleLastTrained(end: string) {
    return this.local.read((db) =>
      db.getAllAsync<{ muscle_group: string; last_date: string }>(MUSCLE_LAST_TRAINED_SQL, this.local.userId, end),
    );
  }
}
