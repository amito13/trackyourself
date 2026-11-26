import { dayDiff, isoWeekday, shift, WEEKDAY_NAMES, weekStart } from './model';

export interface PlanDay { weekday: number; label: string }

export interface WeekDayStatus {
  date: string;
  weekday: number;
  planned: boolean;
  trained: boolean;
  isToday: boolean;
  isFuture: boolean;
  label: string;
}
export interface WeekSummary { start: string; planned: number; done: number; met: boolean; isCurrent: boolean }

/**
 * Weekly plan goal. A week (Monday–Sunday) is met when the number of training
 * days reaches the number of planned days, so swapping a workout to another
 * day still counts. The current plan is applied to past weeks: plan history
 * isn't stored separately.
 */
export function buildWeeklyGoal(trainingDates: string[], plan: PlanDay[], today: string, history = 8) {
  const trained = new Set(trainingDates.filter((d) => d <= today));
  const plannedDays = new Map(plan.map((d) => [d.weekday, d.label]));
  const planned = plannedDays.size;
  const thisWeek = weekStart(today);
  const week: WeekDayStatus[] = Array.from({ length: 7 }, (_, i) => {
    const date = shift(thisWeek, i);
    return {
      date, weekday: i + 1, planned: plannedDays.has(i + 1), trained: trained.has(date),
      isToday: date === today, isFuture: date > today, label: plannedDays.get(i + 1) ?? '',
    };
  });
  const doneIn = (start: string) => Array.from({ length: 7 }, (_, i) => shift(start, i)).filter((d) => trained.has(d)).length;
  const summary = (start: string): WeekSummary => {
    const done = doneIn(start);
    return { start, planned, done, met: planned > 0 && done >= planned, isCurrent: start === thisWeek };
  };
  const weeks = Array.from({ length: history }, (_, i) => summary(shift(thisWeek, (i - history + 1) * 7)));

  // Streaks walk every week from the first training week. The current week
  // extends a streak once met but never breaks one while still in progress.
  let streak = 0;
  let best = 0;
  const first = trainingDates.length ? weekStart([...trained].sort()[0] ?? today) : thisWeek;
  if (planned > 0) {
    let run = 0;
    for (let start = first; start <= thisWeek; start = shift(start, 7)) {
      const w = summary(start);
      if (w.met) run++;
      else if (!w.isCurrent) run = 0;
      best = Math.max(best, run);
    }
    streak = run;
  }

  // Adherence counts only planned days that have already started.
  let due = 0;
  let kept = 0;
  for (const w of weeks) {
    const elapsed = w.isCurrent ? week.filter((d) => d.planned && d.date <= today).length : planned;
    due += elapsed;
    kept += Math.min(w.done, elapsed);
  }
  const remaining = week.filter((d) => d.planned && !d.trained && d.date >= today);
  return {
    planned, week, weeks, streak, best,
    done: doneIn(thisWeek),
    adherence: due ? Math.round(kept / due * 100) : null,
    remaining,
  };
}
export type WeeklyGoal = ReturnType<typeof buildWeeklyGoal>;

/** The planned weekday most often missed in [start, today), if it is a real pattern. */
export function mostMissedWeekday(trainingDates: string[], plan: PlanDay[], start: string, today: string) {
  const trained = new Set(trainingDates);
  const tally = new Map<number, { due: number; missed: number }>();
  for (let date = start; date < today; date = shift(date, 1)) {
    const day = isoWeekday(date);
    if (!plan.some((p) => p.weekday === day)) continue;
    const t = tally.get(day) ?? { due: 0, missed: 0 };
    t.due++;
    // A workout the day after a planned day counts as a swap, not a miss.
    if (!trained.has(date) && !trained.has(shift(date, 1))) t.missed++;
    tally.set(day, t);
  }
  let worst: { weekday: number; name: string; due: number; missed: number } | null = null;
  for (const [weekday, t] of tally) {
    if (t.missed >= 2 && t.missed / t.due >= 0.5 && (!worst || t.missed > worst.missed)) {
      worst = { weekday, name: WEEKDAY_NAMES[weekday - 1], ...t };
    }
  }
  return worst;
}

export interface CalendarDay { date: string; level: 0 | 1 | 2 | 3; future: boolean; isToday: boolean }

/** Columns of Monday-first weeks ending this week; level 0 = rest, 1–3 = volume terciles of the max. */
export function buildCalendar(daily: { workout_date: string; volume: number }[], today: string, weeks = 12) {
  const first = shift(weekStart(today), -(weeks - 1) * 7);
  const inWindow = daily.filter((d) => d.workout_date >= first && d.workout_date <= today);
  const volume = new Map(inWindow.map((d) => [d.workout_date, d.volume]));
  const max = Math.max(0, ...inWindow.map((d) => d.volume));
  const columns: CalendarDay[][] = Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const date = shift(first, w * 7 + d);
      const v = volume.get(date);
      const level = v === undefined ? 0 : max === 0 || v <= max / 3 ? 1 : v <= max * 2 / 3 ? 2 : 3;
      return { date, level: date > today ? 0 : level, future: date > today, isToday: date === today };
    }));
  const days = inWindow.length;
  return { columns, first, days, span: dayDiff(first, today) + 1 };
}
