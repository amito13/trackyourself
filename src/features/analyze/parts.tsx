import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon, type IconName } from '@/components/ui';
import { useTheme } from '@/constants/theme';

export type AnalyzeTab = 'overview' | 'strength' | 'muscles';
const TABS: { id: AnalyzeTab; label: string }[] = [
  { id: 'overview', label: 'Overview' }, { id: 'strength', label: 'Strength' }, { id: 'muscles', label: 'Muscles' },
];

export function SegmentedTabs({ value, onChange }: { value: AnalyzeTab; onChange: (tab: AnalyzeTab) => void }) {
  const { colors } = useTheme();
  return (
    <View accessibilityRole="tablist" style={[styles.segmented, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      {TABS.map((tab) => {
        const selected = tab.id === value;
        return (
          <Pressable key={tab.id} accessibilityRole="tab" accessibilityState={{ selected }} onPress={() => onChange(tab.id)}
            style={[styles.segment, selected && { backgroundColor: colors.accent }]}>
            <Text style={{ color: selected ? colors.onAccent : colors.muted, fontWeight: selected ? '700' : '600', fontSize: 14 }}>{tab.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** A small value tile on a raised background. */
export function StatTile({ icon, iconColor, value, unit, label, style }: {
  icon?: IconName; iconColor?: string; value: string | number; unit?: string; label: string; style?: object;
}) {
  const { colors, ui } = useTheme();
  return (
    <View style={[styles.tile, { backgroundColor: colors.raised }, style]}>
      {icon && <Icon name={icon} size={18} color={iconColor ?? colors.chart} />}
      <Text style={[styles.tileValue, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}{unit ? <Text style={[ui.small, { fontWeight: '600' }]}> {unit}</Text> : null}
      </Text>
      <Text style={ui.small}>{label}</Text>
    </View>
  );
}

export function LegendItem({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  const { ui } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      <View style={[styles.swatch, dashed ? { borderWidth: 1.5, borderStyle: 'dashed', borderColor: color } : { backgroundColor: color }]} />
      <Text style={[ui.small, { fontSize: 11 }]}>{label}</Text>
    </View>
  );
}

export function CardTitle({ title, trailing }: { title: string; trailing?: ReactNode }) {
  const { ui } = useTheme();
  return (
    <View style={ui.between}>
      <Text style={[ui.heading, { flexShrink: 1 }]}>{title}</Text>
      {trailing}
    </View>
  );
}

/** A compact line drawn with rotated Views (no SVG dependency), like TrendChart. */
export function Sparkline({ values, color, width = 64, height = 28 }: { values: number[]; color: string; width?: number; height?: number }) {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = 3;
  const x = (i: number) => (values.length === 1 ? width / 2 : pad + (width - pad * 2) * i / (values.length - 1));
  const y = (v: number) => (max === min ? height / 2 : pad + (height - pad * 2) * (1 - (v - min) / (max - min)));
  return (
    <View style={{ width, height }} accessible={false} importantForAccessibility="no-hide-descendants">
      {values.slice(1).map((v, i) => {
        const dx = x(i + 1) - x(i);
        const dy = y(v) - y(values[i]);
        const length = Math.hypot(dx, dy);
        return <View key={i} style={{
          position: 'absolute', height: 2, width: length, borderRadius: 1, backgroundColor: color,
          left: (x(i) + x(i + 1) - length) / 2, top: (y(values[i]) + y(v)) / 2 - 1,
          transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }],
        }} />;
      })}
      <View style={{ position: 'absolute', width: 6, height: 6, borderRadius: 3, backgroundColor: color,
        left: x(values.length - 1) - 3, top: y(values[values.length - 1]) - 3 }} />
    </View>
  );
}

const styles = StyleSheet.create({
  segmented: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 16, borderWidth: 1 },
  segment: { flex: 1, minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  tile: { flex: 1, borderRadius: 16, padding: 12, gap: 6 },
  tileValue: { fontSize: 22, fontWeight: '800', fontVariant: ['tabular-nums'] },
  swatch: { width: 10, height: 10, borderRadius: 3 },
});
