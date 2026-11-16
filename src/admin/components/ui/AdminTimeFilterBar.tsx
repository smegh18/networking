import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { borderRadius, colors, spacing, typography } from '../../../theme';
import { TIME_FILTER_LABELS, TIME_FILTER_OPTIONS, type TimeFilterOption } from '../../utils/timeFilter';
import { AdminDatePickerField } from './AdminDatePickerField';

interface Props {
  value: TimeFilterOption;
  onChange: (value: TimeFilterOption) => void;
  customStart: string;
  customEnd: string;
  onCustomStartChange: (value: string) => void;
  onCustomEndChange: (value: string) => void;
}

/** Time filter pills (All Time, Last 15 Days, months, quarter, year) plus a custom From/To date range. */
export function AdminTimeFilterBar({ value, onChange, customStart, customEnd, onCustomStartChange, onCustomEndChange }: Props) {
  const rangeInverted = !!customStart && !!customEnd && customStart > customEnd;
  return (
    <View style={styles.bar}>
      <View style={styles.group}>
        <Ionicons name="time-outline" size={16} color={colors.textSecondary} />
        <Text style={styles.label}>Time Filter:</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pills}>
          {TIME_FILTER_OPTIONS.map((key) => (
            <TouchableOpacity
              key={key}
              style={[styles.pill, value === key && styles.pillActive]}
              onPress={() => onChange(key)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ selected: value === key }}
            >
              <Text style={[styles.pillText, value === key && styles.pillTextActive]}>{TIME_FILTER_LABELS[key]}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      {value === 'custom' && (
        <>
          <View style={styles.customRow}>
            <View style={styles.customItem}>
              <Text style={styles.dateLabel}>From Date</Text>
              <AdminDatePickerField value={customStart} onChange={onCustomStartChange} accessibilityLabel="From date" />
            </View>
            <View style={styles.customItem}>
              <Text style={styles.dateLabel}>To Date</Text>
              <AdminDatePickerField value={customEnd} onChange={onCustomEndChange} accessibilityLabel="To date" />
            </View>
          </View>
          {rangeInverted && <Text style={styles.warning}>From Date is after To Date, so nothing matches.</Text>}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  group: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  label: { ...typography.bodySmall, fontWeight: '600', color: colors.text },
  pills: { flexDirection: 'row', gap: spacing.xs },
  pill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: borderRadius.full,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pillActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  pillText: { ...typography.caption, color: colors.textSecondary },
  pillTextActive: { color: colors.textInverse, fontWeight: '700' },
  customRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
  },
  customItem: { flex: 1, minWidth: 160 },
  dateLabel: { ...typography.caption, color: colors.textSecondary, marginBottom: 4 },
  warning: { ...typography.caption, color: colors.error, marginTop: spacing.xs },
});
