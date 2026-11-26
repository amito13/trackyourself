import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Card, Chip, Icon } from '@/components/ui';
import { useTheme } from '@/constants/theme';
import { formatNumber, shortDate, type Period } from './model';
import { CardTitle, Sparkline, StatTile } from './parts';
import { buildExerciseDetail, type DetailMetric, type Trend } from './strength';
import { TrendChart } from './trend-chart';
import type { AnalyzeView } from './view';

const KIND_LABEL = { weight: 'Heaviest weight', e1rm: 'Est. 1-rep max', reps: 'Most reps' } as const;
const METRICS: { id: DetailMetric; label: string }[] = [
  { id: 'e1rm', label: 'Est. 1RM' }, { id: 'heaviest', label: 'Heaviest' }, { id: 'volume', label: 'Volume' },
];

export function StrengthTab({ view, days, onSelectExercise }: { view: AnalyzeView; days: Period; onSelectExercise: (id: string) => void }) {
  const { ui } = useTheme();
  return <>
    <OverallCard view={view} days={days} />
    <RecordsCard view={view} />
    {view.checkup.length > 0 && <CheckupCard view={view} />}
    <DetailCard view={view} days={days} onSelectExercise={onSelectExercise} />
    <Text style={[ui.small, { textAlign: 'center' }]}>Est. 1RM = weight × (1 + reps ÷ 30), from your best set each day.</Text>
  </>;
}

function OverallCard({ view, days }: { view: AnalyzeView; days: Period }) {
  const { colors, ui } = useTheme();
  const { overall, overallExercises } = view.stats;
  const latest = overall.length ? overall[overall.length - 1].value : null;
  const tone = latest === null || Math.abs(latest) < 0.05 ? colors.text : latest > 0 ? colors.success : colors.danger;
  return (
    <Card>
      <View style={ui.between}>
        <Text style={ui.label}>OVERALL STRENGTH</Text>
        <Icon name={latest !== null && latest < 0 ? 'trending-down' : 'trending-up'} color={tone} />
      </View>
      {latest === null ? (
        <Text style={ui.muted}>Log a completed weighted set with reps to see your overall strength trend.</Text>
      ) : <>
        <Text style={[styles.hero, { color: tone }]}>{latest > 0 ? '+' : ''}{formatNumber(latest)}%</Text>
        <Text style={ui.muted}>
          {latest >= 0 ? 'Stronger' : 'Weaker'} on your latest training day than your first logs in the last {days * 2} days, averaged across {overallExercises} {overallExercises === 1 ? 'exercise' : 'exercises'}.
        </Text>
        <TrendChart key={`overall-${days}-${view.stats.end}`} points={overall} kind="line" unit="%" />
        <Text style={ui.small}>Each exercise’s estimated 1-rep max is compared with its first one in this comparison window, then averaged. Extra reps count as progress, not just extra weight.</Text>
      </>}
    </Card>
  );
}

function RecordsCard({ view }: { view: AnalyzeView }) {
  const { colors, ui } = useTheme();
  const { records } = view;
  return (
    <Card style={{ gap: 4 }}>
      <View style={[ui.between, { marginBottom: 8 }]}>
        <Text style={ui.heading}>New records</Text>
        {records.length > 0 && <View style={[styles.badge, { backgroundColor: colors.accentSoft }]}>
          <Text style={[styles.badgeText, { color: colors.accent }]}>{records.length} this period</Text>
        </View>}
      </View>
      {records.length === 0
        ? <Text style={ui.muted}>No new records yet. Beat a weight, rep count or 1-rep max from before this period and it shows up here.</Text>
        : records.map((r) => (
          <View key={`${r.exerciseId}-${r.kind}`} style={[styles.listRow, { borderColor: colors.border }]}>
            <View style={[styles.rowIcon, { backgroundColor: colors.accentSoft }]}><Icon name="award" size={17} color={colors.accent} /></View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[ui.body, { fontWeight: '700' }]} numberOfLines={1}>{r.name}</Text>
              <Text style={ui.small}>{KIND_LABEL[r.kind]} · {shortDate(r.date)}</Text>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 2 }}>
              <Text style={[ui.body, { fontWeight: '800' }]}>{r.value}</Text>
              <Text style={[ui.small, { fontWeight: '700', color: colors.success }]}>{r.delta}</Text>
            </View>
          </View>
        ))}
    </Card>
  );
}

function CheckupCard({ view }: { view: AnalyzeView }) {
  const { colors, ui } = useTheme();
  const status: Record<Trend, { label: string; color: string; bg: string }> = {
    up: { label: '▲ Progressing', color: colors.success, bg: colors.successSoft },
    flat: { label: '● Plateau', color: colors.accent, bg: colors.accentSoft },
    down: { label: '▼ Dropping', color: colors.danger, bg: colors.raised },
    new: { label: 'Need 3 sessions', color: colors.muted, bg: colors.raised },
  };
  return (
    <Card style={{ gap: 4 }}>
      <Text style={ui.heading}>Exercise check-up</Text>
      <Text style={[ui.small, { fontSize: 13, marginBottom: 8 }]}>Is each lift moving forward? Based on your last 4 sessions of it.</Text>
      {view.checkup.map((c) => {
        const s = status[c.trend];
        return (
          <View key={c.id} style={[styles.listRow, { borderColor: colors.border }]} accessible
            accessibilityLabel={`${c.name}, ${s.label.replace(/[▲▼●] /, '')}, latest ${formatNumber(c.latest)} ${c.unit === 'kg' ? 'kilograms estimated one rep max' : 'reps'}`}>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={[ui.body, { fontWeight: '700' }]} numberOfLines={1}>{c.name}</Text>
              <Text style={ui.small}>{c.muscle ? `${c.muscle} · ` : ''}{c.unit === 'kg' ? `${formatNumber(Math.round(c.latest))} kg 1RM` : `${c.latest} reps`}</Text>
            </View>
            {c.series.length > 1 && <Sparkline values={c.series} color={c.trend === 'new' ? colors.muted : s.color} />}
            <View style={[styles.badge, { backgroundColor: s.bg, minWidth: 96, alignItems: 'center' }]}>
              <Text style={[styles.badgeText, { color: s.color }]}>{s.label}</Text>
            </View>
          </View>
        );
      })}
    </Card>
  );
}

