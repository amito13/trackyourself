import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Database } from 'bun:sqlite';
import { BESTS_SQL, DAILY_VOLUME_SQL, MUSCLE_LAST_TRAINED_SQL } from '../src/db/repositories/analytics.ts';
import { buildAnalytics, dayDiff, isoWeekday, weekStart } from '../src/features/analyze/model.ts';
import { buildCheckup, buildExerciseDetail, buildRecords, classifyTrend } from '../src/features/analyze/strength.ts';
import { buildMuscles, describeRecency } from '../src/features/analyze/muscles.ts';
import { buildCalendar, buildWeeklyGoal, mostMissedWeekday } from '../src/features/analyze/weekly.ts';
import { buildHabits, buildInsights, buildSummary, formatHour } from '../src/features/analyze/insights.ts';
import { buildAnalyzeView } from '../src/features/analyze/view.ts';

// 2026-11-26 is a Thursday; its week starts Monday 2026-11-23.
const TODAY = '2026-11-26';
const local = (date, hour, minute = 0) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, hour, minute).toISOString();
};
const row = (date, overrides = {}) => ({
  session_id: date, workout_date: date, started_at: local(date, 18), completed_at: local(date, 19),
  exercise_id: 'bench', exercise_name: 'Bench Press', muscle_group: 'Chest',
  volume: 1000, heaviest: 80, top_reps: 5, e1rm: 80 * (1 + 5 / 30), bw_reps: null, completed_sets: 4, ...overrides,
});
const epley = (w, r) => w * (1 + r / 30);

test('date helpers use ISO weeks and DST-safe day counts', () => {
  assert.equal(isoWeekday(TODAY), 4);
  assert.equal(isoWeekday('2026-11-29'), 7);
  assert.equal(weekStart(TODAY), '2026-11-23');
  assert.equal(weekStart('2026-11-23'), '2026-11-23');
  assert.equal(dayDiff('2026-03-28', '2026-03-30'), 2);
  assert.equal(dayDiff('2024-02-28', '2024-03-01'), 2);
});

test('records need a real previous best; weight, 1RM and bodyweight reps are tracked separately', () => {
  const records = buildRecords([
    row('2026-11-20', { heaviest: 82.5, top_reps: 5, e1rm: epley(82.5, 5) }),
    row('2026-11-24', { heaviest: 85, top_reps: 5, e1rm: epley(85, 5) }),
    row('2026-11-24', { exercise_id: 'new', exercise_name: 'New lift' }),
    row('2026-11-22', { exercise_id: 'push', exercise_name: 'Push Up', heaviest: null, top_reps: null, e1rm: null, bw_reps: 22 }),
    row('2026-11-22', { exercise_id: 'same', exercise_name: 'Same', heaviest: 50, e1rm: epley(50, 5) }),
  ], [
    { exercise_id: 'bench', heaviest: 80, e1rm: epley(80, 6), bw_reps: null },
    { exercise_id: 'push', heaviest: null, e1rm: null, bw_reps: 20 },
    { exercise_id: 'same', heaviest: 50, e1rm: epley(50, 5), bw_reps: null },
  ]);
  const weight = records.find((r) => r.exerciseId === 'bench' && r.kind === 'weight');
  assert.equal(weight.value, '85 kg × 5');
  assert.equal(weight.delta, '+5 kg');
  assert.equal(weight.date, '2026-11-24');
  assert.ok(records.some((r) => r.exerciseId === 'bench' && r.kind === 'e1rm'));
  assert.deepEqual(records.filter((r) => r.exerciseId === 'push').map((r) => [r.kind, r.delta]), [['reps', '+2 reps']]);
  assert.equal(records.some((r) => r.exerciseId === 'new' || r.exerciseId === 'same'), false);
});

test('trend classification: new highs progress, flat runs plateau, a sharp dip drops', () => {
  assert.equal(classifyTrend([90, 92]), 'new');
  assert.equal(classifyTrend([90, 92, 94, 93.5]), 'up');
  assert.equal(classifyTrend([76, 76, 76, 76]), 'flat');
  assert.equal(classifyTrend([80, 82, 82, 74]), 'down');
  assert.equal(classifyTrend([60, 70, 76, 76, 76, 76]), 'flat');
});

