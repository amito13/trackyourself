import type { SupabaseClient } from '@supabase/supabase-js';
import type { Repositories } from '../repositories';
import { RESTORE_ORDER, type CloudRows } from '../repositories/restore';

const PAGE = 1000; // PostgREST's default maximum rows per request.
const TIMEOUT_MS = 20000;

/**
 * Download everything this account has in the cloud and merge it into the
 * device database. Runs before uploads start on a fresh install, so the empty
 * new install never overwrites the account's saved profile or plan.
 */
export async function restoreFromCloud(
  repositories: Repositories,
  client: SupabaseClient,
  now: () => Date = () => new Date(),
) {
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  const userId = repositories.userId;
  if (data.session?.user.id !== userId) throw new Error('Sign in again to restore your data');

  const cloud = {} as CloudRows;
  for (const table of RESTORE_ORDER) {
    cloud[table] = [];
    for (let from = 0; ; from += PAGE) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
      try {
        // Row-level security limits every table to this account (plus the
        // shared exercise library); the filter keeps that explicit.
        let query = client.from(table).select('*');
        if (table === 'users') query = query.eq('id', userId);
        else if (table !== 'exercises') query = query.eq('user_id', userId);
        const result = await query
          .order('id')
          .range(from, from + PAGE - 1)
          .abortSignal(controller.signal);
        if (result.error) throw new Error(`${table}: ${result.error.message}`);
        cloud[table].push(...(result.data as Record<string, unknown>[]));
        if (result.data.length < PAGE) break;
      } finally {
        clearTimeout(timeout);
      }
    }
  }
  await repositories.restore.apply(cloud, now());
}
