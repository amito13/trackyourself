import type { AnalyticsRow, ExerciseBest } from '@/db/repositories/analytics';
import { buildInsights, buildHabits, buildSummary } from './insights';
import { buildAnalytics, buildStreak, splitPeriod, type Period } from './model';
import { buildMuscles } from './muscles';
import { buildCheckup, buildRecords } from './strength';
import { buildCalendar, buildWeeklyGoal, mostMissedWeekday, type PlanDay } from './weekly';

export interface AnalyzeData {
  today: string;
  days: Period;
  rows: AnalyticsRow[];
  trainingDates: string[];
  bests: ExerciseBest[];
  daily: { workout_date: string; volume: number }[];
  lastTrained: { muscle_group: string; last_date: string }[];
  plan: PlanDay[];
  plannedParts: string[];
}

/** Everything the Analyze tabs render, derived from one load of local data. */
export function buildAnalyzeView(data: AnalyzeData, exerciseId?: string) {
  const { today, days, rows, trainingDates, plan, plannedParts } = data;
  const stats = buildAnalytics(rows, days, today, exerciseId);
  const { current, previous, bounds } = splitPeriod(rows, days, today);
  const records = buildRecords(current, data.bests);
  const checkup = buildCheckup(rows, bounds.start);
  const muscles = buildMuscles(current, days, data.lastTrained, today);
  const habits = buildHabits(current, previous);
  const insightInput = {
    days, sessions: stats.sessions, volumeChange: stats.change, records, checkup, muscles, plannedParts,
    missed: mostMissedWeekday(trainingDates, plan, bounds.start, today),
  };
  return {
    stats, current, records, checkup, muscles, habits,
    weekly: buildWeeklyGoal(trainingDates, plan, today),
    streak: buildStreak(trainingDates, days, today),
    calendar: buildCalendar(data.daily, today),
    insights: buildInsights(insightInput),
    summary: buildSummary(insightInput),
  };
}
export type AnalyzeView = ReturnType<typeof buildAnalyzeView>;