test('check-up covers exercises trained this period, uses window history and lists problems first', () => {
  const rows = [
    ...['2026-10-20', '2026-10-27', '2026-11-03', '2026-11-10'].map((d) => row(d, { exercise_id: 'row', exercise_name: 'Barbell Row', muscle_group: 'Back', heaviest: 60, top_reps: 8, e1rm: epley(60, 8) })),
    ...[80, 82.5, 85].map((w, i) => row(`2026-11-1${i + 1}`, { heaviest: w, e1rm: epley(w, 5) })),
    row('2026-10-01', { exercise_id: 'old', exercise_name: 'Old' }),
  ];
  const items = buildCheckup(rows, '2026-10-28');
  assert.deepEqual(items.map((i) => [i.name, i.trend]), [['Barbell Row', 'flat'], ['Bench Press', 'up']]);
  assert.equal(items[0].series.length, 4);
  assert.equal(items[0].lastWeight, 60);
  assert.equal(items[0].lastReps, 8);
});

test('exercise detail aggregates per day and suggests one more rep at the best weight', () => {
  const current = [
    row('2026-11-20', { session_id: 'a', heaviest: 80, top_reps: 6, e1rm: epley(80, 6), volume: 900 }),
    row('2026-11-20', { session_id: 'b', heaviest: 70, top_reps: 8, e1rm: epley(70, 8), volume: 500 }),
    row('2026-11-24', { session_id: 'c', heaviest: 85, top_reps: 5, e1rm: epley(85, 5), volume: 1100 }),
  ];
  const e1rm = buildExerciseDetail(current, 'bench', 'e1rm');
  assert.equal(e1rm.points.length, 2);
  assert.equal(e1rm.headline, Math.round(epley(85, 5) * 10) / 10);
  assert.deepEqual(e1rm.bestSet, { weight: 85, reps: 5 });
  assert.deepEqual(e1rm.lastSet, { weight: 85, reps: 5 });
  assert.equal(e1rm.sessions, 3);
  assert.equal(e1rm.target.text, '85 kg × 6');
  const volume = buildExerciseDetail(current, 'bench', 'volume');
  assert.deepEqual(volume.points.map((p) => p.value), [1400, 1100]);
  assert.equal(volume.headline, 2500);
  const high = buildExerciseDetail([row('2026-11-24', { heaviest: 20, top_reps: 12 })], 'bench', 'heaviest');
  assert.equal(high.target.text, '22.5 kg × 8');
  assert.equal(buildExerciseDetail([], 'bench', 'e1rm').target, null);
});

test('muscle balance normalises to sets per week, flags recency and splits push/pull', () => {
  const current = [
    row('2026-11-24', { muscle_group: 'Chest', completed_sets: 28 }),
    row('2026-11-24', { exercise_id: 'r', muscle_group: 'Back', completed_sets: 8 }),
    row('2026-11-20', { exercise_id: 's', muscle_group: 'Legs', completed_sets: 4 }),
  ];
  const m = buildMuscles(current, 7, [
    { muscle_group: 'Chest', last_date: '2026-11-25' }, { muscle_group: 'Legs', last_date: '2026-11-14' },
  ], TODAY);
  const chest = m.balance.find((b) => b.name === 'Chest');
  assert.equal(chest.perWeek, 28);
  assert.equal(chest.status, 'high');
  assert.equal(m.balance.find((b) => b.name === 'Back').status, 'low');
  assert.equal(m.balance.length, 7);
  assert.deepEqual([m.push, m.pull, m.upper, m.lower, m.totalSets], [28, 8, 36, 4, 40]);
  assert.deepEqual(m.recency.slice(0, 2), [{ name: 'Chest', daysAgo: 1 }, { name: 'Legs', daysAgo: 12 }]);
  assert.equal(m.recency.at(-1).daysAgo, null);
  assert.deepEqual(m.share.map((s) => s.pct), [70, 20, 10]);
  assert.equal(buildMuscles(current, 30, [], TODAY).balance.find((b) => b.name === 'Chest').perWeek, 6.5);
  assert.equal(describeRecency(1), 'Yesterday');
  assert.equal(describeRecency(null), 'Not yet');
});

