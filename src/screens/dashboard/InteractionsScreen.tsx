import React, { useMemo, useState, useEffect } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, Platform, useWindowDimensions, ActivityIndicator, Alert, Linking, Modal, ScrollView } from 'react-native';
import { useTranslation } from 'react-i18next';
import { StackScreenProps } from '@react-navigation/stack';
import { Ionicons } from '@expo/vector-icons';
import { ScreenWrapper } from '../../components/layout/ScreenWrapper';
import { Header } from '../../components/layout/Header';
import { Card } from '../../components/ui/Card';
import { Avatar } from '../../components/ui/Avatar';
import { EmptyState } from '../../components/ui/EmptyState';
import { useAuthStore } from '../../stores/authStore';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import { useMyRecords } from '../../hooks/useMemberData';
import { colors, typography, spacing, borderRadius, layout, breakpoints, shadows } from '../../theme';
import type { DashboardStackParamList, Meeting, Chapter } from '../../types';
import { updateRecord, fetchCollection } from '../../services/firebase/realtimeDb';
import { getChapterName } from '../../utils/chapter';
import { openWhatsAppWithMessage, shareToWhatsApp, openWhatsAppShare } from '../../utils/helpers';

type Props = StackScreenProps<DashboardStackParamList, 'Interactions'>;

const STATUS_CONFIG: Record<string, { label: string; color: string; icon: keyof typeof Ionicons.glyphMap }> = {
  pending: { label: 'Pending', color: '#F59E0B', icon: 'hourglass-outline' },
  accepted: { label: 'Accepted', color: '#3B82F6', icon: 'checkmark-outline' },
  rejected: { label: 'Rejected', color: '#EF4444', icon: 'close-outline' },
  completed: { label: 'Completed', color: '#10B981', icon: 'checkmark-done-outline' },
};

interface B2BTemplate {
  id: string;
  title: string;
  description: string;
  icon: keyof typeof Ionicons.glyphMap;
  getMessage: (item: Meeting, currentUser: any, chapterName: string) => string;
}

const B2B_TEMPLATES: B2BTemplate[] = [
  {
    id: 'b2b_invitation',
    title: 'B2B Meeting Invitation',
    description: 'Formal 1-on-1 meeting invite with agenda and details',
    icon: 'calendar-outline',
    getMessage: (item, currentUser, chapterName) => {
      const otherPerson = item.requesterId === currentUser?.uid ? item.requesteeName : item.requesterName;
      return (
        `*Brahmin Business Connect - 1-to-1 B2B Interaction*\n\n` +
        `Dear *${otherPerson}*,\n\n` +
        `I would like to connect for a 1-to-1 B2B meeting to learn more about your business and explore potential synergies.\n\n` +
        `📅 *Date:* ${item.scheduledDate || 'Mutually agreed date'}\n` +
        `⏰ *Time:* ${item.scheduledTime || 'TBD'}\n` +
        (item.notes ? `📝 *Topic / Notes:* ${item.notes}\n` : '') +
        `🏢 *Chapter:* ${chapterName || 'BBCN'}\n\n` +
        `Looking forward to meeting with you!\n\n` +
        `Warm regards,\n*${currentUser?.name || 'BBCN Member'}*\n${currentUser?.businessName || ''}`
      );
    },
  },
  {
    id: 'b2b_reminder',
    title: 'Meeting Reminder',
    description: 'Friendly reminder ahead of scheduled interaction',
    icon: 'alarm-outline',
    getMessage: (item, currentUser, chapterName) => {
      const otherPerson = item.requesterId === currentUser?.uid ? item.requesteeName : item.requesterName;
      return (
        `*Brahmin Business Connect - B2B Meeting Reminder*\n\n` +
        `Dear *${otherPerson}*,\n\n` +
        `A friendly reminder about our upcoming 1-to-1 B2B meeting:\n` +
        `📅 *Date:* ${item.scheduledDate || 'Today'}\n` +
        `⏰ *Time:* ${item.scheduledTime || 'Scheduled Time'}\n` +
        (item.notes ? `📝 *Notes:* ${item.notes}\n` : '') +
        `\nLooking forward to a fruitful discussion! 🙏\n\n` +
        `Best regards,\n*${currentUser?.name || 'BBCN Member'}*`
      );
    },
  },
  {
    id: 'b2b_followup',
    title: 'Post-Meeting Follow Up',
    description: 'Thank you message and referral exchange follow-up',
    icon: 'checkmark-circle-outline',
    getMessage: (item, currentUser, chapterName) => {
      const otherPerson = item.requesterId === currentUser?.uid ? item.requesteeName : item.requesterName;
      return (
        `*Brahmin Business Connect - B2B Meeting Follow-Up*\n\n` +
        `Dear *${otherPerson}*,\n\n` +
        `It was wonderful meeting you for our 1-to-1 B2B discussion!\n\n` +
        `I have a much clearer understanding of your business, and will actively look for quality referrals for you in my network.\n\n` +
        `Let's stay connected and grow together through BBCN.\n\n` +
        `Warm regards,\n*${currentUser?.name || 'BBCN Member'}*\n${currentUser?.businessName || ''}`
      );
    },
  },
];

