import { StyleSheet, Text, View } from 'react-native';
import { Card } from '@/components/ui';
import { useTheme } from '@/constants/theme';
import { formatNumber } from './model';
import { describeRecency, WEEKLY_SET_TARGET, type BalanceStatus } from './muscles';
import { LegendItem } from './parts';
import type { AnalyzeView } from './view';

/** Bars run 0–25 sets a week; values beyond that are clamped. */
const SCALE_MAX = 25;
const SHARE_COLORS = {
  dark: ['#FF853F', '#32A9E0', '#83E6AD', '#C79BFF', '#F5C451', '#FF9A95', '#A6AAAE', '#6FD3C8'],
  light: ['#AD3B05', '#087BAE', '#226C42', '#7A4FC4', '#8A6500', '#B42318', '#64615D', '#0F766E'],
};

export function MusclesTab({ view }: { view: AnalyzeView }) {
  const { ui } = useTheme();
  return <>
    <BalanceCard view={view} />
    <SplitCard view={view} />
    <RecencyCard view={view} />
    {view.muscles.totalSets > 0 && <ShareCard view={view} />}
    <Text style={[ui.small, { textAlign: 'center' }]}>Muscle groups come from each exercise in your library. Every completed set counts.</Text>
  </>;
}

function BalanceCard({ view }: { view: AnalyzeView }) {
  const { colors, ui } = useTheme();
  const tone: Record<BalanceStatus, { label: string; color: string }> = {
    low: { label: 'Too little', color: colors.danger },
    ok: { label: 'On target', color: colors.success },
    high: { label: 'High', color: colors.chart },
  };
  const pct = (n: number) => `${Math.min(n, SCALE_MAX) / SCALE_MAX * 100}%` as const;
  return (
    <Card>
      <View style={{ gap: 4 }}>
        <Text style={ui.heading}>Muscle balance</Text>
        <Text style={[ui.small, { fontSize: 13, lineHeight: 19 }]}>
          Average sets per week. The shaded band ({WEEKLY_SET_TARGET.min}–{WEEKLY_SET_TARGET.max} sets) is a common range for steady growth.
        </Text>
      </View>
      <View style={{ gap: 12 }}>
        {view.muscles.balance.map((m) => {
          const t = tone[m.status];
          return (
            <View key={m.name} style={{ gap: 6 }} accessible
              accessibilityLabel={`${m.name}: ${formatNumber(m.perWeek)} sets per week, ${t.label}`}>
              <View style={[ui.between, { alignItems: 'baseline' }]}>
                <Text style={[ui.body, { fontWeight: '700' }]}>{m.name}</Text>
                <Text style={ui.small}>
                  <Text style={{ color: colors.text, fontWeight: '800', fontSize: 14 }}>{formatNumber(m.perWeek)}</Text> sets · <Text style={{ color: t.color, fontWeight: '700' }}>{t.label}</Text>
                </Text>
              </View>
              <View style={[styles.track, { backgroundColor: colors.raised }]}>
                <View style={[styles.band, { left: pct(WEEKLY_SET_TARGET.min), width: pct(WEEKLY_SET_TARGET.max - WEEKLY_SET_TARGET.min), backgroundColor: colors.border }]} />
                {m.perWeek > 0 && <View style={[styles.fill, { width: pct(m.perWeek), backgroundColor: t.color }]} />}
              </View>
            </View>
          );
        })}
      </View>
      <View style={[ui.row, { gap: 14, flexWrap: 'wrap' }]}>
        <LegendItem color={colors.danger} label="Too little" />
        <LegendItem color={colors.success} label="On target" />
        <LegendItem color={colors.chart} label="High" />
        <LegendItem color={colors.border} label={`Target ${WEEKLY_SET_TARGET.min}–${WEEKLY_SET_TARGET.max}`} />
      </View>
    </Card>
  );
}

function RatioBar({ leftLabel, rightLabel, left, right, note }: { leftLabel: string; rightLabel: string; left: number; right: number; note: string }) {
  const { colors, ui } = useTheme();
  const total = left + right;
  return (
    <View style={{ gap: 8 }} accessible accessibilityLabel={`${leftLabel} ${left} sets, ${rightLabel} ${right} sets. ${note}`}>
      <View style={ui.between}>
        <Text style={[ui.body, { fontWeight: '700' }]}>{leftLabel} <Text style={ui.small}>{left} sets</Text></Text>
        <Text style={[ui.body, { fontWeight: '700' }]}><Text style={ui.small}>{right} sets</Text> {rightLabel}</Text>
      </View>
      <View style={[styles.ratio, { backgroundColor: colors.raised }]}>
        {total > 0 && <>
          <View style={{ flex: left, backgroundColor: colors.accent }} />
          <View style={{ flex: right, backgroundColor: colors.chart }} />
        </>}
      </View>
      <Text style={ui.small}>{note}</Text>
    </View>
  );
}