const PLAN = [{ weekday: 1, label: 'Chest' }, { weekday: 3, label: 'Back' }, { weekday: 5, label: 'Legs' }];

test('weekly goal: swapped days count, the current week never breaks a streak, adherence ignores future days', () => {
  // Three full weeks met (one with a Thursday swap), one missed week earlier, this week Mon + Wed done.
  const dates = [
    '2026-10-12', '2026-10-14', // week of Oct 12: 2/3, missed
    '2026-10-19', '2026-10-21', '2026-10-23',
    '2026-10-26', '2026-10-28', '2026-10-30',
    '2026-11-02', '2026-11-04', '2026-11-05',
    '2026-11-09', '2026-11-11', '2026-11-13',
    '2026-11-16', '2026-11-18', '2026-11-20',
    '2026-11-23', '2026-11-25',
  ];
  const goal = buildWeeklyGoal(dates, PLAN, TODAY);
  assert.equal(goal.planned, 3);
  assert.equal(goal.done, 2);
  assert.equal(goal.streak, 5);
  assert.equal(goal.best, 5);
  assert.equal(goal.weeks.length, 8);
  assert.equal(goal.weeks.at(-1).isCurrent, true);
  assert.deepEqual(goal.remaining.map((d) => d.date), ['2026-11-27']);
  assert.deepEqual(goal.week.map((d) => d.planned), [true, false, true, false, true, false, false]);
  // Weeks of Oct 5 (0/3) and Oct 12 (2/3) are in the 8-week window: 26 of 21+... planned days kept.
  assert.equal(goal.adherence, Math.round((0 + 2 + 3 * 5 + 2) / (3 * 7 + 2) * 100));
  // Completing the current week extends the streak.
  assert.equal(buildWeeklyGoal([...dates, '2026-11-26'], PLAN, TODAY).streak, 6);
  const none = buildWeeklyGoal(dates, [], TODAY);
  assert.equal(none.planned, 0);
  assert.equal(none.streak, 0);
  assert.equal(none.adherence, null);
});

test('most missed weekday needs a real pattern and forgives next-day swaps', () => {
  const dates = ['2026-11-02', '2026-11-04', '2026-11-09', '2026-11-11', '2026-11-16', '2026-11-18', '2026-11-21', '2026-11-23', '2026-11-25'];
  const missed = mostMissedWeekday(dates, PLAN, '2026-10-28', TODAY);
  assert.deepEqual(missed, { weekday: 5, name: 'Friday', due: 4, missed: 3 });
  assert.equal(mostMissedWeekday([...dates, '2026-10-30', '2026-11-06', '2026-11-13'], PLAN, '2026-10-28', TODAY), null);
});

test('calendar: 12 Monday-first columns, volume levels, future days empty', () => {
  const cal = buildCalendar([
    { workout_date: '2026-11-23', volume: 3000 },
    { workout_date: '2026-11-25', volume: 1500 },
    { workout_date: '2026-11-24', volume: 0 },
    { workout_date: '2026-09-01', volume: 9999 },
  ], TODAY);
  assert.equal(cal.columns.length, 12);
  assert.equal(cal.first, '2026-09-07');
  const week = cal.columns.at(-1);
  assert.deepEqual(week.map((d) => d.level), [3, 1, 2, 0, 0, 0, 0]);
  assert.equal(week[3].isToday, true);
  assert.deepEqual(week.map((d) => d.future), [false, false, false, false, true, true, true]);
  assert.equal(cal.days, 3);
});

test('habits cap forgotten sessions, find the usual time and the most common day', () => {
  const current = [
    row('2026-11-16', { session_id: 'a', started_at: local('2026-11-16', 18), completed_at: local('2026-11-16', 19) }),
    row('2026-11-16', { session_id: 'a', exercise_id: 'x', completed_sets: 2 }),
    row('2026-11-23', { session_id: 'b', started_at: local('2026-11-23', 19), completed_at: local('2026-11-24', 9) }),
    row('2026-11-25', { session_id: 'c', started_at: local('2026-11-25', 7), completed_at: local('2026-11-25', 8) }),
  ];
  const h = buildHabits(current, [row('2026-10-20')]);
  assert.equal(h.sessions, 3);
  assert.equal(h.totalMinutes, 60 + 240 + 60);
  assert.equal(h.avgMinutes, 120);
  assert.equal(h.avgSets, 5);
  assert.equal(h.timeOfDay.name, 'Evening');
  assert.equal(h.topDay.name, 'Monday');
  assert.equal(h.previousMinutes, 60);
  assert.equal(formatHour(0), '12 am');
  assert.equal(formatHour(19), '7 pm');
  assert.equal(formatHour(25), '1 am');
});

