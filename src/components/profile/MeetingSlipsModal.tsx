import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
  Platform,
  Linking,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, typography, spacing, borderRadius, shadows } from '../../theme';
import { shareToWhatsApp, openWhatsAppShare } from '../../utils/helpers';
import type { User, Event, Meeting, Referral, VisitorInvite, Business } from '../../types';

export type TimePeriod =
  | '15_days'
  | '1_month'
  | '3_months'
  | '6_months'
  | '12_months'
  | 'lifetime';

export const TIME_PERIODS: Array<{ key: TimePeriod; label: string }> = [
  { key: '15_days', label: '15 DAYS' },
  { key: '1_month', label: '1 MONTH' },
  { key: '3_months', label: '3 MONTHS' },
  { key: '6_months', label: '6 MONTHS' },
  { key: '12_months', label: '12 MONTHS' },
  { key: 'lifetime', label: 'LIFETIME' },
];

export function getTimePeriodCutoff(period: TimePeriod): number {
  const now = Date.now();
  switch (period) {
    case '15_days':
      return now - 15 * 86400000;
    case '1_month':
      return now - 30 * 86400000;
    case '3_months':
      return now - 90 * 86400000;
    case '6_months':
      return now - 180 * 86400000;
    case '12_months':
      return now - 365 * 86400000;
    case 'lifetime':
    default:
      return 0;
  }
}

export function isDateInPeriod(dateStr: string | undefined | null, cutoff: number): boolean {
  if (cutoff === 0) return true;
  if (!dateStr) return false;
  const time = new Date(dateStr).getTime();
  return !isNaN(time) && time >= cutoff;
}

export function formatSlipDate(dateStr: string | undefined | null): string {
  if (!dateStr) return 'N/A';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  return `${monthNames[d.getMonth()]} ${d.getDate()} ${d.getFullYear()}`;
}

export interface SlipItem {
  id: string;
  category: 'REFERRAL' | 'B-2-B' | 'BUSINESS GIVEN' | 'VISITORS' | 'EVENTS ATTENDED';
  icon: keyof typeof Ionicons.glyphMap;
  dateStr: string;
  formattedDate: string;
  primaryText: string;
  secondaryText?: string;
  meta?: string;
  amount?: number;
  status?: string;
  shareText?: string;
}

export interface MeetingSlipsModalProps {
  visible: boolean;
  onClose: () => void;
  user: User;
  events: Event[];
  meetings: Meeting[];
  referrals: Referral[];
  visitorInvites: VisitorInvite[];
  businessEntries: Business[];
  initialPeriod?: TimePeriod;
}