function SplitCard({ view }: { view: AnalyzeView }) {
  const { ui } = useTheme();
  const { push, pull, upper, lower } = view.muscles;
  const ratio = (a: number, b: number) => (b === 0 ? null : a / b);
  const pp = ratio(push, pull);
  const pushNote = push + pull === 0 ? 'No push or pull work in this period.'
    : pp === null ? 'Only pushing so far. Add rows or pulldowns to balance your shoulders.'
    : pp > 1.4 ? `${formatNumber(pp)} : 1. Pushing a lot more than pulling can round your shoulders forward. Aim for close to 1 : 1.`
    : pp < 0.7 ? `1 : ${formatNumber(1 / pp)}. Pulling a lot more than pushing. Add some pressing work.`
    : `${formatNumber(pp)} : 1. Nicely balanced.`;
  const lowerShare = upper + lower === 0 ? null : lower / (upper + lower);
  const legNote = lowerShare === null ? 'No upper or lower body work in this period.'
    : lowerShare < 0.2 ? `${Math.round((1 - lowerShare) * 100)}% of your work is upper body. Legs are your biggest muscles and the easiest place to gain.`
    : lowerShare > 0.6 ? 'Mostly legs. Make sure your upper body gets enough work too.'
    : `${Math.round(lowerShare * 100)}% lower body. A solid split.`;
  return (
    <Card style={{ gap: 18 }}>
      <Text style={ui.heading}>Your split</Text>
      <RatioBar leftLabel="Push" rightLabel="Pull" left={push} right={pull} note={pushNote} />
      <View style={ui.rule} />
      <RatioBar leftLabel="Upper body" rightLabel="Lower" left={upper} right={lower} note={legNote} />
    </Card>
  );
}

function RecencyCard({ view }: { view: AnalyzeView }) {
  const { colors, ui } = useTheme();
  return (
    <Card style={{ gap: 4 }}>
      <Text style={ui.heading}>Last trained</Text>
      <Text style={[ui.small, { fontSize: 13, marginBottom: 8 }]}>Muscles you haven’t worked in a week are flagged.</Text>
      {view.muscles.recency.map((r) => {
        const stale = r.daysAgo === null || r.daysAgo >= 7;
        return (
          <View key={r.name} style={[styles.row, { borderColor: colors.border }]}>
            <View style={[styles.dot, { backgroundColor: stale ? colors.danger : colors.success }]} />
            <Text style={[ui.body, { flex: 1, fontWeight: '600' }]}>{r.name}</Text>
            <Text style={[ui.small, { fontSize: 13, fontWeight: stale ? '700' : '500', color: stale ? colors.danger : colors.muted }]}>{describeRecency(r.daysAgo)}</Text>
          </View>
        );
      })}
    </Card>
  );
}

function ShareCard({ view }: { view: AnalyzeView }) {
  const { colors, ui, mode } = useTheme();
  const palette = SHARE_COLORS[mode];
  const { share, totalSets } = view.muscles;
  return (
    <Card>
      <View style={{ gap: 4 }}>
        <Text style={ui.heading}>Where your sets go</Text>
        <Text style={ui.small}>{totalSets} completed sets this period</Text>
      </View>
      <View style={[styles.share, { backgroundColor: colors.raised }]} accessible
        accessibilityLabel={share.map((s) => `${s.name} ${s.pct}%`).join(', ')}>
        {share.map((s, i) => <View key={s.name} style={{ flex: s.sets, backgroundColor: palette[i % palette.length] }} />)}
      </View>
      <View style={styles.legend}>
        {share.map((s, i) => (
          <View key={s.name} style={styles.legendItem}>
            <View style={[styles.swatch, { backgroundColor: palette[i % palette.length] }]} />
            <Text style={[ui.small, { flex: 1, fontSize: 13, color: colors.text }]}>{s.name}</Text>
            <Text style={[ui.small, { fontSize: 13, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] }]}>{s.pct}%</Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  track: { height: 12, borderRadius: 6, overflow: 'hidden' },
  band: { position: 'absolute', top: 0, bottom: 0 },
  fill: { position: 'absolute', top: 2, bottom: 2, left: 0, borderRadius: 4 },
  ratio: { flexDirection: 'row', gap: 2, height: 14, borderRadius: 7, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, borderTopWidth: 1 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  share: { flexDirection: 'row', gap: 2, height: 18, borderRadius: 9, overflow: 'hidden' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8, columnGap: 16 },
  legendItem: { flexBasis: '44%', flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
});