type TabFilter = 'sent' | 'received' | 'completed';

// ── Helpers ────────────────────────────────────────────────────────────────────
const isMeetingInPast = (m: Meeting) => {
  if (!m.scheduledDate) return false;
  const now = new Date();
  
  const dateStr = m.scheduledDate.includes('T') ? m.scheduledDate.split('T')[0] : m.scheduledDate;
  const parts = dateStr.split('-');
  if (parts.length !== 3) return false;
  
  const [y, month, d] = parts.map(Number);
  const dateObj = new Date(y, month - 1, d);
  
  if (m.scheduledTime) {
    const match = m.scheduledTime.match(/(\d+):(\d+)\s*(AM|PM)?/i);
    if (match) {
      let hours = parseInt(match[1], 10);
      const mins = parseInt(match[2], 10);
      const ampm = match[3] ? match[3].toUpperCase() : null;
      if (ampm === 'PM' && hours < 12) hours += 12;
      if (ampm === 'AM' && hours === 12) hours = 0;
      dateObj.setHours(hours, mins, 0, 0);
    }
  } else {
    dateObj.setHours(23, 59, 59, 999);
  }
  
  return dateObj.getTime() < now.getTime();
};

const getMeetingCategory = (m: Meeting, currentUserId: string): TabFilter | null => {
  if (m.status === 'completed' || m.status === 'rejected') return 'completed';
  if (m.status === 'accepted' && isMeetingInPast(m)) return 'completed';

  if (m.requesterId === currentUserId) return 'sent';
  if (m.requesteeId === currentUserId) return 'received';
  
  return null;
};

// ── Screen ─────────────────────────────────────────────────────────────────────