export const MeetingSlipsModal: React.FC<MeetingSlipsModalProps> = ({
  visible,
  onClose,
  user,
  events,
  meetings,
  referrals,
  visitorInvites,
  businessEntries,
  initialPeriod = 'lifetime',
}) => {
  const [selectedPeriod, setSelectedPeriod] = useState<TimePeriod>(initialPeriod);
  const [activeSlip, setActiveSlip] = useState<SlipItem | null>(null);

  // Keep selectedPeriod synced if initialPeriod changes
  React.useEffect(() => {
    setSelectedPeriod(initialPeriod);
  }, [initialPeriod, visible]);

  const cutoff = useMemo(() => getTimePeriodCutoff(selectedPeriod), [selectedPeriod]);

  // 1. Referrals (Given & Received)
  const referralSlips = useMemo<SlipItem[]>(() => {
    return referrals
      .filter((r) => {
        if (r.giverId !== user.uid && r.receiverId !== user.uid) return false;
        const date = r.createdAt || (r as any).date;
        return isDateInPeriod(date, cutoff);
      })
      .map((r) => {
        const isGiven = r.giverId === user.uid;
        const otherPerson = isGiven
          ? r.receiverName || r.contactName || 'Member'
          : r.giverName || 'Member';
        const rawDate = r.createdAt || (r as any).date || '';
        const amt = r.amount ? ` • ₹${r.amount.toLocaleString('en-IN')}` : '';
        return {
          id: `ref_${r.id}`,
          category: 'REFERRAL' as const,
          icon: 'document-text-outline' as const,
          dateStr: rawDate,
          formattedDate: formatSlipDate(rawDate),
          primaryText: otherPerson,
          secondaryText: `${isGiven ? 'Referral Given' : 'Referral Received'}${amt}${r.contactName ? ` (${r.contactName})` : ''}`,
          meta: `Status: ${r.status || 'pending'}`,
          amount: r.amount,
          status: r.status,
          shareText: `Referral Slip: ${isGiven ? 'Given to' : 'Received from'} ${otherPerson}${r.amount ? ` worth ₹${r.amount.toLocaleString('en-IN')}` : ''} on ${formatSlipDate(rawDate)} via NetConnect.`,
        };
      })
      .sort((a, b) => new Date(b.dateStr).getTime() - new Date(a.dateStr).getTime());
  }, [referrals, user.uid, cutoff]);

  // 2. One to One Meetings
  const oneToOneSlips = useMemo<SlipItem[]>(() => {
    return meetings
      .filter((m) => {
        if (m.type !== 'one_on_one' && m.type !== 'b2b') return false;
        if (m.status === 'rejected') return false;
        if (m.requesterId !== user.uid && m.requesteeId !== user.uid) return false;
        const date = m.scheduledDate || m.createdAt || (m as any).date;
        return isDateInPeriod(date, cutoff);
      })
      .map((m) => {
        const otherPerson = m.requesterId === user.uid ? m.requesteeName : m.requesterName;
        const rawDate = m.scheduledDate || m.createdAt || (m as any).date || '';
        const formattedDate = formatSlipDate(rawDate);
        const loc = (m as any).location;
        return {
          id: `m_${m.id}`,
          category: 'B-2-B' as const,
          icon: 'people-outline' as const,
          dateStr: rawDate,
          formattedDate,
          primaryText: `${otherPerson || 'Member'} - ${formattedDate}`,
          secondaryText: `B-2-B Meeting${loc ? ` at ${loc}` : ''}`,
          meta: `Status: ${m.status || 'scheduled'}`,
          status: m.status,
          shareText: `B-2-B Meeting Slip with ${otherPerson} on ${formattedDate} via NetConnect.`,
        };
      })
      .sort((a, b) => new Date(b.dateStr).getTime() - new Date(a.dateStr).getTime());
  }, [meetings, user.uid, cutoff]);

  // 3. TYFCB / Business Entries
  const businessSlips = useMemo<SlipItem[]>(() => {
    return businessEntries
      .filter((b) => {
        if (b.givenById !== user.uid && b.givenToId !== user.uid) return false;
        if (b.status && b.status !== 'approved') return false;
        const date = b.date || b.createdAt;
        return isDateInPeriod(date, cutoff);
      })
      .map((b) => {
        const isGiven = b.givenById === user.uid;
        const otherPerson = isGiven ? b.givenToName || 'Member' : b.givenByName || 'Member';
        const rawDate = b.date || b.createdAt || '';
        const amt = (b.amount || 0).toLocaleString('en-IN');
        return {
          id: `bus_${b.id || rawDate}`,
          category: 'BUSINESS GIVEN' as const,
          icon: 'cash-outline' as const,
          dateStr: rawDate,
          formattedDate: formatSlipDate(rawDate),
          primaryText: otherPerson,
          secondaryText: `${isGiven ? 'Business Given' : 'Business Received'} • ₹${amt}${b.name ? ` (${b.name})` : ''}`,
          meta: `Chapter: ${b.chapterName || 'General'}`,
          amount: b.amount,
          status: b.status || 'approved',
          shareText: `Business Given Slip: ${isGiven ? 'Business given to' : 'Business received from'} ${otherPerson} worth ₹${amt} on ${formatSlipDate(rawDate)} via NetConnect.`,
        };
      })
      .sort((a, b) => new Date(b.dateStr).getTime() - new Date(a.dateStr).getTime());
  }, [businessEntries, user.uid, cutoff]);

  // 4. Visitors
  const visitorSlips = useMemo<SlipItem[]>(() => {
    return visitorInvites
      .filter((v) => {
        if (v.inviterUid !== user.uid) return false;
        const date = v.createdAt;
        return isDateInPeriod(date, cutoff);
      })
      .map((v) => {
        const rawDate = v.createdAt || '';
        return {
          id: `vis_${v.id}`,
          category: 'VISITORS' as const,
          icon: 'person-add-outline' as const,
          dateStr: rawDate,
          formattedDate: formatSlipDate(rawDate),
          primaryText: v.name,
          secondaryText: `${v.businessName || 'Visitor'}${v.eventTitle ? ` • ${v.eventTitle}` : ''}`,
          meta: `Status: ${v.status || 'invited'}`,
          status: v.status,
          shareText: `Visitor Slip: Invited ${v.name} (${v.businessName || 'Visitor'}) on ${formatSlipDate(rawDate)} via NetConnect.`,
        };
      })
      .sort((a, b) => new Date(b.dateStr).getTime() - new Date(a.dateStr).getTime());
  }, [visitorInvites, user.uid, cutoff]);

  // 5. Events Attended
  const eventSlips = useMemo<SlipItem[]>(() => {
    return events
      .filter((e) => {
        const record = e.attendanceRecords?.[user.uid];
        const isAttended =
          record?.status === 'present' ||
          record?.status === 'late' ||
          (e.checkedInUsers && e.checkedInUsers.includes(user.uid));
        if (!isAttended) return false;
        const date = e.date || record?.recordedAt || e.createdAt;
        return isDateInPeriod(date, cutoff);
      })
      .map((e) => {
        const record = e.attendanceRecords?.[user.uid];
        const rawDate = e.date || record?.recordedAt || e.createdAt || '';
        const isLate = record?.status === 'late';
        return {
          id: `evt_${e.id}`,
          category: 'EVENTS ATTENDED' as const,
          icon: 'calendar-outline' as const,
          dateStr: rawDate,
          formattedDate: formatSlipDate(rawDate),
          primaryText: e.title,
          secondaryText: `${isLate ? 'Late Attendance' : 'Present'}${e.location ? ` • ${e.location}` : ''}`,
          meta: e.type ? `Type: ${e.type}` : undefined,
          status: isLate ? 'late' : 'present',
          shareText: `Event Attendance: Attended ${e.title} on ${formatSlipDate(rawDate)} via NetConnect.`,
        };
      })
      .sort((a, b) => new Date(b.dateStr).getTime() - new Date(a.dateStr).getTime());
  }, [events, user.uid, cutoff]);

  const sections = useMemo(() => {
    return [
      { key: 'REFERRAL', label: 'REFERRAL', items: referralSlips },
      { key: 'B-2-B', label: 'B-2-B', items: oneToOneSlips },
      { key: 'BUSINESS GIVEN', label: 'BUSINESS GIVEN', items: businessSlips },
      { key: 'VISITORS', label: 'VISITORS', items: visitorSlips },
      { key: 'EVENTS ATTENDED', label: 'EVENTS ATTENDED', items: eventSlips },
    ];
  }, [referralSlips, oneToOneSlips, businessSlips, visitorSlips, eventSlips]);

  const totalSlipsCount =
    referralSlips.length +
    oneToOneSlips.length +
    businessSlips.length +
    visitorSlips.length +
    eventSlips.length;

  const handleShare = async (text?: string) => {
    if (!text) return;
    await openWhatsAppShare(text);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.modalCard}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerTitleWrap}>
              <Text style={styles.headerTitle}>MEETING SLIPS</Text>
              <Text style={styles.headerSubtitle}>
                {totalSlipsCount} {totalSlipsCount === 1 ? 'slip' : 'slips'} found
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={styles.closeBtn}
              activeOpacity={0.7}
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Ionicons name="close" size={26} color="#C8102E" />
            </TouchableOpacity>
          </View>

          {/* Time Period Filter Tabs */}
          <View style={styles.periodTabsWrap}>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.periodTabsContent}
            >
              {TIME_PERIODS.map((period) => {
                const isActive = selectedPeriod === period.key;
                return (
                  <TouchableOpacity
                    key={period.key}
                    style={[styles.periodTab, isActive && styles.periodTabActive]}
                    onPress={() => setSelectedPeriod(period.key)}
                    activeOpacity={0.8}
                  >
                    <Text style={[styles.periodTabText, isActive && styles.periodTabTextActive]}>
                      {period.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          {/* Slips List */}
          <ScrollView
            style={styles.slipsList}
            contentContainerStyle={styles.slipsListContent}
            showsVerticalScrollIndicator={true}
          >
            {totalSlipsCount === 0 ? (
              <View style={styles.emptyWrap}>
                <Ionicons name="documents-outline" size={48} color={colors.textTertiary} />
                <Text style={styles.emptyTitle}>No slips found</Text>
                <Text style={styles.emptySubtitle}>
                  No member activity slips recorded for the selected time period.
                </Text>
              </View>
            ) : (
              sections.map((section) => {
                if (section.items.length === 0) return null;
                return (
                  <View key={section.key} style={styles.sectionWrap}>
                    {/* Red Section Banner Header */}
                    <View style={styles.sectionBanner}>
                      <Text style={styles.sectionBannerText}>
                        {section.label} ({section.items.length})
                      </Text>
                    </View>

                    {/* Section Items */}
                    {section.items.map((slip, idx) => {
                      const isLast = idx === section.items.length - 1;
                      return (
                        <TouchableOpacity
                          key={slip.id}
                          style={[styles.slipItem, isLast && styles.slipItemLast]}
                          onPress={() => setActiveSlip(slip)}
                          activeOpacity={0.7}
                        >
                          <View style={styles.slipIconWrap}>
                            <Ionicons name={slip.icon} size={22} color="#555555" />
                          </View>
                          <View style={styles.slipContent}>
                            <Text style={styles.slipDate}>{slip.formattedDate}</Text>
                            <Text style={styles.slipPrimaryName}>{slip.primaryText}</Text>
                            {slip.secondaryText ? (
                              <Text style={styles.slipSecondaryText} numberOfLines={1}>
                                {slip.secondaryText}
                              </Text>
                            ) : null}
                          </View>
                          <Ionicons name="chevron-forward" size={20} color="#C8102E" />
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                );
              })
            )}
          </ScrollView>

          {/* Slip Detail Sub-Modal */}
          {activeSlip && (
            <View style={styles.detailCardOverlay}>
              <View style={styles.detailCard}>
                <View style={styles.detailHeader}>
                  <View style={styles.detailCategoryBadge}>
                    <Text style={styles.detailCategoryText}>{activeSlip.category}</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setActiveSlip(null)}
                    style={styles.detailCloseBtn}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  >
                    <Ionicons name="close" size={22} color="#C8102E" />
                  </TouchableOpacity>
                </View>

                <Text style={styles.detailDate}>{activeSlip.formattedDate}</Text>
                <Text style={styles.detailPrimary}>{activeSlip.primaryText}</Text>
                {activeSlip.secondaryText ? (
                  <Text style={styles.detailSecondary}>{activeSlip.secondaryText}</Text>
                ) : null}
                {activeSlip.meta ? (
                  <Text style={styles.detailMeta}>{activeSlip.meta}</Text>
                ) : null}

                <View style={styles.detailActions}>
                  <TouchableOpacity
                    style={styles.detailShareBtn}
                    onPress={() => handleShare(activeSlip.shareText)}
                    activeOpacity={0.8}
                  >
                    <Ionicons name="logo-whatsapp" size={18} color="#FFFFFF" />
                    <Text style={styles.detailShareText}>Share on WhatsApp</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.detailDismissBtn}
                    onPress={() => setActiveSlip(null)}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.detailDismissText}>Close</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  modalCard: {
    width: '100%',
    maxWidth: 540,
    maxHeight: '90%',
    backgroundColor: '#FFFFFF',
    borderRadius: borderRadius.xl,
    overflow: 'hidden',
    display: 'flex',
    flexDirection: 'column',
    ...shadows.lg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  headerTitleWrap: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: '#222222',
    letterSpacing: 0.8,
  },
  headerSubtitle: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  closeBtn: {
    padding: spacing.xs,
  },
  periodTabsWrap: {
    backgroundColor: '#FAFBFD',
    borderBottomWidth: 1,
    borderBottomColor: '#EBEBEB',
  },
  periodTabsContent: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.xs,
    alignItems: 'center',
  },
  periodTab: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: borderRadius.full,
    backgroundColor: 'transparent',
  },
  periodTabActive: {
    backgroundColor: '#C8102E',
  },
  periodTabText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#666666',
    letterSpacing: 0.3,
  },
  periodTabTextActive: {
    color: '#FFFFFF',
  },
  slipsList: {
    flex: 1,
  },
  slipsListContent: {
    padding: spacing.md,
    paddingBottom: spacing['2xl'],
  },
  sectionWrap: {
    marginBottom: spacing.lg,
  },
  sectionBanner: {
    backgroundColor: '#C8102E',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 4,
    marginBottom: 6,
  },
  sectionBannerText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  slipItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 10,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F0F0F0',
  },
  slipItemLast: {
    borderBottomWidth: 0,
  },
  slipIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 8,
    backgroundColor: '#F8F9FA',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  slipContent: {
    flex: 1,
    justifyContent: 'center',
  },
  slipDate: {
    fontSize: 13,
    color: '#555555',
    fontWeight: '500',
    marginBottom: 2,
  },
  slipPrimaryName: {
    fontSize: 14,
    color: '#C8102E',
    fontWeight: '700',
  },
  slipSecondaryText: {
    fontSize: 12,
    color: '#777777',
    marginTop: 2,
  },
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing['3xl'],
    paddingHorizontal: spacing.xl,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
    marginTop: spacing.md,
  },
  emptySubtitle: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.xs,
    lineHeight: 18,
  },
  detailCardOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  detailCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: '#FFFFFF',
    borderRadius: borderRadius.lg,
    padding: spacing.xl,
    ...shadows.lg,
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  detailCategoryBadge: {
    backgroundColor: '#FDE8E8',
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: borderRadius.sm,
  },
  detailCategoryText: {
    color: '#C8102E',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  detailCloseBtn: {
    padding: 4,
  },
  detailDate: {
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: 4,
  },
  detailPrimary: {
    fontSize: 16,
    fontWeight: '700',
    color: '#222222',
    marginBottom: 4,
  },
  detailSecondary: {
    fontSize: 14,
    color: '#444444',
    marginBottom: 6,
  },
  detailMeta: {
    fontSize: 12,
    color: colors.textTertiary,
    marginBottom: spacing.lg,
  },
  detailActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  detailShareBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#25D366',
    paddingVertical: 10,
    borderRadius: borderRadius.md,
  },
  detailShareText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  detailDismissBtn: {
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailDismissText: {
    color: colors.textSecondary,
    fontWeight: '600',
    fontSize: 13,
  },
});
