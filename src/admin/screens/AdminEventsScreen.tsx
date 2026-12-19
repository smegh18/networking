import React, { useEffect, useState, useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert } from 'react-native';
import { StackScreenProps } from '@react-navigation/stack';
import { Ionicons } from '@expo/vector-icons';
import { AdminLayout } from '../components/layout/AdminLayout';
import { AdminDataTable } from '../components/ui/AdminDataTable';
import { AdminTabFilter } from '../components/ui/AdminTabFilter';
import { AdminStatusBadge } from '../components/ui/AdminStatusBadge';
import { AdminModal } from '../components/ui/AdminModal';
import { ADMIN_LAYOUT } from '../constants/layout';
import { colors, typography, spacing, borderRadius } from '../../theme';
import { getAllEventsAdmin, deleteEvent, updateEventAdmin } from '../services/adminFirestore';
import { getEventAudienceLabel } from '../../utils/eventAudience';
import { useAdminAuth } from '../hooks/useAdminAuth';
import { canAdminDelete } from '../utils/adminRBAC';
import type { AdminStackParamList } from '../types/admin';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import type { Chapter, Event } from '../../types';

type Props = StackScreenProps<AdminStackParamList, 'AdminEvents'>;

const TYPE_COLORS: Record<string, string> = {
  meeting: '#3B82F6',
  event: '#8B5CF6',
  webinar: '#10B981',
  training: '#F59E0B',
};

