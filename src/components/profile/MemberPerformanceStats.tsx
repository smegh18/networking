import React, { useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, typography, spacing, borderRadius, shadows } from '../../theme';
import {
  TimePeriod,
  TIME_PERIODS,
  getTimePeriodCutoff,
  isDateInPeriod,
} from './MeetingSlipsModal';
import type { User, Event, Meeting, Referral, VisitorInvite, Business } from '../../types';

export interface MemberPerformanceStatsProps {
  user: User;
  events: Event[];
  meetings: Meeting[];
  referrals: Referral[];
  visitorInvites: VisitorInvite[];
  businessEntries: Business[];
  users?: User[];
  selectedPeriod: TimePeriod;
  onSelectPeriod: (period: TimePeriod) => void;
  onOpenSlips: () => void;
}

export const MemberPerformanceStats: React.FC<MemberPerformanceStatsProps> = ({
  user,
  events,
  meetings,
  referrals,
  visitorInvites,
  businessEntries,
  users = [],
  selectedPeriod,
  onSelectPeriod,
  onOpenSlips,
}) => {
  const cutoff = useMemo(() => getTimePeriodCutoff(selectedPeriod), [selectedPeriod]);

  // Calculations for current period
  const stats = useMemo(() => {
    // 1. One-to-One count
    const oneToOneCount = meetings.filter((m) => {
      if (m.type !== 'one_on_one' && m.type !== 'b2b') return false;
      if (m.status === 'rejected') return false;
      if (m.requesterId !== user.uid && m.requesteeId !== user.uid) return false;
      const date = m.scheduledDate || m.createdAt || (m as any).date;
      return isDateInPeriod(date, cutoff);
    }).length;

    // 2. Referrals Given count
    const referralsGivenCount = referrals.filter((r) => {
      if (r.giverId !== user.uid) return false;
      const date = r.createdAt || (r as any).date;
      return isDateInPeriod(date, cutoff);
    }).length;

    // 3. Referrals Received count
    const referralsReceivedCount = referrals.filter((r) => {
      if (r.receiverId !== user.uid) return false;
      const date = r.createdAt || (r as any).date;
      return isDateInPeriod(date, cutoff);
    }).length;

    // 4. TYFCB Given amount (Business Given)
    const tyfcbGivenAmount = businessEntries
      .filter((b) => {
        if (b.givenById !== user.uid) return false;
        if (b.status && b.status !== 'approved') return false;
        const date = b.date || b.createdAt;
        return isDateInPeriod(date, cutoff);
      })
      .reduce((sum, b) => sum + (Number(b.amount) || 0), 0);

    // 5. Revenue Received amount (Business Received)
    const revenueReceivedAmount = businessEntries
      .filter((b) => {
        if (b.givenToId !== user.uid) return false;
        if (b.status && b.status !== 'approved') return false;
        const date = b.date || b.createdAt;
        return isDateInPeriod(date, cutoff);
      })
      .reduce((sum, b) => sum + (Number(b.amount) || 0), 0);

    // 6. Visitors count
    const visitorsCount = visitorInvites.filter((v) => {
      if (v.inviterUid !== user.uid) return false;
      const date = v.createdAt;
      return isDateInPeriod(date, cutoff);
    }).length;

    // 7. Events Attended count (changed from CEU)
    const eventsAttendedCount = events.filter((e) => {
      const record = e.attendanceRecords?.[user.uid];
      const isAttended =
        record?.status === 'present' ||
        record?.status === 'late' ||
        (e.checkedInUsers && e.checkedInUsers.includes(user.uid));
      if (!isAttended) return false;
      const date = e.date || record?.recordedAt || e.createdAt;
      return isDateInPeriod(date, cutoff);
    }).length;

    // 8. Inductions (Members sponsored - Requirement 1)
    const inductionsCount = users.filter((u) => {
      if (u.uid === user.uid) return false;
      const isSponsor =
        u.sponsoredByUid === user.uid ||
        (u.sponsoredByName && user.name && u.sponsoredByName.toLowerCase() === user.name.toLowerCase()) ||
        (u.sponsoredBy && user.name && u.sponsoredBy.toLowerCase() === user.name.toLowerCase());
      if (!isSponsor) return false;
      const date = u.createdAt;
      return isDateInPeriod(date, cutoff);
    }).length;

    return {
      oneToOneCount,
      referralsGivenCount,
      referralsReceivedCount,
      tyfcbGivenAmount,
      revenueReceivedAmount,
      visitorsCount,
      eventsAttendedCount,
      inductionsCount,
    };
  }, [user.uid, user.name, meetings, referrals, businessEntries, visitorInvites, events, users, cutoff]);

  return (
    <View style={styles.container}>
      {/* Quick Counters Card (Events Attended & One-to-Ones) */}
      <View style={styles.quickCountersCard}>
        <TouchableOpacity
          style={styles.quickCounterRow}
          onPress={onOpenSlips}
          activeOpacity={0.7}
        >
          <View style={styles.quickCounterLeft}>
            <Ionicons name="book-outline" size={22} color="#222222" style={styles.quickCounterIcon} />
            <Text style={styles.quickCounterLabel}>Events Attended</Text>
          </View>
          <View style={styles.quickCounterRight}>
            <Text style={styles.quickCounterValue}>{stats.eventsAttendedCount}</Text>
            <Text style={styles.quickCounterPlus}>+</Text>
          </View>
        </TouchableOpacity>

        <View style={styles.quickCounterDivider} />

        <TouchableOpacity
          style={styles.quickCounterRow}
          onPress={onOpenSlips}
          activeOpacity={0.7}
        >
          <View style={styles.quickCounterLeft}>
            <Ionicons name="people-outline" size={22} color="#222222" style={styles.quickCounterIcon} />
            <Text style={styles.quickCounterLabel}>B-2-B</Text>
          </View>
          <View style={styles.quickCounterRight}>
            <Text style={styles.quickCounterValue}>{stats.oneToOneCount}</Text>
            <Text style={styles.quickCounterPlus}>+</Text>
          </View>
        </TouchableOpacity>
      </View>

      {/* Main Performance Stats Card */}
      <View style={styles.mainCard}>
        {/* Decorative Red Corner Ribbon Accent */}
        <View style={styles.redCornerAccent} />

        {/* Card Header with Eye Icon */}
        <View style={styles.cardHeader}>
          <TouchableOpacity
            style={styles.eyeButton}
            onPress={onOpenSlips}
            activeOpacity={0.7}
            accessibilityLabel="View meeting slips"
          >
            <Ionicons name="eye-outline" size={20} color="#C8102E" />
            <Text style={styles.eyeButtonText}>View Slips</Text>
          </TouchableOpacity>
        </View>

        {/* Time Period Filter Tabs */}
        <View style={styles.tabsContainer}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.tabsScrollContent}
          >
            {TIME_PERIODS.map((period) => {
              const isActive = selectedPeriod === period.key;
              return (
                <TouchableOpacity
                  key={period.key}
                  style={[styles.tabItem, isActive && styles.tabItemActive]}
                  onPress={() => onSelectPeriod(period.key)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.tabLabel, isActive && styles.tabLabelActive]}>
                    {period.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {/* Metrics Rows */}
        <View style={styles.rowsContainer}>
          <View style={styles.statRow}>
            <Text style={styles.statLabel}>B-2-B</Text>
            <Text style={styles.statValue}>{stats.oneToOneCount}</Text>
          </View>

          <View style={styles.statRow}>
            <Text style={styles.statLabel}>Referrals Given</Text>
            <Text style={styles.statValue}>{stats.referralsGivenCount}</Text>
          </View>

          <View style={styles.statRow}>
            <Text style={styles.statLabel}>Referrals Received</Text>
            <Text style={styles.statValue}>{stats.referralsReceivedCount}</Text>
          </View>

          <View style={styles.statRow}>
            <Text style={styles.statLabel}>Business Given</Text>
            <Text style={styles.statValue}>
              {stats.tyfcbGivenAmount > 0
                ? stats.tyfcbGivenAmount.toLocaleString('en-IN')
                : '0'}
            </Text>
          </View>

          <View style={styles.statRow}>
            <Text style={styles.statLabel}>Business Received</Text>
            <Text style={styles.statValue}>
              {stats.revenueReceivedAmount > 0
                ? stats.revenueReceivedAmount.toLocaleString('en-IN')
                : '0'}
            </Text>
          </View>

          <View style={styles.statRow}>
            <Text style={styles.statLabel}>Visitors</Text>
            <Text style={styles.statValue}>{stats.visitorsCount}</Text>
          </View>

          <View style={styles.statRow}>
            <Text style={styles.statLabel}>Inductions</Text>
            <Text style={[styles.statValue, { color: colors.primary, fontWeight: '700' }]}>
              {stats.inductionsCount}
            </Text>
          </View>

          <View style={[styles.statRow, styles.statRowLast]}>
            <Text style={styles.statLabel}>Events Attended</Text>
            <Text style={styles.statValue}>{stats.eventsAttendedCount}</Text>
          </View>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    marginBottom: spacing.xl,
  },
  quickCountersCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: borderRadius.lg,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: '#EEEEEE',
    ...shadows.sm,
  },
  quickCounterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  quickCounterLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  quickCounterIcon: {
    marginRight: 2,
  },
  quickCounterLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: '#333333',
  },
  quickCounterRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  quickCounterValue: {
    fontSize: 18,
    fontWeight: '800',
    color: '#C8102E',
  },
  quickCounterPlus: {
    fontSize: 16,
    fontWeight: '700',
    color: '#C8102E',
  },
  quickCounterDivider: {
    height: 1,
    backgroundColor: '#F0F0F0',
    marginVertical: 2,
  },
  mainCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E8E8E8',
    overflow: 'hidden',
    position: 'relative',
    ...shadows.md,
  },
  redCornerAccent: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 0,
    height: 0,
    borderStyle: 'solid',
    borderRightWidth: 32,
    borderTopWidth: 32,
    borderRightColor: 'transparent',
    borderTopColor: '#C8102E',
    borderTopLeftRadius: 16,
    zIndex: 2,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: 2,
  },
  eyeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#FFF0F2',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: '#FBD5DA',
  },
  eyeButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#C8102E',
  },
  tabsContainer: {
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
    paddingHorizontal: spacing.md,
    marginTop: 4,
  },
  tabsScrollContent: {
    gap: 16,
    paddingVertical: 10,
    alignItems: 'center',
  },
  tabItem: {
    paddingVertical: 4,
    paddingHorizontal: 2,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabItemActive: {
    borderBottomColor: '#C8102E',
  },
  tabLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#777777',
    letterSpacing: 0.4,
  },
  tabLabelActive: {
    color: '#C8102E',
    fontWeight: '800',
  },
  rowsContainer: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  statRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: '#F2F2F2',
  },
  statRowLast: {
    borderBottomWidth: 0,
  },
  statLabel: {
    fontSize: 15,
    fontWeight: '500',
    color: '#555555',
  },
  statValue: {
    fontSize: 16,
    fontWeight: '700',
    color: '#222222',
  },
});
