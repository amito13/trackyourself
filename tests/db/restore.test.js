import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { createRepositories } from '../../src/db/repositories';
import { RESTORE_ORDER } from '../../src/db/repositories/restore';
import { LocalDatabase } from '../../src/db/sqlite/connection';
import { restoreFromCloud } from '../../src/db/sync/restore';
import { cloudRow } from '../../src/db/sync/upload';

const userId = '11111111-1111-4111-8111-111111111111';
const benchId = '22222222-2222-4222-8222-222222222222';
const connections = [];
afterEach(() => {
  for (const db of connections.splice(0)) db.close();
});

function adapter(connection) {
  return {
    async execAsync(sql) { connection.exec(sql); },
    async runAsync(sql, ...params) { return connection.query(sql).run(...params); },
    async getFirstAsync(sql, ...params) { return connection.query(sql).get(...params); },
    async getAllAsync(sql, ...params) { return connection.query(sql).all(...params); },
  };
}
const library = [{ id: benchId, name: 'Bench Press', muscle_group: 'Chest', image_url: null,
  tracking_type: 'reps', default_weight_type: 'weighted', deleted_at: null }];

/** A device as it looks right after login: identity cached, library downloaded. */
async function device(name = 'Google Name') {
  const connection = new Database(':memory:');
  connections.push(connection);
  const local = new LocalDatabase(adapter(connection), userId);
  await local.initialize();
  let date = new Date(2026, 8, 21, 10); // A Monday.
  const repo = createRepositories(local, { uuid: randomUUID, now: () => new Date(date) });
  await repo.profile.cacheIdentity({ id: userId, name, email: null, avatarUrl: null });
  await repo.exercises.cache(library);
  return { repo, local, setDate: (next) => { date = next; } };
}

/** What Supabase holds after device A uploaded everything (same conversion as the upload). */
async function cloudOf({ local }) {
  const cloud = {};
  for (const table of RESTORE_ORDER) {
    const rows = await local.read((db) => db.getAllAsync(`SELECT * FROM ${table}`));
    cloud[table] = rows.map((row) => {
      const result = cloudRow(row);
      if ('is_custom' in result) result.is_custom = Boolean(result.is_custom);
      // Postgres returns timestamps with an offset rather than "Z".
      for (const key of Object.keys(result)) {
        if (key.endsWith('_at') && typeof result[key] === 'string') {
          result[key] = result[key].replace('Z', '+00:00');
        }
      }
      return result;
    });
  }
  return cloud;
}

async function trainOn(phone) {
  const { repo } = phone;
  const custom = await repo.exercises.createCustom({
    name: 'Meadows Row', muscleGroup: 'Back', trackingType: 'reps', weightType: 'weighted',
  });
  await repo.profile.update('Amit Lifts', null);
  await repo.plans.save([{ dayOfWeek: 1, bodyParts: ['Chest', 'Back'], exerciseIds: [benchId, custom.id] }]);
  const id = await repo.workouts.startOrResume();
  const session = await repo.history.session(id);
  await repo.workouts.saveSet(session.exercises[0].sets[0].id,
    { weightType: 'weighted', weightKg: 80, reps: 5, durationSeconds: null });
  await repo.workouts.completeExercise(session.exercises[0].id);
  await repo.workouts.finish(id);
  return id;
}

