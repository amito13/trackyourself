import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Button, Card, Icon, type IconName } from '@/components/ui';
import { useTheme } from '@/constants/theme';
import type { InsightKind } from './insights';
import { formatNumber, shortDate, type Period } from './model';
import { CardTitle, LegendItem, StatTile, type AnalyzeTab } from './parts';
import type { AnalyzeView } from './view';

const WEEKDAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

export function OverviewTab({ view, days, onNavigate }: { view: AnalyzeView; days: Period; onNavigate: (tab: AnalyzeTab) => void }) {
  const hasWorkouts = view.stats.sessions > 0;
  return <>
    {hasWorkouts && <SummaryCard view={view} days={days} />}
    {hasWorkouts && view.insights.length > 0 && <InsightList view={view} onNavigate={onNavigate} />}
    <WeeklyGoalCard view={view} />
    <CalendarCard view={view} />
    {hasWorkouts && <VolumeCard view={view} days={days} />}
    {hasWorkouts && <HabitsCard view={view} />}
  </>;
}

function delta(value: number | null, unit = '', invertColor = false) {
  if (value === null || !Number.isFinite(value)) return { text: 'No earlier data', tone: 'muted' as const };
  const rounded = Math.round(value);
  if (rounded === 0) return { text: 'Same as before', tone: 'muted' as const };
  const up = rounded > 0;
  return { text: `${up ? '▲' : '▼'} ${formatNumber(Math.abs(rounded))}${unit}`, tone: up !== invertColor ? 'up' as const : 'down' as const };
}

