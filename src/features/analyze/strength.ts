import type { AnalyticsRow, ExerciseBest } from '@/db/repositories/analytics';
import { formatNumber, type ChartPoint } from './model';

export interface RecordItem {
  exerciseId: string;
  name: string;
  kind: 'weight' | 'e1rm' | 'reps';
  date: string;
  value: string;
  delta: string;
  /** Relative improvement, used to pick the most notable record. */
  gain: number;
}

const EPSILON = 0.01;
const kg = (n: number) => `${formatNumber(n)} kg`;

/** Bests that beat everything logged before the period. First-ever sessions are not records. */
export function buildRecords(current: AnalyticsRow[], before: ExerciseBest[]): RecordItem[] {
  const previous = new Map(before.map((b) => [b.exercise_id, b]));
  const byExercise = new Map<string, AnalyticsRow[]>();
  for (const row of current) {
    if (!row.exercise_id) continue;
    byExercise.set(row.exercise_id, [...(byExercise.get(row.exercise_id) ?? []), row]);
  }
  const records: RecordItem[] = [];
  for (const [exerciseId, rows] of byExercise) {
    const prior = previous.get(exerciseId);
    if (!prior) continue;
    const name = rows[0].exercise_name ?? 'Exercise';
    // The earliest row that reached the period's best is the record day.
    const peak = (pick: (r: AnalyticsRow) => number | null) => {
      let best: AnalyticsRow | undefined;
      for (const row of rows) {
        const value = pick(row);
        if (value !== null && (best === undefined || value > pick(best)!)) best = row;
      }
      return best;
    };
    const heavy = peak((r) => r.heaviest);
    if (heavy && prior.heaviest !== null && heavy.heaviest! > prior.heaviest + EPSILON) {
      records.push({
        exerciseId, name, kind: 'weight', date: heavy.workout_date,
        value: `${kg(heavy.heaviest!)}${heavy.top_reps ? ` × ${heavy.top_reps}` : ''}`,
        delta: `+${kg(heavy.heaviest! - prior.heaviest)}`,
        gain: prior.heaviest > 0 ? (heavy.heaviest! - prior.heaviest) / prior.heaviest : 1,
      });
    }
    const strong = peak((r) => r.e1rm);
    if (strong && prior.e1rm !== null && strong.e1rm! > prior.e1rm + 0.5) {
      records.push({
        exerciseId, name, kind: 'e1rm', date: strong.workout_date,
        value: kg(Math.round(strong.e1rm!)),
        delta: `+${kg(Math.round(strong.e1rm! - prior.e1rm))}`,
        gain: (strong.e1rm! - prior.e1rm) / prior.e1rm,
      });
    }
    // Rep records only for bodyweight work; weighted reps are covered by the 1RM estimate.
    const reps = heavy ? undefined : peak((r) => r.bw_reps);
    if (reps && prior.bw_reps !== null && reps.bw_reps! > prior.bw_reps) {
      records.push({
        exerciseId, name, kind: 'reps', date: reps.workout_date,
        value: `${reps.bw_reps} reps`,
        delta: `+${reps.bw_reps! - prior.bw_reps} ${reps.bw_reps! - prior.bw_reps === 1 ? 'rep' : 'reps'}`,
        gain: (reps.bw_reps! - prior.bw_reps) / prior.bw_reps,
      });
    }
  }
  return records.sort((a, b) => b.date.localeCompare(a.date) || b.gain - a.gain);
}

export type Trend = 'up' | 'flat' | 'down' | 'new';
export interface CheckupItem {
  id: string;
  name: string;
  muscle: string;
  unit: 'kg' | 'reps';
  latest: number;
  series: number[];
  trend: Trend;
  /** The heaviest set of the latest session, for a concrete next step. */
  lastWeight: number | null;
  lastReps: number | null;
}

/**
 * Classify each exercise trained this period from its last four sessions in
 * the window: a new high in the latest two sessions is progress, a latest
 * session well under the recent best is a drop, anything else is a plateau.
 */
export function classifyTrend(series: number[]): Trend {
  const recent = series.slice(-4);
  if (recent.length < 3) return 'new';
  const earlier = Math.max(...recent.slice(0, -2));
  const latestTwo = Math.max(...recent.slice(-2));
  if (latestTwo > earlier * 1.005) return 'up';
  if (recent[recent.length - 1] < Math.max(...recent) * 0.93) return 'down';
  return 'flat';
}

