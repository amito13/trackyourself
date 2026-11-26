import { router } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { Button, Chip, Empty, Header, Loading, Notice, Screen } from '@/components/ui';
import { useTheme } from '@/constants/theme';
import type { Repositories } from '@/db/repositories';
import { dateKey, periodBounds, shift, shortDate, weekStart, type Period } from '@/features/analyze/model';
import { MusclesTab } from '@/features/analyze/muscles-tab';
import { OverviewTab } from '@/features/analyze/overview-tab';
import { SegmentedTabs, type AnalyzeTab } from '@/features/analyze/parts';
import { StrengthTab } from '@/features/analyze/strength-tab';
import { buildAnalyzeView, type AnalyzeData } from '@/features/analyze/view';
import { useLocalQuery } from '@/hooks/use-local-query';

export default function AnalyzeScreen() {
  const { ui } = useTheme();
  const [days, setDays] = useState<Period>(30);
  const [tab, setTab] = useState<AnalyzeTab>('overview');
  const [exerciseId, setExerciseId] = useState<string>();
  const { data, loading, error, reload } = useLocalQuery(useCallback(async (r: Repositories): Promise<AnalyzeData> => {
    const today = dateKey(new Date());
    const bounds = periodBounds(days, today);
    const calendarStart = shift(weekStart(today), -11 * 7);
    const [rows, trainingDates, bests, daily, lastTrained, plan] = await Promise.all([
      r.analytics.range(bounds.previousStart, today),
      r.analytics.trainingDates(today),
      r.analytics.bestsBefore(bounds.start),
      r.analytics.dailyVolume(calendarStart, today),
      r.analytics.muscleLastTrained(today),
      r.plans.get(),
    ]);
    const planDays = plan?.days ?? [];
    return {
      today, days, rows, bests, daily, lastTrained,
      trainingDates: trainingDates.map((day) => day.workout_date),
      plan: planDays.map((d) => ({ weekday: d.day_of_week, label: d.bodyParts.join(' & ') })),
      plannedParts: [...new Set(planDays.flatMap((d) => d.bodyParts))],
    };
  }, [days]));
  const view = useMemo(
    () => (data && data.days === days ? buildAnalyzeView(data, exerciseId) : null),
    [data, days, exerciseId],
  );
  const noWorkouts = view !== null && view.stats.sessions === 0;
  return (
    <Screen tabs>
      <Header title="Analyze" right={<Button title="BMI" icon="activity" secondary onPress={() => router.push('/bmi')} />} />
      <SegmentedTabs value={tab} onChange={setTab} />
      <View style={ui.smallStack}>
        <View style={[ui.row, { flexWrap: 'wrap', gap: 8 }]}>
          {([7, 30, 90] as const).map((period) => (
            <Chip key={period} label={`${period} days`} selected={days === period} onPress={() => setDays(period)} />
          ))}
        </View>
        {view && <Text style={ui.small}>{shortDate(view.stats.start)} – {shortDate(view.stats.end)} · last {days} days, including today</Text>}
      </View>
      {error && <Notice error message={error} onRetry={() => void reload()} />}
      {loading && !view && !error && <Loading />}
      {view && <>
        {noWorkouts && (
          <Empty icon="trending-up" title="Your progress starts here" detail="Finish a workout to see your insights, or choose a longer date range."
            action={<Button title="Go to today" secondary onPress={() => router.push('/home')} />} />
        )}
        {tab === 'overview' && <OverviewTab view={view} days={days} onNavigate={setTab} />}
        {tab === 'strength' && !noWorkouts && <StrengthTab view={view} days={days} onSelectExercise={setExerciseId} />}
        {tab === 'muscles' && !noWorkouts && <MusclesTab view={view} />}
        <Text style={[ui.small, { textAlign: 'center' }]}>Based on completed workouts saved on this device.</Text>
      </>}
    </Screen>
  );
}