describe('restoring after a reinstall', () => {
  test('a fresh install gets the plan, history, sets, profile and custom exercises back', async () => {
    const phoneA = await device();
    const sessionId = await trainOn(phoneA);
    const cloud = await cloudOf(phoneA);

    const phoneB = await device();
    expect(await phoneB.repo.restore.isDone()).toBe(false);
    expect(await phoneB.repo.plans.get()).toBeNull();
    await phoneB.repo.restore.apply(cloud, new Date());

    expect(await phoneB.repo.restore.isDone()).toBe(true);
    const plan = await phoneB.repo.plans.get();
    expect(plan.days[0].exercises.map((e) => e.name)).toEqual(['Bench Press', 'Meadows Row']);
    const session = await phoneB.repo.history.session(sessionId);
    expect(session.status).toBe('completed');
    expect([...session.bodyParts].sort()).toEqual(['Back', 'Chest']);
    expect(session.exercises[0].sets[0]).toMatchObject({ weight_kg: 80, reps: 5, completed: 1 });
    expect(session.started_at).toMatch(/Z$/);
    const profile = await phoneB.repo.profile.get();
    expect(profile).toMatchObject({ name: 'Amit Lifts', onboarding_done: 1 });
    // Only the merged profile is queued; restored rows are not re-uploaded.
    expect((await phoneB.repo.pending.list()).map((c) => c.table_name)).toEqual(['users']);
    expect(await phoneB.local.read((db) => db.getAllAsync('PRAGMA foreign_key_check'))).toEqual([]);
  });

  test('a plan set up again after reinstalling stays active and unblocks sync', async () => {
    const phoneA = await device();
    await trainOn(phoneA);
    const cloud = await cloudOf(phoneA);
    const oldPlan = cloud.workout_plans[0].id;

    const phoneB = await device();
    await phoneB.repo.plans.save([{ dayOfWeek: 2, bodyParts: ['Chest'], exerciseIds: [benchId] }]);
    const newPlan = (await phoneB.repo.plans.get()).id;
    await phoneB.repo.restore.apply(cloud, new Date());

    expect((await phoneB.repo.plans.get()).id).toBe(newPlan);
    const old = await phoneB.local.read((db) =>
      db.getFirstAsync('SELECT is_active FROM workout_plans WHERE id = ?', oldPlan));
    expect(old.is_active).toBe(0);
    // The old plan's deactivation uploads, so Supabase accepts the new plan.
    const queued = (await phoneB.repo.pending.list()).filter((c) => c.table_name === 'workout_plans');
    expect(queued.map((c) => c.record_id).sort()).toEqual([newPlan, oldPlan].sort());
  });

  test('edits made on this device that have not uploaded yet are kept', async () => {
    const phoneA = await device();
    const sessionId = await trainOn(phoneA);
    const cloud = await cloudOf(phoneA);
    cloud.exercises.find((e) => e.name === 'Meadows Row').name = 'Old Cloud Name';
    const phoneB = await device();
    await phoneB.repo.restore.apply(await cloudOf(phoneA), new Date());
    const custom = (await phoneB.repo.exercises.list('Meadows')).at(0);
    await phoneB.repo.exercises.renameCustom(custom.id, 'Meadows Row (Landmine)');
    await phoneB.repo.restore.apply(cloud, new Date());
    expect((await phoneB.repo.exercises.list('Meadows')).at(0).name).toBe('Meadows Row (Landmine)');
    expect((await phoneB.repo.history.session(sessionId)).exercises).toHaveLength(2);
  });
});

test('restoreFromCloud downloads every page of every table for this account only', async () => {
  const phoneA = await device();
  await trainOn(phoneA);
  const cloud = await cloudOf(phoneA);
  const requests = [];
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: userId } } }, error: null }) },
    from(table) {
      const filters = [];
      const query = {
        select: () => query,
        eq: (column, value) => { filters.push([column, value]); return query; },
        order: () => query,
        range: (from, to) => { query.window = [from, to]; return query; },
        abortSignal: async () => {
          requests.push({ table, filters: [...filters], from: query.window[0] });
          const rows = cloud[table];
          // Pretend the session table is huge so it needs a second page.
          if (table === 'workout_sessions' && query.window[0] === 0) {
            return { data: Array.from({ length: 1000 }, () => rows[0]), error: null };
          }
          return { data: query.window[0] === 0 || table === 'workout_sessions' ? rows : [], error: null };
        },
      };
      return query;
    },
  };
  const phoneB = await device();
  await restoreFromCloud(phoneB.repo, client);
  expect(requests.filter((r) => r.table === 'workout_sessions').map((r) => r.from)).toEqual([0, 1000]);
  expect(requests.find((r) => r.table === 'users').filters).toEqual([['id', userId]]);
  expect(requests.find((r) => r.table === 'exercise_sets').filters).toEqual([['user_id', userId]]);
  expect(await phoneB.repo.restore.isDone()).toBe(true);
  expect(await phoneB.repo.plans.get()).not.toBeNull();
});
