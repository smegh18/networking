import React, { useMemo, useState, useEffect } from 'react';
import { View, Text, StyleSheet, FlatList, TouchableOpacity, Modal, TextInput, ScrollView, Alert, ActivityIndicator } from 'react-native';
import { useTranslation } from 'react-i18next';
import { StackScreenProps } from '@react-navigation/stack';
import { Ionicons } from '@expo/vector-icons';
import { ScreenWrapper } from '../../components/layout/ScreenWrapper';
import { Header } from '../../components/layout/Header';
import { EventCard } from '../../components/dashboard/EventCard';
import { EmptyState } from '../../components/ui/EmptyState';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import { useAuthStore } from '../../stores/authStore';
import { colors, typography, spacing, borderRadius, layout, shadows } from '../../theme';
import { isEventVisibleToChapter } from '../../utils/eventAudience';
import { updateRecord, createRecord } from '../../services/firebase/realtimeDb';
import { checkAndDispatchEventReminders } from '../../utils/eventReminders';
import type { DashboardStackParamList, Event } from '../../types';

type Props = StackScreenProps<DashboardStackParamList, 'Events'>;

const EventsScreen: React.FC<Props> = ({ navigation }) => {
  const { t } = useTranslation();
  const currentUser = useAuthStore((s) => s.user);
  const { items: events } = useRealtimeCollection<Event>('events');
  const [activeTab, setActiveTab] = useState<'upcoming' | 'past'>('upcoming');

  // Submit event modal state (Item 42)
  const [submitModalVisible, setSubmitModalVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [eventTitle, setEventTitle] = useState('');
  const [eventType, setEventType] = useState<'meeting' | 'event' | 'webinar'>('event');
  const [eventDate, setEventDate] = useState('');
  const [eventTime, setEventTime] = useState('');
  const [eventLocation, setEventLocation] = useState('');
  const [eventDescription, setEventDescription] = useState('');

  // Auto-check and dispatch reminders when events screen is loaded (Item 28)
  useEffect(() => {
    checkAndDispatchEventReminders().catch(() => {});
  }, []);

  const sortedEvents = useMemo(
    () => events
      .filter((event) => event.status !== 'pending' && isEventVisibleToChapter(event, currentUser?.chapterId))
      .sort((a, b) => (a.date || '').localeCompare(b.date || '')),
    [currentUser?.chapterId, events],
  );

  const handleSubmitEvent = async () => {
    if (!eventTitle.trim() || !eventDate.trim() || !eventTime.trim() || !eventLocation.trim()) {
      Alert.alert('Required Fields', 'Please fill in Event Title, Date, Time, and Location.');
      return;
    }

    try {
      setSubmitting(true);
      const eventId = `ev_${Date.now()}`;
      await createRecord(`events/${eventId}`, {
        id: eventId,
        title: eventTitle.trim(),
        description: eventDescription.trim(),
        date: eventDate.trim(),
        time: eventTime.trim(),
        location: eventLocation.trim(),
        type: eventType,
        chapterId: currentUser?.chapterId || 'all',
        chapterIds: [currentUser?.chapterId || 'all'],
        status: 'pending',
        submittedByUid: currentUser?.uid || '',
        submittedByName: currentUser?.name || '',
        createdAt: new Date().toISOString(),
        viewedBy: [currentUser?.uid || ''],
      });

      setSubmitModalVisible(false);
      setEventTitle('');
      setEventDate('');
      setEventTime('');
      setEventLocation('');
      setEventDescription('');

      Alert.alert(
        'Event Proposed!',
        'Your event submission has been sent to chapter leadership for approval and publication.',
      );
    } catch (err) {
      Alert.alert('Error', 'Failed to propose event. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const now = new Date().toISOString().slice(0, 10);
  const upcomingEvents = sortedEvents.filter((event) => (event.date || '').slice(0, 10) >= now);
  const pastEvents = sortedEvents.filter((event) => (event.date || '').slice(0, 10) < now).reverse();
  const tabEvents = activeTab === 'upcoming' ? upcomingEvents : pastEvents;

  // Mark events as viewed
  React.useEffect(() => {
    if (!currentUser?.uid) return;
    const updates: Promise<void>[] = [];
    tabEvents.forEach((event) => {
      if (!event.viewedBy?.includes(currentUser.uid)) {
        const newViewedBy = [...(event.viewedBy || []), currentUser.uid];
        updates.push(updateRecord(`events/${event.id}`, { viewedBy: newViewedBy }));
      }
    });

    if (updates.length > 0) {
      Promise.allSettled(updates).then(() => {});
    }
  }, [tabEvents, currentUser?.uid]);

  return (
    <ScreenWrapper scrollable={false} padded={false}>
      <Header title={t('events.title')} onBack={navigation.canGoBack() ? () => navigation.goBack() : undefined} />

      <View style={styles.topActionRow}>
        <View style={styles.tabBar}>
          <TouchableOpacity
            style={[styles.tab, activeTab === 'upcoming' && styles.tabActive]}
            onPress={() => setActiveTab('upcoming')}
          >
            <Text style={[styles.tabText, activeTab === 'upcoming' && styles.tabTextActive]}>
              {t('events.upcoming')}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tab, activeTab === 'past' && styles.tabActive]}
            onPress={() => setActiveTab('past')}
          >
            <Text style={[styles.tabText, activeTab === 'past' && styles.tabTextActive]}>
              {t('events.past')}
            </Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity
          style={styles.proposeBtn}
          onPress={() => setSubmitModalVisible(true)}
          activeOpacity={0.8}
        >
          <Ionicons name="add-circle" size={18} color="#FFFFFF" />
          <Text style={styles.proposeBtnText}>Propose Event</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={tabEvents}
        keyExtractor={(item) => item.id}
        renderItem={({ item }) => (
          <View style={styles.cardContainer}>
            <EventCard
              event={item}
              onPress={() => navigation.navigate('EventDetail', { eventId: item.id })}
            />
          </View>
        )}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={(
          <EmptyState
            icon="calendar-outline"
            title={t('events.noEvents')}
            message={t('events.noEventsMessage')}
          />
        )}
      />

      {/* Propose / Submit Event Modal (Item 42) */}
      <Modal
        visible={submitModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setSubmitModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="calendar-outline" size={22} color={colors.primary} />
                <Text style={styles.modalTitle}>Propose an Event</Text>
              </View>
              <TouchableOpacity onPress={() => setSubmitModalVisible(false)}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 480 }}>
              <Text style={styles.fieldLabel}>Event Title *</Text>
              <TextInput
                style={styles.input}
                value={eventTitle}
                onChangeText={setEventTitle}
                placeholder="e.g. Diwali Business Conclave 2026"
                placeholderTextColor={colors.textTertiary}
              />

              <Text style={styles.fieldLabel}>Event Type</Text>
              <View style={styles.typeRow}>
                {(['event', 'meeting', 'webinar'] as const).map((type) => (
                  <TouchableOpacity
                    key={type}
                    style={[styles.typeBtn, eventType === type && styles.typeBtnActive]}
                    onPress={() => setEventType(type)}
                  >
                    <Text style={[styles.typeBtnText, eventType === type && styles.typeBtnTextActive]}>
                      {type.toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={styles.fieldLabel}>Date (YYYY-MM-DD) *</Text>
              <TextInput
                style={styles.input}
                value={eventDate}
                onChangeText={setEventDate}
                placeholder="2026-11-15"
                placeholderTextColor={colors.textTertiary}
              />

              <Text style={styles.fieldLabel}>Time *</Text>
              <TextInput
                style={styles.input}
                value={eventTime}
                onChangeText={setEventTime}
                placeholder="10:00 AM"
                placeholderTextColor={colors.textTertiary}
              />

              <Text style={styles.fieldLabel}>Location / Venue *</Text>
              <TextInput
                style={styles.input}
                value={eventLocation}
                onChangeText={setEventLocation}
                placeholder="e.g. Grand Bhagwati Banquet Hall, Ahmedabad"
                placeholderTextColor={colors.textTertiary}
              />

              <Text style={styles.fieldLabel}>Event Description & Agenda</Text>
              <TextInput
                style={[styles.input, { height: 80, textAlignVertical: 'top' }]}
                value={eventDescription}
                onChangeText={setEventDescription}
                placeholder="Details about keynotes, networking sessions, agenda..."
                placeholderTextColor={colors.textTertiary}
                multiline
              />
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setSubmitModalVisible(false)}
              >
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.modalSubmitBtn}
                onPress={handleSubmitEvent}
                disabled={submitting}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Ionicons name="paper-plane" size={16} color="#FFFFFF" />
                    <Text style={styles.modalSubmitText}>Submit for Approval</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </ScreenWrapper>
  );
};

export default EventsScreen;

const styles = StyleSheet.create({
  tabBar: {
    flexDirection: 'row',
    marginHorizontal: layout.screenPadding,
    marginBottom: spacing.xl,
    backgroundColor: colors.surfaceVariant,
    borderRadius: borderRadius.md,
    padding: spacing.xs,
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
  cardContainer: {
    paddingHorizontal: layout.screenPadding,
    marginBottom: spacing.lg,
  },
  listContent: {
    paddingTop: spacing.sm,
    paddingBottom: spacing['4xl'],
  },
  topActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: layout.screenPadding,
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  proposeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderRadius: borderRadius.md,
    ...shadows.sm,
  },
  proposeBtnText: {
    ...typography.captionMedium,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  modalCard: {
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
  fieldLabel: {
    ...typography.captionMedium,
    color: colors.text,
    fontWeight: '600',
    marginBottom: spacing.xs,
    marginTop: spacing.sm,
  },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    ...typography.bodySmall,
    color: colors.text,
  },
  typeRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  typeBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
  },
  typeBtnActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  typeBtnText: {
    ...typography.captionSmall,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  typeBtnTextActive: {
    color: '#FFFFFF',
  },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.md,
    marginTop: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
    paddingTop: spacing.md,
  },
  modalCancelBtn: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: borderRadius.md,
    justifyContent: 'center',
  },
  modalCancelText: {
    ...typography.bodySmallMedium,
    color: colors.textSecondary,
  },
  modalSubmitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.primary,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xl,
    borderRadius: borderRadius.md,
  },
  modalSubmitText: {
    ...typography.bodySmallMedium,
    color: '#FFFFFF',
    fontWeight: '700',
  },
});