const AdminEventsScreen: React.FC<Props> = ({ navigation }) => {
  const { user: adminUser, isGlobalAdmin } = useAdminAuth();
  const [events, setEvents] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('all');
  const [viewMode, setViewMode] = useState<'table' | 'calendar'>('table');
  const [currentMonth, setCurrentMonth] = useState<Date>(new Date());
  const [selectedDate, setSelectedDate] = useState<string | null>(new Date().toISOString().split('T')[0]);
  const [deleteModal, setDeleteModal] = useState<Event | null>(null);
  const { items: chapters } = useRealtimeCollection<Chapter>('chapters');

  useEffect(() => {
    loadEvents();
  }, []);

  const loadEvents = async () => {
    try {
      setLoading(true);
      const data = await getAllEventsAdmin();
      setEvents(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleApproveEvent = async (event: Event) => {
    try {
      await updateEventAdmin(event.id, {
        ...event,
        status: 'published',
      });
      Alert.alert('Success', `Event "${event.title}" has been approved and published.`);
      await loadEvents();
    } catch (err) {
      Alert.alert('Error', 'Failed to approve event.');
    }
  };

  const filteredEvents = useMemo(() => {
    if (activeTab === 'all') return events;
    if (activeTab === 'pending') return events.filter((e) => e.status === 'pending');
    return events.filter((e) => e.type === activeTab);
  }, [events, activeTab]);

  const year = currentMonth.getFullYear();
  const month = currentMonth.getMonth();
  const monthName = currentMonth.toLocaleString('en-US', { month: 'long', year: 'numeric' });
  const todayKey = useMemo(() => new Date().toISOString().split('T')[0], []);

  const eventsByDate = useMemo(() => {
    const map: Record<string, Event[]> = {};
    filteredEvents.forEach((ev) => {
      if (!ev.date) return;
      const dateKey = ev.date.includes('T') ? ev.date.split('T')[0] : ev.date;
      if (!map[dateKey]) map[dateKey] = [];
      map[dateKey].push(ev);
    });
    return map;
  }, [filteredEvents]);

  const calendarDays = useMemo(() => {
    const days: { dateKey: string; dayNum: number; isCurrentMonth: boolean }[] = [];
    const firstDayIndex = new Date(year, month, 1).getDay();
    const daysInCurrentMonth = new Date(year, month + 1, 0).getDate();
    const daysInPrevMonth = new Date(year, month, 0).getDate();

    // Previous month padding
    for (let i = firstDayIndex - 1; i >= 0; i--) {
      const dayNum = daysInPrevMonth - i;
      const prevMonth = month === 0 ? 11 : month - 1;
      const prevYear = month === 0 ? year - 1 : year;
      const dateKey = `${prevYear}-${String(prevMonth + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
      days.push({ dateKey, dayNum, isCurrentMonth: false });
    }

    // Current month
    for (let i = 1; i <= daysInCurrentMonth; i++) {
      const dateKey = `${year}-${String(month + 1).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
      days.push({ dateKey, dayNum: i, isCurrentMonth: true });
    }

    // Next month padding
    const remainingCells = (7 - (days.length % 7)) % 7;
    for (let i = 1; i <= remainingCells; i++) {
      const nextMonth = month === 11 ? 0 : month + 1;
      const nextYear = month === 11 ? year + 1 : year;
      const dateKey = `${nextYear}-${String(nextMonth + 1).padStart(2, '0')}-${String(i).padStart(2, '0')}`;
      days.push({ dateKey, dayNum: i, isCurrentMonth: false });
    }

    return days;
  }, [year, month]);

  const handlePrevMonth = () => {
    setCurrentMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
  };

  const handleNextMonth = () => {
    setCurrentMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
  };

  const handleToday = () => {
    const now = new Date();
    setCurrentMonth(new Date(now.getFullYear(), now.getMonth(), 1));
    setSelectedDate(now.toISOString().split('T')[0]);
  };

  const selectedDayEvents = useMemo(() => {
    if (!selectedDate) return [];
    return eventsByDate[selectedDate] || [];
  }, [selectedDate, eventsByDate]);

  const tabs = [
    { key: 'all', label: 'All', count: events.length },
    { key: 'pending', label: 'Member Proposals', count: events.filter((e) => e.status === 'pending').length },
    { key: 'meeting', label: 'Meetings', count: events.filter((e) => e.type === 'meeting').length },
    { key: 'event', label: 'Events', count: events.filter((e) => e.type === 'event').length },
    { key: 'webinar', label: 'Webinars', count: events.filter((e) => e.type === 'webinar').length },
    { key: 'training', label: 'Training', count: events.filter((e) => e.type === 'training').length },
  ];

  const handleDelete = async () => {
    if (!deleteModal) return;
    if (!canAdminDelete(adminUser, isGlobalAdmin)) {
      setDeleteModal(null);
      Alert.alert('Unauthorized', 'Only super administrators can delete events.');
      return;
    }
    try {
      await deleteEvent(deleteModal.id);
      setDeleteModal(null);
      await loadEvents();
    } catch (err) {
      Alert.alert('Error', 'Failed to delete event.');
    }
  };

  const columns = [
    {
      key: 'title',
      label: 'Title',
      sortable: true,
      width: 220,
      render: (item: Event) => <Text style={styles.cellText}>{item.title || ''}</Text>,
    },
    {
      key: 'type',
      label: 'Type',
      width: 110,
      render: (item: Event) => {
        const eventType = item.type || 'event';
        return (
          <AdminStatusBadge
            label={eventType.charAt(0).toUpperCase() + eventType.slice(1)}
            color={TYPE_COLORS[eventType] || colors.primary}
          />
        );
      },
    },
    {
      key: 'date',
      label: 'Date',
      sortable: true,
      width: 140,
      render: (item: Event) => {
        const parsed = item.date ? new Date(item.date) : null;
        return (
          <Text style={styles.cellText}>
            {parsed && !Number.isNaN(parsed.getTime())
              ? parsed.toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' })
              : '—'}
          </Text>
        );
      },
    },
    { key: 'time', label: 'Time', width: 100 },
    {
      key: 'audience',
      label: 'Audience',
      width: 220,
      render: (item: Event) => (
        <Text style={styles.cellText}>
          {getEventAudienceLabel(item, chapters)}
        </Text>
      ),
    },
    { key: 'location', label: 'Location', width: 180 },
    { key: 'organizerName', label: 'Organizer', sortable: true, width: 150 },
    {
      key: 'attendees',
      label: 'Attendees',
      width: 100,
      render: (item: Event) => (
        <Text style={styles.cellText}>{item.attendees?.length || 0}</Text>
      ),
    },
    {
      key: 'present',
      label: 'Present',
      width: 90,
      render: (item: Event) => (
        <Text style={styles.cellText}>{item.checkedInUsers?.length || 0}</Text>
      ),
    },
  ];

  const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  return (
    <AdminLayout title="Event Management" activeScreen="AdminEvents">
      <View style={styles.topBar}>
        <AdminTabFilter tabs={tabs} activeKey={activeTab} onSelect={setActiveTab} />
        
        <View style={styles.topRightActions}>
          <View style={styles.viewToggleGroup}>
            <TouchableOpacity
              style={[styles.viewToggleButton, viewMode === 'table' && styles.viewToggleButtonActive]}
              onPress={() => setViewMode('table')}
              activeOpacity={0.7}
            >
              <Ionicons
                name="list-outline"
                size={16}
                color={viewMode === 'table' ? colors.primary : colors.textSecondary}
              />
              <Text
                style={[
                  styles.viewToggleText,
                  viewMode === 'table' && styles.viewToggleTextActive,
                ]}
              >
                Table
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.viewToggleButton, viewMode === 'calendar' && styles.viewToggleButtonActive]}
              onPress={() => {
                setViewMode('calendar');
                if (!selectedDate) {
                  setSelectedDate(todayKey);
                }
              }}
              activeOpacity={0.7}
            >
              <Ionicons
                name="calendar-outline"
                size={16}
                color={viewMode === 'calendar' ? colors.primary : colors.textSecondary}
              />
              <Text
                style={[
                  styles.viewToggleText,
                  viewMode === 'calendar' && styles.viewToggleTextActive,
                ]}
              >
                Calendar
              </Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={styles.addButton}
            onPress={() => navigation.navigate('AdminEventForm', {})}
            activeOpacity={0.7}
          >
            <Ionicons name="add" size={18} color={colors.textInverse} />
            <Text style={styles.addButtonText}>Create Event</Text>
          </TouchableOpacity>
        </View>
      </View>

      {viewMode === 'calendar' ? (
        <View style={styles.calendarContainer}>
          {/* Calendar Month Header */}
          <View style={styles.calendarHeader}>
            <View style={styles.calendarTitleRow}>
              <Ionicons name="calendar" size={20} color={colors.primary} />
              <Text style={styles.calendarMonthText}>{monthName}</Text>
            </View>
            <View style={styles.calendarNavActions}>
              <TouchableOpacity
                style={styles.calendarNavBtn}
                onPress={handleToday}
                activeOpacity={0.7}
              >
                <Text style={styles.calendarNavBtnText}>Today</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.calendarIconBtn}
                onPress={handlePrevMonth}
                activeOpacity={0.7}
              >
                <Ionicons name="chevron-back" size={18} color={colors.text} />
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.calendarIconBtn}
                onPress={handleNextMonth}
                activeOpacity={0.7}
              >
                <Ionicons name="chevron-forward" size={18} color={colors.text} />
              </TouchableOpacity>
            </View>
          </View>

          {/* Weekday Names Header */}
          <View style={styles.weekdaysRow}>
            {WEEKDAYS.map((day) => (
              <View key={day} style={styles.weekdayCell}>
                <Text style={styles.weekdayText}>{day}</Text>
              </View>
            ))}
          </View>

          {/* Month Days Grid */}
          <View style={styles.daysGrid}>
            {calendarDays.map((cell) => {
              const dayEvents = eventsByDate[cell.dateKey] || [];
              const isSelected = selectedDate === cell.dateKey;
              const isToday = cell.dateKey === todayKey;

              return (
                <TouchableOpacity
                  key={cell.dateKey}
                  style={[
                    styles.dayCell,
                    !cell.isCurrentMonth && styles.dayCellOutside,
                    isSelected && styles.dayCellSelected,
                  ]}
                  onPress={() => setSelectedDate(cell.dateKey)}
                  activeOpacity={0.7}
                >
                  <View style={styles.dayCellHeader}>
                    <View
                      style={[
                        styles.dayNumberWrap,
                        isToday && styles.dayNumberWrapToday,
                        isSelected && !isToday && styles.dayNumberWrapSelected,
                      ]}
                    >
                      <Text
                        style={[
                          styles.dayNumberText,
                          !cell.isCurrentMonth && styles.dayNumberOutside,
                          isToday && styles.dayNumberTextToday,
                          isSelected && !isToday && styles.dayNumberTextSelected,
                        ]}
                      >
                        {cell.dayNum}
                      </Text>
                    </View>
                    {dayEvents.length > 0 && (
                      <View style={styles.eventCountDot}>
                        <Text style={styles.eventCountDotText}>{dayEvents.length}</Text>
                      </View>
                    )}
                  </View>

                  {/* Event Badges preview */}
                  <View style={styles.dayEventList}>
                    {dayEvents.slice(0, 2).map((ev) => (
                      <View
                        key={ev.id}
                        style={[
                          styles.eventMiniBadge,
                          { backgroundColor: `${TYPE_COLORS[ev.type] || colors.primary}20` },
                        ]}
                      >
                        <View
                          style={[
                            styles.eventMiniDot,
                            { backgroundColor: TYPE_COLORS[ev.type] || colors.primary },
                          ]}
                        />
                        <Text
                          style={[
                            styles.eventMiniBadgeText,
                            { color: TYPE_COLORS[ev.type] || colors.primary },
                          ]}
                          numberOfLines={1}
                        >
                          {ev.title}
                        </Text>
                      </View>
                    ))}
                    {dayEvents.length > 2 && (
                      <Text style={styles.eventMoreText}>
                        +{dayEvents.length - 2} more
                      </Text>
                    )}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Selected Day Agenda */}
          <View style={styles.agendaSection}>
            <View style={styles.agendaHeader}>
              <Ionicons name="time-outline" size={18} color={colors.primary} />
              <Text style={styles.agendaTitle}>
                {selectedDate
                  ? `Events on ${new Date(selectedDate).toLocaleDateString('en-IN', {
                      weekday: 'short',
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}`
                  : 'Select a day to view scheduled events'}
              </Text>
            </View>

            {selectedDayEvents.length === 0 ? (
              <View style={styles.emptyAgendaCard}>
                <Ionicons name="calendar-outline" size={28} color={colors.textTertiary} />
                <Text style={styles.emptyAgendaText}>No events scheduled for this day.</Text>
                <TouchableOpacity
                  style={styles.agendaAddBtn}
                  onPress={() =>
                    navigation.navigate('AdminEventForm', {
                      initialDate: selectedDate || undefined,
                    } as any)
                  }
                  activeOpacity={0.7}
                >
                  <Ionicons name="add" size={16} color={colors.primary} />
                  <Text style={styles.agendaAddBtnText}>Schedule Event on this date</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.agendaList}>
                {selectedDayEvents.map((ev) => (
                  <View key={ev.id} style={styles.agendaCard}>
                    <View style={styles.agendaCardTop}>
                      <View style={{ flex: 1 }}>
                        <View style={styles.agendaBadgesRow}>
                          {(() => {
                            const evType = ev.type || 'event';
                            return (
                              <AdminStatusBadge
                                label={evType.charAt(0).toUpperCase() + evType.slice(1)}
                                color={TYPE_COLORS[evType] || colors.primary}
                              />
                            );
                          })()}
                          {ev.status === 'pending' && (
                            <AdminStatusBadge label="Proposal" color="#F59E0B" />
                          )}
                        </View>
                        <Text style={styles.agendaCardTitle}>{ev.title}</Text>
                      </View>

                      <View style={styles.actionRow}>
                        {ev.status === 'pending' && (
                          <TouchableOpacity
                            onPress={() => handleApproveEvent(ev)}
                            activeOpacity={0.7}
                            style={{ marginRight: 4 }}
                          >
                            <Ionicons name="checkmark-circle" size={20} color={colors.success} />
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity
                          onPress={() =>
                            navigation.navigate('AdminEventAttendance', { eventId: ev.id })
                          }
                          activeOpacity={0.7}
                        >
                          <Ionicons name="list-outline" size={18} color={colors.success} />
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() =>
                            navigation.navigate('AdminEventForm', { eventId: ev.id })
                          }
                          activeOpacity={0.7}
                        >
                          <Ionicons name="create-outline" size={18} color={colors.primary} />
                        </TouchableOpacity>
                        {canAdminDelete(adminUser, isGlobalAdmin) && (
                          <TouchableOpacity
                            onPress={() => setDeleteModal(ev)}
                            activeOpacity={0.7}
                          >
                            <Ionicons name="trash-outline" size={18} color={colors.error} />
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>

                    <View style={styles.agendaDetailsRow}>
                      {ev.time ? (
                        <View style={styles.agendaDetailItem}>
                          <Ionicons name="time-outline" size={14} color={colors.textSecondary} />
                          <Text style={styles.agendaDetailText}>{ev.time}</Text>
                        </View>
                      ) : null}
                      {ev.location ? (
                        <View style={styles.agendaDetailItem}>
                          <Ionicons name="location-outline" size={14} color={colors.textSecondary} />
                          <Text style={styles.agendaDetailText}>{ev.location}</Text>
                        </View>
                      ) : null}
                      <View style={styles.agendaDetailItem}>
                        <Ionicons name="people-outline" size={14} color={colors.textSecondary} />
                        <Text style={styles.agendaDetailText}>
                          {ev.attendees?.length || 0} attendees • {ev.checkedInUsers?.length || 0} present
                        </Text>
                      </View>
                    </View>
                  </View>
                ))}
              </View>
            )}
          </View>
        </View>
      ) : (
        <AdminDataTable
          columns={columns}
          data={filteredEvents}
          keyExtractor={(item) => item.id}
          loading={loading}
          emptyMessage="No events found"
          actions={(item) => (
            <View style={styles.actionRow}>
              {item.status === 'pending' && (
                <TouchableOpacity
                  onPress={() => handleApproveEvent(item)}
                  activeOpacity={0.7}
                  style={{ marginRight: 4 }}
                >
                  <Ionicons name="checkmark-circle" size={20} color={colors.success} />
                </TouchableOpacity>
              )}
              <TouchableOpacity
                onPress={() => navigation.navigate('AdminEventAttendance', { eventId: item.id })}
                activeOpacity={0.7}
              >
                <Ionicons name="list-outline" size={18} color={colors.success} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => navigation.navigate('AdminEventForm', { eventId: item.id })}
                activeOpacity={0.7}
              >
                <Ionicons name="create-outline" size={18} color={colors.primary} />
              </TouchableOpacity>
              {canAdminDelete(adminUser, isGlobalAdmin) && (
                <TouchableOpacity onPress={() => setDeleteModal(item)} activeOpacity={0.7}>
                  <Ionicons name="trash-outline" size={18} color={colors.error} />
                </TouchableOpacity>
              )}
            </View>
          )}
        />
      )}

      <AdminModal
        visible={!!deleteModal}
        title="Delete Event"
        message={`Are you sure you want to delete "${deleteModal?.title}"?`}
        confirmLabel="Delete"
        confirmColor={colors.error}
        onConfirm={handleDelete}
        onCancel={() => setDeleteModal(null)}
      />
    </AdminLayout>
  );
};

export default AdminEventsScreen;

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: ADMIN_LAYOUT.sectionGap,
    flexWrap: 'wrap',
    gap: ADMIN_LAYOUT.elementGap,
  },
  topRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    flexWrap: 'wrap',
  },
  viewToggleGroup: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceVariant,
    borderRadius: borderRadius.md,
    padding: 3,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  viewToggleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: borderRadius.sm,
    gap: 6,
  },
  viewToggleButtonActive: {
    backgroundColor: colors.surface,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  viewToggleText: {
    ...typography.captionMedium,
    color: colors.textSecondary,
  },
  viewToggleTextActive: {
    color: colors.primary,
    fontWeight: '700',
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
    borderRadius: borderRadius.md,
    gap: spacing.xs,
  },
  addButtonText: {
    ...typography.bodySmallMedium,
    color: colors.textInverse,
  },
  cellText: {
    ...typography.bodySmall,
    color: colors.text,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  calendarContainer: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.borderLight,
    padding: spacing.lg,
    marginBottom: spacing.xl,
  },
  calendarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  calendarTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  calendarMonthText: {
    ...typography.h3,
    color: colors.text,
  },
  calendarNavActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  calendarNavBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: borderRadius.md,
    backgroundColor: colors.surfaceVariant,
    marginRight: spacing.xs,
  },
  calendarNavBtnText: {
    ...typography.captionMedium,
    color: colors.primary,
    fontWeight: '600',
  },
  calendarIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceVariant,
  },
  weekdaysRow: {
    flexDirection: 'row',
    marginBottom: spacing.xs,
  },
  weekdayCell: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.xs,
  },
  weekdayText: {
    ...typography.captionMedium,
    color: colors.textTertiary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderWidth: 1,
    borderColor: colors.borderLight,
    borderRadius: borderRadius.md,
    overflow: 'hidden',
  },
  dayCell: {
    width: `${100 / 7}%`,
    minHeight: 85,
    borderRightWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.borderLight,
    padding: 6,
    backgroundColor: colors.surface,
  },
  dayCellOutside: {
    backgroundColor: '#F8FAFC',
    opacity: 0.6,
  },
  dayCellSelected: {
    backgroundColor: '#FFF0F2',
    borderColor: colors.primary,
    borderWidth: 1.5,
  },
  dayCellHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  dayNumberWrap: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayNumberWrapToday: {
    backgroundColor: colors.primary,
  },
  dayNumberWrapSelected: {
    backgroundColor: '#C8102E20',
  },
  dayNumberText: {
    ...typography.captionMedium,
    color: colors.text,
  },
  dayNumberOutside: {
    color: colors.textTertiary,
  },
  dayNumberTextToday: {
    color: colors.textInverse,
    fontWeight: '700',
  },
  dayNumberTextSelected: {
    color: colors.primary,
    fontWeight: '700',
  },
  eventCountDot: {
    backgroundColor: colors.primary,
    borderRadius: 8,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  eventCountDotText: {
    fontSize: 9,
    fontWeight: '700',
    color: colors.textInverse,
  },
  dayEventList: {
    gap: 3,
  },
  eventMiniBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 3,
    paddingHorizontal: 4,
    paddingVertical: 2,
    gap: 3,
  },
  eventMiniDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  eventMiniBadgeText: {
    fontSize: 10,
    fontWeight: '600',
    flex: 1,
  },
  eventMoreText: {
    fontSize: 9,
    color: colors.textTertiary,
    fontWeight: '600',
  },
  agendaSection: {
    marginTop: spacing.xl,
    paddingTop: spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
  },
  agendaHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: spacing.md,
  },
  agendaTitle: {
    ...typography.h3,
    fontSize: 16,
    color: colors.text,
  },
  emptyAgendaCard: {
    padding: spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surfaceVariant,
    borderRadius: borderRadius.md,
    gap: spacing.sm,
  },
  emptyAgendaText: {
    ...typography.bodySmall,
    color: colors.textSecondary,
  },
  agendaAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: spacing.xs,
  },
  agendaAddBtnText: {
    ...typography.captionMedium,
    color: colors.primary,
    fontWeight: '600',
  },
  agendaList: {
    gap: spacing.md,
  },
  agendaCard: {
    backgroundColor: colors.surfaceVariant,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  agendaCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: spacing.sm,
  },
  agendaBadgesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginBottom: 4,
  },
  agendaCardTitle: {
    ...typography.bodyMedium,
    color: colors.text,
    fontWeight: '700',
  },
  agendaDetailsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  agendaDetailItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  agendaDetailText: {
    ...typography.caption,
    color: colors.textSecondary,
  },
});
