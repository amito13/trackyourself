import { Database } from 'bun:sqlite';
import { afterEach, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRepositories } from '../../src/db/repositories';
import { LocalDatabase } from '../../src/db/sqlite/connection';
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

async function open(connection = new Database(':memory:')) {
  connections.push(connection);
  const local = new LocalDatabase(adapter(connection), userId);
  await local.initialize();
  let date = new Date(2026, 8, 21, 10); // A Monday.
  const repo = createRepositories(local, { uuid: randomUUID, now: () => new Date(date) });
  return { repo, local, connection, setDate: (next) => { date = next; } };
}

async function fixture() {
  const result = await open();
  await result.repo.profile.cacheIdentity({ id: userId, name: 'A', email: null, avatarUrl: null });
  await result.repo.exercises.cache([{ id: benchId, name: 'Bench Press', muscle_group: 'Chest',
    image_url: null, tracking_type: 'reps', default_weight_type: 'weighted', deleted_at: null }]);
  return result;
}

const meadows = { name: '  Meadows   Row ', muscleGroup: 'Back', trackingType: 'reps', weightType: 'weighted' };

describe('custom exercises', () => {
  test('are saved locally, listed with the library and queued for sync', async () => {
    const { repo } = await fixture();
    const created = await repo.exercises.createCustom(meadows);
    expect(created).toMatchObject({ name: 'Meadows Row', muscle_group: 'Back', is_custom: 1, created_by: userId });
    expect((await repo.exercises.list()).map((e) => e.name)).toEqual(['Meadows Row', 'Bench Press']);
    const pending = (await repo.pending.list()).find((c) => c.table_name === 'exercises');
    const snapshot = await repo.pending.snapshot(pending);
    expect(cloudRow(snapshot.row)).toMatchObject({ id: created.id, is_custom: true, created_by: userId });
  });

  test('reject blank, duplicate and library-clashing names', async () => {
    const { repo } = await fixture();
    await repo.exercises.createCustom(meadows);
    expect(() => repo.exercises.createCustom({ ...meadows, name: '   ' })).toThrow('name');
    await expect(repo.exercises.createCustom({ ...meadows, name: 'meadows row' })).rejects.toThrow('already');
    await expect(repo.exercises.createCustom({ ...meadows, name: 'bench press', muscleGroup: 'Chest' }))
      .rejects.toThrow('already');
    // Same name under a different body part is a different exercise.
    await repo.exercises.createCustom({ ...meadows, muscleGroup: 'Biceps' });
  });

  test('work in plans and workouts, and library refreshes never overwrite them', async () => {
    const { repo, local } = await fixture();
    const custom = await repo.exercises.createCustom(meadows);
    await repo.plans.save([{ dayOfWeek: 1, bodyParts: ['Back'], exerciseIds: [custom.id] }]);
    const session = await repo.history.session(await repo.workouts.startOrResume());
    expect(session.exercises[0].exercise_name).toBe('Meadows Row');
    await repo.exercises.cache([{ id: custom.id, name: 'Hijacked', muscle_group: 'Back', image_url: null,
      tracking_type: 'reps', default_weight_type: 'weighted', deleted_at: null }]);
    expect((await repo.exercises.list('', 'Back'))[0].name).toBe('Meadows Row');
    expect(await local.read((db) => db.getAllAsync('PRAGMA foreign_key_check'))).toEqual([]);
  });
});

