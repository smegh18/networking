import { AdminDatePickerField } from '../components/ui/AdminDatePickerField';
import React, { useMemo, useState, useEffect } from 'react';
import { Alert, Platform, StyleSheet, Text, TouchableOpacity, View, Image, TextInput, Modal, TouchableWithoutFeedback } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ref, update } from 'firebase/database';
import { rtdb } from '../../../firebase.config';
import { StackScreenProps } from '@react-navigation/stack';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { AdminLayout } from '../components/layout/AdminLayout';
import { AdminDataTable } from '../components/ui/AdminDataTable';
import { AdminDropdownField, AdminFormField } from '../components/ui/AdminFormField';
import { downloadExcelSpreadsheet, type ExcelColumn } from '../../utils/excelExport';
import { useAdminAuth } from '../hooks/useAdminAuth';
import { canAdminDelete } from '../utils/adminRBAC';
import { AdminModal } from '../components/ui/AdminModal';
import { AdminStatusBadge } from '../components/ui/AdminStatusBadge';
import { QrCode } from '../../components/ui/QrCode';
import { ADMIN_LAYOUT } from '../constants/layout';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import { useAdminUsers } from '../hooks/useAdminUsers';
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
  updateVisitorInvite,
  deleteVisitorInvite,
  getEventStartMs,
  computeStatusFromRecordedAt,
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
  /** Answered "not attending" to the invite and has no attendance record. */
  notAttending?: boolean;
  /** Invited (event open to their chapter) but never answered the invite and has no record. */
  noResponse?: boolean;
  /** Member of a chapter the event is not for, who answered or checked in. */
  isGuest?: boolean;
  /** The member's RSVP answer. */
  rsvp?: string;
  substituteName?: string;
  substitutePhone?: string;
};

type ExportRow = {
  type: string;
  name: string;
  chapter: string;
  mobile: string;
  email: string;
  rsvp: string;
  attendance: string;
  recordedAt: string;
  substitute: string;
  invitedBy: string;
};

