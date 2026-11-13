import React, { useMemo, useState, useEffect } from 'react';
import { Alert, Platform, StyleSheet, Text, TouchableOpacity, View, Image, TextInput, Modal, TouchableWithoutFeedback } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ref, update } from 'firebase/database';
import { rtdb } from '../../../firebase.config';
import { StackScreenProps } from '@react-navigation/stack';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { AdminLayout } from '../components/layout/AdminLayout';
import { AdminDataTable } from '../components/ui/AdminDataTable';
import { AdminDropdownField } from '../components/ui/AdminFormField';
import { AdminModal } from '../components/ui/AdminModal';
import { AdminStatusBadge } from '../components/ui/AdminStatusBadge';
import { QrCode } from '../../components/ui/QrCode';
import { ADMIN_LAYOUT } from '../constants/layout';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import { useAuthStore } from '../../stores/authStore';
import { borderRadius, colors, shadows, spacing, typography } from '../../theme';
import type { Event, EventCheckInSource, EventCheckInStatus, User, Chapter, VisitorInvite } from '../../types';
import type { AdminStackParamList } from '../types/admin';
import {
  formatAttendanceDisplay,
  formatAttendanceLocalInput,
  parseAttendanceLocalInput,
  saveEventCheckInRecord,
  setVisitorAttended,
} from '../services/attendanceAdmin';
import { isEventVisibleToChapter } from '../../utils/eventAudience';
import { calculateChapterMeetingPoints } from '../../services/firebase/tournamentScoring';

type Props = StackScreenProps<AdminStackParamList, 'AdminEventAttendance'>;

type AttendanceRow = {
  uid: string;
  name: string;
  phone: string;
  email: string;
  status: EventCheckInStatus;
  recordedAt?: string;
  updatedAt?: string;
  source?: EventCheckInSource;
  user?: User;
  chapterName?: string;
  hasBadge?: boolean;
  hasDressCode?: boolean;
  isSubstitute?: boolean;
};

const STATUS_OPTIONS: Array<{ key: EventCheckInStatus; label: string }> = [
  { key: 'present', label: 'Present' },
  { key: 'late', label: 'Late' },
  { key: 'absent', label: 'Absent' },
];

const STATUS_COLORS: Record<EventCheckInStatus, string> = {
  present: colors.success,
  late: colors.warning,
  absent: colors.error,
};

const SOURCE_COLORS = {
  scanner: colors.info,
  manual: colors.warning,
  self: colors.primary,
} as const;

const isWeb = Platform.OS === 'web';
const LATE_THRESHOLD_MINUTES = 15;

function getEventStartMs(event: Event): number | null {
  const datePart = String(event.date || '').split('T')[0];
  const timePart = String(event.time || '').trim();
  if (!datePart || !timePart) return null;
  const start = new Date(`${datePart}T${timePart}:00`);
  const ms = start.getTime();
  return Number.isNaN(ms) ? null : ms;
}

function computeStatusFromRecordedAt(event: Event, recordedAtIso: string): EventCheckInStatus {
  const startMs = getEventStartMs(event);
  const recordedMs = new Date(recordedAtIso).getTime();
  if (!startMs || Number.isNaN(recordedMs)) return 'present';
  const diff = recordedMs - startMs;
  return diff > LATE_THRESHOLD_MINUTES * 60 * 1000 ? 'late' : 'present';
}

function DatePickerField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [show, setShow] = useState(false);
  const initialDate = value ? new Date(value + 'T00:00:00') : new Date();

  if (isWeb) {
    return (
      <View style={styles.pickerContainer}>
        <Ionicons name="calendar-outline" size={18} color={value ? colors.primary : colors.textTertiary} style={styles.pickerIcon} />
        <input
          type="date"
          value={value}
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
    if (event.type === 'dismissed' || !date) {
      setShow(false);
      return;
    }
    setShow(Platform.OS === 'ios');
    onChange(date.toISOString().split('T')[0]);
  };

  return (
    <View>
      <TouchableOpacity onPress={() => setShow(true)} activeOpacity={0.8} style={styles.pickerContainer}>
        <Ionicons name="calendar-outline" size={18} color={value ? colors.primary : colors.textTertiary} style={styles.pickerIcon} />
        <Text style={{ flex: 1, color: value ? colors.text : colors.textTertiary }}>{value || 'YYYY-MM-DD'}</Text>
      </TouchableOpacity>
      {show ? (
        <DateTimePicker
          value={initialDate}
          mode="date"
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          onChange={handleChange}
        />
      ) : null}
    </View>
  );
}