test('previous-period volume is bucketed and aligned with the current buckets', () => {
  const stats = buildAnalytics([row('2026-10-28', { volume: 300 }), row('2026-10-27', { volume: 200 }), row('2026-09-28', { volume: 100 })], 30, TODAY);
  assert.equal(stats.previousBuckets.length, stats.volume.length);
  assert.equal(stats.previousBuckets[0], 100);
  assert.equal(stats.previousBuckets.at(-1), 200);
  assert.equal(stats.volume[0].value, 300);
  assert.equal(stats.previousSessions, 2);
});

test('overall strength uses the 1RM estimate so extra reps count as progress', () => {
  const stats = buildAnalytics([
    row('2026-11-20', { heaviest: 80, e1rm: epley(80, 5) }),
    row('2026-11-24', { heaviest: 80, e1rm: epley(80, 8) }),
  ], 7, TODAY);
  assert.ok(stats.overall.at(-1).value > 0);
  assert.equal(stats.overallExercises, 1);
});

test('insights and summary surface records, a lagging planned muscle, plateaus and skipped days', () => {
  const muscles = buildMuscles([
    row('2026-11-24', { muscle_group: 'Chest', completed_sets: 56 }),
    row('2026-11-24', { exercise_id: 'l', muscle_group: 'Legs', completed_sets: 24 }),
  ], 30, [{ muscle_group: 'Legs', last_date: '2026-11-24' }], TODAY);
  const input = {
    days: 30, sessions: 12, volumeChange: 12.4,
    records: [{ exerciseId: 'bench', name: 'Bench Press', kind: 'weight', date: '2026-11-24', value: '85 kg × 5', delta: '+5 kg', gain: 0.06 }],
    checkup: [{ id: 'row', name: 'Barbell Row', muscle: 'Back', unit: 'kg', latest: 76, series: [76, 76, 76, 76], trend: 'flat', lastWeight: 60, lastReps: 8 }],
    muscles, plannedParts: ['Chest', 'Legs'],
    missed: { name: 'Friday', due: 4, missed: 3 },
  };
  const insights = buildInsights(input);
  assert.deepEqual(insights.map((i) => i.kind), ['record', 'imbalance', 'plateau', 'habit']);
  assert.equal(insights[1].title, 'Legs get 5.6 sets a week');
  assert.match(insights[1].detail, /^Chest gets 13\.1 sets\./);
  assert.match(insights[2].detail, /62\.5 kg, or 9 reps at 60 kg/);
  const summary = buildSummary(input).map((p) => p.text).join('');
  assert.equal(summary, 'Strong month. You lifted 12% more and set 1 record, but legs are falling behind.');
  // One workout and no history: no imbalance guesses, a neutral sentence.
  const quiet = { ...input, sessions: 1, volumeChange: null, records: [], checkup: [], missed: null };
  assert.deepEqual(buildInsights(quiet), []);
  assert.equal(buildSummary(quiet).map((p) => p.text).join(''), 'Steady month. You finished 1 workout.');
});

test('analyze view builds every section from one data load, including an empty account', () => {
  const view = buildAnalyzeView({
    today: TODAY, days: 7, rows: [row('2026-11-24'), row('2026-11-25', { exercise_id: 'sq', exercise_name: 'Squat', muscle_group: 'Legs' })],
    trainingDates: ['2026-11-24', '2026-11-25'], bests: [], daily: [{ workout_date: '2026-11-24', volume: 1000 }],
    lastTrained: [], plan: PLAN, plannedParts: ['Chest', 'Back', 'Legs'],
  });
  assert.equal(view.stats.sessions, 2);
  assert.equal(view.weekly.planned, 3);
  assert.equal(view.calendar.columns.length, 12);
  assert.equal(view.checkup.length, 2);
  assert.ok(view.summary.length > 0);
  const empty = buildAnalyzeView({ today: TODAY, days: 30, rows: [], trainingDates: [], bests: [], daily: [], lastTrained: [], plan: [], plannedParts: [] });
  assert.equal(empty.stats.sessions, 0);
  assert.deepEqual(empty.insights, []);
  assert.equal(empty.weekly.planned, 0);
});