function DetailCard({ view, days, onSelectExercise }: { view: AnalyzeView; days: Period; onSelectExercise: (id: string) => void }) {
  const { colors, ui } = useTheme();
  const [metric, setMetric] = useState<DetailMetric>('e1rm');
  const { options, selected } = view.stats;
  if (!selected) {
    return (
      <Card>
        <CardTitle title="Exercise detail" trailing={<Icon name="award" color={colors.accent} />} />
        <Text style={ui.muted}>Complete a weighted set to see an exercise’s trend. Bodyweight sets don’t have a recorded load.</Text>
      </Card>
    );
  }
  const detail = buildExerciseDetail(view.current, selected.id, metric);
  const label = metric === 'e1rm' ? 'kg est. 1-rep max' : metric === 'heaviest' ? 'kg heaviest' : 'kg total volume';
  const set = (s: { weight: number; reps: number | null } | null) => (s ? `${formatNumber(s.weight)}${s.reps ? ` × ${s.reps}` : ' kg'}` : '–');
  return (
    <Card>
      <CardTitle title="Exercise detail" trailing={<Icon name="award" color={colors.accent} />} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {options.map((e) => <Chip key={e.id} label={e.name} selected={selected.id === e.id} onPress={() => onSelectExercise(e.id)} />)}
      </ScrollView>
      <View accessibilityRole="tablist" style={[styles.metrics, { backgroundColor: colors.raised }]}>
        {METRICS.map((m) => (
          <Pressable key={m.id} accessibilityRole="tab" accessibilityState={{ selected: metric === m.id }} onPress={() => setMetric(m.id)}
            style={[styles.metric, metric === m.id && { backgroundColor: colors.surface }]}>
            <Text style={{ fontSize: 13, fontWeight: metric === m.id ? '700' : '600', color: metric === m.id ? colors.text : colors.muted }}>{m.label}</Text>
          </Pressable>
        ))}
      </View>
      {detail.points.length === 0 ? (
        <Text style={ui.muted}>{metric === 'e1rm' ? 'Log a weighted set with reps to estimate a 1-rep max.' : 'No data for this exercise in this period.'}</Text>
      ) : <>
        <View>
          <Text style={ui.title}>{formatNumber(detail.headline)} <Text style={ui.muted}>{label}</Text></Text>
          {metric !== 'volume' && detail.change !== null && (
            <Text style={[ui.small, { fontWeight: '700', color: detail.change > 0 ? colors.success : detail.change < 0 ? colors.danger : colors.muted }]}>
              {detail.change === 0 ? 'No change' : `${detail.change > 0 ? '▲' : '▼'} ${formatNumber(Math.abs(detail.change))} kg`} since {shortDate(detail.points[0].date)}
            </Text>
          )}
          {metric === 'volume' && <Text style={ui.small}>Across {detail.sessions} {detail.sessions === 1 ? 'session' : 'sessions'} in the last {days} days</Text>}
        </View>
        <TrendChart key={`detail-${metric}-${days}-${selected.id}`} points={detail.points} kind={metric === 'volume' ? 'bar' : 'line'} />
        {detail.points.length === 1 && <Text style={ui.small}>Log another day to see a trend.</Text>}
      </>}
      <View style={[ui.row, { gap: 8, alignItems: 'stretch' }]}>
        <StatTile value={set(detail.bestSet)} label="Best set" style={styles.smallTile} />
        <StatTile value={set(detail.lastSet)} label="Last time" style={styles.smallTile} />
        <StatTile value={detail.sessions} label="Sessions" style={styles.smallTile} />
      </View>
      {detail.target && (
        <View style={[styles.target, { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder }]}>
          <Icon name="target" color={colors.accent} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={[ui.body, { fontWeight: '700' }]}>Next target: {detail.target.text}</Text>
            <Text style={[ui.small, { fontSize: 13, lineHeight: 19 }]}>{detail.target.detail}</Text>
          </View>
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  hero: { fontSize: 40, lineHeight: 48, fontWeight: '900', letterSpacing: -1.5, fontVariant: ['tabular-nums'] },
  badge: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: 12 },
  badgeText: { fontSize: 12, fontWeight: '700' },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderTopWidth: 1 },
  rowIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  metrics: { flexDirection: 'row', gap: 4, padding: 3, borderRadius: 12 },
  metric: { flex: 1, minHeight: 40, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  smallTile: { padding: 10, gap: 2 },
  target: { flexDirection: 'row', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1, alignItems: 'flex-start' },
});