/** The attendance label shown in the table and the export. */
function attendanceLabel(row: AttendanceRow): string {
  if (row.isSubstitute && !row.recordedAt) return 'Substituted';
  if (row.noResponse) return 'No Response';
  if (row.notAttending) return 'Not Attending';
  return row.status === 'present' ? 'Present' : row.status === 'late' ? 'Late' : 'Absent';
}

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
  const { items: users, loading: usersLoading } = useAdminUsers();
  const { items: chapters } = useRealtimeCollection<Chapter>('chapters');
  const { items: allVisitorInvites } = useRealtimeCollection<VisitorInvite>('visitorInvites');
  const eventVisitors = useMemo(
    () => allVisitorInvites.filter((v) => v.eventId === eventId && v.status !== 'rejected'),
    [allVisitorInvites, eventId],
  );
  const [savingVisitorId, setSavingVisitorId] = useState<string | null>(null);
  const duplicateVisitorIds = useMemo(() => {
    const groups: Record<string, VisitorInvite[]> = {};
    eventVisitors.forEach((v) => {
      const key = String(v.contactNumber || '').replace(/\D/g, '').slice(-10);
      if (key) (groups[key] = groups[key] || []).push(v);
    });
    const ids = new Set<string>();
    Object.values(groups).forEach((group) => {
      if (group.length < 2) return;
      const keep = group.find((v) => v.status === 'attended')
        ?? [...group].sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''))[0];
      group.forEach((v) => { if (v !== keep) ids.add(v.id); });
    });
    return ids;
  }, [eventVisitors]);
  const { user: adminAuthUser, isGlobalAdmin } = useAdminAuth();
  const canDeleteVisitors = canAdminDelete(adminAuthUser, isGlobalAdmin);
  const [editingVisitor, setEditingVisitor] = useState<VisitorInvite | null>(null);
  const [visitorForm, setVisitorForm] = useState({ name: '', businessName: '', contactNumber: '', email: '' });
  const [visitorFormError, setVisitorFormError] = useState('');
  const [deletingVisitor, setDeletingVisitor] = useState<VisitorInvite | null>(null);

  const openVisitorEdit = (v: VisitorInvite) => {
    setEditingVisitor(v);
    setVisitorForm({ name: v.name || '', businessName: v.businessName || '', contactNumber: v.contactNumber || '', email: v.email || '' });
    setVisitorFormError('');
  };

  const saveVisitorEdit = async () => {
    if (!editingVisitor || savingVisitorId) return;
    const name = visitorForm.name.trim();
    const contactNumber = visitorForm.contactNumber.replace(/\D/g, '');
    const email = visitorForm.email.trim().toLowerCase();
    // Same rules as the member's Invite Visitor form.
    if (!name) return setVisitorFormError('Name is required.');
    if (contactNumber.length !== 10) return setVisitorFormError('Enter a valid 10-digit mobile number.');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setVisitorFormError('Enter a valid email or leave it empty.');
    setSavingVisitorId(editingVisitor.id);
    try {
      await updateVisitorInvite(editingVisitor.id, { name, businessName: visitorForm.businessName.trim(), contactNumber, email });
      setEditingVisitor(null);
    } catch (err: any) {
      setVisitorFormError(err?.message || 'Failed to save visitor.');
    } finally {
      setSavingVisitorId(null);
    }
  };

  const confirmVisitorDelete = async () => {
    if (!deletingVisitor || !canDeleteVisitors) return;
    setSavingVisitorId(deletingVisitor.id);
    try {
      await deleteVisitorInvite(deletingVisitor.id);
      setDeletingVisitor(null);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to delete visitor.');
    } finally {
      setSavingVisitorId(null);
    }
  };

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

  // Invited = active members the event is open to (by chapter).
  const invitedUsers = useMemo(
    () => (event ? users.filter((u) => u.isActive !== false && isEventVisibleToChapter(event, u.chapterId)) : []),
    [event, users],
  );

  const allRows = useMemo<AttendanceRow[]>(() => {
    if (!event) return [];
    const candidateIds = new Set<string>([
      ...(event.attendees || []),
      ...Object.keys(event.attendanceRecords || {}),
      // Members who sent a substitute leave `attendees`; keep them listed so the +500 can be awarded.
      ...Object.entries(event.attendanceDetails || {})
        .filter(([, d]) => d?.status === 'substituted' || d?.status === 'not_attending')
        .map(([uid]) => uid),
      // Invited active members who never responded.
      ...invitedUsers.map((u) => u.uid),
    ]);

    return Array.from(candidateIds)
      .map((uid) => {
        const record = event.attendanceRecords?.[uid];
        const detail = event.attendanceDetails?.[uid];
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
          notAttending: !record && event.attendanceDetails?.[uid]?.status === 'not_attending',
          noResponse: !record && !event.attendanceDetails?.[uid]?.status && !(event.attendees || []).includes(uid),
          isGuest: !!matchedUser && !isEventVisibleToChapter(event, matchedUser.chapterId),
          rsvp: detail?.status === 'attending' ? 'Attending'
            : detail?.status === 'not_attending' ? 'Not attending'
            : detail?.status === 'substituted' ? 'Substituted'
            : (event.attendees || []).includes(uid) ? 'Attending' : 'No response',
          ...(detail?.status === 'substituted'
            ? { substituteName: detail.substituteName || '', substitutePhone: detail.substitutePhone || '' }
            : {}),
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
  }, [event, users, chapters, invitedUsers]);

  const exportAttendanceExcel = async () => {
    const memberRow = (r: AttendanceRow, type: string): ExportRow => ({
      type,
      name: r.name,
      chapter: r.chapterName || '',
      mobile: r.phone,
      email: r.email,
      rsvp: r.rsvp || '',
      attendance: attendanceLabel(r),
      recordedAt: r.recordedAt ? formatAttendanceDisplay(r.recordedAt) : '',
      substitute: r.substituteName ? [r.substituteName, r.substitutePhone].filter(Boolean).join(' · ') : '',
      invitedBy: '',
    });
    const data: ExportRow[] = [
      ...attendanceRows.map((r) => memberRow(r, 'Member')),
      ...guestRows.map((r) => memberRow(r, 'Guest Member')),
      ...eventVisitors.map((v) => ({
        type: 'Visitor',
        name: v.businessName ? `${v.name} (${v.businessName})` : v.name,
        chapter: '',
        mobile: v.contactNumber || '',
        email: v.email || '',
        rsvp: '',
        attendance: v.status === 'attended' ? 'Attended' : 'Not attended',
        recordedAt: '',
        substitute: '',
        invitedBy: v.inviterName || '',
      })),
    ];
    const columns: ExcelColumn<ExportRow>[] = [
      { header: 'Type', key: 'type', getValue: (r) => r.type },
      { header: 'Name', key: 'name', getValue: (r) => r.name },
      { header: 'Chapter', key: 'chapter', getValue: (r) => r.chapter },
      { header: 'Mobile', key: 'mobile', getValue: (r) => r.mobile },
      { header: 'Email', key: 'email', getValue: (r) => r.email },
      { header: 'RSVP', key: 'rsvp', getValue: (r) => r.rsvp },
      { header: 'Attendance', key: 'attendance', getValue: (r) => r.attendance },
      { header: 'Checked In At', key: 'recordedAt', getValue: (r) => r.recordedAt },
      { header: 'Substitute', key: 'substitute', getValue: (r) => r.substitute },
      { header: 'Invited By', key: 'invitedBy', getValue: (r) => r.invitedBy },
    ];
    await downloadExcelSpreadsheet({
      filename: `BBCN_Attendance_${(event?.title || 'Event').replace(/[^A-Za-z0-9]+/g, '_')}_${new Date().toISOString().slice(0, 10)}.xls`,
      sheetName: 'Attendance',
      title: `Attendance - ${event?.title || 'Event'}`,
      columns,
      data,
    });
  };

  // Chapter members in the main table; members of other chapters in Guest Members.
  const attendanceRows = useMemo(() => allRows.filter((r) => !r.isGuest), [allRows]);
  const guestRows = useMemo(() => allRows.filter((r) => r.isGuest), [allRows]);

  const invitedCount = invitedUsers.length;

  const rsvpCount = useMemo(() => {
    if (!event?.attendanceDetails) return event?.attendees?.length || 0;
    return Object.values(event.attendanceDetails).filter((d) => d.status === 'attending').length;
  }, [event]);

  const declinedCount = useMemo(() => {
    if (!event?.attendanceDetails) return 0;
    return Object.values(event.attendanceDetails).filter((d) => d.status === 'not_attending').length;
  }, [event]);

  // From the list rows so the cards match the table: present includes late; not-attending is separate.
  const presentCount = attendanceRows.filter((r) => r.status === 'present' || r.status === 'late').length;
  const absentCount = attendanceRows.filter((r) => !r.notAttending && !r.noResponse && !(r.isSubstitute && !r.recordedAt) && r.status === 'absent').length;
  const noResponseCount = attendanceRows.filter((r) => r.noResponse).length;
  const visitorsAttended = eventVisitors.filter((v) => v.status === 'attended').length;
  // Rotating check-in token: a static QR (just the event id) could be rebuilt at home.
  const [checkinToken, setCheckinToken] = useState('');
  // Writing tokens for a deleted event recreates it as a dateless ghost record.
  const eventExists = !!event?.date;
  useEffect(() => {
    if (!rtdb || !eventId || !eventExists) return;
    let previous = '';
    const rotate = () => {
      const current = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
      update(ref(rtdb, `events/${eventId}/checkinTokens`), { current, previous: previous || null })
        .then(() => setCheckinToken(current))
        .catch(() => {});
      previous = current;
    };
    rotate();
    const timer = setInterval(rotate, 5 * 60 * 1000);
    return () => clearInterval(timer);
  }, [eventId, eventExists]);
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

  const handleDateTimeChange = (newDate: string, newTime: string) => {
    setEditDate(newDate);
    setEditTime(newTime);
    if (autoStatusHint) setAutoStatusHint('');
    if (editError) setEditError('');

    if (event && editStatus !== 'absent' && newDate && newTime) {
      const iso = parseAttendanceLocalInput(`${newDate}T${newTime}`);
      if (iso) {
        const computed = computeStatusFromRecordedAt(event, iso);
        setEditStatus(computed);
      }
    }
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
          <Text style={styles.cellSubtext}>{item.isGuest ? `Guest · ${item.chapterName}` : item.email || item.uid}</Text>
          {item.substituteName ? (
            <Text style={styles.cellSubtext}>
              Substitute: {item.substituteName}{item.substitutePhone ? ` · ${item.substitutePhone}` : ''}
            </Text>
          ) : null}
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
          label={attendanceLabel(item)}
          color={item.isSubstitute && !item.recordedAt ? colors.info : item.noResponse ? colors.warning : item.notAttending ? colors.textTertiary : STATUS_COLORS[item.status]}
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
        // Before the absent check: a substitute with no check-in yet has status 'absent'.
        if (item.isSubstitute) {
          return <AdminStatusBadge label="Substitute (+500)" color={colors.info} />;
        }
        if (item.status === 'absent') {
          return <Text style={styles.cellSubtext}>Absent (-2000)</Text>;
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
          <Text style={styles.summaryLabel}>Present</Text>
          <Text style={styles.summaryValue}>{presentCount}</Text>
          <Text style={styles.summaryHint}>Checked in (incl. late)</Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Absent</Text>
          <Text style={styles.summaryValue}>{absentCount}</Text>
          <Text style={styles.summaryHint}>Expected but not checked in</Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Not Attending</Text>
          <Text style={styles.summaryValue}>{declinedCount}</Text>
          <Text style={styles.summaryHint}>Declined the invite</Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>No Response</Text>
          <Text style={styles.summaryValue}>{noResponseCount}</Text>
          <Text style={styles.summaryHint}>Invited, never answered</Text>
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryLabel}>Visitors</Text>
          <Text style={styles.summaryValue}>{eventVisitors.length}</Text>
          <Text style={styles.summaryHint}>{visitorsAttended} attended</Text>
        </View>
      </View>

      <View style={styles.qrCard}>
        <View style={styles.qrHeader}>
          <View style={styles.qrTextWrap}>
            <Text style={styles.sectionTitle}>Event Attendance QR</Text>
            <Text style={styles.sectionHint}>
              Show this live QR to attendees. It changes every 5 minutes, so screenshots stop working. Keep this screen open during check-in.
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
        <View style={visitorStyles.header}>
          <Text style={styles.sectionTitle}>Visitors ({eventVisitors.length})</Text>
        </View>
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
                  {v.contactNumber || v.email ? (
                    <Text style={styles.sectionHint} selectable>
                      {[v.contactNumber && `Mobile: ${v.contactNumber}`, v.email && `Email: ${v.email}`].filter(Boolean).join(' · ')}
                    </Text>
                  ) : null}
                  <Text style={styles.sectionHint}>Invited by {v.inviterName || 'Member'}</Text>
                  {duplicateVisitorIds.has(v.id) ? (
                    <Text style={visitorStyles.duplicate}>Duplicate entry: same number already invited to this event</Text>
                  ) : null}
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
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${v.name}`}
                  disabled={savingVisitorId === v.id}
                  onPress={() => openVisitorEdit(v)}
                  style={visitorStyles.iconButton}
                >
                  <Ionicons name="create-outline" size={18} color={colors.accent} />
                </TouchableOpacity>
                {canDeleteVisitors ? (
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={`Delete ${v.name}`}
                    disabled={savingVisitorId === v.id}
                    onPress={() => setDeletingVisitor(v)}
                    style={visitorStyles.iconButton}
                  >
                    <Ionicons name="trash-outline" size={18} color={colors.error} />
                  </TouchableOpacity>
                ) : null}
              </View>
            );
          })
        )}
      </View>

      <View style={styles.tableSection}>
        <View style={styles.tableHeader}>
          <View style={{ flex: 1 }}>
            <Text style={styles.sectionTitle}>Guest Members ({guestRows.length})</Text>
            <Text style={styles.sectionHint}>Members of other chapters who answered or checked in to this event.</Text>
          </View>
        </View>
        <AdminDataTable
          columns={columns}
          data={guestRows}
          keyExtractor={(item) => item.uid}
          emptyMessage="No guest members for this event"
          loading={usersLoading}
          onRowPress={(item) => setViewingRow(item)}
          actions={(item) => (
            <TouchableOpacity onPress={() => openEditModal(item)} activeOpacity={0.7}>
              <Ionicons name="create-outline" size={18} color={colors.primary} />
            </TouchableOpacity>
          )}
        />
      </View>

      <View style={styles.tableSection}>
        <View style={styles.tableHeader}>
          <View style={{ flex: 1 }}>
            <Text style={styles.sectionTitle}>Attendance Records</Text>
            <Text style={styles.sectionHint}>Users mark attendance themselves from the event QR. You can review and edit any row here later.</Text>
          </View>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Export full event attendance to Excel"
            onPress={exportAttendanceExcel}
            style={visitorStyles.exportButton}
          >
            <Ionicons name="download-outline" size={16} color="#FFFFFF" />
            <Text style={visitorStyles.exportText}>Export Excel</Text>
          </TouchableOpacity>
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
        visible={!!editingVisitor}
        title={editingVisitor ? `Edit Visitor · ${editingVisitor.name}` : 'Edit Visitor'}
        confirmLabel={savingVisitorId && editingVisitor && savingVisitorId === editingVisitor.id ? 'Saving...' : 'Save'}
        onConfirm={saveVisitorEdit}
        onCancel={() => {
          if (savingVisitorId) return;
          setEditingVisitor(null);
        }}
      >
        <AdminFormField label="Name *" value={visitorForm.name} onChangeText={(name) => setVisitorForm((f) => ({ ...f, name }))} />
        <AdminFormField label="Business Name" value={visitorForm.businessName} onChangeText={(businessName) => setVisitorForm((f) => ({ ...f, businessName }))} />
        <AdminFormField label="Mobile *" value={visitorForm.contactNumber} keyboardType="phone-pad" onChangeText={(contactNumber) => setVisitorForm((f) => ({ ...f, contactNumber }))} />
        <AdminFormField label="Email" value={visitorForm.email} keyboardType="email-address" placeholder="Optional" onChangeText={(email) => setVisitorForm((f) => ({ ...f, email }))} />
        {visitorFormError ? <Text style={{ color: colors.error, marginTop: spacing.sm }}>{visitorFormError}</Text> : null}
      </AdminModal>

      <AdminModal
        visible={!!deletingVisitor}
        title="Delete Visitor"
        message={`Delete visitor "${deletingVisitor?.name || ''}" invited by ${deletingVisitor?.inviterName || 'a member'}? This cannot be undone${deletingVisitor?.status === 'attended' ? ', and the inviter loses the points for this visitor' : ''}.`}
        confirmLabel="Delete"
        confirmColor={colors.error}
        onConfirm={confirmVisitorDelete}
        onCancel={() => setDeletingVisitor(null)}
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
                if (autoStatusHint) setAutoStatusHint('');
                if (editError) setEditError('');
              }}
            />
            <Text style={styles.editLabel}>Recorded date</Text>
            <AdminDatePickerField
              value={editDate}
              onChange={(value) => handleDateTimeChange(value, editTime)}
            />
            <Text style={styles.editLabel}>Recorded time</Text>
            <TimePickerField
              value={editTime}
              onChange={(value) => handleDateTimeChange(editDate, value)}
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
                recordedAt: parseAttendanceLocalInput(`${editDate}T${editTime}`) || `${editDate}T${editTime}`,
                hasBadge: editBadge,
                hasDressCode: editDressCode,
                isSubstitute: editSubstitute,
                multiplier: 1.0,
                eventStartTime: event ? getEventStartMs(event) : undefined,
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
    minWidth: 150,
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
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    flexWrap: 'wrap',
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
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, flexWrap: 'wrap' },
  exportButton: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.success, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: borderRadius.md },
  exportText: { ...typography.caption, color: '#FFFFFF', fontWeight: '600' },
  iconButton: { padding: spacing.sm },
  duplicate: { ...typography.caption, color: colors.error, fontWeight: '600', marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border },
  info: { flex: 1 },
  name: { ...typography.body, color: colors.text, fontWeight: '600' },
  button: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: borderRadius.md, borderWidth: 1, borderColor: colors.primary },
  buttonOn: { backgroundColor: colors.primary },
  buttonText: { ...typography.caption, color: colors.primary, fontWeight: '600' },
  buttonTextOn: { color: '#FFFFFF' },
});