const ORDER: Record<Trend, number> = { down: 0, flat: 1, up: 2, new: 3 };

export function buildCheckup(window: AnalyticsRow[], start: string): CheckupItem[] {
  const trainedNow = new Set(window.filter((r) => r.workout_date >= start && r.exercise_id).map((r) => r.exercise_id!));
  const items: CheckupItem[] = [];
  for (const id of trainedNow) {
    const rows = window.filter((r) => r.exercise_id === id);
    const weighted = rows.some((r) => r.e1rm !== null);
    const daily = new Map<string, AnalyticsRow>();
    for (const row of rows) {
      const value = weighted ? row.e1rm : row.bw_reps;
      if (value === null) continue;
      const kept = daily.get(row.workout_date);
      if (!kept || value > (weighted ? kept.e1rm! : kept.bw_reps!)) daily.set(row.workout_date, row);
    }
    const days = Array.from(daily.values()).sort((a, b) => a.workout_date.localeCompare(b.workout_date));
    if (!days.length) continue;
    const series = days.map((r) => (weighted ? r.e1rm! : r.bw_reps!)).slice(-5);
    const last = days[days.length - 1];
    items.push({
      id, name: last.exercise_name ?? 'Exercise', muscle: last.muscle_group ?? '',
      unit: weighted ? 'kg' : 'reps', latest: series[series.length - 1], series,
      trend: classifyTrend(series), lastWeight: last.heaviest, lastReps: last.top_reps,
    });
  }
  return items.sort((a, b) => ORDER[a.trend] - ORDER[b.trend] || a.name.localeCompare(b.name));
}

export type DetailMetric = 'e1rm' | 'heaviest' | 'volume';
export interface ExerciseDetail {
  points: ChartPoint[];
  headline: number;
  /** Change from the first to the last point; null with fewer than two points. */
  change: number | null;
  bestSet: { weight: number; reps: number | null } | null;
  lastSet: { weight: number; reps: number | null } | null;
  sessions: number;
  target: { text: string; detail: string } | null;
}

export function buildExerciseDetail(current: AnalyticsRow[], exerciseId: string, metric: DetailMetric): ExerciseDetail {
  const rows = current.filter((r) => r.exercise_id === exerciseId);
  const byDay = new Map<string, number>();
  for (const row of rows) {
    const value = metric === 'e1rm' ? row.e1rm : metric === 'heaviest' ? row.heaviest : row.volume;
    if (value === null) continue;
    const kept = byDay.get(row.workout_date);
    byDay.set(row.workout_date, metric === 'volume' ? (kept ?? 0) + value : Math.max(kept ?? 0, value));
  }
  const points = Array.from(byDay, ([date, value]) => ({ date, value: metric === 'e1rm' ? Math.round(value * 10) / 10 : value }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const values = points.map((p) => p.value);
  const headline = !values.length ? 0 : metric === 'volume' ? values.reduce((s, v) => s + v, 0) : Math.max(...values);
  const change = points.length > 1 ? points[points.length - 1].value - points[0].value : null;
  const weighted = rows.filter((r) => r.heaviest !== null);
  const best = weighted.reduce<AnalyticsRow | undefined>((top, r) =>
    !top || r.heaviest! > top.heaviest! || (r.heaviest === top.heaviest && (r.top_reps ?? 0) > (top.top_reps ?? 0)) ? r : top, undefined);
  const last = weighted[weighted.length - 1];
  const set = (r?: AnalyticsRow) => (r ? { weight: r.heaviest!, reps: r.top_reps } : null);
  let target: ExerciseDetail['target'] = null;
  if (best?.top_reps) {
    target = best.top_reps < 12
      ? { text: `${kg(best.heaviest!)} × ${best.top_reps + 1}`, detail: 'One more rep at your best weight beats your best set.' }
      : { text: `${kg(best.heaviest! + 2.5)} × 8`, detail: 'You own this weight for 12+ reps. Add 2.5 kg and build the reps back up.' };
  }
  return {
    points, headline, change, bestSet: set(best), lastSet: set(last),
    sessions: new Set(rows.map((r) => r.session_id)).size, target,
  };
}