describe('editing custom exercises', () => {
  test('rename updates the list and an in-progress workout but not finished ones', async () => {
    const { repo, setDate } = await fixture();
    const custom = await repo.exercises.createCustom(meadows);
    await repo.plans.save([{ dayOfWeek: 1, bodyParts: ['Back'], exerciseIds: [custom.id] }]);
    const first = await repo.workouts.startOrResume();
    await repo.workouts.finish(first);
    setDate(new Date(2026, 8, 28, 10));
    const second = await repo.workouts.startOrResume();
    const renamed = await repo.exercises.renameCustom(custom.id, ' One-Arm  Meadows Row ');
    expect(renamed.name).toBe('One-Arm Meadows Row');
    expect((await repo.exercises.list('', 'Back'))[0].name).toBe('One-Arm Meadows Row');
    expect((await repo.history.session(second)).exercises[0].exercise_name).toBe('One-Arm Meadows Row');
    expect((await repo.history.session(first)).exercises[0].exercise_name).toBe('Meadows Row');
  });

  test('rename rejects duplicates, blanks and library exercises', async () => {
    const { repo } = await fixture();
    const custom = await repo.exercises.createCustom(meadows);
    await repo.exercises.createCustom({ ...meadows, name: 'Seal Row' });
    await expect(repo.exercises.renameCustom(custom.id, 'seal row')).rejects.toThrow('already');
    expect(() => repo.exercises.renameCustom(custom.id, '  ')).toThrow('name');
    await expect(repo.exercises.renameCustom(benchId, 'Mine now')).rejects.toThrow('your own');
  });

  test('delete removes it from the plan, keeps history, and frees the name', async () => {
    const { repo, local } = await fixture();
    const custom = await repo.exercises.createCustom(meadows);
    const other = await repo.exercises.createCustom({ ...meadows, name: 'Seal Row' });
    await repo.plans.save([{ dayOfWeek: 1, bodyParts: ['Back'], exerciseIds: [custom.id, other.id] }]);
    const session = await repo.workouts.startOrResume();
    await repo.exercises.deleteCustom(custom.id);
    expect((await repo.exercises.list()).map((e) => e.name)).toEqual(['Seal Row', 'Bench Press']);
    expect((await repo.plans.get()).days[0].exercises.map((e) => e.id)).toEqual([other.id]);
    expect((await repo.history.session(session)).exercises.map((e) => e.exercise_name))
      .toEqual(['Meadows Row', 'Seal Row']);
    await repo.exercises.createCustom(meadows);
    expect(await local.read((db) => db.getAllAsync('PRAGMA foreign_key_check'))).toEqual([]);
  });

  test('delete is refused when it is the only exercise for a body part on a plan day', async () => {
    const { repo } = await fixture();
    const custom = await repo.exercises.createCustom(meadows);
    await repo.plans.save([{ dayOfWeek: 3, bodyParts: ['Back', 'Chest'], exerciseIds: [custom.id, benchId] }]);
    await expect(repo.exercises.deleteCustom(custom.id)).rejects.toThrow('only Back exercise on Wednesday');
    expect((await repo.plans.get()).days[0].exercises).toHaveLength(2);
  });
});

test('a version 1 database upgrades to the latest version in place and keeps its data', async () => {
  // Build the database exactly as the previous release did.
  const v1 = readFileSync(new URL('./fixtures/schema-v1.sql', import.meta.url), 'utf8');
  const connection = new Database(':memory:');
  connection.exec('PRAGMA foreign_keys = ON');
  connection.exec(v1);
  connection.query('INSERT INTO local_account(user_id) VALUES (?)').run(userId);
  connection.query('INSERT INTO users(id, auth_user_id) VALUES (?, ?)').run(userId, userId);
  connection.query(`INSERT INTO exercises(id, name, muscle_group) VALUES (?, 'Bench Press', 'Chest')`).run(benchId);
  connection.query(`INSERT INTO pending_changes(table_name, record_id) VALUES ('users', ?)`).run(userId);
  connection.exec('PRAGMA user_version = 1');

  const { repo, local } = await open(connection);
  expect(await local.read((db) => db.getFirstAsync('PRAGMA user_version'))).toEqual({ user_version: 3 });
  // Existing installs also pull their cloud copy down once after updating.
  expect(await repo.restore.isDone()).toBe(false);
  expect(await local.read((db) => db.getFirstAsync('PRAGMA foreign_keys'))).toEqual({ foreign_keys: 1 });
  expect((await repo.exercises.list()).map((e) => e.id)).toEqual([benchId]);
  expect((await repo.pending.list()).map((c) => c.table_name)).toEqual(['users']);
  await repo.exercises.createCustom(meadows);
  await repo.plans.save([{ dayOfWeek: 1, bodyParts: ['Chest'], exerciseIds: [benchId] }]);
  expect(await local.read((db) => db.getFirstAsync('PRAGMA integrity_check'))).toEqual({ integrity_check: 'ok' });
});