const InteractionsScreen: React.FC<Props> = ({ navigation, route }) => {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const isWideWeb = Platform.OS === 'web' && width > breakpoints.lg;
  const [activeTab, setActiveTab] = useState<TabFilter>(route.params?.tab ?? 'sent');
  const currentUser = useAuthStore((s) => s.user);
  const { items: allMeetings, loading } = useMyRecords<Meeting>('meetings');

  // Chapter data for WhatsApp message in sent cards
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [chaptersLoading, setChaptersLoading] = useState(true);
  const [localStatuses, setLocalStatuses] = useState<Record<string, Meeting['status']>>({});
  const [selectedMeetingForShare, setSelectedMeetingForShare] = useState<Meeting | null>(null);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('b2b_invitation');

  // Compute user's meetings first so subsequent effects can reference them
  const meetings = useMemo(
    () =>
      allMeetings
        .filter((m) => m.requesterId === currentUser?.uid || m.requesteeId === currentUser?.uid)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [allMeetings, currentUser?.uid],
  );

  const filteredMeetings = meetings.filter((m) => {
    const cat = getMeetingCategory(m, currentUser?.uid || '');
    return activeTab === cat;
  });

  // Mark all user meetings as viewed when they visit the screen
  useEffect(() => {
    if (!currentUser?.uid || meetings.length === 0) return;
    const unviewed = meetings.filter((meeting) => !meeting.viewedBy?.includes(currentUser.uid));
    if (unviewed.length === 0) return;

    const updates = unviewed.map((meeting) => {
      const newViewedBy = [...(meeting.viewedBy || []), currentUser.uid];
      return updateRecord(`meetings/${meeting.id}`, { viewedBy: newViewedBy });
    });
    Promise.allSettled(updates).then(() => {});
  }, [meetings, currentUser?.uid]);

  // Load chapters data
  useEffect(() => {
    const loadChapters = async () => {
      try {
        setChaptersLoading(true);
        const chaptersData = await fetchCollection<Chapter>('chapters');
        setChapters(chaptersData);
      } catch (err) {
        console.error('Failed to load chapters:', err);
      } finally {
        setChaptersLoading(false);
      }
    };
    loadChapters();
  }, []);

  const numColumns = isWideWeb && width > breakpoints.xl ? 3 : isWideWeb ? 2 : 1;

  const renderMeeting = ({ item }: { item: Meeting }) => {
    const effectiveStatus = localStatuses[item.id] ?? item.status ?? 'pending';
    const config = STATUS_CONFIG[effectiveStatus] || { label: effectiveStatus || 'Pending', color: '#F59E0B', icon: 'hourglass-outline' as const };
    const isOutgoing = item.requesterId === currentUser?.uid;
    const otherPerson = isOutgoing ? item.requesteeName : item.requesterName;
    const interactionType = isOutgoing ? 'sent' : 'received';
    const interactionTypeConfig = interactionType === 'sent'
      ? { label: t('interactions.sent'), color: '#FBBF24', icon: 'send-outline' as keyof typeof Ionicons.glyphMap } // Yellow for sent
      : { label: t('interactions.received'), color: '#10B981', icon: 'arrow-down-outline' as keyof typeof Ionicons.glyphMap }; // Green for received

    const handleStatusChange = async (nextStatus: 'accepted' | 'rejected') => {
      const previousStatus = effectiveStatus;
      setLocalStatuses((prev) => ({ ...prev, [item.id]: nextStatus }));

      try {
        await updateRecord(`meetings/${item.id}`, { status: nextStatus });
      } catch (err) {
        console.error('Failed to update meeting status', err);
        setLocalStatuses((prev) => ({ ...prev, [item.id]: previousStatus }));
        Alert.alert(t('common.error', 'Error'), t('interactions.statusUpdateFailed', 'Unable to update the interaction status right now.'));
      }
    };

    const handleShare = async () => {
      let shareMessage = '';
      if (isOutgoing) {
        const chapterName = getChapterName(currentUser?.chapterId ?? null, chapters);
        const city = currentUser?.location?.city || '';
        const deepLink = Platform.OS === 'web'
          ? 'https://bbcn-networking.web.app/interactions?tab=received'
          : 'bbcn://interactions?tab=received';

        shareMessage = [
          `Hello ${otherPerson || 'there'},`,
          '',
          `I am ${currentUser?.name || 'a member'} from ${currentUser?.businessName || 'my business'}.`,
          `I would like to schedule a B2B meeting with you on ${item.scheduledDate || ''} at ${item.scheduledTime || ''}.`,
          'Please let me know if this works for you.',
          '',
          `Reference: Brahmin Business Connect${chapterName ? ` • ${chapterName}` : ''}${city ? ` • ${city}` : ''}`,
          `App link: ${deepLink}`,
        ].join('\n');
      } else {
        shareMessage = [
          `${t('interactions.shareTitle', 'Meeting invite')}`,
          `${t('interactions.with', 'With')} ${otherPerson}`,
          `${t('interactions.type', 'Type')} ${item.type === 'b2b' ? t('interactions.b2b', 'B2B') : t('interactions.oneOnOne', '1-on-1')}`,
          `${t('interactions.date', 'Date')} ${formatDate(item.scheduledDate)}`,
          `${t('interactions.time', 'Time')} ${item.scheduledTime}`,
          item.notes ? `${t('interactions.notes', 'Notes')} ${item.notes}` : '',
          `${t('interactions.status', 'Status')} ${config.label}`,
        ].filter(Boolean).join('\n');
      }

      await openWhatsAppShare(shareMessage);
    };

    return (
      <View style={[isWideWeb && { flex: 1, maxWidth: `${100 / numColumns}%` as any, paddingHorizontal: spacing.sm }]}>
        <Card style={styles.meetingCard}>
          <View style={styles.meetingHeader}>
            <Avatar name={otherPerson} size="sm" />
            <View style={styles.meetingInfo}>
              <Text style={styles.personName} numberOfLines={1}>{otherPerson}</Text>
              <View style={styles.badgesRow}>
                <View style={styles.smallBadge}>
                  <Ionicons name={item.type === 'b2b' ? 'briefcase-outline' : 'person-outline'} size={12} color={colors.textSecondary} />
                  <Text style={styles.smallBadgeText}>{item.type === 'b2b' ? 'B2B' : '1-on-1'}</Text>
                </View>
                <View style={[styles.smallBadge, { backgroundColor: interactionTypeConfig.color + '15' }]}>
                  <Ionicons name={interactionTypeConfig.icon} size={12} color={interactionTypeConfig.color} />
                  <Text style={[styles.smallBadgeText, { color: interactionTypeConfig.color }]}>{interactionTypeConfig.label}</Text>
                </View>
              </View>
            </View>
            <View style={[styles.statusBadge, { backgroundColor: config.color + '15' }]}>
              <Ionicons name={config.icon} size={14} color={config.color} />
              <Text style={[styles.statusText, { color: config.color }]}>{config.label}</Text>
            </View>
          </View>

          <View style={styles.meetingDetails}>
            <View style={styles.detailItem}>
              <Ionicons name="calendar-outline" size={16} color={colors.primary} />
              <Text style={styles.detailText}>
                {formatDate(item.scheduledDate)}
              </Text>
            </View>
            <View style={styles.detailItem}>
              <Ionicons name="time-outline" size={16} color={colors.primary} />
              <Text style={styles.detailText}>{item.scheduledTime}</Text>
            </View>
          </View>

          {item.notes ? (
            <Text style={styles.notes} numberOfLines={3}>{item.notes}</Text>
          ) : null}

          {/* Show action buttons */}
          {(activeTab === 'received' && !isOutgoing) || (activeTab === 'sent' && isOutgoing) ? (
            <View style={styles.actionButtonsContainer}>
              {activeTab === 'received' && !isOutgoing && (
                <View style={styles.actionButtonsRow}>
                  <TouchableOpacity
                    style={[
                      styles.actionButton,
                      styles.acceptButton,
                      effectiveStatus === 'accepted' && styles.activeAcceptButton,
                      effectiveStatus !== 'pending' && styles.disabledActionButton,
                    ]}
                    disabled={effectiveStatus !== 'pending'}
                    onPress={() => handleStatusChange('accepted')}
                  >
                    <Ionicons name="checkmark-circle" size={18} color={effectiveStatus === 'accepted' ? colors.success : colors.success} />
                    <Text style={[styles.actionButtonText, { color: colors.success }, effectiveStatus === 'accepted' && styles.activeActionText]}>
                      {effectiveStatus === 'accepted' ? t('interactions.accepted', 'Accepted') : t('interactions.accept', 'Accept')}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.actionButton,
                      styles.rejectButton,
                      effectiveStatus === 'rejected' && styles.activeRejectButton,
                      effectiveStatus !== 'pending' && styles.disabledActionButton,
                    ]}
                    disabled={effectiveStatus !== 'pending'}
                    onPress={() => handleStatusChange('rejected')}
                  >
                    <Ionicons name="close-circle" size={18} color={effectiveStatus === 'rejected' ? colors.error : colors.error} />
                    <Text style={[styles.actionButtonText, { color: colors.error }, effectiveStatus === 'rejected' && styles.activeActionText]}>
                      {effectiveStatus === 'rejected' ? t('interactions.rejected', 'Rejected') : t('interactions.reject', 'Reject')}
                    </Text>
                  </TouchableOpacity>
                </View>
              )}

              <TouchableOpacity
                style={[styles.actionButton, styles.shareButton]}
                onPress={() => {
                  setSelectedMeetingForShare(item);
                  setSelectedTemplateId(effectiveStatus === 'completed' ? 'b2b_followup' : 'b2b_invitation');
                }}
              >
                <Ionicons name="logo-whatsapp" size={18} color="#25D366" />
                <Text style={[styles.actionButtonText, { color: '#25D366', fontWeight: '600' }]}>Share on WhatsApp</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={{ marginTop: spacing.md }}>
              <TouchableOpacity
                style={[styles.actionButton, styles.shareButton]}
                onPress={() => {
                  setSelectedMeetingForShare(item);
                  setSelectedTemplateId('b2b_followup');
                }}
              >
                <Ionicons name="logo-whatsapp" size={18} color="#25D366" />
                <Text style={[styles.actionButtonText, { color: '#25D366', fontWeight: '600' }]}>Share on WhatsApp</Text>
              </TouchableOpacity>
            </View>
          )}
        </Card>
      </View>
    );
  };

  const tabs: { key: TabFilter; label: string }[] = [
    { key: 'sent', label: t('interactions.sent') },
    { key: 'received', label: t('interactions.received') },
    { key: 'completed', label: t('interactions.completed') },
  ];

  return (
    <ScreenWrapper scrollable={false} padded={false}>
      <Header title={t('interactions.title')} onBack={() => navigation.goBack()} />

      {/* Tabs */}
      <View style={[styles.tabBar, isWideWeb && styles.webTabBar]}>
        {tabs.map((tab) => (
          <TouchableOpacity
            key={tab.key}
            style={[styles.tab, activeTab === tab.key && styles.tabActive]}
            onPress={() => setActiveTab(tab.key)}
          >
            <Text style={[styles.tabText, activeTab === tab.key && styles.tabTextActive]}>{tab.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <FlatList
          key={numColumns}
          data={filteredMeetings}
          numColumns={numColumns}
          keyExtractor={(item) => item.id}
          renderItem={renderMeeting}
          contentContainerStyle={[styles.listContent, isWideWeb && styles.webListContent]}
          columnWrapperStyle={numColumns > 1 ? styles.columnWrapper : undefined}
          showsVerticalScrollIndicator={false}
          ListEmptyComponent={
            <EmptyState icon="chatbubbles-outline" title={t('interactions.noInteractions')} message={t('interactions.noInteractionsMessage')} />
          }
        />
      )}

      {/* WhatsApp Pre-Templates Modal (Item 23) */}
      <Modal
        visible={!!selectedMeetingForShare}
        transparent
        animationType="slide"
        onRequestClose={() => setSelectedMeetingForShare(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="logo-whatsapp" size={24} color="#25D366" />
                <Text style={styles.modalTitle}>Share B2B Pre-Template</Text>
              </View>
              <TouchableOpacity onPress={() => setSelectedMeetingForShare(null)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 450 }}>
              <Text style={styles.templateSelectLabel}>Select Pre-formatted WhatsApp Template:</Text>

              <View style={styles.templatesContainer}>
                {B2B_TEMPLATES.map((tmpl) => {
                  const isSelected = selectedTemplateId === tmpl.id;
                  return (
                    <TouchableOpacity
                      key={tmpl.id}
                      style={[styles.templateCard, isSelected && styles.templateCardActive]}
                      onPress={() => setSelectedTemplateId(tmpl.id)}
                      activeOpacity={0.8}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <Ionicons
                          name={tmpl.icon}
                          size={18}
                          color={isSelected ? colors.primary : colors.textSecondary}
                        />
                        <Text style={[styles.templateCardTitle, isSelected && styles.templateCardTitleActive]}>
                          {tmpl.title}
                        </Text>
                      </View>
                      <Text style={styles.templateCardDesc}>{tmpl.description}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* Live Preview */}
              {selectedMeetingForShare && (
                <View style={styles.previewBox}>
                  <Text style={styles.previewLabel}>Message Preview:</Text>
                  <Text style={styles.previewText}>
                    {B2B_TEMPLATES.find((t) => t.id === selectedTemplateId)?.getMessage(
                      selectedMeetingForShare,
                      currentUser,
                      getChapterName(currentUser?.chapterId ?? null, chapters),
                    )}
                  </Text>
                </View>
              )}
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setSelectedMeetingForShare(null)}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalShareBtn}
                onPress={async () => {
                  if (!selectedMeetingForShare) return;
                  const tmpl = B2B_TEMPLATES.find((t) => t.id === selectedTemplateId) || B2B_TEMPLATES[0];
                  const msg = tmpl.getMessage(
                    selectedMeetingForShare,
                    currentUser,
                    getChapterName(currentUser?.chapterId ?? null, chapters),
                  );
                  setSelectedMeetingForShare(null);
                  await openWhatsAppShare(msg);
                }}
              >
                <Ionicons name="logo-whatsapp" size={18} color="#FFFFFF" />
                <Text style={styles.modalShareText}>Share on WhatsApp</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </ScreenWrapper>
  );
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatDate(dateStr: string): string {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr.includes('T') ? dateStr : dateStr + 'T00:00:00');
    return d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return dateStr;
  }
}

export default InteractionsScreen;

// ── Styles ─────────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tabBar: {
    flexDirection: 'row',
    marginHorizontal: layout.screenPadding,
    marginBottom: spacing.xl,
    backgroundColor: colors.surfaceVariant,
    borderRadius: borderRadius.md,
    padding: spacing.xs,
  },
  webTabBar: {
    marginHorizontal: layout.webPadding,
    maxWidth: 480,
  },
  tab: {
    flex: 1,
    paddingVertical: spacing.md,
    alignItems: 'center',
    borderRadius: borderRadius.sm,
  },
  tabActive: {
    backgroundColor: colors.primary,
    ...shadows.sm,
  },
  tabText: {
    ...typography.bodySmallMedium,
    color: colors.textSecondary,
  },
  tabTextActive: {
    color: colors.textInverse,
  },
  listContent: {
    paddingHorizontal: layout.screenPadding,
    paddingBottom: spacing['4xl'],
  },
  webListContent: {
    paddingHorizontal: spacing.lg,
  },
  columnWrapper: {
    gap: 0,
  },
  meetingCard: {
    marginBottom: spacing.lg,
  },
  meetingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  meetingInfo: {
    flex: 1,
    marginLeft: spacing.lg,
    marginRight: spacing.sm,
  },
  personName: {
    ...typography.bodySemiBold,
    color: colors.text,
  },
  badgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.xs,
    gap: spacing.xs,
    flexWrap: 'wrap',
  },
  smallBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: borderRadius.sm,
    backgroundColor: colors.surfaceVariant,
    gap: 4,
  },
  smallBadgeText: {
    ...typography.caption,
    color: colors.textSecondary,
    fontSize: 11,
  },
  statusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.full,
    gap: spacing.xs,
    alignSelf: 'flex-start',
  },
  statusText: {
    ...typography.captionMedium,
  },
  meetingDetails: {
    flexDirection: 'row',
    marginTop: spacing.md,
    gap: spacing.lg,
  },
  actionButtonsContainer: {
    marginTop: spacing.lg,
    gap: spacing.sm,
  },
  actionButtonsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceVariant,
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  acceptButton: {
    backgroundColor: colors.success + '10',
    borderColor: colors.success + '30',
  },
  activeAcceptButton: {
    backgroundColor: colors.success + '20',
    borderColor: colors.success,
  },
  rejectButton: {
    backgroundColor: colors.error + '10',
    borderColor: colors.error + '30',
  },
  activeRejectButton: {
    backgroundColor: colors.error + '20',
    borderColor: colors.error,
  },
  disabledActionButton: {
    opacity: 0.5,
  },
  shareButton: {
    backgroundColor: '#25D366' + '10',
    borderColor: '#25D366' + '30',
  },
  actionButtonText: {
    marginLeft: spacing.xs,
    ...typography.caption,
    color: colors.text,
  },
  activeActionText: {
    fontWeight: '700',
  },
  detailItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  detailText: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  notes: {
    ...typography.bodySmall,
    color: colors.textSecondary,
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  modalContent: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.xl,
    padding: spacing.xl,
    width: '100%',
    maxWidth: 520,
    ...shadows.lg,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
    paddingBottom: spacing.sm,
  },
  modalTitle: {
    ...typography.h3,
    color: colors.text,
  },
  templateSelectLabel: {
    ...typography.captionMedium,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
  },
  templatesContainer: {
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  templateCard: {
    padding: spacing.md,
    borderRadius: borderRadius.md,
    borderWidth: 1.5,
    borderColor: colors.borderLight,
    backgroundColor: '#F8FAFC',
  },
  templateCardActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryFaded,
  },
  templateCardTitle: {
    ...typography.bodySmallMedium,
    color: colors.text,
  },
  templateCardTitleActive: {
    color: colors.primary,
    fontWeight: '700',
  },
  templateCardDesc: {
    ...typography.caption,
    color: colors.textTertiary,
    marginTop: 2,
    marginLeft: 26,
  },
  previewBox: {
    backgroundColor: '#DCF8C6' + '40',
    borderWidth: 1,
    borderColor: '#25D366' + '40',
    borderRadius: borderRadius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  previewLabel: {
    ...typography.captionSmall,
    color: '#128C7E',
    fontWeight: '700',
    marginBottom: spacing.xs,
    textTransform: 'uppercase',
  },
  previewText: {
    ...typography.caption,
    color: colors.text,
    lineHeight: 18,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.md,
    marginTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    paddingTop: spacing.md,
  },
  modalCancelBtn: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
    borderRadius: borderRadius.md,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalCancelText: {
    ...typography.bodySmallMedium,
    color: colors.textSecondary,
  },
  modalShareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: '#25D366',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xl,
    borderRadius: borderRadius.md,
  },
  modalShareText: {
    ...typography.bodySmallMedium,
    color: '#FFFFFF',
    fontWeight: '700',
  },
});