test('SQLite bests, daily volume and muscle recency respect dates, status, deletion and account', () => {
  const db = new Database(':memory:');
  try {
    db.exec(`
      CREATE TABLE workout_sessions (id TEXT, user_id TEXT, workout_date TEXT, started_at TEXT, status TEXT, completed_at TEXT);
      CREATE TABLE session_exercises (id TEXT, session_id TEXT, user_id TEXT, exercise_id TEXT, exercise_name TEXT, status TEXT, deleted_at TEXT, sort_order INTEGER, muscle_group TEXT);
      CREATE TABLE exercise_sets (id TEXT, session_exercise_id TEXT, user_id TEXT, completed INTEGER, deleted_at TEXT, weight_type TEXT, tracking_type TEXT, weight_kg REAL, reps INTEGER);
      INSERT INTO workout_sessions VALUES
        ('old', 'u', '2026-11-01', 'x', 'completed', 'y'), ('new', 'u', '2026-11-20', 'x', 'completed', 'y'),
        ('active', 'u', '2026-10-01', 'x', 'active', NULL), ('other', 'v', '2026-10-01', 'x', 'completed', 'y'),
        ('bw', 'u', '2026-11-21', 'x', 'completed', 'y');
      INSERT INTO session_exercises VALUES
        ('e1', 'old', 'u', 'bench', 'Bench', 'completed', NULL, 0, 'Chest'),
        ('e2', 'new', 'u', 'bench', 'Bench', 'completed', NULL, 0, 'Chest'),
        ('e3', 'active', 'u', 'bench', 'Bench', 'completed', NULL, 0, 'Chest'),
        ('e4', 'other', 'v', 'bench', 'Bench', 'completed', NULL, 0, 'Chest'),
        ('e5', 'old', 'u', 'squat', 'Squat', 'skipped', NULL, 1, 'Legs'),
        ('e6', 'bw', 'u', 'push', 'Push up', 'completed', NULL, 0, 'Chest');
      INSERT INTO exercise_sets VALUES
        ('a', 'e1', 'u', 1, NULL, 'weighted', 'reps', 80, 5),
        ('b', 'e1', 'u', 1, NULL, 'weighted', 'reps', 70, 10),
        ('c', 'e1', 'u', 1, 'gone', 'weighted', 'reps', 200, 5),
        ('d', 'e2', 'u', 1, NULL, 'weighted', 'reps', 90, 5),
        ('e', 'e3', 'u', 1, NULL, 'weighted', 'reps', 300, 5),
        ('f', 'e4', 'v', 1, NULL, 'weighted', 'reps', 300, 5),
        ('g', 'e5', 'u', 1, NULL, 'weighted', 'reps', 300, 5),
        ('h', 'e6', 'u', 1, NULL, 'bodyweight', 'reps', NULL, 25);
    `);
    const bests = db.query(BESTS_SQL).all('u', '2026-11-20');
    assert.equal(bests.length, 1);
    assert.equal(bests[0].heaviest, 80);
    assert.ok(Math.abs(bests[0].e1rm - Math.max(80 * (1 + 5 / 30), 70 * (1 + 10 / 30))) < 1e-9);
    const daily = db.query(DAILY_VOLUME_SQL).all('u', '2026-11-01', '2026-11-30');
    assert.deepEqual(daily.map((d) => [d.workout_date, d.volume]), [['2026-11-01', 1100], ['2026-11-20', 450], ['2026-11-21', 0]]);
    const muscles = db.query(MUSCLE_LAST_TRAINED_SQL).all('u', '2026-11-30');
    assert.deepEqual(muscles.map((m) => [m.muscle_group, m.last_date]), [['Chest', '2026-11-21']]);
  } finally { db.close(); }
});
