import React, { useState } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { borderRadius, colors, spacing } from '../../../theme';
import { formatLocalDate, parseLocalDate } from '../../utils/timeFilter';

interface Props {
  /** YYYY-MM-DD, or '' when empty */
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  accessibilityLabel?: string;
}

/** Date field: native date input on web, the platform date picker on Android/iOS. Value is a local YYYY-MM-DD. */
export function AdminDatePickerField({ value, onChange, placeholder = 'YYYY-MM-DD', accessibilityLabel }: Props) {
  const [show, setShow] = useState(false);

  if (Platform.OS === 'web') {
    return (
      <View style={styles.container}>
        <Ionicons name="calendar-outline" size={18} color={value ? colors.primary : colors.textTertiary} style={styles.icon} />
        <input
          type="date"
          value={value}
          aria-label={accessibilityLabel}
          onChange={(e) => onChange(e.target.value)}
          style={{
            flex: 1,
            border: 'none',
            outline: 'none',
            backgroundColor: 'transparent',
            fontSize: 16,
            color: value ? '#0F172A' : '#9CA3AF',
            fontFamily: 'inherit',
            padding: '12px 16px 12px 0',
            cursor: 'pointer',
          }}
        />
      </View>
    );
  }

  const handleChange = (event: DateTimePickerEvent, date?: Date) => {
    setShow(Platform.OS === 'ios' && event.type !== 'dismissed');
    if (event.type === 'dismissed' || !date) return;
    onChange(formatLocalDate(date)); // local date: toISOString() would shift to the previous day in IST
  };

  return (
    <View>
      <TouchableOpacity
        onPress={() => setShow(true)}
        activeOpacity={0.8}
        style={styles.container}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
      >
        <Ionicons name="calendar-outline" size={18} color={value ? colors.primary : colors.textTertiary} style={styles.icon} />
        <Text style={{ flex: 1, color: value ? colors.text : colors.textTertiary }}>{value || placeholder}</Text>
      </TouchableOpacity>
      {show ? (
        <DateTimePicker
          value={parseLocalDate(value) ?? new Date()}
          mode="date"
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          onChange={handleChange}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceVariant,
    borderRadius: borderRadius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    minHeight: 52,
    marginBottom: spacing.sm,
  },
  icon: {
    marginLeft: spacing.lg,
    marginRight: spacing.sm,
  },
});
