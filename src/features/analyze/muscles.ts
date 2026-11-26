import type { AnalyticsRow } from '@/db/repositories/analytics';
import { dayDiff, MUSCLE_GROUPS, type Period } from './model';

/** A common evidence-based range of hard sets per muscle per week. */
export const WEEKLY_SET_TARGET = { min: 10, max: 20 } as const;
export const PUSH = ['Chest', 'Shoulders', 'Triceps'];
export const PULL = ['Back', 'Biceps'];
export const UPPER = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps'];
export const LOWER = ['Legs'];

export type BalanceStatus = 'low' | 'ok' | 'high';
export interface MuscleBalance { name: string; sets: number; perWeek: number; status: BalanceStatus }

export function buildMuscles(current: AnalyticsRow[], days: Period, lastTrained: { muscle_group: string; last_date: string }[], today: string) {
  const sets = new Map<string, number>();
  for (const row of current) {
    if (!row.muscle_group || !row.completed_sets) continue;
    sets.set(row.muscle_group, (sets.get(row.muscle_group) ?? 0) + row.completed_sets);
  }
  const names = [...MUSCLE_GROUPS, ...Array.from(sets.keys()).filter((n) => !MUSCLE_GROUPS.includes(n))];
  const balance: MuscleBalance[] = names.map((name) => {
    const total = sets.get(name) ?? 0;
    const perWeek = Math.round((total * 7 / days) * 10) / 10;
    const status: BalanceStatus = perWeek < WEEKLY_SET_TARGET.min ? 'low' : perWeek > WEEKLY_SET_TARGET.max ? 'high' : 'ok';
    return { name, sets: total, perWeek, status };
  });
  const sum = (group: string[]) => group.reduce((s, n) => s + (sets.get(n) ?? 0), 0);
  const totalSets = Array.from(sets.values()).reduce((s, n) => s + n, 0);
  const last = new Map(lastTrained.map((r) => [r.muscle_group, r.last_date]));
  const recency = names.map((name) => {
    const date = last.get(name);
    return { name, daysAgo: date ? Math.max(0, dayDiff(date, today)) : null };
  }).sort((a, b) => (a.daysAgo ?? Infinity) - (b.daysAgo ?? Infinity));
  const share = balance.filter((m) => m.sets > 0)
    .map((m) => ({ name: m.name, sets: m.sets, pct: totalSets ? Math.round(m.sets / totalSets * 100) : 0 }))
    .sort((a, b) => b.sets - a.sets);
  return {
    balance, recency, share, totalSets,
    push: sum(PUSH), pull: sum(PULL), upper: sum(UPPER), lower: sum(LOWER),
  };
}
export type MuscleStats = ReturnType<typeof buildMuscles>;

export function describeRecency(daysAgo: number | null) {
  if (daysAgo === null) return 'Not yet';
  if (daysAgo === 0) return 'Today';
  if (daysAgo === 1) return 'Yesterday';
  return `${daysAgo} days ago`;
}