function TimePickerField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [show, setShow] = useState(false);

  const parseTime = (t: string) => {
    const [h, m] = t.split(':').map(Number);
    const d = new Date();
    if (!Number.isNaN(h) && !Number.isNaN(m)) {
      d.setHours(h);
      d.setMinutes(m);
      d.setSeconds(0);
      d.setMilliseconds(0);
    }
    return d;
  };

  const initialDate = value ? parseTime(value) : new Date();

  if (isWeb) {
    return (
      <View style={styles.pickerContainer}>
        <Ionicons name="time-outline" size={18} color={value ? colors.primary : colors.textTertiary} style={styles.pickerIcon} />
        <input
          type="time"
          value={value}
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
    if (event.type === 'dismissed' || !date) {
      setShow(false);
      return;
    }
    setShow(Platform.OS === 'ios');
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    onChange(`${hh}:${mm}`);
  };

  return (
    <View>
      <TouchableOpacity onPress={() => setShow(true)} activeOpacity={0.8} style={styles.pickerContainer}>
        <Ionicons name="time-outline" size={18} color={value ? colors.primary : colors.textTertiary} style={styles.pickerIcon} />
        <Text style={{ flex: 1, color: value ? colors.text : colors.textTertiary }}>{value || 'HH:MM'}</Text>
      </TouchableOpacity>
      {show ? (
        <DateTimePicker
          value={initialDate}
          mode="time"
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          onChange={handleChange}
        />
      ) : null}
    </View>
  );
}

