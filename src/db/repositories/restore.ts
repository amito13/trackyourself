import type { LocalDatabase, SqlConnection, SqlValue } from '../sqlite/connection';
import { markPending } from './shared';
import type { MutableTable } from './types';

/** Parents before children, so foreign keys hold while rows are inserted. */
export const RESTORE_ORDER = [
  'users',
  'exercises',
  'workout_plans',
  'workout_days',
  'workout_day_body_parts',
  'workout_day_exercises',
  'workout_sessions',
  'session_exercises',
  'exercise_sets',
] as const satisfies readonly MutableTable[];
export type RestoreTable = (typeof RESTORE_ORDER)[number];
export type CloudRows = Record<RestoreTable, Record<string, unknown>[]>;

/** Postgres → SQLite values: booleans to 0/1, JSON to text, timestamps to ISO-8601 UTC. */
export function localValue(column: string, value: unknown): SqlValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'object') return JSON.stringify(value);
  if (typeof value === 'string' && column.endsWith('_at')) {
    const time = Date.parse(value);
    return Number.isNaN(time) ? value : new Date(time).toISOString();
  }
  return value as SqlValue;
}

/**
 * Copies an account's cloud rows into this device's database. Local edits that
 * have not uploaded yet always win; everything else takes the cloud's copy.
 */
export class RestoreRepository {
  constructor(private local: LocalDatabase) {}

  async isDone() {
    const row = await this.local.read((db) =>
      db.getFirstAsync<{ restored_at: string | null }>('SELECT restored_at FROM sync_state'),
    );
    return Boolean(row?.restored_at);
  }

  apply(cloud: CloudRows, now: Date) {
    const userId = this.local.userId;
    return this.local.write(async (db) => {
      const pending = new Set(
        (
          await db.getAllAsync<{ table_name: string; record_id: string }>(
            'SELECT table_name, record_id FROM pending_changes',
          )
        ).map((row) => `${row.table_name}:${row.record_id}`),
      );
      // A plan set up on this device after a reinstall (before this fix) stays
      // the active one; the older cloud plan is kept as inactive history.
      const localPlan = await db.getFirstAsync<{ id: string }>(
        `SELECT id FROM workout_plans WHERE user_id = ? AND is_active = 1 AND deleted_at IS NULL`,
        userId,
      );
      const deactivated: string[] = [];
      for (const table of RESTORE_ORDER) {
        const columns = new Set(
          (await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`)).map((c) => c.name),
        );
        for (const cloudRow of cloud[table]) {
          const id = String(cloudRow.id);
          if (table === 'users') {
            if (id !== userId) continue;
            await mergeProfile(db, userId, cloudRow);
            continue;
          }
          if (table === 'exercises' ? cloudRow.is_custom && cloudRow.created_by !== userId
            : cloudRow.user_id !== userId) continue;
          if (pending.has(`${table}:${id}`)) continue;
          const row: Record<string, SqlValue> = {};
          for (const [key, value] of Object.entries(cloudRow)) {
            if (columns.has(key)) row[key] = localValue(key, value);
          }
          if (
            table === 'workout_plans' &&
            localPlan &&
            id !== localPlan.id &&
            row.is_active === 1 &&
            row.deleted_at === null
          ) {
            row.is_active = 0;
            deactivated.push(id);
          }
          await upsert(db, table, row);
        }
      }
      for (const id of deactivated) await markPending(db, 'workout_plans', id);
      await db.runAsync('UPDATE sync_state SET restored_at = ?', now.toISOString());
    });
  }
}

async function upsert(db: SqlConnection, table: RestoreTable, row: Record<string, SqlValue>) {
  const columns = Object.keys(row);
  const updates = columns.filter((c) => c !== 'id').map((c) => `${c} = excluded.${c}`);
  await db.runAsync(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})
    ON CONFLICT(id) DO ${updates.length ? `UPDATE SET ${updates.join(', ')}` : 'NOTHING'}`,
    ...Object.values(row),
  );
}

/**
 * The local profile is recreated from the login on every fresh install, so it
 * is always "pending". Take the saved name and photo from the cloud and never
 * lose onboarding; the merged row then uploads back unchanged.
 */
async function mergeProfile(db: SqlConnection, userId: string, cloud: Record<string, unknown>) {
  await db.runAsync(
    `UPDATE users SET
      name = CASE WHEN length(trim(?)) > 0 THEN ? ELSE name END,
      avatar_url = coalesce(?, avatar_url),
      onboarding_done = max(onboarding_done, ?)
    WHERE id = ?`,
    localValue('name', cloud.name),
    localValue('name', cloud.name),
    localValue('avatar_url', cloud.avatar_url),
    localValue('onboarding_done', cloud.onboarding_done) ?? 0,
    userId,
  );
}
