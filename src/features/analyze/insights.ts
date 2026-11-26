import type { AnalyticsRow } from '@/db/repositories/analytics';
import { formatNumber, isoWeekday, WEEKDAY_NAMES, type Period } from './model';
import type { MuscleStats } from './muscles';
import type { CheckupItem, RecordItem } from './strength';

/** Sessions longer than this were almost certainly left running; cap them. */
const MAX_SESSION_MINUTES = 240;

function sessions(rows: AnalyticsRow[]) {
  const map = new Map<string, { date: string; started: string; completed: string | null; sets: number; exercises: number }>();
  for (const row of rows) {
    const s = map.get(row.session_id) ?? { date: row.workout_date, started: row.started_at, completed: row.completed_at, sets: 0, exercises: 0 };
    s.sets += row.completed_sets;
    if (row.exercise_id) s.exercises++;
    map.set(row.session_id, s);
  }
  return Array.from(map.values());
}
function minutes(s: { started: string; completed: string | null }) {
  if (!s.completed) return null;
  const value = (Date.parse(s.completed) - Date.parse(s.started)) / 60_000;
  return Number.isFinite(value) && value > 0 ? Math.min(value, MAX_SESSION_MINUTES) : null;
}
const totalMinutes = (list: ReturnType<typeof sessions>) => list.reduce((sum, s) => sum + (minutes(s) ?? 0), 0);

export function formatHour(hour: number) {
  const h = ((hour % 24) + 24) % 24;
  return `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'am' : 'pm'}`;
}

export function buildHabits(current: AnalyticsRow[], previous: AnalyticsRow[]) {
  const list = sessions(current);
  const timed = list.map(minutes).filter((m): m is number => m !== null);
  const hours = list.map((s) => new Date(s.started).getHours()).filter((h) => Number.isFinite(h));
  const buckets = [
    { name: 'Morning', test: (h: number) => h >= 5 && h < 12 },
    { name: 'Afternoon', test: (h: number) => h >= 12 && h < 17 },
    { name: 'Evening', test: (h: number) => h >= 17 && h < 22 },
    { name: 'Night', test: (h: number) => h >= 22 || h < 5 },
  ].map((b) => ({ ...b, hours: hours.filter(b.test) })).sort((a, b) => b.hours.length - a.hours.length);
  const top = buckets[0];
  const median = top.hours.length ? [...top.hours].sort((a, b) => a - b)[Math.floor(top.hours.length / 2)] : null;
  const perDay = new Map<number, number>();
  for (const s of list) perDay.set(isoWeekday(s.date), (perDay.get(isoWeekday(s.date)) ?? 0) + 1);
  const [busiest] = Array.from(perDay).sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const count = list.length;
  return {
    sessions: count,
    avgMinutes: timed.length ? Math.round(timed.reduce((s, m) => s + m, 0) / timed.length) : null,
    avgSets: count ? Math.round(list.reduce((s, x) => s + x.sets, 0) / count) : 0,
    avgExercises: count ? Math.round(list.reduce((s, x) => s + x.exercises, 0) / count) : 0,
    timeOfDay: median === null ? null : { name: top.name, range: `${formatHour(median)} – ${formatHour(median + 2)}` },
    topDay: busiest && busiest[1] >= 2 ? { name: WEEKDAY_NAMES[busiest[0] - 1], count: busiest[1] } : null,
    totalMinutes: totalMinutes(list),
    previousMinutes: totalMinutes(sessions(previous)),
  };
}
export type Habits = ReturnType<typeof buildHabits>;

export type InsightKind = 'record' | 'imbalance' | 'plateau' | 'dropping' | 'habit' | 'neglected' | 'momentum';
export interface Insight { kind: InsightKind; title: string; detail: string; link?: 'strength' | 'muscles' }

export interface InsightInput {
  days: Period;
  sessions: number;
  volumeChange: number | null;
  records: RecordItem[];
  checkup: CheckupItem[];
  muscles: MuscleStats;
  /** Body parts in the plan; with no plan, muscles trained recently are in scope. */
  plannedParts: string[];
  missed: { name: string; due: number; missed: number } | null;
}

/** The muscle most behind its weekly set target among the muscles the user means to train. */
export function laggingMuscle(input: Pick<InsightInput, 'muscles' | 'plannedParts' | 'days' | 'sessions'>) {
  if (input.sessions < 2) return null;
  const scope = input.plannedParts.length
    ? new Set(input.plannedParts)
    : new Set(input.muscles.recency.filter((r) => r.daysAgo !== null && r.daysAgo <= 28 && r.name !== 'Core').map((r) => r.name));
  const inScope = input.muscles.balance.filter((m) => scope.has(m.name));
  const low = inScope.filter((m) => m.status === 'low').sort((a, b) => a.perWeek - b.perWeek)[0];
  if (!low) return null;
  const high = [...inScope].sort((a, b) => b.perWeek - a.perWeek)[0];
  return { low, high: high && high.name !== low.name ? high : null };
}