function SummaryCard({ view, days }: { view: AnalyzeView; days: Period }) {
  const { colors, ui } = useTheme();
  const { stats, records, habits } = view;
  const minutesChange = habits.previousMinutes > 0 ? habits.totalMinutes - habits.previousMinutes : null;
  const volume = stats.totalVolume >= 10_000 ? `${formatNumber(stats.totalVolume / 1000)}k` : formatNumber(stats.totalVolume);
  const hours = habits.totalMinutes >= 90 ? formatNumber(habits.totalMinutes / 60) : formatNumber(Math.round(habits.totalMinutes));
  const recordExercises = new Set(records.map((r) => r.exerciseId)).size;
  const kpis = [
    { label: 'Workouts', value: String(stats.sessions), unit: '', d: stats.previousSessions ? delta(stats.sessions - stats.previousSessions) : delta(null) },
    { label: 'Volume', value: volume, unit: 'kg', d: delta(stats.change, '%') },
    { label: 'New records', value: String(records.length), unit: records.length === 1 ? 'PR' : 'PRs',
      d: { text: records.length ? `${recordExercises} ${recordExercises === 1 ? 'exercise' : 'exercises'}` : 'Beat a past best', tone: 'muted' as const } },
    { label: 'Time trained', value: hours, unit: habits.totalMinutes >= 90 ? 'h' : 'min', d: delta(minutesChange, ' min') },
  ];
  const toneColor = { up: colors.success, down: colors.danger, muted: colors.muted };
  const period = days === 7 ? 'WEEK' : days === 30 ? 'MONTH' : '90 DAYS';
  return (
    <Card style={{ backgroundColor: colors.accentSoft, borderColor: colors.accentBorder }}>
      <Text style={[ui.label, { color: colors.accent }]}>YOUR {period} IN ONE LINE</Text>
      <Text style={ui.heading}>
        {view.summary.map((part, i) => <Text key={i} style={part.highlight ? { color: colors.accent } : undefined}>{part.text}</Text>)}
      </Text>
      <View style={styles.grid}>
        {kpis.map((k) => (
          <View key={k.label} style={[styles.kpi, { backgroundColor: colors.surface }]}>
            <Text style={ui.small}>{k.label}</Text>
            <Text style={[styles.kpiValue, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
              {k.value}{k.unit ? <Text style={[ui.small, { fontWeight: '600' }]}> {k.unit}</Text> : null}
            </Text>
            <Text style={[ui.small, { fontWeight: '600', color: toneColor[k.d.tone] }]}>{k.d.text}</Text>
          </View>
        ))}
      </View>
      <Text style={ui.small}>Compared with the previous {days} days.</Text>
    </Card>
  );
}

function InsightList({ view, onNavigate }: { view: AnalyzeView; onNavigate: (tab: AnalyzeTab) => void }) {
  const { colors, ui } = useTheme();
  const meta: Record<InsightKind, { icon: IconName; label: string; color: string; bg: string }> = {
    record: { icon: 'award', label: 'NEW RECORD', color: colors.accent, bg: colors.accentSoft },
    imbalance: { icon: 'alert-triangle', label: 'IMBALANCE', color: colors.danger, bg: colors.raised },
    dropping: { icon: 'trending-down', label: 'SLIPPING', color: colors.danger, bg: colors.raised },
    plateau: { icon: 'arrow-right', label: 'PLATEAU', color: colors.muted, bg: colors.raised },
    habit: { icon: 'calendar', label: 'HABIT', color: colors.chart, bg: colors.raised },
    neglected: { icon: 'clock', label: 'OVERDUE', color: colors.danger, bg: colors.raised },
    momentum: { icon: 'trending-up', label: 'MOMENTUM', color: colors.success, bg: colors.successSoft },
  };
  return (
    <View style={ui.smallStack}>
      <View style={[ui.between, { alignItems: 'baseline' }]}>
        <Text style={ui.heading}>What stands out</Text>
        <Text style={ui.small}>{view.insights.length} {view.insights.length === 1 ? 'insight' : 'insights'}</Text>
      </View>
      {view.insights.map((insight) => {
        const m = meta[insight.kind];
        const body = (
          <View style={[styles.insight, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={[styles.insightIcon, { backgroundColor: m.bg }]}><Icon name={m.icon} color={m.color} size={20} /></View>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={[ui.label, { color: m.color, letterSpacing: 1.2 }]}>{m.label}</Text>
              <Text style={[ui.body, { fontWeight: '700' }]}>{insight.title}</Text>
              <Text style={[ui.small, { fontSize: 13, lineHeight: 19 }]}>{insight.detail}</Text>
            </View>
            {insight.link && <Icon name="chevron-right" size={18} />}
          </View>
        );
        return insight.link
          ? <Pressable key={insight.kind} accessibilityRole="button" accessibilityHint={`Opens the ${insight.link} tab`}
              onPress={() => onNavigate(insight.link!)} style={({ pressed }) => pressed && { opacity: 0.7 }}>{body}</Pressable>
          : <View key={insight.kind}>{body}</View>;
      })}
    </View>
  );
}

function WeeklyGoalCard({ view }: { view: AnalyzeView }) {
  const { colors, ui } = useTheme();
  const { weekly, streak } = view;
  const footer = (
    <View style={[ui.row, { gap: 10, alignItems: 'stretch' }]}>
      <StatTile icon="zap" iconColor={colors.accent} value={streak.current} unit={streak.current === 1 ? 'day' : 'days'} label={streak.trainedToday ? 'Daily streak · today done' : 'Daily streak'} />
      <StatTile icon="award" iconColor={colors.accent} value={weekly.best} unit={weekly.best === 1 ? 'week' : 'weeks'} label="Best weekly streak" />
    </View>
  );
  if (weekly.planned === 0) {
    return (
      <Card>
        <Text style={ui.label}>WEEKLY PLAN GOAL</Text>
        <Text style={ui.heading}>Set your training days</Text>
        <Text style={ui.muted}>Pick the days you plan to train. Rest days in your plan won’t break your streak.</Text>
        <Button title="Create a weekly plan" icon="calendar" secondary onPress={() => router.push('/onboarding')} />
        <View style={[ui.row, { gap: 10, alignItems: 'stretch' }]}>
          <StatTile icon="zap" iconColor={colors.accent} value={streak.current} unit={streak.current === 1 ? 'day' : 'days'} label="Daily streak" />
          <StatTile icon="activity" iconColor={colors.success} value={streak.best} unit="days" label="Best daily streak" />
        </View>
      </Card>
    );
  }
  const met = weekly.done >= weekly.planned;
  const next = weekly.remaining[0];
  const message = met
    ? `Week complete. ${weekly.streak > 1 ? `That’s ${weekly.streak} weeks in a row.` : 'Start a streak by doing it again next week.'}`
    : next
      ? `${weekly.remaining.length} planned ${weekly.remaining.length === 1 ? 'day' : 'days'} left${next.label ? `. Next up: ${next.isToday ? 'today' : new Date(`${next.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long' })}, ${next.label}` : ''}.`
      : `Your planned days have passed, but any workout this week still counts toward ${weekly.planned}.`;
  const slotHeight = Math.max(4, (64 - (weekly.planned - 1) * 3) / weekly.planned);
  return (
    <Card>
      <View style={ui.between}>
        <Text style={ui.label}>WEEKLY PLAN GOAL</Text>
        <View style={[styles.pill, { backgroundColor: colors.accentSoft }]}>
          <Icon name="zap" color={colors.accent} size={12} />
          <Text style={[styles.pillText, { color: colors.accent }]}>
            {weekly.streak > 0 ? `${weekly.streak}-WEEK STREAK` : 'NEW STREAK'}
          </Text>
        </View>
      </View>
      <View style={[ui.row, { gap: 16 }]}>
        <Text style={[styles.bigFraction, { color: colors.text }]}>{weekly.done}<Text style={{ color: colors.muted }}>/{weekly.planned}</Text></Text>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={[ui.body, { fontWeight: '700' }]}>
            {weekly.done > weekly.planned ? `${weekly.done} workouts · goal ${weekly.planned}` : `${weekly.done} of ${weekly.planned} workouts done`}
          </Text>
          <Text style={[ui.small, { fontSize: 13, lineHeight: 19 }]}>{message}</Text>
        </View>
      </View>
      <View accessibilityRole="progressbar" accessibilityLabel="Planned workouts done this week"
        accessibilityValue={{ min: 0, max: weekly.planned, now: Math.min(weekly.done, weekly.planned) }}
        style={[ui.row, { gap: 4 }]}>
        {Array.from({ length: weekly.planned }, (_, i) => (
          <View key={i} style={[styles.segmentBar, { backgroundColor: i < weekly.done ? colors.accent : colors.raised }]} />
        ))}
      </View>
      <View style={[ui.row, { gap: 5, alignItems: 'stretch' }]}>
        {weekly.week.map((day, i) => {
          const missed = day.planned && !day.trained && !day.isFuture && !day.isToday;
          const mark = day.trained ? null : !day.planned ? 'Rest' : missed ? 'Missed' : (day.label.split(/[ &,]/)[0] || 'Plan');
          return (
            <View key={day.date} accessible
              accessibilityLabel={`${shortDate(day.date)}: ${day.trained ? 'workout done' : !day.planned ? 'rest day' : missed ? 'planned workout missed' : `planned ${day.label}`}`}
              style={[styles.day, {
                backgroundColor: day.trained ? colors.accentSoft : day.planned ? colors.raised : 'transparent',
                borderColor: day.isToday ? colors.accent : day.planned && !day.trained && !missed ? colors.accentBorder : 'transparent',
              }]}>
              <Text style={[ui.small, { fontSize: 11 }]}>{WEEKDAY_LETTERS[i]}</Text>
              {mark === null
                ? <Icon name="check" size={16} color={colors.accent} />
                : <Text numberOfLines={1} adjustsFontSizeToFit style={[ui.small, { fontSize: 10, fontWeight: '700', color: missed ? colors.danger : day.planned ? colors.text : colors.muted }]}>{mark}</Text>}
            </View>
          );
        })}
      </View>
      <View style={[ui.rule]} />
      <View style={ui.between}>
        <Text style={ui.small}>Last 8 weeks · planned vs done</Text>
        {weekly.adherence !== null && <Text style={[ui.small, { fontWeight: '700', color: weekly.adherence >= 80 ? colors.success : colors.text }]}>{weekly.adherence}% on plan</Text>}
      </View>
      <View style={[ui.row, { gap: 8, alignItems: 'flex-end', height: 64 }]}
        accessible accessibilityLabel={weekly.weeks.map((w) => `Week of ${shortDate(w.start)}: ${w.done} of ${w.planned}`).join('. ')}>
        {weekly.weeks.map((w) => (
          <View key={w.start} style={{ flex: 1, gap: 3, justifyContent: 'flex-end', height: 64 }}>
            {Array.from({ length: w.planned }, (_, s) => w.planned - 1 - s).map((slot) => (
              <View key={slot} style={{
                height: slotHeight, borderRadius: 3,
                backgroundColor: slot < w.done ? colors.accent : w.isCurrent ? 'transparent' : colors.border,
                borderWidth: slot >= w.done && w.isCurrent ? 1 : 0, borderStyle: 'dashed', borderColor: colors.accentBorder,
              }} />
            ))}
          </View>
        ))}
      </View>
      <View style={[ui.row, { gap: 14, flexWrap: 'wrap' }]}>
        <LegendItem color={colors.accent} label="Done" />
        <LegendItem color={colors.border} label="Missed" />
        <LegendItem color={colors.accentBorder} label="Still to do" dashed />
      </View>
      {footer}
    </Card>
  );
}

function CalendarCard({ view }: { view: AnalyzeView }) {
  const { colors, ui, mode } = useTheme();
  const levels = mode === 'dark'
    ? [colors.raised, '#5A3320', '#A34F24', colors.accent]
    : [colors.raised, '#F3C7AC', '#DC7A45', colors.accent];
  const { calendar } = view;
  return (
    <Card>
      <CardTitle title="Training calendar" trailing={<Text style={ui.small}>Last 12 weeks</Text>} />
      <View style={[ui.row, { gap: 6, alignItems: 'flex-start' }]}>
        <View style={{ gap: 4 }}>
          {WEEKDAY_LETTERS.map((d, i) => (
            <Text key={i} style={[ui.small, styles.calendarLabel]}>{i % 2 === 0 ? d : ''}</Text>
          ))}
        </View>
        <View style={[ui.row, { flex: 1, gap: 4, alignItems: 'flex-start' }]} accessible
          accessibilityLabel={`${calendar.days} training days in the last 12 weeks`}>
          {calendar.columns.map((week) => (
            <View key={week[0].date} style={{ flex: 1, gap: 4 }}>
              {week.map((day) => (
                <View key={day.date} style={[styles.cell, {
                  backgroundColor: day.future ? 'transparent' : levels[day.level],
                  borderWidth: day.isToday ? 1.5 : day.future ? 1 : 0,
                  borderColor: day.isToday ? colors.text : colors.border,
                }]} />
              ))}
            </View>
          ))}
        </View>
      </View>
      <View style={[ui.between, { flexWrap: 'wrap' }]}>
        <Text style={ui.small}>{calendar.days} training days · darker = more volume</Text>
        <View style={[ui.row, { gap: 4 }]}>
          <Text style={[ui.small, { fontSize: 11 }]}>Less</Text>
          {levels.map((c) => <View key={c} style={[styles.legendCell, { backgroundColor: c }]} />)}
          <Text style={[ui.small, { fontSize: 11 }]}>More</Text>
        </View>
      </View>
    </Card>
  );
}

const CHART_HEIGHT = 140;

function VolumeCard({ view, days }: { view: AnalyzeView; days: Period }) {
  const { colors, ui } = useTheme();
  const { stats } = view;
  const [selected, setSelected] = useState<number | null>(null);
  const top = Math.max(1, ...stats.volume.map((p) => p.value), ...stats.previousBuckets);
  const active = selected === null ? null : stats.volume[selected];
  const range = (p: { date: string; endDate?: string }) => p.endDate && p.endDate !== p.date ? `${shortDate(p.date)} – ${shortDate(p.endDate)}` : shortDate(p.date);
  return (
    <Card>
      <CardTitle title="Volume" trailing={<Icon name="bar-chart-2" color={colors.chart} />} />
      <View>
        <Text style={ui.title}>{formatNumber(stats.totalVolume)} <Text style={ui.muted}>kg lifted</Text></Text>
        <Text style={[ui.small, { fontWeight: '600', color: stats.change === null ? colors.muted : stats.change >= 0 ? colors.success : colors.danger }]}>
          {stats.change === null ? 'No volume in the previous period to compare'
            : `${stats.change >= 0 ? '▲' : '▼'} ${formatNumber(Math.abs(stats.change))}% vs previous ${days} days`}
        </Text>
      </View>
      <Text style={[ui.small, { minHeight: 18 }]} accessibilityLiveRegion="polite">
        {active ? `${range(active)} · ${formatNumber(active.value)} kg · before: ${formatNumber(stats.previousBuckets[selected!])} kg` : 'Tap a bar to compare'}
      </Text>
      <View style={[styles.bars, { borderColor: colors.border }]}>
        {stats.volume.map((point, i) => (
          <Pressable key={point.date} style={styles.barSlot} onPress={() => setSelected(i)}
            accessibilityRole="button" accessibilityState={{ selected: selected === i }}
            accessibilityLabel={`${range(point)}: ${formatNumber(point.value)} kilograms, previous period ${formatNumber(stats.previousBuckets[i])}`}>
            {stats.previousBuckets[i] > 0 && <View style={[styles.ghost, { height: CHART_HEIGHT * stats.previousBuckets[i] / top, borderColor: colors.muted }]} />}
            <View style={{
              marginHorizontal: stats.volume.length > 10 ? 1 : 3, borderTopLeftRadius: 4, borderTopRightRadius: 4,
              height: Math.max(2, CHART_HEIGHT * point.value / top),
              backgroundColor: selected === i ? colors.text : point.value === 0 ? colors.border : colors.chart,
            }} />
          </Pressable>
        ))}
      </View>
      <View style={[ui.between, { flexWrap: 'wrap' }]}>
        <Text style={ui.small}>{shortDate(stats.start)}</Text>
        <View style={[ui.row, { gap: 12 }]}>
          <LegendItem color={colors.chart} label="This period" />
          <LegendItem color={colors.muted} label="Previous" dashed />
        </View>
        <Text style={ui.small}>{shortDate(stats.end)}</Text>
      </View>
      <Text style={ui.small}>Weight × reps from completed weighted sets. {stats.bucketSize === 1 ? 'Daily totals.' : `Each bar is ${stats.bucketSize} days.`}</Text>
    </Card>
  );
}

function HabitsCard({ view }: { view: AnalyzeView }) {
  const { ui } = useTheme();
  const { habits } = view;
  return (
    <Card>
      <Text style={ui.heading}>How you train</Text>
      <View style={[ui.row, { gap: 10, alignItems: 'stretch' }]}>
        <StatTile icon="clock" value={habits.avgMinutes ?? '–'} unit={habits.avgMinutes === null ? undefined : 'min'} label="Average workout" />
        <StatTile icon="list" value={habits.avgSets} unit="sets" label={`Per workout · ${habits.avgExercises} ${habits.avgExercises === 1 ? 'exercise' : 'exercises'}`} />
      </View>
      <View style={[ui.row, { gap: 10, alignItems: 'stretch' }]}>
        <StatTile icon="sun" value={habits.timeOfDay?.name ?? '–'} label={habits.timeOfDay ? `Usually ${habits.timeOfDay.range}` : 'Time of day'} />
        <StatTile icon="check" value={habits.topDay?.name ?? '–'} label={habits.topDay ? `Most common day · ${habits.topDay.count}×` : 'Train more to see a pattern'} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  kpi: { flexBasis: '46%', flexGrow: 1, borderRadius: 16, paddingVertical: 12, paddingHorizontal: 14, gap: 4 },
  kpiValue: { fontSize: 26, fontWeight: '800', letterSpacing: -0.8, fontVariant: ['tabular-nums'] },
  insight: { flexDirection: 'row', gap: 14, padding: 16, borderRadius: 20, borderWidth: 1, alignItems: 'center' },
  insightIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14 },
  pillText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.4 },
  bigFraction: { fontSize: 44, fontWeight: '900', letterSpacing: -1.5, fontVariant: ['tabular-nums'] },
  segmentBar: { flex: 1, height: 8, borderRadius: 4 },
  day: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 2, borderRadius: 12, borderWidth: 1.5, minHeight: 56 },
  calendarLabel: { height: 18, lineHeight: 18, fontSize: 10 },
  cell: { height: 18, borderRadius: 5 },
  legendCell: { width: 12, height: 12, borderRadius: 3 },
  bars: { height: CHART_HEIGHT, flexDirection: 'row', alignItems: 'flex-end', borderBottomWidth: 1 },
  barSlot: { flex: 1, height: CHART_HEIGHT, justifyContent: 'flex-end' },
  ghost: { position: 'absolute', left: 0, right: 0, bottom: 0, borderWidth: 1.5, borderBottomWidth: 0, borderStyle: 'dashed', borderTopLeftRadius: 4, borderTopRightRadius: 4 },
});