const UserDetailTimerModal = ({ visible, row, onClose }: { visible: boolean; row: AttendanceRow | null; onClose: () => void }) => {
  const [timerMinutes, setTimerMinutes] = useState('5');
  const [timerSeconds, setTimerSeconds] = useState(0);
  const [isTimerRunning, setIsTimerRunning] = useState(false);
  const [isTimerDone, setIsTimerDone] = useState(false);

  useEffect(() => {
    let interval: ReturnType<typeof setInterval>;
    if (isTimerRunning && timerSeconds > 0) {
      interval = setInterval(() => {
        setTimerSeconds(s => {
          if (s <= 1) {
            setIsTimerRunning(false);
            setIsTimerDone(true);
            return 0;
          }
          return s - 1;
        });
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [isTimerRunning, timerSeconds]);

  useEffect(() => {
    if (visible) {
      setIsTimerRunning(false);
      setIsTimerDone(false);
      setTimerSeconds(0);
      setTimerMinutes('5');
    }
  }, [visible]);

  const handleStart = () => {
    let mins = parseInt(timerMinutes, 10);
    if (isNaN(mins) || mins <= 0) mins = 1;
    if (mins > 30) mins = 30;
    setTimerMinutes(String(mins));
    setTimerSeconds(mins * 60);
    setIsTimerRunning(true);
    setIsTimerDone(false);
  };

  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  if (!row) return null;
  const user = row.user;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={modalStyles.overlay}>
          <TouchableWithoutFeedback>
            <View style={modalStyles.modal}>
              <View style={modalStyles.header}>
                <Text style={modalStyles.title}>User Details</Text>
                <TouchableOpacity onPress={onClose}>
                  <Ionicons name="close" size={24} color={colors.textSecondary} />
                </TouchableOpacity>
              </View>

              <View style={modalStyles.content}>
                <View style={modalStyles.leftPanel}>
                  {user?.photoURL ? (
                    <Image source={{ uri: user.photoURL }} style={modalStyles.profilePic} />
                  ) : (
                    <View style={modalStyles.placeholderPic}>
                      <Ionicons name="person" size={32} color={colors.textTertiary} />
                    </View>
                  )}
                  <View style={modalStyles.infoRow}>
                    <Text style={modalStyles.label}>Name:</Text>
                    <Text style={modalStyles.value}>{row.name}</Text>
                  </View>
                  <View style={modalStyles.infoRow}>
                    <Text style={modalStyles.label}>Contact:</Text>
                    <Text style={modalStyles.value}>{row.phone}</Text>
                  </View>
                  <View style={modalStyles.infoRow}>
                    <Text style={modalStyles.label}>Business Name:</Text>
                    <Text style={modalStyles.value}>{user?.businessName || 'N/A'}</Text>
                  </View>
                  <View style={modalStyles.infoRow}>
                    <Text style={modalStyles.label}>Category:</Text>
                    <Text style={modalStyles.value}>{user?.businessCategory || 'N/A'}</Text>
                  </View>
                  <View style={modalStyles.infoRow}>
                    <Text style={modalStyles.label}>Chapter:</Text>
                    <Text style={modalStyles.value}>{row.chapterName}</Text>
                  </View>
                </View>

                <View style={modalStyles.rightPanel}>
                  <Text style={modalStyles.timerTitle}>Timer</Text>
                  
                  {isTimerDone ? (
                    <View style={modalStyles.timerDoneContainer}>
                      <Text style={modalStyles.timerDoneText}>Time's up!</Text>
                      <View style={modalStyles.timerActionRow}>
                        <TouchableOpacity style={modalStyles.doneBtn} onPress={onClose}>
                          <Text style={modalStyles.doneBtnText}>Done</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={modalStyles.restartBtn} onPress={handleStart}>
                          <Text style={modalStyles.restartBtnText}>Restart</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  ) : isTimerRunning ? (
                    <View style={modalStyles.timerRunningContainer}>
                      <Text style={modalStyles.countdownText}>{formatTime(timerSeconds)}</Text>
                    </View>
                  ) : (
                    <View style={modalStyles.timerSetupContainer}>
                      <View style={modalStyles.inputRow}>
                        <TextInput
                          style={modalStyles.timerInput}
                          value={timerMinutes}
                          onChangeText={(t) => {
                            const val = t.replace(/[^0-9]/g, '');
                            if (val && parseInt(val, 10) > 30) {
                              setTimerMinutes('30');
                            } else {
                              setTimerMinutes(val);
                            }
                          }}
                          keyboardType="numeric"
                          maxLength={2}
                        />
                        <Text style={modalStyles.minLabel}>min</Text>
                      </View>
                      <TouchableOpacity style={modalStyles.startBtn} onPress={handleStart}>
                        <Text style={modalStyles.startBtnText}>Start Timer</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              </View>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
};

const modalStyles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  modal: { width: '100%', maxWidth: 700, backgroundColor: colors.surface, borderRadius: borderRadius.lg, padding: spacing.xl, ...shadows.lg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.lg },
  title: { ...typography.h4, color: colors.text },
  content: { flexDirection: 'row', gap: spacing.xl, flexWrap: 'wrap' },
  leftPanel: { flex: 1, minWidth: 250, borderRightWidth: 1, borderRightColor: colors.borderLight, paddingRight: spacing.xl },
  rightPanel: { flex: 1, minWidth: 250, alignItems: 'center', justifyContent: 'center' },
  profilePic: { width: 80, height: 80, borderRadius: 40, marginBottom: spacing.md },
  placeholderPic: { width: 80, height: 80, borderRadius: 40, backgroundColor: colors.surfaceVariant, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md },
  infoRow: { flexDirection: 'row', marginBottom: spacing.sm },
  label: { ...typography.bodySmallMedium, color: colors.textSecondary, width: 110 },
  value: { ...typography.bodySmall, color: colors.text, flex: 1 },
  timerTitle: { ...typography.h4, color: colors.text, marginBottom: spacing.md },
  timerSetupContainer: { alignItems: 'center' },
  inputRow: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.lg },
  timerInput: { width: 60, height: 44, borderWidth: 1, borderColor: colors.border, borderRadius: borderRadius.md, textAlign: 'center', ...typography.bodyMedium, color: colors.text },
  minLabel: { ...typography.body, color: colors.textSecondary, marginLeft: spacing.sm },
  startBtn: { backgroundColor: colors.primary, paddingHorizontal: spacing.xl, paddingVertical: spacing.md, borderRadius: borderRadius.md },
  startBtnText: { ...typography.bodyMedium, color: colors.textInverse, fontWeight: 'bold' },
  timerRunningContainer: { alignItems: 'center' },
  countdownText: { fontSize: 48, fontWeight: 'bold', color: colors.primary, fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace' },
  timerDoneContainer: { alignItems: 'center' },
  timerDoneText: { ...typography.h4, color: colors.error, marginBottom: spacing.xl },
  timerActionRow: { flexDirection: 'row', gap: spacing.md },
  doneBtn: { backgroundColor: colors.surfaceVariant, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderRadius: borderRadius.md },
  doneBtnText: { ...typography.bodyMedium, color: colors.text },
  restartBtn: { backgroundColor: colors.primary, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderRadius: borderRadius.md },
  restartBtnText: { ...typography.bodyMedium, color: colors.textInverse, fontWeight: 'bold' },
});

const AdminEventAttendanceScreen: React.FC<Props> = ({ navigation, route }) => {
  const { eventId } = route.params;
  const currentAdmin = useAuthStore((s) => s.user);
  const { items: events, loading: eventsLoading } = useRealtimeCollection<Event>('events');
  const { items: users, loading: usersLoading } = useRealtimeCollection<User>('users', 'uid');
  const { items: chapters } = useRealtimeCollection<Chapter>('chapters');
  const { items: allVisitorInvites } = useRealtimeCollection<VisitorInvite>('visitorInvites');
  const eventVisitors = useMemo(
    () => allVisitorInvites.filter((v) => v.eventId === eventId && v.status !== 'rejected'),
    [allVisitorInvites, eventId],
  );
  const [savingVisitorId, setSavingVisitorId] = useState<string | null>(null);
  const toggleVisitorAttended = async (v: VisitorInvite) => {
    setSavingVisitorId(v.id);
    try {
      await setVisitorAttended(v.id, v.status !== 'attended', currentAdmin?.uid);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to update visitor.');
    } finally {
      setSavingVisitorId(null);
    }
  };

  const event = useMemo(
    () => events.find((item) => item.id === eventId) ?? null,
    [eventId, events],
  );

  const [viewingRow, setViewingRow] = useState<AttendanceRow | null>(null);
  const [editingRow, setEditingRow] = useState<AttendanceRow | null>(null);
  const [editStatus, setEditStatus] = useState<EventCheckInStatus>('present');
  const [editDate, setEditDate] = useState('');
  const [editTime, setEditTime] = useState('');
  const [editBadge, setEditBadge] = useState<boolean>(true);
  const [editDressCode, setEditDressCode] = useState<boolean>(true);
  const [editSubstitute, setEditSubstitute] = useState<boolean>(false);
  const [editError, setEditError] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [autoStatusHint, setAutoStatusHint] = useState('');

  const attendanceRows = useMemo<AttendanceRow[]>(() => {
    if (!event) return [];
    const candidateIds = new Set<string>([
      ...(event.attendees || []),
      ...Object.keys(event.attendanceRecords || {}),
      // Members who sent a substitute leave `attendees`; keep them listed so the +500 can be awarded.
      ...Object.entries(event.attendanceDetails || {})
        .filter(([, d]) => d?.status === 'substituted')
        .map(([uid]) => uid),
    ]);

    return Array.from(candidateIds)
      .map((uid) => {
        const record = event.attendanceRecords?.[uid];
        const matchedUser = users.find((user) => user.uid === uid);
        const matchedChapter = chapters.find((c) => c.id === matchedUser?.chapterId);
        return {
          uid,
          name: record?.userName || matchedUser?.name || uid,
          phone: record?.userPhone || matchedUser?.phone || '',
          email: record?.userEmail || matchedUser?.email || '',
          status: record?.status || 'absent',
          recordedAt: record?.recordedAt,
          updatedAt: record?.updatedAt,
          source: record?.source,
          user: matchedUser,
          chapterName: matchedChapter?.name || 'Unknown Chapter',
          hasBadge: record?.hasBadge !== false,
          hasDressCode: record?.hasDressCode !== false,
          isSubstitute:
            record?.isSubstitute === true ||
            (!record && event.attendanceDetails?.[uid]?.status === 'substituted'),
        };
      })
      .sort((a, b) => {
        const aTime = a.recordedAt || '';
        const bTime = b.recordedAt || '';
        if (aTime && bTime) return bTime.localeCompare(aTime);
        if (aTime) return -1;
        if (bTime) return 1;
        return a.name.localeCompare(b.name);
      });
  }, [event, users, chapters]);

  const invitedCount = useMemo(() => {
    if (!event) return 0;
    return users.filter((user) => isEventVisibleToChapter(event, user.chapterId)).length;
  }, [event, users]);

  const rsvpCount = useMemo(() => {
    if (!event?.attendanceDetails) return event?.attendees?.length || 0;
    return Object.values(event.attendanceDetails).filter((d) => d.status === 'attending').length;
  }, [event]);

  const declinedCount = useMemo(() => {
    if (!event?.attendanceDetails) return 0;
    return Object.values(event.attendanceDetails).filter((d) => d.status === 'not_attending').length;
  }, [event]);

  const presentCount = event?.checkedInUsers?.length || 0;
  // Rotating check-in token: a static QR (just the event id) could be rebuilt at home.
  const [checkinToken, setCheckinToken] = useState('');
  useEffect(() => {
    if (!rtdb || !eventId) return;
    let previous = '';
    const rotate = () => {
      const current = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
      update(ref(rtdb, `events/${eventId}/checkinTokens`), { current, previous: previous || null })
        .then(() => setCheckinToken(current))
        .catch(() => {});
      previous = current;
    };
    rotate();
    const timer = setInterval(rotate, 60 * 1000);
    return () => clearInterval(timer);
  }, [eventId]);
  const eventQrValue = checkinToken ? `netconnect:event-checkin:${eventId}:${checkinToken}` : '';

  const openEditModal = (row: AttendanceRow) => {
    setEditingRow(row);
    const local = formatAttendanceLocalInput(row.recordedAt || new Date().toISOString());
    const [datePart, timePart] = local.split('T');
    setEditDate(datePart || '');
    setEditTime(timePart || '');
    setEditStatus(row.status);
    setEditBadge(row.hasBadge !== false);
    setEditDressCode(row.hasDressCode !== false);
    setEditSubstitute(row.isSubstitute === true);
    setEditError('');
    setAutoStatusHint('');
  };

  const handleEditSave = async () => {
    if (!event || !editingRow) return;
    const recordedAt = parseAttendanceLocalInput(`${editDate}T${editTime}`);
    if (!recordedAt) {
      setEditError('Select a valid date and time.');
      return;
    }

    setIsSavingEdit(true);
    setEditError('');
    try {
      const computedStatus = computeStatusFromRecordedAt(event, recordedAt);
      if (editStatus !== 'absent' && computedStatus !== editStatus) {
        setEditStatus(computedStatus);
        setAutoStatusHint(`Recorded time indicates ${computedStatus.toUpperCase()} (auto-adjusted). Click Save again to confirm.`);
        return;
      }

      const nextStatus = editStatus === 'absent' ? 'absent' : computedStatus;
      await saveEventCheckInRecord({
        eventId: event.id,
        user: {
          uid: editingRow.uid,
          name: editingRow.name,
          phone: editingRow.phone,
          email: editingRow.email,
        },
        status: nextStatus,
        recordedAt,
        source: 'manual',
        updatedBy: currentAdmin?.uid,
        hasBadge: editBadge,
        hasDressCode: editDressCode,
        isSubstitute: editSubstitute,
      });
      setEditingRow(null);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unable to update attendance.';
      setEditError(message);
    } finally {
      setIsSavingEdit(false);
    }
  };

  const columns = [
    {
      key: 'name',
      label: 'Member',
      sortable: true,
      width: 220,
      render: (item: AttendanceRow) => (
        <View>
          <Text style={styles.cellTitle}>{item.name}</Text>
          <Text style={styles.cellSubtext}>{item.email || item.uid}</Text>
        </View>
      ),
    },
    {
      key: 'phone',
      label: 'Contact',
      width: 150,
      render: (item: AttendanceRow) => (
        <Text style={styles.cellText}>{item.phone || '—'}</Text>
      ),
    },
    {
      key: 'status',
      label: 'Attendance',
      width: 120,
      render: (item: AttendanceRow) => (
        <AdminStatusBadge
          label={item.status === 'present' ? 'Present' : item.status === 'late' ? 'Late' : 'Absent'}
          color={STATUS_COLORS[item.status]}
        />
      ),
    },
    {
      key: 'recordedAt',
      label: 'Recorded At',
      sortable: true,
      width: 170,
      render: (item: AttendanceRow) => (
        <Text style={styles.cellText}>{formatAttendanceDisplay(item.recordedAt)}</Text>
      ),
    },
    {
      key: 'source',
      label: 'Source',
      width: 110,
      render: (item: AttendanceRow) => (
        item.source ? (
          <AdminStatusBadge
            label={item.source === 'scanner' ? 'QR Scan' : item.source === 'self' ? 'Self' : 'Manual'}
            color={SOURCE_COLORS[item.source]}
          />
        ) : (
          <Text style={styles.cellSubtext}>Pending</Text>
        )
      ),
    },
    {
      key: 'compliance',
      label: 'BBL Badge & Dress',
      width: 160,
      render: (item: AttendanceRow) => {
        if (item.status === 'absent') {
          return <Text style={styles.cellSubtext}>Absent (-2000)</Text>;
        }
        if (item.isSubstitute) {
          return <AdminStatusBadge label="Substitute (+500)" color={colors.info} />;
        }
        const badgeOk = item.hasBadge !== false;
        const dressOk = item.hasDressCode !== false;
        if (badgeOk && dressOk) {
          return <AdminStatusBadge label="Compliant (+1000)" color={colors.success} />;
        }
        const penalties: string[] = [];
        if (!badgeOk) penalties.push('No Badge (-500)');
        if (!dressOk) penalties.push('No Dress (-500)');
        return <AdminStatusBadge label={penalties.join(', ')} color={colors.error} />;
      },
    },
  ];

  if (eventsLoading) {
    return (
      <AdminLayout
        title="Event Attendance"
        activeScreen="AdminEventAttendanceList"
        showBackButton
        onBack={() => navigation.goBack()}
      >
        <View style={styles.emptyState}>
          <Ionicons name="hourglass-outline" size={28} color={colors.textTertiary} />
          <Text style={styles.emptyStateTitle}>Loading attendance</Text>
          <Text style={styles.emptyStateText}>Fetching event and member data.</Text>
        </View>
      </AdminLayout>
    );
  }

  if (!event) {
    return (
      <AdminLayout
        title="Event Attendance"
        activeScreen="AdminEventAttendanceList"
        showBackButton
        onBack={() => navigation.goBack()}
      >
        <View style={styles.emptyState}>
          <Ionicons name="calendar-outline" size={28} color={colors.textTertiary} />
          <Text style={styles.emptyStateTitle}>Event not found</Text>
          <Text style={styles.emptyStateText}>The selected event could not be loaded.</Text>
        </View>
      </AdminLayout>
    );
  }

  return (
    <AdminLayout
      title={`Attendance · ${event.title}`}
      activeScreen="AdminEventAttendanceList"
      showBackButton
      onBack={() => navigation.goBack()}
    >
      <View style={styles.summaryRow}>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Invited</Text>
          <Text style={styles.summaryValue}>{invitedCount}</Text>
          <Text style={styles.summaryHint}>Eligible users</Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>RSVP</Text>
          <Text style={styles.summaryValue}>{rsvpCount}</Text>
          <Text style={styles.summaryHint}>Accepted invites</Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Declined</Text>
          <Text style={styles.summaryValue}>{declinedCount}</Text>
          <Text style={styles.summaryHint}>Declined invites</Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Present</Text>
          <Text style={styles.summaryValue}>{presentCount}</Text>
          <Text style={styles.summaryHint}>Marked present</Text>
        </View>
      </View>

      <View style={styles.qrCard}>
        <View style={styles.qrHeader}>
          <View style={styles.qrTextWrap}>
            <Text style={styles.sectionTitle}>Event Attendance QR</Text>
            <Text style={styles.sectionHint}>
              Show this live QR to attendees. It changes every minute, so screenshots stop working. Keep this screen open during check-in.
            </Text>
          </View>
          <Ionicons name="qr-code-outline" size={22} color={colors.primary} />
        </View>
        <View style={styles.qrCodeWrap}>
          {eventQrValue ? (
            <QrCode value={eventQrValue} size={220} />
          ) : (
            <Text style={styles.sectionHint}>Generating live QR…</Text>
          )}
        </View>
        <Text style={styles.qrMeta}>{event.title}</Text>
        <Text style={styles.qrMetaSub}>{eventId}</Text>
      </View>

      <View style={styles.qrCard}>
        <Text style={styles.sectionTitle}>Visitors ({eventVisitors.length})</Text>
        <Text style={styles.sectionHint}>
          Mark visitors who actually came. Only attended visitors earn the inviter tournament points.
        </Text>
        {eventVisitors.length === 0 ? (
          <Text style={styles.sectionHint}>No visitors invited to this event.</Text>
        ) : (
          eventVisitors.map((v) => {
            const attended = v.status === 'attended';
            return (
              <View key={v.id} style={visitorStyles.row}>
                <View style={visitorStyles.info}>
                  <Text style={visitorStyles.name}>{v.name}{v.businessName ? ` (${v.businessName})` : ''}</Text>
                  <Text style={styles.sectionHint}>Invited by {v.inviterName || 'Member'}</Text>
                </View>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={attended ? `Unmark ${v.name} as attended` : `Mark ${v.name} as attended`}
                  disabled={savingVisitorId === v.id}
                  onPress={() => toggleVisitorAttended(v)}
                  style={[visitorStyles.button, attended && visitorStyles.buttonOn]}
                >
                  <Text style={[visitorStyles.buttonText, attended && visitorStyles.buttonTextOn]}>
                    {savingVisitorId === v.id ? 'Saving…' : attended ? 'Attended ✓' : 'Mark attended'}
                  </Text>
                </TouchableOpacity>
              </View>
            );
          })
        )}
      </View>

      <View style={styles.tableSection}>
        <View style={styles.tableHeader}>
          <View>
            <Text style={styles.sectionTitle}>Attendance Records</Text>
            <Text style={styles.sectionHint}>Users mark attendance themselves from the event QR. You can review and edit any row here later.</Text>
          </View>
        </View>

        <AdminDataTable
          columns={columns}
          data={attendanceRows}
          keyExtractor={(item) => item.uid}
          emptyMessage="No attendees or attendance records yet"
          loading={usersLoading}
          onRowPress={(item) => setViewingRow(item)}
          actions={(item) => (
            <TouchableOpacity onPress={() => openEditModal(item)} activeOpacity={0.7}>
              <Ionicons name="create-outline" size={18} color={colors.primary} />
            </TouchableOpacity>
          )}
        />
      </View>

      <UserDetailTimerModal
        visible={!!viewingRow}
        row={viewingRow}
        onClose={() => setViewingRow(null)}
      />

      <AdminModal
        visible={!!editingRow}
        title={editingRow ? `Edit Attendance · ${editingRow.name}` : 'Edit Attendance'}
        confirmLabel={isSavingEdit ? 'Saving...' : 'Save'}
        onConfirm={handleEditSave}
        onCancel={() => {
          if (isSavingEdit) return;
          setEditingRow(null);
          setEditError('');
        }}
      >
        {editingRow ? (
          <View>
            <AdminDropdownField
              label="Status"
              value={editStatus}
              options={STATUS_OPTIONS}
              onSelect={(value) => {
                setEditStatus(value as EventCheckInStatus);
                if (editError) setEditError('');
              }}
            />
            <Text style={styles.editLabel}>Recorded date</Text>
            <DatePickerField
              value={editDate}
              onChange={(value) => {
                setEditDate(value);
                if (autoStatusHint) setAutoStatusHint('');
                if (editError) setEditError('');
              }}
            />
            <Text style={styles.editLabel}>Recorded time</Text>
            <TimePickerField
              value={editTime}
              onChange={(value) => {
                setEditTime(value);
                if (autoStatusHint) setAutoStatusHint('');
                if (editError) setEditError('');
              }}
            />

            {editStatus !== 'absent' && (
              <View style={styles.complianceSection}>
                <Text style={styles.sectionSubtitle}>BBL Compliance &amp; Penalties</Text>

                <TouchableOpacity
                  style={styles.toggleRow}
                  activeOpacity={0.7}
                  onPress={() => setEditBadge(!editBadge)}
                >
                  <Ionicons
                    name={editBadge ? 'checkbox' : 'square-outline'}
                    size={22}
                    color={editBadge ? colors.success : colors.textTertiary}
                  />
                  <View style={{ marginLeft: 10, flex: 1 }}>
                    <Text style={styles.toggleTitle}>Wearing Member Badge</Text>
                    <Text style={styles.toggleDesc}>
                      {editBadge ? 'Badge worn (No penalty)' : 'Missing Badge: -500 pts penalty'}
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.toggleRow}
                  activeOpacity={0.7}
                  onPress={() => setEditDressCode(!editDressCode)}
                >
                  <Ionicons
                    name={editDressCode ? 'checkbox' : 'square-outline'}
                    size={22}
                    color={editDressCode ? colors.success : colors.textTertiary}
                  />
                  <View style={{ marginLeft: 10, flex: 1 }}>
                    <Text style={styles.toggleTitle}>Meeting Dress Code</Text>
                    <Text style={styles.toggleDesc}>
                      {editDressCode ? 'Compliant dress code (No penalty)' : 'No Dress Code: -500 pts penalty'}
                    </Text>
                  </View>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.toggleRow}
                  activeOpacity={0.7}
                  onPress={() => setEditSubstitute(!editSubstitute)}
                >
                  <Ionicons
                    name={editSubstitute ? 'checkbox' : 'square-outline'}
                    size={22}
                    color={editSubstitute ? colors.primary : colors.textTertiary}
                  />
                  <View style={{ marginLeft: 10, flex: 1 }}>
                    <Text style={styles.toggleTitle}>Substitute Attended</Text>
                    <Text style={styles.toggleDesc}>
                      {editSubstitute ? 'Substitute present (+500 pts)' : 'Regular member attendance (+1000 pts)'}
                    </Text>
                  </View>
                </TouchableOpacity>
              </View>
            )}

            {/* Live Official BBL Score Preview */}
            {(() => {
              const preview = calculateChapterMeetingPoints({
                status: editStatus,
                recordedAt: `${editDate}T${editTime}`,
                hasBadge: editBadge,
                hasDressCode: editDressCode,
                isSubstitute: editSubstitute,
                multiplier: 1.0,
              });
              const isPositive = preview.netPoints >= 0;
              return (
                <View style={[styles.pointsPreviewBox, { borderColor: isPositive ? colors.success : colors.error }]}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={styles.pointsPreviewHeader}>Official BBL Score Impact</Text>
                    <Text style={[styles.pointsPreviewScore, { color: isPositive ? colors.success : colors.error }]}>
                      {preview.netPoints > 0 ? `+${preview.netPoints}` : preview.netPoints} pts
                    </Text>
                  </View>
                  <Text style={styles.pointsPreviewSub}>
                    Base: {preview.basePoints > 0 ? `+${preview.basePoints}` : preview.basePoints}
                    {preview.latePenalty > 0 ? ` · Late Arrival: -${preview.latePenalty}` : ''}
                    {preview.badgePenalty > 0 ? ` · No Badge: -${preview.badgePenalty}` : ''}
                    {preview.dressPenalty > 0 ? ` · No Dress: -${preview.dressPenalty}` : ''}
                  </Text>
                </View>
              );
            })()}

            {editError ? <Text style={styles.errorText}>{editError}</Text> : null}
            {autoStatusHint ? <Text style={styles.hintText}>{autoStatusHint}</Text> : null}
          </View>
        ) : null}
      </AdminModal>
    </AdminLayout>
  );
};

export default AdminEventAttendanceScreen;

const styles = StyleSheet.create({
  pickerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceVariant,
    borderRadius: borderRadius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    minHeight: 52,
    marginBottom: spacing.sm,
  },
  pickerIcon: {
    marginLeft: spacing.lg,
    marginRight: spacing.sm,
  },
  editLabel: {
    ...typography.bodySmallMedium,
    color: colors.text,
    marginBottom: spacing.sm,
    marginTop: spacing.sm,
  },
  hintText: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: spacing.sm,
  },
  summaryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    marginBottom: ADMIN_LAYOUT.sectionGap,
  },
  summaryCard: {
    flex: 1,
    minWidth: 180,
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.borderLight,
    padding: spacing.lg,
    ...shadows.sm,
  },
  summaryLabel: {
    ...typography.captionMedium,
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  summaryValue: {
    ...typography.h2,
    color: colors.text,
    marginTop: spacing.xs,
  },
  summaryHint: {
    ...typography.caption,
    color: colors.textTertiary,
    marginTop: spacing.sm,
  },
  qrCard: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.borderLight,
    padding: spacing.lg,
    marginBottom: ADMIN_LAYOUT.sectionGap,
    ...shadows.sm,
  },
  qrHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: spacing.md,
    marginBottom: spacing.lg,
  },
  qrTextWrap: {
    flex: 1,
  },
  qrCodeWrap: {
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  qrMeta: {
    ...typography.bodySmallMedium,
    color: colors.text,
    textAlign: 'center',
  },
  qrMetaSub: {
    ...typography.caption,
    color: colors.textTertiary,
    textAlign: 'center',
    marginTop: spacing.xs,
  },
  errorText: {
    ...typography.caption,
    color: colors.error,
    marginTop: spacing.sm,
  },
  tableSection: {
    marginBottom: ADMIN_LAYOUT.sectionGap,
  },
  tableHeader: {
    marginBottom: spacing.md,
  },
  sectionTitle: {
    ...typography.h4,
    color: colors.text,
    marginBottom: spacing.xs,
  },
  sectionHint: {
    ...typography.bodySmall,
    color: colors.textSecondary,
  },
  cellTitle: {
    ...typography.bodySmallMedium,
    color: colors.text,
  },
  cellSubtext: {
    ...typography.caption,
    color: colors.textTertiary,
    marginTop: spacing.xs / 2,
  },
  cellText: {
    ...typography.bodySmall,
    color: colors.text,
  },
  emptyState: {
    width: '100%',
    paddingVertical: spacing['4xl'],
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  emptyStateTitle: {
    ...typography.h4,
    color: colors.text,
  },
  emptyStateText: {
    ...typography.body,
    color: colors.textSecondary,
  },
  complianceSection: {
    marginTop: spacing.md,
    marginBottom: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  sectionSubtitle: {
    ...typography.caption,
    fontWeight: '700',
    color: colors.textSecondary,
    marginBottom: spacing.xs,
    textTransform: 'uppercase',
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.xs,
    marginVertical: 2,
  },
  toggleTitle: {
    ...typography.bodySmallMedium,
    fontWeight: '600',
    color: colors.text,
  },
  toggleDesc: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  pointsPreviewBox: {
    marginTop: spacing.sm,
    padding: spacing.sm,
    borderRadius: borderRadius.md,
    backgroundColor: colors.surfaceVariant,
    borderWidth: 1.5,
  },
  pointsPreviewHeader: {
    ...typography.bodySmallMedium,
    fontWeight: '700',
    color: colors.text,
  },
  pointsPreviewScore: {
    ...typography.h3,
    fontWeight: '800',
  },
  pointsPreviewSub: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
});

const visitorStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  info: { flex: 1 },
  name: { ...typography.body, color: colors.text, fontWeight: '600' },
  button: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.primary },
  buttonOn: { backgroundColor: colors.primary },
  buttonText: { ...typography.caption, color: colors.primary, fontWeight: '600' },
  buttonTextOn: { color: '#FFFFFF' },
});