const sets = (n: number) => `${formatNumber(n)} ${n === 1 ? 'set' : 'sets'}`;

export function buildInsights(input: InsightInput): Insight[] {
  const out: Insight[] = [];
  const record = [...input.records].sort((a, b) => b.gain - a.gain)[0];
  if (record) {
    out.push({
      kind: 'record', title: `${record.name} · ${record.value}`,
      detail: `${record.delta} over your previous best.${input.records.length > 1 ? ` One of ${input.records.length} records this period.` : ''}`,
      link: 'strength',
    });
  }
  const lag = laggingMuscle(input);
  if (lag) {
    out.push({
      kind: 'imbalance', title: `${lag.low.name} get${lag.low.name.endsWith('s') ? '' : 's'} ${sets(lag.low.perWeek)} a week`,
      detail: `${lag.high && lag.high.perWeek >= 10 ? `${lag.high.name} get${lag.high.name.endsWith('s') ? '' : 's'} ${sets(lag.high.perWeek)}. ` : ''}Aim for at least 10 sets per muscle each week: add an exercise or a couple of sets.`,
      link: 'muscles',
    });
  }
  const dropping = input.checkup.find((c) => c.trend === 'down');
  if (dropping) {
    out.push({
      kind: 'dropping', title: `${dropping.name} is slipping`,
      detail: 'Your latest session was well under your recent best. Sleep, food and rest days matter as much as effort.',
      link: 'strength',
    });
  }
  const plateau = input.checkup.find((c) => c.trend === 'flat');
  if (plateau) {
    const next = plateau.unit === 'kg' && plateau.lastWeight !== null
      ? `Next time try ${formatNumber(plateau.lastWeight + 2.5)} kg${plateau.lastReps ? `, or ${plateau.lastReps + 1} reps at ${formatNumber(plateau.lastWeight)} kg` : ''}.`
      : 'Next time add one rep to each set.';
    out.push({
      kind: 'plateau',
      title: `${plateau.name} has stalled`,
      detail: `No new best in your last ${Math.min(plateau.series.length, 4)} sessions. ${next}`,
      link: 'strength',
    });
  }
  if (input.missed) {
    out.push({
      kind: 'habit', title: `${input.missed.name}s get skipped`,
      detail: `You missed ${input.missed.missed} of ${input.missed.due} planned ${input.missed.name} workouts. Moving it to another day could keep your week on track.`,
    });
  }
  const neglected = input.muscles.recency.find((r) => r.daysAgo !== null && r.daysAgo >= 10 && input.plannedParts.includes(r.name) && r.name !== lag?.low.name);
  if (neglected) {
    out.push({
      kind: 'neglected', title: `${neglected.name}: ${neglected.daysAgo} days since last trained`,
      detail: 'It’s in your plan but hasn’t had a session in a while.', link: 'muscles',
    });
  }
  if (input.volumeChange !== null && input.volumeChange >= 10) {
    out.push({
      kind: 'momentum', title: `Volume up ${formatNumber(Math.round(input.volumeChange))}%`,
      detail: `You lifted more than in the previous ${input.days} days. Keep the increase gradual so recovery keeps up.`,
    });
  }
  return out.slice(0, 4);
}

export interface SummaryPart { text: string; highlight?: boolean }

/** One plain sentence that sums the period up, with the key numbers highlighted. */
export function buildSummary(input: Pick<InsightInput, 'days' | 'sessions' | 'volumeChange' | 'records' | 'muscles' | 'plannedParts'>): SummaryPart[] {
  const period = input.days === 7 ? 'week' : input.days === 30 ? 'month' : 'quarter';
  const change = input.volumeChange === null ? null : Math.round(input.volumeChange);
  const records = input.records.length;
  const strong = (change !== null && change >= 5) || records >= 2;
  const parts: SummaryPart[] = [{ text: strong ? `Strong ${period}. ` : change !== null && change <= -10 ? `Lighter ${period}. ` : `Steady ${period}. ` }];
  if (change !== null && change >= 5) parts.push({ text: 'You lifted ' }, { text: `${change}% more`, highlight: true });
  else if (change !== null && change <= -5) parts.push({ text: 'Volume is ' }, { text: `down ${Math.abs(change)}%`, highlight: true });
  else parts.push({ text: 'You finished ' }, { text: `${input.sessions} ${input.sessions === 1 ? 'workout' : 'workouts'}`, highlight: true });
  if (records) parts.push({ text: ' and set ' }, { text: `${records} ${records === 1 ? 'record' : 'records'}`, highlight: true });
  const lag = laggingMuscle(input);
  parts.push({ text: lag ? `, but ${lag.low.name.toLowerCase()} ${lag.low.name.endsWith('s') ? 'are' : 'is'} falling behind.` : '.' });
  return parts;
}
