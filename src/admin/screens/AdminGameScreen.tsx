import React, { useEffect, useMemo, useState, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ScrollView,
  TextInput,
  Modal,
  ActivityIndicator,
  Animated,
  Platform,
  Image,
} from 'react-native';
import { StackScreenProps } from '@react-navigation/stack';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker, { type DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { AdminLayout } from '../components/layout/AdminLayout';
import { AdminDataTable } from '../components/ui/AdminDataTable';
import { AdminStatusBadge } from '../components/ui/AdminStatusBadge';
import { AdminKPICard } from '../components/ui/AdminKPICard';
import { AdminModal } from '../components/ui/AdminModal';
import { AdminFormField, AdminDropdownField } from '../components/ui/AdminFormField';
import { AdminSearchableDropdown } from '../components/ui/AdminSearchableDropdown';
import { SearchBar } from '../../components/ui/SearchBar';
import { AdminTimeFilterBar } from '../components/ui/AdminTimeFilterBar';
import { getTimeFilterRange, parseLocalDate, type TimeFilterOption } from '../utils/timeFilter';
import { normalizeTextLower } from '../../utils/helpers';
import { ADMIN_LAYOUT } from '../constants/layout';
import { colors, typography, spacing, borderRadius } from '../../theme';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import { useAdminUsers } from '../hooks/useAdminUsers';
import { useAdminAuth } from '../hooks/useAdminAuth';
import { canAdminDelete } from '../utils/adminRBAC';
import {
  getActiveGameTournament,
  updateGameTournament,
  assignCommissionerToTeams,
  assignMembersToTeam,
  removeMemberFromTeam,
  grantJayThakarMiscPoints,
  reviewGameTwistEntry,
  checkAndProcessEliminationIfDue,
  deleteAndRedistributeTeam,
  removeTeamsAndUnassignMembers,
  JAY_THAKAR_EMAIL,
  JAY_THAKAR_NAME,
} from '../../services/firebase/game';
import { createRecord, updateRecord, removeRecord } from '../../services/firebase/realtimeDb';
import { get, push, ref, update } from 'firebase/database';
import { rtdb } from '../../../firebase.config';
import { downloadExcelSpreadsheet, downloadXmlSpreadsheet, type ExcelColumn } from '../../utils/excelExport';
import {
  recalculateTournamentScores,
  generateTournamentWorkbookXml,
  OFFICIAL_BBL_TEAMS,
  ROLE_MULTIPLIERS,
  isTeamInTournament,
  getMeetingEntryKey,
  type AwardedPointEntry,
  type TeamScoreBreakdown,
  type MemberScoreBreakdown,
} from '../../services/firebase/tournamentScoring';
import type { AdminStackParamList } from '../types/admin';
import type {
  GameTournament,
  GameTeam,
  GameTwist,
  GameTwistEntry,
  GameMiscPointsEvent,
  User,
  Ad,
  Chapter,
  VisitorInvite,
} from '../../types';
import { getChapterName } from '../../utils/chapter';

type Props = StackScreenProps<AdminStackParamList, 'AdminGame'>;

const BBL_POINT_STRUCTURE_IMAGES = [
  {
    id: '1',
    title: 'Page 1 - Point Matrix',
    source: require('../../../assets/bbl_point_structure_1.jpeg'),
  },
  {
    id: '2',
    title: 'Page 2 - Meetings & Misc',
    source: require('../../../assets/bbl_point_structure_2.jpeg'),
  },
];

const isWeb = Platform.OS === 'web';

type StatMetricKey = 'b2b' | 'referrals' | 'totalBusiness' | 'refBusiness' | 'visitors' | 'inductions';

/** "Mobile: … · Email: …" for visitor entries; '' for everything else. */
/** A ledger record moved aside on delete; `data` is the original record, restored to `deletePath`. */
interface LedgerArchiveItem {
  id: string;
  deletePath: string;
  data: unknown;
  entry?: { memberUid?: string; memberName?: string; teamId?: string; teamName?: string; typeLabel?: string; description?: string; awardedPoints?: number; date?: string };
  deletedAt: string;
  deletedBy: string;
}

/** Which value of a ledger entry's source record drives its points (and so can be edited). */
const ledgerEditKind = (path: string): 'business' | 'misc' | 'twist' | 'attendance' | null =>
  /^(business|businesses)\//.test(path) ? 'business'
  : path.startsWith('gameMiscPoints/') ? 'misc'
  : path.startsWith('gameTwistEntries/') ? 'twist'
  : /^events\/[^/]+\/attendanceRecords\//.test(path) ? 'attendance'
  : null;

/** Alert.alert does nothing on react-native-web, where the admin panel runs. */
const notify = (title: string, message: string) =>
  Platform.OS === 'web' ? window.alert(`${title}\n\n${message}`) : Alert.alert(title, message);

/** When a ledger entry happened, in ms; NaN when unknown. */
const entryTimeMs = (entry: { timestamp?: number; date?: string }): number => {
  if (entry.timestamp && !isNaN(entry.timestamp) && entry.timestamp > 0) return entry.timestamp;
  if (!entry.date) return NaN;
  return (parseLocalDate(entry.date) ?? new Date(entry.date)).getTime();
};
const inTimeRange = (entry: { timestamp?: number; date?: string }, range: { startMs: number | null; endMs: number | null }) => {
  if (range.startMs === null && range.endMs === null) return true;
  const ms = entryTimeMs(entry);
  if (isNaN(ms)) return false;
  return (range.startMs === null || ms >= range.startMs) && (range.endMs === null || ms <= range.endMs);
};

const visitorContact = (e: { visitorPhone?: string; visitorEmail?: string }) =>
  [e.visitorPhone && `Mobile: ${e.visitorPhone}`, e.visitorEmail && `Email: ${e.visitorEmail}`].filter(Boolean).join(' · ');

const STAT_METRIC_TITLES: Record<
  StatMetricKey,
  { label: string; icon: keyof typeof Ionicons.glyphMap; color: string; bg: string; subtitle: string }
> = {
  b2b: {
    label: 'B2B Meetings',
    subtitle: '1-to-1 business networking meetings conducted between members',
    icon: 'chatbubbles-outline',
    color: '#2563EB',
    bg: '#DBEAFE',
  },
  referrals: {
    label: 'Referrals',
    subtitle: 'Business referrals given and closed deals completed by members',
    icon: 'swap-horizontal-outline',
    color: '#7C3AED',
    bg: '#F3E8FF',
  },
  totalBusiness: {
    label: 'Total Business',
    subtitle: 'All Inside Business and Referral Business revenue generated',
    icon: 'cash-outline',
    color: '#16A34A',
    bg: '#DCFCE7',
  },
  refBusiness: {
    label: 'Referral Business',
    subtitle: 'Closed business deals sourced via referrals from other members',
    icon: 'trending-up-outline',
    color: '#0D9488',
    bg: '#CCFBF1',
  },
  visitors: {
    label: 'Visitors',
    subtitle: 'Attended business visitors invited to chapter meetings',
    icon: 'eye-outline',
    color: '#D97706',
    bg: '#FEF3C7',
  },
  inductions: {
    label: 'Inductions',
    subtitle: 'New members sponsored and inducted into the chapter',
    icon: 'shield-checkmark-outline',
    color: '#DC2626',
    bg: '#FEE2E2',
  },
};

function formatEntryDateTime(dateStr?: string, timestamp?: number): string {
  let d: Date | null = null;
  if (timestamp && !isNaN(timestamp) && timestamp > 0) {
    d = new Date(timestamp);
  } else if (dateStr) {
    d = new Date(dateStr);
  }
  if (!d || isNaN(d.getTime())) return dateStr || 'N/A';

  const day = d.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const time = d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
  });

  if (d.getHours() === 0 && d.getMinutes() === 0 && d.getSeconds() === 0) {
    return day;
  }
  return `${day}, ${time}`;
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
            fontSize: 14,
            color: value ? '#0F172A' : '#9CA3AF',
            fontFamily: 'inherit',
            padding: '10px 12px 10px 0',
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
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    onChange(`${yyyy}-${mm}-${dd}`);
  };

  return (
    <View>
      <TouchableOpacity onPress={() => setShow(true)} activeOpacity={0.8} style={styles.pickerContainer}>
        <Ionicons name="calendar-outline" size={18} color={value ? colors.primary : colors.textTertiary} style={styles.pickerIcon} />
        <Text style={{ flex: 1, color: value ? colors.text : colors.textTertiary, fontSize: 14 }}>
          {value || 'YYYY-MM-DD'}
        </Text>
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
    const [h, m] = (t || '23:59').split(':').map(Number);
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
            fontSize: 14,
            color: value ? '#0F172A' : '#9CA3AF',
            fontFamily: 'inherit',
            padding: '10px 12px 10px 0',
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
        <Text style={{ flex: 1, color: value ? colors.text : colors.textTertiary, fontSize: 14 }}>
          {value || 'HH:MM'}
        </Text>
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

export const AdminGameScreen: React.FC<Props> = () => {
  const { user: adminUser, isGlobalAdmin, isAdmin } = useAdminAuth();

  const [tournament, setTournament] = useState<GameTournament | null>(null);
  const [selectedTournament, setSelectedTournament] = useState<GameTournament | null>(null);
  const [activeTab, setActiveTab] = useState<'teams' | 'elimination' | 'twists' | 'misc_points'>('teams');

  // Realtime collections
  const { items: allTournaments, loading: tournamentsLoading } = useRealtimeCollection<GameTournament>('gameTournaments');
  const { items: chapters, loading: chaptersLoading } = useRealtimeCollection<Chapter>('chapters');
  const { items: teams, loading: teamsLoading } = useRealtimeCollection<GameTeam>('gameTeams');
  const { items: twists, loading: twistsLoading } = useRealtimeCollection<GameTwist>('gameTwists');
  // Latest released first; older twists have no publishedAt, so fall back to when they were created.
  const sortedTwists = useMemo(
    () => [...twists].sort((a, b) => (b.publishedAt || b.createdAt || '').localeCompare(a.publishedAt || a.createdAt || '')),
    [twists],
  );
  const { items: twistEntries, loading: entriesLoading } = useRealtimeCollection<GameTwistEntry>('gameTwistEntries');
  const { items: miscPoints } = useRealtimeCollection<GameMiscPointsEvent>('gameMiscPoints');
  const { items: allUsers } = useAdminUsers();
  const activeUsers = useMemo(
    () => allUsers.filter((u) => u.isActive !== false && (u.isActive as unknown) !== 'false' && !u.isDummy),
    [allUsers],
  );
  const { items: ads } = useRealtimeCollection<Ad>('ads');
  const { items: visitorInvites } = useRealtimeCollection<VisitorInvite>('visitorInvites');
  const visitorInviteById = useMemo(() => {
    const map: Record<string, VisitorInvite> = {};
    visitorInvites.forEach((v) => {
      map[v.id] = v;
    });
    return map;
  }, [visitorInvites]);
  /** The visitor invite behind a visitor ledger entry (its deletePath is visitorInvites/<id>). */
  const visitorOf = (entry: { deletePath?: string }) =>
    entry.deletePath?.startsWith('visitorInvites/') ? visitorInviteById[entry.deletePath.slice('visitorInvites/'.length)] : undefined;

  // Main screen period: scopes the stat cards and the standings (same filter as Business Transactions).
  const [mainTimeFilter, setMainTimeFilter] = useState<TimeFilterOption>('all');
  const [mainCustomStart, setMainCustomStart] = useState('');
  const [mainCustomEnd, setMainCustomEnd] = useState('');
  const [savingScoreVisibility, setSavingScoreVisibility] = useState(false);

  // Tournaments List View States
  const [tournamentSearch, setTournamentSearch] = useState('');
  const [tournamentStatusFilter, setTournamentStatusFilter] = useState<'all' | 'active' | 'draft' | 'completed'>('all');
  const [createTournamentModalVisible, setCreateTournamentModalVisible] = useState(false);
  const [editingTournamentModal, setEditingTournamentModal] = useState<GameTournament | null>(null);
  const [tournName, setTournName] = useState('');
  const [tournStatus, setTournStatus] = useState<'active' | 'draft' | 'completed'>('active');
  const [tournDeadlineDate, setTournDeadlineDate] = useState('');
  const [tournDeadlineTime, setTournDeadlineTime] = useState('23:59');
  const [tournRules, setTournRules] = useState('Weekly elimination of lowest score team. Points earned from B2B, Referrals, Visitors, and Twists.');
  const [savingTournament, setSavingTournament] = useState(false);
  const [deleteTournamentModal, setDeleteTournamentModal] = useState<GameTournament | null>(null);
  const [deletingTournament, setDeletingTournament] = useState(false);
  const [endTournamentModal, setEndTournamentModal] = useState<GameTournament | null>(null);
  const [endingTournament, setEndingTournament] = useState(false);
  const [reopenTournamentModal, setReopenTournamentModal] = useState<GameTournament | null>(null);
  const [reopeningTournament, setReopeningTournament] = useState(false);

  // Create/Edit Team Modal
  const [teamModalVisible, setTeamModalVisible] = useState(false);
  const [editingTeam, setEditingTeam] = useState<GameTeam | null>(null);
  const [teamName, setTeamName] = useState('');
  const [teamColor, setTeamColor] = useState('#B91C1C');
  const [teamChapterId, setTeamChapterId] = useState('');
  const [teamChapterName, setTeamChapterName] = useState('');
  const [teamTitleSponsorUid, setTeamTitleSponsorUid] = useState('');
  const [teamTitleSponsorName, setTeamTitleSponsorName] = useState('');
  const [teamSponsorUid, setTeamSponsorUid] = useState('');
  const [teamSponsorName, setTeamSponsorName] = useState('');

  // Assign Multi-team Commissioner Modal (Item 35)
  const [commModalVisible, setCommModalVisible] = useState(false);
  const [selectedCommUid, setSelectedCommUid] = useState('');
  const [selectedCommTeamIds, setSelectedCommTeamIds] = useState<string[]>([]);

  // Grant Jay Thakar Misc Points Modal (Item 38)
  const [miscModalVisible, setMiscModalVisible] = useState(false);
  const [miscTargetType, setMiscTargetType] = useState<'team' | 'member'>('team');
  const [miscTargetMemberUids, setMiscTargetMemberUids] = useState<string[]>([]);
  const [miscMemberSearch, setMiscMemberSearch] = useState('');
  const [miscTargetTeamId, setMiscTargetTeamId] = useState('');
  const [miscPointsAmt, setMiscPointsAmt] = useState('50');
  const [miscReason, setMiscReason] = useState('');
  const [grantingMisc, setGrantingMisc] = useState(false);

  // Create Twist Modal (Items 41, 45)
  const [twistModalVisible, setTwistModalVisible] = useState(false);
  const [twistTitle, setTwistTitle] = useState('');
  const [twistDesc, setTwistDesc] = useState('');
  const [twistPoints, setTwistPoints] = useState('100');
  const [twistStatus, setTwistStatus] = useState<'draft' | 'published'>('published');
  const [editingTwistId, setEditingTwistId] = useState<string | null>(null);

  // Team Elimination Deadline Modal
  const [eliminationModalVisible, setEliminationModalVisible] = useState(false);
  const [deadlineDate, setDeadlineDate] = useState('');
  const [deadlineTime, setDeadlineTime] = useState('23:59');
  const [savingDeadline, setSavingDeadline] = useState(false);

  // Manage Team Members / Roster Modal
  const [rosterModalVisible, setRosterModalVisible] = useState(false);
  const [selectedTeamForRoster, setSelectedTeamForRoster] = useState<GameTeam | null>(null);
  const [rosterActiveTab, setRosterActiveTab] = useState<'current' | 'add'>('current');
  const [memberSearchQuery, setMemberSearchQuery] = useState('');
  const [selectedMemberUidsToAdd, setSelectedMemberUidsToAdd] = useState<string[]>([]);
  const [savingRoster, setSavingRoster] = useState(false);

  // Delete Team & Remove Member Modal States
  const [deleteTeamModal, setDeleteTeamModal] = useState<GameTeam | null>(null);
  const [deletingTeam, setDeletingTeam] = useState(false);
  // Delete team: move members (with their points) to the remaining teams (default) or delete only
  const [deleteTeamRedistribute, setDeleteTeamRedistribute] = useState(true);
  const [removingLeftoverTeams, setRemovingLeftoverTeams] = useState(false);
  const [removeMemberTarget, setRemoveMemberTarget] = useState<{
    teamId: string;
    memberUid: string;
    memberName: string;
  } | null>(null);
  const [removingMember, setRemovingMember] = useState(false);

  // Quick Assign Modal
  const [quickAssignModalVisible, setQuickAssignModalVisible] = useState(false);
  const [quickTargetTeamId, setQuickTargetTeamId] = useState('');

  // Team Points Breakdown & Entry Deletion Modal States
  const [pointsModalVisible, setPointsModalVisible] = useState(false);
  const [selectedTeamForPoints, setSelectedTeamForPoints] = useState<GameTeam | null>(null);
  const [teamPointsBreakdown, setTeamPointsBreakdown] = useState<TeamScoreBreakdown | null>(null);
  const [teamScoreBreakdowns, setTeamScoreBreakdowns] = useState<Record<string, TeamScoreBreakdown>>({});
  const [loadingPointsBreakdown, setLoadingPointsBreakdown] = useState(false);
  const [selectedMemberFilterUid, setSelectedMemberFilterUid] = useState<string>('all');
  const [entryToDelete, setEntryToDelete] = useState<AwardedPointEntry | null>(null);
  const [entryToEdit, setEntryToEdit] = useState<AwardedPointEntry | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [editReason, setEditReason] = useState('');
  const [editStatus, setEditStatus] = useState('present');
  const [savingEdit, setSavingEdit] = useState(false);
  const [archiveVisible, setArchiveVisible] = useState(false);
  const [restoringArchiveId, setRestoringArchiveId] = useState<string | null>(null);
  const { items: ledgerArchive } = useRealtimeCollection<LedgerArchiveItem>('gameLedgerArchive');
  const [deletingEntry, setDeletingEntry] = useState(false);

  // Stat Card Drilldown Screen States
  const [selectedStatMetric, setSelectedStatMetric] = useState<StatMetricKey | null>(null);
  const [statTimeFilter, setStatTimeFilter] = useState<TimeFilterOption>('all');
  const [statCustomStart, setStatCustomStart] = useState('');
  const [statCustomEnd, setStatCustomEnd] = useState('');
  const [statChapterFilter, setStatChapterFilter] = useState('');
  const [statTeamFilter, setStatTeamFilter] = useState('');
  const [statMemberFilter, setStatMemberFilter] = useState('');
  const [statSearchQuery, setStatSearchQuery] = useState('');
  const [loadingScores, setLoadingScores] = useState(false);

  // Helper to sync tournament scoring breakdown map
  const updateScoreBreakdownsFromRes = useCallback((res: { teams: TeamScoreBreakdown[] } | null | undefined) => {
    if (res && Array.isArray(res.teams)) {
      const map: Record<string, TeamScoreBreakdown> = {};
      res.teams.forEach((t) => {
        map[t.teamId] = t;
      });
      setTeamScoreBreakdowns(map);
    }
  }, []);

  // BBL Tournament Engine States
  const [rulesModalVisible, setRulesModalVisible] = useState(false);
  const [pointStructureSlideIndex, setPointStructureSlideIndex] = useState(0);
  const isSyncingRef = useRef(false);

  // Background sync: checks & processes team elimination and silently recalculates scores
  const triggerBackgroundSync = useCallback(async () => {
    if (isSyncingRef.current) return;
    isSyncingRef.current = true;
    try {
      // 1. Process elimination if deadline reached
      const elimRes = await checkAndProcessEliminationIfDue();
      if (elimRes.processed) {
        await loadTournament();
        Alert.alert(
          'Elimination Deadline Reached! ⏰',
          `Team "${elimRes.eliminatedTeamName}" had the lowest points at the cutoff deadline and has been eliminated. Its members have been distributed across surviving teams.`,
        );
      }

      // 2. Silently recalculate points across all categories and sync to RTDB
      const scoreRes = await recalculateTournamentScores();
      updateScoreBreakdownsFromRes(scoreRes);
    } catch (err) {
      // Silent error logging for background task to avoid interrupting admin
      console.warn('[BackgroundSync] Error:', err);
    } finally {
      isSyncingRef.current = false;
    }
  }, [updateScoreBreakdownsFromRes]);

  useEffect(() => {
    loadTournament();
    // Sync once on open (and after each admin action). No timer: each sync downloads ~the whole
    // DB twice, and the server's tournamentCycle already runs eliminations/scores on a schedule.
    triggerBackgroundSync();
  }, [triggerBackgroundSync]);

  const loadTournament = async () => {
    const t = await getActiveGameTournament();
    setTournament(t);
    if (t?.weeklyEliminationDeadline) {
      const d = new Date(t.weeklyEliminationDeadline);
      if (!Number.isNaN(d.getTime())) {
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        const hh = String(d.getHours()).padStart(2, '0');
        const min = String(d.getMinutes()).padStart(2, '0');
        setDeadlineDate(`${yyyy}-${mm}-${dd}`);
        setDeadlineTime(`${hh}:${min}`);
      }
    }
  };

  // Keep selectedTournament in sync with realtime collection updates
  useEffect(() => {
    if (selectedTournament) {
      const fresh = allTournaments.find((t) => t.id === selectedTournament.id);
      if (fresh) {
        setSelectedTournament(fresh);
      }
    }
  }, [allTournaments]);

  useEffect(() => {
    if (selectedTournament?.weeklyEliminationDeadline) {
      const d = new Date(selectedTournament.weeklyEliminationDeadline);
      if (!Number.isNaN(d.getTime())) {
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        const hh = String(d.getHours()).padStart(2, '0');
        const min = String(d.getMinutes()).padStart(2, '0');
        setDeadlineDate(`${yyyy}-${mm}-${dd}`);
        setDeadlineTime(`${hh}:${min}`);
      }
    }
  }, [selectedTournament]);

  // Recalculate and populate team stats whenever selected tournament changes
  useEffect(() => {
    if (selectedTournament) {
      setLoadingScores(true);
      recalculateTournamentScores()
        .then((scoreRes) => updateScoreBreakdownsFromRes(scoreRes))
        .catch(() => {})
        .finally(() => setLoadingScores(false));
    }
  }, [selectedTournament?.id, updateScoreBreakdownsFromRes]);

  const openCreateTournamentModal = () => {
    setEditingTournamentModal(null);
    setTournName('');
    setTournStatus('active');
    const defaultDate = new Date();
    defaultDate.setDate(defaultDate.getDate() + 7);
    const yyyy = defaultDate.getFullYear();
    const mm = String(defaultDate.getMonth() + 1).padStart(2, '0');
    const dd = String(defaultDate.getDate()).padStart(2, '0');
    setTournDeadlineDate(`${yyyy}-${mm}-${dd}`);
    setTournDeadlineTime('23:59');
    setTournRules('Weekly elimination of lowest score team. Points earned from B2B, Referrals, Visitors, and Twists.');
    setCreateTournamentModalVisible(true);
  };

  const openEditTournamentModal = (t: GameTournament) => {
    setEditingTournamentModal(t);
    setTournName(t.name || '');
    setTournStatus(t.status || 'active');
    if (t.weeklyEliminationDeadline) {
      const d = new Date(t.weeklyEliminationDeadline);
      if (!Number.isNaN(d.getTime())) {
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        const hh = String(d.getHours()).padStart(2, '0');
        const min = String(d.getMinutes()).padStart(2, '0');
        setTournDeadlineDate(`${yyyy}-${mm}-${dd}`);
        setTournDeadlineTime(`${hh}:${min}`);
      }
    } else {
      setTournDeadlineDate('');
      setTournDeadlineTime('23:59');
    }
    setTournRules(t.rules || '');
    setCreateTournamentModalVisible(true);
  };

  const handleSaveTournament = async () => {
    if (!tournName.trim()) {
      Alert.alert('Required', 'Please enter a tournament name.');
      return;
    }
    setSavingTournament(true);
    try {
      let deadlineIso = '';
      if (tournDeadlineDate) {
        const [yyyy, mm, dd] = tournDeadlineDate.split('-').map(Number);
        const [hh, min] = (tournDeadlineTime || '23:59').split(':').map(Number);
        const d = new Date(yyyy, mm - 1, dd, hh, min);
        if (!Number.isNaN(d.getTime())) {
          deadlineIso = d.toISOString();
        }
      }

      if (editingTournamentModal) {
        const updates: Partial<GameTournament> = {
          name: tournName.trim(),
          status: tournStatus,
          rules: tournRules.trim(),
          weeklyEliminationDeadline: deadlineIso || (null as any),
        };
        await updateRecord(`gameTournaments/${editingTournamentModal.id}`, updates);
        if (selectedTournament?.id === editingTournamentModal.id) {
          setSelectedTournament({ ...selectedTournament, ...updates });
        }
        Alert.alert('Success', `Tournament "${tournName.trim()}" updated.`);
      } else {
        const id = `tournament_${Date.now()}`;
        const newTournament: GameTournament = {
          id,
          name: tournName.trim(),
          status: tournStatus,
          weeklyEliminationDeadline: deadlineIso || (null as any),
          rules: tournRules.trim() || 'Custom elimination deadline set by admin. Points earned from B2B, Referrals, Visitors, and Twists.',
          createdAt: new Date().toISOString(),
        };
        await createRecord(`gameTournaments/${id}`, newTournament);
        Alert.alert('Tournament Created! 🏆', `"${newTournament.name}" has been created.`);
        setSelectedTournament(newTournament);
      }
      setCreateTournamentModalVisible(false);
      setEditingTournamentModal(null);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to save tournament.');
    } finally {
      setSavingTournament(false);
    }
  };

  const handleDeleteTournament = async (t: GameTournament) => {
    try {
      setDeletingTournament(true);
      // Its teams go too, so they don't linger in team counts, scoring or eliminations.
      await removeTeamsAndUnassignMembers(teams.filter((team) => isTeamInTournament(team, t.id)));
      await removeRecord(`gameTournaments/${t.id}`);
      if (selectedTournament?.id === t.id) {
        setSelectedTournament(null);
      }
      setDeleteTournamentModal(null);
      Alert.alert('Tournament Removed', `Tournament "${t.name}" has been deleted.`);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to delete tournament.');
    } finally {
      setDeletingTournament(false);
    }
  };

  const handleConfirmEndTournament = async (t: GameTournament) => {
    try {
      setEndingTournament(true);
      const updates = {
        status: 'completed' as const,
        endDate: new Date().toISOString(),
        weeklyEliminationDeadline: null as any,
      };
      await updateRecord(`gameTournaments/${t.id}`, updates);
      if (selectedTournament?.id === t.id) {
        setSelectedTournament({ ...selectedTournament, ...updates });
      }
      setEndTournamentModal(null);
      setEndingTournament(false);
      triggerBackgroundSync();
      Alert.alert('Tournament Concluded 🏆', `"${t.name}" has ended. Final standings and scores are locked.`);
    } catch (err: any) {
      setEndingTournament(false);
      Alert.alert('Error', err?.message || 'Failed to end tournament.');
    }
  };

  const handleConfirmReopenTournament = async (t: GameTournament) => {
    try {
      setReopeningTournament(true);
      const updates = {
        status: 'active' as const,
        endDate: null as any,
      };
      await updateRecord(`gameTournaments/${t.id}`, updates);
      if (selectedTournament?.id === t.id) {
        setSelectedTournament({ ...selectedTournament, ...updates });
      }
      setReopenTournamentModal(null);
      setReopeningTournament(false);
      triggerBackgroundSync();
      Alert.alert('Tournament Reopened ⚡', `"${t.name}" is now active again.`);
    } catch (err: any) {
      setReopeningTournament(false);
      Alert.alert('Error', err?.message || 'Failed to reopen tournament.');
    }
  };

  const renderEndTournamentModal = () => (
    <AdminModal
      visible={!!endTournamentModal}
      title="End Tournament"
      confirmLabel={endingTournament ? 'Ending...' : 'End Tournament'}
      confirmColor={colors.error}
      onConfirm={() => endTournamentModal && handleConfirmEndTournament(endTournamentModal)}
      onCancel={() => setEndTournamentModal(null)}
    >
      <View style={{ gap: spacing.md, paddingVertical: spacing.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Ionicons name="flag" size={28} color={colors.error} />
          <Text style={{ ...typography.h4, color: colors.text, flex: 1 }}>
            End "{endTournamentModal?.name}"?
          </Text>
        </View>
        <Text style={{ ...typography.bodySmall, color: colors.textSecondary, lineHeight: 20 }}>
          Ending this tournament will mark its status as <Text style={{ fontWeight: '700', color: colors.text }}>Completed</Text> and clear any active elimination deadlines.
          Final team rankings, scores, and twist awards will remain visible to all members.
        </Text>
        <View style={{ backgroundColor: '#FEF2F2', padding: 12, borderRadius: borderRadius.md, borderColor: '#FCA5A5', borderWidth: 1 }}>
          <Text style={{ fontSize: 12, color: '#991B1B', lineHeight: 18 }}>
            💡 You can reopen this tournament at any time if you wish to resume scoring or make adjustments.
          </Text>
        </View>
      </View>
    </AdminModal>
  );

  const renderReopenTournamentModal = () => (
    <AdminModal
      visible={!!reopenTournamentModal}
      title="Reopen Tournament"
      confirmLabel={reopeningTournament ? 'Reopening...' : 'Reopen Tournament'}
      confirmColor={colors.success}
      onConfirm={() => reopenTournamentModal && handleConfirmReopenTournament(reopenTournamentModal)}
      onCancel={() => setReopenTournamentModal(null)}
    >
      <View style={{ gap: spacing.md, paddingVertical: spacing.sm }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Ionicons name="refresh-circle" size={28} color={colors.success} />
          <Text style={{ ...typography.h4, color: colors.text, flex: 1 }}>
            Reopen "{reopenTournamentModal?.name}"?
          </Text>
        </View>
        <Text style={{ ...typography.bodySmall, color: colors.textSecondary, lineHeight: 20 }}>
          Reopening this tournament will switch its status back to <Text style={{ fontWeight: '700', color: colors.success }}>Active</Text>, allowing points, twists, and custom elimination deadlines to be scheduled again.
        </Text>
      </View>
    </AdminModal>
  );

  const openEliminationModal = () => {
    const target = selectedTournament || tournament;
    if (target?.weeklyEliminationDeadline) {
      const d = new Date(target.weeklyEliminationDeadline);
      if (!Number.isNaN(d.getTime())) {
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        const hh = String(d.getHours()).padStart(2, '0');
        const min = String(d.getMinutes()).padStart(2, '0');
        setDeadlineDate(`${yyyy}-${mm}-${dd}`);
        setDeadlineTime(`${hh}:${min}`);
      }
    } else {
      setDeadlineDate('');
      setDeadlineTime('23:59');
    }
    setEliminationModalVisible(true);
  };

  // Filtered teams for active/selected tournament
  const currentTournament = selectedTournament;

  const tournamentTeams = useMemo(() => {
    if (!currentTournament) return [];
    return teams.filter((t) => isTeamInTournament(t, currentTournament.id));
  }, [teams, currentTournament]);

  // Teams whose tournament no longer exists (left behind when a tournament was deleted)
  const leftoverTeams = useMemo(
    () => teams.filter((t) => !allTournaments.some((tour) => isTeamInTournament(t, tour.id))),
    [teams, allTournaments],
  );

  const handleRemoveLeftoverTeams = async () => {
    try {
      setRemovingLeftoverTeams(true);
      await removeTeamsAndUnassignMembers(leftoverTeams);
      Alert.alert('Cleaned up', `Removed ${leftoverTeams.length} team(s) left over from deleted tournaments.`);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to remove leftover teams.');
    } finally {
      setRemovingLeftoverTeams(false);
    }
  };

  // Per-team totals from the point entries inside the main period; null for "All time".
  // Each count matches the engine: one entry per counted item (unique meeting key per team for B2B).
  const periodBreakdown = useMemo(() => {
    if (mainTimeFilter === 'all') return null;
    const range = getTimeFilterRange(mainTimeFilter, mainCustomStart, mainCustomEnd);
    const empty = () => ({ r2rCount: 0, referralsCount: 0, businessGivenAmount: 0, refBusinessAmount: 0, visitorsCount: 0, inductionsCount: 0, points: 0 });
    const byTeam: Record<string, ReturnType<typeof empty>> = {};
    tournamentTeams.forEach((team) => {
      const t = (byTeam[team.id] = empty());
      const seen = new Set<string>();
      const seenMeetings = new Set<string>();
      (teamScoreBreakdowns[team.id]?.awardedEntries || []).forEach((e) => {
        if (seen.has(e.id) || !inTimeRange(e, range)) return;
        seen.add(e.id);
        t.points += Number(e.awardedPoints) || 0;
        if (e.type === 'meeting' || e.typeLabel === 'B2B Meeting') {
          const meetingKey = getMeetingEntryKey(e);
          if (!seenMeetings.has(meetingKey)) {
            seenMeetings.add(meetingKey);
            t.r2rCount += 1;
          }
        }
        else if (e.typeLabel === 'Referral Given') t.referralsCount += 1;
        else if (e.typeLabel === 'Inside Business Given') t.businessGivenAmount += Number(e.rawAmount) || 0;
        else if (e.typeLabel === 'Referral Business Deal') t.refBusinessAmount += Number(e.rawAmount) || 0;
        else if (e.type === 'visitor') t.visitorsCount += 1;
        else if (e.type === 'induction') t.inductionsCount += 1;
      });
    });
    return byTeam;
  }, [mainTimeFilter, mainCustomStart, mainCustomEnd, tournamentTeams, teamScoreBreakdowns]);

  const openStatMetric = (metric: StatMetricKey) => {
    // The detail screen opens on the same period as the main screen.
    setStatTimeFilter(mainTimeFilter);
    setStatCustomStart(mainCustomStart);
    setStatCustomEnd(mainCustomEnd);
    setSelectedStatMetric(metric);
  };

  const scoresHidden = !!selectedTournament?.hideOtherTeamScores;
  const toggleScoreVisibility = async () => {
    if (!selectedTournament || savingScoreVisibility) return;
    setSavingScoreVisibility(true);
    try {
      await updateRecord(`gameTournaments/${selectedTournament.id}`, { hideOtherTeamScores: !scoresHidden });
      setSelectedTournament({ ...selectedTournament, hideOtherTeamScores: !scoresHidden });
    } catch (err: any) {
      notify('Error', err?.message || 'Failed to update score visibility.');
    } finally {
      setSavingScoreVisibility(false);
    }
  };

  // Total Business = inside business + referral business; Referral Business is also shown on its own.
  const getTeamTotalBusiness = (tb?: { businessGivenAmount?: number; refBusinessAmount?: number }) =>
    (tb?.businessGivenAmount || 0) + (tb?.refBusinessAmount || 0);

  // Aggregated stats for the selected tournament
  const tournamentStats = useMemo(() => {
    const uniqueB2BMeetings = new Set<string>();
    const activeRange =
      mainTimeFilter === 'all' ? null : getTimeFilterRange(mainTimeFilter, mainCustomStart, mainCustomEnd);
    let referrals = 0;
    let totalBusiness = 0;
    let refBusiness = 0;
    let visitors = 0;
    let inductions = 0;

    tournamentTeams.forEach((team) => {
      // Count each unique meeting once at the tournament level (not once per participant/team)
      (teamScoreBreakdowns[team.id]?.awardedEntries || []).forEach((e) => {
        if (e.type !== 'meeting') return;
        if (activeRange && !inTimeRange(e, activeRange)) return;
        uniqueB2BMeetings.add(getMeetingEntryKey(e));
      });

      const tb = periodBreakdown ? periodBreakdown[team.id] : teamScoreBreakdowns[team.id];
      if (tb) {
        referrals += tb.referralsCount || 0;
        totalBusiness += getTeamTotalBusiness(tb);
        refBusiness += tb.refBusinessAmount || 0;
        visitors += tb.visitorsCount || 0;
        inductions += tb.inductionsCount || 0;
      }
    });

    return {
      b2b: uniqueB2BMeetings.size,
      referrals,
      totalBusiness,
      refBusiness,
      visitors,
      inductions,
    };
  }, [tournamentTeams, teamScoreBreakdowns, periodBreakdown, mainTimeFilter, mainCustomStart, mainCustomEnd]);

  // Ranked active teams with stats breakdown (for a period: points earned in that period)
  const rankedTeams = useMemo(() => {
    return [...tournamentTeams]
      .map((t) => {
        const tb = periodBreakdown ? periodBreakdown[t.id] : teamScoreBreakdowns[t.id];
        return {
          ...t,
          ...(periodBreakdown ? { points: periodBreakdown[t.id]?.points || 0 } : {}),
          b2b: tb?.r2rCount || 0,
          referrals: tb?.referralsCount || 0,
          totalBusiness: getTeamTotalBusiness(tb),
          refBusiness: tb?.refBusinessAmount || 0,
          visitors: tb?.visitorsCount || 0,
          inductions: tb?.inductionsCount || 0,
        };
      })
      .sort((a, b) => {
        if (a.isEliminated !== b.isEliminated) return a.isEliminated ? 1 : -1;
        return (b.points || 0) - (a.points || 0);
      });
  }, [tournamentTeams, teamScoreBreakdowns, periodBreakdown]);

  // Flattened awarded point entries across all teams in this tournament, enriched with chapter info
  const allTournamentAwardedEntries = useMemo(() => {
    const entries: (AwardedPointEntry & { chapterName: string; chapterId: string })[] = [];
    const seenIds = new Set<string>();

    tournamentTeams.forEach((team) => {
      const tb = teamScoreBreakdowns[team.id];
      if (tb && Array.isArray(tb.awardedEntries)) {
        tb.awardedEntries.forEach((entry) => {
          if (!seenIds.has(entry.id)) {
            seenIds.add(entry.id);
            const member = allUsers.find((u) => u.uid === entry.memberUid);
            const chapterId = member?.chapterId || team.chapterId || '';
            const chapterName =
              member?.chapterName ||
              (chapterId ? chapters.find((c) => c.id === chapterId)?.name : '') ||
              team.chapterName ||
              'General';

            entries.push({
              ...entry,
              chapterId,
              chapterName,
            });
          }
        });
      }
    });

    return entries.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  }, [tournamentTeams, teamScoreBreakdowns, allUsers, chapters]);

  // Entries filtered specifically for the selected stat metric
  const metricEntries = useMemo(() => {
    if (!selectedStatMetric) return [];

    return allTournamentAwardedEntries.filter((entry) => {
      switch (selectedStatMetric) {
        case 'b2b':
          return entry.type === 'meeting';
        case 'referrals':
          return entry.type === 'referral';
        case 'totalBusiness':
          return (
            entry.type === 'business' ||
            entry.typeLabel === 'Referral Business Deal' ||
            (typeof entry.rawAmount === 'number' && entry.rawAmount > 0)
          );
        case 'refBusiness':
          return (
            entry.typeLabel === 'Referral Business Deal' ||
            (entry.type === 'referral' && typeof entry.rawAmount === 'number' && entry.rawAmount > 0)
          );
        case 'visitors':
          return entry.type === 'visitor';
        case 'inductions':
          return entry.type === 'induction';
        default:
          return false;
      }
    });
  }, [allTournamentAwardedEntries, selectedStatMetric]);

  // Filter options for the stat detail screen
  // Who belongs to which team and chapter (same chapter rule as the entries: member's chapter, else
  // the team's). The three filters are linked through these: each one only offers choices that still
  // match the other two selections.
  const statFilterLinks = useMemo(() => {
    const links: Array<{ uid: string; teamId: string; chapterId: string }> = [];
    tournamentTeams.forEach((t) => {
      (t.memberUids || []).forEach((uid) => {
        const u = allUsers.find((x) => x.uid === uid);
        links.push({ uid, teamId: t.id, chapterId: u?.chapterId || t.chapterId || '' });
      });
    });
    metricEntries.forEach((e) => {
      if (e.memberUid) links.push({ uid: e.memberUid, teamId: e.teamId, chapterId: e.chapterId });
    });
    return links;
  }, [tournamentTeams, metricEntries, allUsers]);

  type StatFilterDim = 'chapter' | 'team' | 'member';
  // Links matching every selected filter except `skip` (the dropdown being built).
  const linksMatching = (skip: StatFilterDim, sel = { chapter: statChapterFilter, team: statTeamFilter, member: statMemberFilter }) =>
    statFilterLinks.filter(
      (l) =>
        (skip === 'chapter' || !sel.chapter || l.chapterId === sel.chapter) &&
        (skip === 'team' || !sel.team || l.teamId === sel.team) &&
        (skip === 'member' || !sel.member || l.uid === sel.member),
    );

  const chapterFilterOptions = useMemo(() => {
    const ids = new Set(linksMatching('chapter').map((l) => l.chapterId));
    const list = chapters
      .filter((c) => ids.has(c.id))
      .map((c) => ({ key: c.id, label: c.name || 'Unnamed Chapter' }))
      .sort((a, b) => a.label.localeCompare(b.label));
    return [{ key: '', label: 'All Chapters' }, ...list];
  }, [chapters, statFilterLinks, statTeamFilter, statMemberFilter]);

  const teamFilterOptions = useMemo(() => {
    const ids = new Set(linksMatching('team').map((l) => l.teamId));
    const list = tournamentTeams
      .filter((t) => ids.has(t.id))
      .map((t) => ({ key: t.id, label: t.name }))
      .sort((a, b) => a.label.localeCompare(b.label));
    return [{ key: '', label: 'All Teams' }, ...list];
  }, [tournamentTeams, statFilterLinks, statChapterFilter, statMemberFilter]);

  const memberFilterOptions = useMemo(() => {
    const memberUids = new Set(linksMatching('member').map((l) => l.uid));
    const members = Array.from(memberUids)
      .map((uid) => {
        const u = allUsers.find((x) => x.uid === uid);
        return {
          key: uid,
          label: u?.name ? `${u.name}${u.businessName ? ` (${u.businessName})` : ''}` : uid,
        };
      })
      .sort((a, b) => a.label.localeCompare(b.label));

    return [{ key: '', label: 'All Members' }, ...members];
  }, [statFilterLinks, allUsers, statChapterFilter, statTeamFilter]);

  // Changing one filter clears any other selection that no longer has a matching member.
  const selectStatFilter = (dim: StatFilterDim, value: string) => {
    const sel = { chapter: statChapterFilter, team: statTeamFilter, member: statMemberFilter, [dim]: value };
    const fits = (d: StatFilterDim) =>
      !sel[d] || linksMatching(d, sel).some((l) => (d === 'chapter' ? l.chapterId : d === 'team' ? l.teamId : l.uid) === sel[d]);
    setStatChapterFilter(dim === 'chapter' || fits('chapter') ? sel.chapter : '');
    setStatTeamFilter(dim === 'team' || fits('team') ? sel.team : '');
    setStatMemberFilter(dim === 'member' || fits('member') ? sel.member : '');
  };

  // Filtered metric entries according to Time, Chapter, Team, Member, and Search filters
  const filteredMetricEntries = useMemo(() => {
    const timeRange = getTimeFilterRange(statTimeFilter, statCustomStart, statCustomEnd);

    let filtered = metricEntries.filter((entry) => {
      // 1. Time filter (same behavior as AdminTransactionScreen)
      if (!inTimeRange(entry, timeRange)) return false;

      // 2. Chapter filter
      if (statChapterFilter) {
        if (entry.chapterId !== statChapterFilter && entry.chapterName !== statChapterFilter) {
          return false;
        }
      }

      // 3. Team filter
      if (statTeamFilter) {
        if (entry.teamId !== statTeamFilter) {
          return false;
        }
      }

      // 4. Member filter
      if (statMemberFilter) {
        if (entry.memberUid !== statMemberFilter) {
          return false;
        }
      }

      // 5. Search query
      if (statSearchQuery.trim()) {
        const q = normalizeTextLower(statSearchQuery);
        const matches =
          normalizeTextLower(entry.memberName).includes(q) ||
          normalizeTextLower(entry.teamName).includes(q) ||
          normalizeTextLower(entry.chapterName).includes(q) ||
          normalizeTextLower(entry.description).includes(q) ||
          normalizeTextLower(entry.typeLabel).includes(q);
        if (!matches) return false;
      }

      return true;
    });

    // Deduplicate B2B entries per meeting after filtering so one meeting isn't listed twice
    if (selectedStatMetric === 'b2b') {
      const byMeeting = new Map<string, (typeof filtered)[number]>();
      filtered.forEach((entry) => {
        const key = getMeetingEntryKey(entry);
        const prev = byMeeting.get(key);
        if (!prev || (Number(entry.awardedPoints) || 0) > (Number(prev.awardedPoints) || 0)) {
          byMeeting.set(key, entry);
        }
      });
      filtered = Array.from(byMeeting.values());
    }

    return filtered.sort((a, b) => {
      const ptsA = Number(a.awardedPoints) || 0;
      const ptsB = Number(b.awardedPoints) || 0;
      if (ptsB !== ptsA) {
        return ptsB - ptsA;
      }
      return (b.timestamp || 0) - (a.timestamp || 0);
    });
  }, [
    metricEntries,
    selectedStatMetric,
    statTimeFilter,
    statCustomStart,
    statCustomEnd,
    statChapterFilter,
    statTeamFilter,
    statMemberFilter,
    statSearchQuery,
  ]);

  const metricTotalCount = useMemo(() => {
    if (selectedStatMetric !== 'b2b') return metricEntries.length;
    return new Set(metricEntries.map((e) => getMeetingEntryKey(e))).size;
  }, [metricEntries, selectedStatMetric]);

  const totalMetricAmount = useMemo(() => {
    return filteredMetricEntries.reduce((sum, e) => sum + (Number(e.rawAmount) || 0), 0);
  }, [filteredMetricEntries]);

  const totalMetricPoints = useMemo(() => {
    return filteredMetricEntries.reduce((sum, e) => sum + (Number(e.awardedPoints) || 0), 0);
  }, [filteredMetricEntries]);

  const handleResetStatFilters = () => {
    setStatTimeFilter('all');
    setStatCustomStart('');
    setStatCustomEnd('');
    setStatChapterFilter('');
    setStatTeamFilter('');
    setStatMemberFilter('');
    setStatSearchQuery('');
  };

  const handleExportMetricExcel = async () => {
    if (!selectedStatMetric || !selectedTournament) return;
    const meta = STAT_METRIC_TITLES[selectedStatMetric];
    const isBusiness = selectedStatMetric === 'totalBusiness' || selectedStatMetric === 'refBusiness';

    const excelCols: ExcelColumn[] = [
      {
        header: 'Time / Date',
        key: 'timestamp',
        getValue: (e: any) => formatEntryDateTime(e.date, e.timestamp),
      },
      {
        header: 'Team',
        key: 'teamName',
        getValue: (e: any) => e.teamName || '',
      },
      {
        header: 'Chapter',
        key: 'chapterName',
        getValue: (e: any) => e.chapterName || '',
      },
      {
        header: 'Member',
        key: 'memberName',
        getValue: (e: any) => e.memberName || '',
      },
      ...(selectedStatMetric === 'visitors'
        ? [
            { header: 'Visitor Name', key: 'visitorName', getValue: (e: any) => visitorOf(e)?.name || e.description || '' },
            { header: 'Visitor Business', key: 'visitorBusiness', getValue: (e: any) => visitorOf(e)?.businessName || '' },
            { header: 'Mobile Number', key: 'visitorPhone', getValue: (e: any) => e.visitorPhone || visitorOf(e)?.contactNumber || '' },
            {
              header: 'Presence',
              key: 'visitorPresence',
              getValue: (e: any) => ((visitorOf(e)?.status ?? 'attended') === 'attended' ? 'Present' : 'Not present'),
            },
            { header: 'Event', key: 'visitorEvent', getValue: (e: any) => visitorOf(e)?.eventTitle || '' },
          ]
        : [{
            header: 'Details / Description',
            key: 'description',
            getValue: (e: any) => e.description || '',
          }]),
    ];

    if (isBusiness) {
      excelCols.push({
        header: 'Amount (INR)',
        key: 'rawAmount',
        type: 'Number',
        getValue: (e: any) => Number(e.rawAmount) || 0,
        includeInTotal: true,
        totalFormula: 'SUM',
      });
    }

    excelCols.push({
      header: 'Points',
      key: 'awardedPoints',
      type: 'Number',
      getValue: (e: any) => Number(e.awardedPoints) || 0,
      includeInTotal: true,
      totalFormula: 'SUM',
    });

    await downloadExcelSpreadsheet({
      filename: `BBC_Tournament_${selectedStatMetric}_${new Date().toISOString().slice(0, 10)}.xls`,
      sheetName: meta.label.slice(0, 31),
      title: `${selectedTournament.name} - ${meta.label} Report`,
      columns: excelCols,
      data: filteredMetricEntries,
      includeSummaryRow: true,
    });
  };

  // Columns for the stat table in the drilldown view
  const statTableColumns = useMemo(() => {
    const isBusinessMetric = selectedStatMetric === 'totalBusiness' || selectedStatMetric === 'refBusiness';

    const cols: any[] = [
      {
        key: 'timestamp',
        label: 'Time / Date',
        sortable: true,
        width: 160,
        render: (item: any) => (
          <View>
            <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>
              {formatEntryDateTime(item.date, item.timestamp)}
            </Text>
          </View>
        ),
      },
      {
        key: 'teamName',
        label: 'Team',
        sortable: true,
        width: 140,
        render: (item: any) => {
          const team = teams.find((t) => t.id === item.teamId);
          const teamColor = team?.color || '#2563EB';
          return (
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                backgroundColor: teamColor + '18',
                paddingHorizontal: 8,
                paddingVertical: 4,
                borderRadius: borderRadius.md,
                alignSelf: 'flex-start',
                borderWidth: 1,
                borderColor: teamColor + '40',
              }}
            >
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: teamColor }} />
              <Text style={{ fontSize: 12, fontWeight: '700', color: teamColor }}>
                {item.teamName || 'Team'}
              </Text>
            </View>
          );
        },
      },
      {
        key: 'chapterName',
        label: 'Chapter',
        sortable: true,
        width: 130,
        render: (item: any) => (
          <View
            style={{
              backgroundColor: '#F1F5F9',
              paddingHorizontal: 8,
              paddingVertical: 3,
              borderRadius: borderRadius.sm,
              alignSelf: 'flex-start',
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: '600', color: colors.textSecondary }}>
              {item.chapterName || 'General'}
            </Text>
          </View>
        ),
      },
      {
        key: 'memberName',
        label: 'Member',
        sortable: true,
        width: 180,
        render: (item: any) => {
          const member = allUsers.find((u) => u.uid === item.memberUid);
          return (
            <View>
              <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                {item.memberName || 'Member'}
              </Text>
              {member?.businessName ? (
                <Text style={{ fontSize: 11, color: colors.textSecondary }}>
                  {member.businessName}
                </Text>
              ) : null}
            </View>
          );
        },
      },
      ...(selectedStatMetric === 'visitors'
        ? [
            {
              key: 'visitorName',
              label: 'Visitor Name',
              width: 190,
              render: (item: any) => {
                const v = visitorOf(item);
                return (
                  <View>
                    <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>{v?.name || item.description}</Text>
                    {v?.businessName ? <Text style={{ fontSize: 11, color: colors.textSecondary }}>{v.businessName}</Text> : null}
                  </View>
                );
              },
            },
            {
              key: 'visitorPhone',
              label: 'Mobile Number',
              width: 140,
              render: (item: any) => (
                <Text style={{ fontSize: 13, color: colors.text }} selectable>{item.visitorPhone || visitorOf(item)?.contactNumber || '—'}</Text>
              ),
            },
            {
              key: 'visitorPresence',
              label: 'Presence',
              width: 120,
              render: (item: any) => {
                // Only attended visitors earn a point entry; the invite's live status is shown when found.
                const present = (visitorOf(item)?.status ?? 'attended') === 'attended';
                return <AdminStatusBadge label={present ? 'Present' : 'Not present'} color={present ? colors.success : colors.error} />;
              },
            },
            {
              key: 'visitorEvent',
              label: 'Event',
              width: 180,
              render: (item: any) => (
                <Text style={{ fontSize: 12, color: colors.textSecondary }}>{visitorOf(item)?.eventTitle || '—'}</Text>
              ),
            },
          ]
        : [{
        key: 'description',
        label: 'Details / Description',
        width: 270,
        render: (item: any) => (
          <View>
            <Text style={{ fontSize: 13, color: colors.text }} numberOfLines={2}>
              {item.description}
            </Text>
            {visitorContact(item) ? (
              <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 2 }} selectable>
                {visitorContact(item)}
              </Text>
            ) : null}
            {item.typeLabel ? (
              <Text style={{ fontSize: 11, color: colors.textTertiary, marginTop: 2 }}>
                {item.typeLabel}
              </Text>
            ) : null}
          </View>
        ),
      }]),
    ];

    if (isBusinessMetric) {
      cols.push({
        key: 'rawAmount',
        label: 'Amount (₹)',
        sortable: true,
        width: 140,
        render: (item: any) => (
          <Text style={{ fontSize: 13, fontWeight: '800', color: '#16A34A' }}>
            ₹{Number(item.rawAmount || 0).toLocaleString('en-IN')}
          </Text>
        ),
      });
    }

    cols.push({
      key: 'awardedPoints',
      label: 'Points',
      sortable: true,
      width: 110,
      render: (item: any) => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Text style={{ fontSize: 13, fontWeight: '800', color: colors.primary }}>
            {item.awardedPoints}
          </Text>
          {item.multiplier && item.multiplier !== 1 ? (
            <Text style={{ fontSize: 10, color: colors.textTertiary }}>
              ({item.multiplier}x)
            </Text>
          ) : null}
        </View>
      ),
    });

    if (canAdminDelete(adminUser, isGlobalAdmin)) {
      cols.push({
        key: 'actions',
        label: 'Actions',
        width: 90,
        render: (item: any) =>
          item.canDelete ? (
            <TouchableOpacity
              onPress={() => setEntryToDelete(item)}
              style={styles.deleteEntryBtn}
              activeOpacity={0.7}
            >
              <Ionicons name="trash-outline" size={13} color={colors.error} />
              <Text style={styles.deleteEntryBtnText}>Delete</Text>
            </TouchableOpacity>
          ) : null,
      });
    }

    return cols;
  }, [selectedStatMetric, teams, allUsers, adminUser, isGlobalAdmin]);

  // Filtered twists for active/selected tournament
  const tournamentTwists = useMemo(() => {
    if (!currentTournament) return [];
    return twists.filter(
      (tw) => tw.tournamentId === currentTournament.id || (!tw.tournamentId && currentTournament.id === 'bbcn_cup_2026')
    );
  }, [twists, currentTournament]);

  const tournamentTwistIds = useMemo(() => new Set(tournamentTwists.map((t) => t.id)), [tournamentTwists]);

  const tournamentTwistEntries = useMemo(() => {
    return twistEntries.filter((e) => tournamentTwistIds.has(e.twistId));
  }, [twistEntries, tournamentTwistIds]);

  const tournamentTeamIds = useMemo(() => new Set(tournamentTeams.map((t) => t.id)), [tournamentTeams]);

  const tournamentMiscPoints = useMemo(() => {
    return miscPoints.filter((m) => !m.teamId || tournamentTeamIds.has(m.teamId));
  }, [miscPoints, tournamentTeamIds]);

  // Open Create Team Modal
  const openCreateTeamModal = () => {
    setEditingTeam(null);
    setTeamName('');
    setTeamColor('#B91C1C');
    setTeamChapterId('');
    setTeamChapterName('');
    setTeamTitleSponsorUid('');
    setTeamTitleSponsorName('');
    setTeamSponsorUid('');
    setTeamSponsorName('');
    setTeamModalVisible(true);
  };

  // Open Edit Team Modal
  const openEditTeamModal = (team: GameTeam) => {
    setEditingTeam(team);
    setTeamName(team.name || '');
    setTeamColor(team.color || '#B91C1C');
    setTeamChapterId(team.chapterId || '');
    const chName = team.chapterName || (team.chapterId ? getChapterName(team.chapterId, chapters) : '');
    setTeamChapterName(chName);
    setTeamTitleSponsorUid(team.titleSponsorUid || '');
    setTeamTitleSponsorName(team.titleSponsorName || '');
    setTeamSponsorUid(team.sponsorUid || '');
    setTeamSponsorName(team.sponsorName || '');
    setTeamModalVisible(true);
  };

  // Chapter options for team creation
  const chapterOptions = useMemo(() => [
    { key: '', label: 'Select Chapter *' },
    ...chapters.map((c) => ({
      key: c.id,
      label: c.name,
    })),
  ], [chapters]);

  // Active members strictly from the selected team's chapter
  const chapterMembers = useMemo(() => {
    if (!teamChapterId) return [];
    return activeUsers.filter((u) => u.chapterId === teamChapterId);
  }, [activeUsers, teamChapterId]);

  // Title Sponsor options (from chapter only)
  const titleSponsorOptions = useMemo(() => [
    { key: '', label: 'None (No Title Sponsor)' },
    ...chapterMembers.map((u) => ({
      key: u.uid,
      label: `${u.name}${u.businessName ? ` (${u.businessName})` : ''}`,
    })),
  ], [chapterMembers]);

  // Team Sponsor options (from chapter only)
  const teamSponsorOptions = useMemo(() => [
    { key: '', label: 'None (No Team Sponsor)' },
    ...chapterMembers.map((u) => ({
      key: u.uid,
      label: `${u.name}${u.businessName ? ` (${u.businessName})` : ''}`,
    })),
  ], [chapterMembers]);

  // Active advertisement banner options for Title Sponsor
  const adOptions = useMemo(() => [
    { key: '', label: 'None (No linked Ad banner)' },
    ...ads.map((a) => ({
      key: a.id,
      label: `${a.title || a.businessName || 'Ad'}${a.businessName ? ` (${a.businessName})` : ''} - [${a.sponsorType || a.placement || 'Banner'}]`,
    })),
  ], [ads]);

  // Handle Chapter selection
  const handleSelectChapter = (chId: string) => {
    setTeamChapterId(chId);
    const found = chapters.find((c) => c.id === chId);
    setTeamChapterName(found ? found.name : '');
    // Reset sponsors if they don't belong to the newly selected chapter
    if (teamTitleSponsorUid) {
      const u = allUsers.find((x) => x.uid === teamTitleSponsorUid);
      if (!u || u.chapterId !== chId) {
        setTeamTitleSponsorUid('');
        setTeamTitleSponsorName('');
      }
    }
    if (teamSponsorUid) {
      const u = allUsers.find((x) => x.uid === teamSponsorUid);
      if (!u || u.chapterId !== chId) {
        setTeamSponsorUid('');
        setTeamSponsorName('');
      }
    }
  };

  // When title sponsor is selected from dropdown
  const handleSelectTitleSponsor = (uid: string) => {
    setTeamTitleSponsorUid(uid);
    if (!uid) {
      setTeamTitleSponsorName('');
    } else {
      const selected = allUsers.find((u) => u.uid === uid);
      if (selected) {
        setTeamTitleSponsorName(selected.businessName ? `${selected.name} (${selected.businessName})` : selected.name);
      } else {
        setTeamTitleSponsorName('');
      }
    }
  };

  // When sponsor is selected from dropdown
  const handleSelectSponsor = (uid: string) => {
    setTeamSponsorUid(uid);
    if (!uid) {
      setTeamSponsorName('');
    } else {
      const selected = allUsers.find((u) => u.uid === uid);
      if (selected) {
        setTeamSponsorName(selected.businessName ? `${selected.name} (${selected.businessName})` : selected.name);
      } else {
        setTeamSponsorName('');
      }
    }
  };

  // Create or Update Team
  const handleSaveTeam = async () => {
    if (!teamName.trim()) {
      Alert.alert('Required', 'Please enter a team name.');
      return;
    }
    if (!teamChapterId.trim()) {
      Alert.alert('Required', 'Please select a Chapter. All members and sponsors must be from the same chapter.');
      return;
    }

    try {
      if (editingTeam) {
        const updatedTeam: Partial<GameTeam> = {
          name: teamName.trim(),
          color: teamColor,
          chapterId: teamChapterId.trim(),
          chapterName: teamChapterName.trim() || undefined,
          titleSponsorName: teamTitleSponsorName.trim() || undefined,
          titleSponsorUid: teamTitleSponsorUid.trim() || undefined,
          sponsorName: teamSponsorName.trim() || undefined,
          sponsorUid: teamSponsorUid.trim() || undefined,
        };

        await updateRecord(`gameTeams/${editingTeam.id}`, updatedTeam);

        if (teamTitleSponsorUid.trim()) {
          await updateRecord(`users/${teamTitleSponsorUid.trim()}`, {
            gameRole: 'title_sponsor',
          });
        }
        if (teamSponsorUid.trim()) {
          await updateRecord(`users/${teamSponsorUid.trim()}`, {
            gameRole: 'team_sponsor',
          });
        }

        setTeamModalVisible(false);
        setEditingTeam(null);
        triggerBackgroundSync();
        Alert.alert('Success', `Team "${teamName.trim()}" updated successfully.`);
      } else {
        const teamId = `team_${Date.now()}`;
        const newTeam: GameTeam = {
          id: teamId,
          tournamentId: currentTournament?.id || 'bbcn_cup_2026',
          name: teamName.trim(),
          color: teamColor,
          chapterId: teamChapterId.trim(),
          chapterName: teamChapterName.trim() || undefined,
          titleSponsorName: teamTitleSponsorName.trim() || undefined,
          titleSponsorUid: teamTitleSponsorUid.trim() || undefined,
          sponsorName: teamSponsorName.trim() || undefined,
          sponsorUid: teamSponsorUid.trim() || undefined,
          memberUids: [],
          points: 0,
          isEliminated: false,
          createdAt: new Date().toISOString(),
        };

        await createRecord(`gameTeams/${teamId}`, newTeam);

        if (teamTitleSponsorUid.trim()) {
          await updateRecord(`users/${teamTitleSponsorUid.trim()}`, {
            gameRole: 'title_sponsor',
          });
        }
        if (teamSponsorUid.trim()) {
          await updateRecord(`users/${teamSponsorUid.trim()}`, {
            gameRole: 'team_sponsor',
          });
        }

        setTeamModalVisible(false);
        setTeamName('');
        setTeamChapterId('');
        setTeamChapterName('');
        setTeamTitleSponsorUid('');
        setTeamTitleSponsorName('');
        setTeamSponsorUid('');
        setTeamSponsorName('');

        openManageMembersModal(newTeam);
        triggerBackgroundSync();
        Alert.alert(
          'Team Created! 🎉',
          `Team "${newTeam.name}" has been created for chapter "${newTeam.chapterName || 'Selected Chapter'}". You can now enroll members from this chapter below.`
        );
      }
    } catch {
      Alert.alert('Error', editingTeam ? 'Failed to update team.' : 'Failed to create team.');
    }
  };

  // User to Team mapping to determine team assignment
  const userToTeamMap = useMemo(() => {
    const map: Record<string, { teamId: string; teamName: string }> = {};
    teams.forEach((t) => {
      if (Array.isArray(t.memberUids)) {
        t.memberUids.forEach((uid) => {
          map[uid] = { teamId: t.id, teamName: t.name };
        });
      }
    });
    allUsers.forEach((u) => {
      if (u.gameTeamId && !map[u.uid]) {
        const found = teams.find((t) => t.id === u.gameTeamId);
        if (found) {
          map[u.uid] = { teamId: found.id, teamName: found.name };
        }
      }
    });
    return map;
  }, [teams, allUsers]);

  // Current modal team in sync with realtime collection
  const currentModalTeam = useMemo(() => {
    if (!selectedTeamForRoster) return null;
    return teams.find((t) => t.id === selectedTeamForRoster.id) || selectedTeamForRoster;
  }, [teams, selectedTeamForRoster]);

  // Current enrolled members in selected team
  const currentTeamMembers = useMemo(() => {
    if (!currentModalTeam || !Array.isArray(currentModalTeam.memberUids)) return [];
    return allUsers.filter((u) => currentModalTeam.memberUids.includes(u.uid));
  }, [allUsers, currentModalTeam]);

  // Available active members to add to selected team (filtered strictly by team's chapter)
  const availableMembersToAdd = useMemo(() => {
    const q = memberSearchQuery.trim().toLowerCase();
    const enrolledUids = new Set(currentModalTeam?.memberUids || []);
    const teamChapter = currentModalTeam?.chapterId;

    const filtered = activeUsers.filter((u) => {
      // Must belong to the team's chapter (if team has chapterId)
      if (teamChapter && u.chapterId !== teamChapter) return false;
      if (enrolledUids.has(u.uid)) return false;
      if (!q) return true;
      const name = (u.name || '').toLowerCase();
      const bName = (u.businessName || '').toLowerCase();
      const email = (u.email || '').toLowerCase();
      return name.includes(q) || bName.includes(q) || email.includes(q);
    });

    // Unassigned members first, then members in other teams
    return filtered.sort((a, b) => {
      const aInOther = !!userToTeamMap[a.uid] && userToTeamMap[a.uid].teamId !== currentModalTeam?.id;
      const bInOther = !!userToTeamMap[b.uid] && userToTeamMap[b.uid].teamId !== currentModalTeam?.id;
      if (aInOther === bInOther) return (a.name || '').localeCompare(b.name || '');
      return aInOther ? 1 : -1;
    });
  }, [activeUsers, currentModalTeam, memberSearchQuery, userToTeamMap]);

  // Open Roster modal for a specific team
  const openManageMembersModal = (team: GameTeam) => {
    setSelectedTeamForRoster(team);
    setRosterActiveTab('current');
    setMemberSearchQuery('');
    setSelectedMemberUidsToAdd([]);
    setRosterModalVisible(true);
  };

  // Open Quick Assign modal from header
  const openQuickAssignModal = () => {
    if (teams.length === 0) {
      Alert.alert('No Teams', 'Please create at least one team first.');
      return;
    }
    const defaultTeam = selectedTeamForRoster || teams[0];
    setQuickTargetTeamId(defaultTeam.id);
    setSelectedTeamForRoster(defaultTeam);
    setRosterActiveTab('add');
    setMemberSearchQuery('');
    setSelectedMemberUidsToAdd([]);
    setRosterModalVisible(true);
  };

  // Remove a member from a team
  const handleRemoveMember = (teamId: string, memberUid: string, memberName: string) => {
    setRemoveMemberTarget({ teamId, memberUid, memberName });
  };

  const confirmRemoveMember = async () => {
    if (!removeMemberTarget) return;
    const { teamId, memberUid } = removeMemberTarget;
    setRemovingMember(true);
    try {
      await removeMemberFromTeam(teamId, memberUid);
      setRemoveMemberTarget(null);
      triggerBackgroundSync();
    } catch {
      setRemoveMemberTarget(null);
    } finally {
      setRemovingMember(false);
    }
  };

  // Delete an entire tournament team and redistribute members & points (same as team elimination)
  const confirmDeleteTeam = async () => {
    if (!deleteTeamModal) return;
    const teamToDelete = deleteTeamModal;
    setDeletingTeam(true);
    try {
      const res = await deleteAndRedistributeTeam(teamToDelete.id, deleteTeamRedistribute);
      setDeleteTeamModal(null);
      await triggerBackgroundSync();
      Alert.alert(
        deleteTeamRedistribute ? 'Team Deleted & Members Distributed! 🔄' : 'Team Deleted',
        deleteTeamRedistribute
          ? `Team "${teamToDelete.name}" was deleted. ${res.distributedMembers.length} member(s) moved to other teams, each taking their points with them.`
          : `Team "${teamToDelete.name}" was deleted. Its members are now unassigned and can be added to other teams.`,
      );
    } catch (err: any) {
      console.error('Failed to delete team:', err);
      Alert.alert('Error', err?.message || 'Failed to delete team.');
    } finally {
      setDeletingTeam(false);
    }
  };

  // Open Team Points Breakdown Modal
  const openTeamPointsModal = async (team: GameTeam) => {
    setSelectedTeamForPoints(team);
    setSelectedMemberFilterUid('all');
    setPointsModalVisible(true);
    setLoadingPointsBreakdown(true);
    try {
      const res = await recalculateTournamentScores();
      updateScoreBreakdownsFromRes(res);
      const tb = res.teams.find((t) => t.teamId === team.id);
      setTeamPointsBreakdown(tb || null);
    } catch (err) {
      console.error('Failed to load team points breakdown:', err);
    } finally {
      setLoadingPointsBreakdown(false);
    }
  };

  // Recalculate scores and refresh the open team ledger after a change to a source record.
  const refreshLedgerAfterChange = async () => {
    await triggerBackgroundSync();
    const res = await recalculateTournamentScores();
    updateScoreBreakdownsFromRes(res);
    if (selectedTeamForPoints) {
      const updatedTb = res.teams.find((t) => t.teamId === selectedTeamForPoints.id);
      setTeamPointsBreakdown(updatedTb || null);
    }
  };

  // Confirm delete of an individual point-earning activity entry: the source record is moved to
  // gameLedgerArchive in the same atomic write, so it can be restored later.
  const handleConfirmDeleteEntry = async () => {
    if (!entryToDelete) return;
    setDeletingEntry(true);
    try {
      const path = entryToDelete.deletePath;
      const snap = await get(ref(rtdb, path));
      if (!snap.exists()) throw new Error('The record behind this entry no longer exists.');
      const archiveKey = push(ref(rtdb, 'gameLedgerArchive')).key as string;
      const { memberUid, memberName, teamId, teamName, typeLabel, description, awardedPoints, date } = entryToDelete;
      await update(ref(rtdb), {
        [`gameLedgerArchive/${archiveKey}`]: {
          deletePath: path,
          data: snap.val(),
          entry: { memberUid, memberName, teamId, teamName, typeLabel, description, awardedPoints, date },
          deletedAt: new Date().toISOString(),
          deletedBy: adminUser?.name || 'Admin',
        },
        [path]: null,
      });
      await refreshLedgerAfterChange();
      setEntryToDelete(null);
      notify('Entry Deleted', `Point entry for "${memberName}" was moved to the archive and scores recalculated. Restore it from Archive.`);
    } catch (err: any) {
      console.error('Failed to delete point entry:', err);
      notify('Error', err?.message || 'Failed to delete point entry.');
    } finally {
      setDeletingEntry(false);
    }
  };

  const handleRestoreArchivedEntry = async (item: LedgerArchiveItem) => {
    setRestoringArchiveId(item.id);
    try {
      // Never overwrite: a newer record may have been created at the same place since.
      if ((await get(ref(rtdb, item.deletePath))).exists()) {
        throw new Error('A record already exists at that place, so this entry was not restored.');
      }
      await update(ref(rtdb), { [item.deletePath]: item.data, [`gameLedgerArchive/${item.id}`]: null });
      await refreshLedgerAfterChange();
      notify('Entry Restored', `Point entry for "${item.entry?.memberName || 'member'}" is back and scores recalculated.`);
    } catch (err: any) {
      notify('Error', err?.message || 'Failed to restore entry.');
    } finally {
      setRestoringArchiveId(null);
    }
  };

  const openEditEntry = async (entry: AwardedPointEntry) => {
    const kind = ledgerEditKind(entry.deletePath);
    if (!kind) return;
    try {
      const rec = (await get(ref(rtdb, entry.deletePath))).val() || {};
      setEditAmount(String(kind === 'business' ? rec.amount ?? '' : kind === 'misc' ? rec.points ?? '' : kind === 'twist' ? rec.pointsAwarded ?? '' : ''));
      setEditReason(kind === 'misc' ? rec.reason || '' : '');
      setEditStatus(kind === 'attendance' ? rec.status || 'present' : 'present');
      setEntryToEdit(entry);
    } catch (err: any) {
      notify('Error', err?.message || 'Failed to load entry.');
    }
  };

  const handleSaveEditEntry = async () => {
    if (!entryToEdit) return;
    const kind = ledgerEditKind(entryToEdit.deletePath);
    const value = Number(editAmount);
    if (kind !== 'attendance' && (!editAmount.trim() || !Number.isFinite(value) || (kind === 'business' && value < 0))) {
      notify('Required', 'Please enter a valid number.');
      return;
    }
    if (kind === 'misc' && !editReason.trim()) {
      notify('Required', 'Please enter a reason.');
      return;
    }
    const now = new Date().toISOString();
    const patch: Record<string, unknown> =
      kind === 'business' ? { amount: value, updatedAt: now }
      : kind === 'misc' ? { points: value, reason: editReason.trim() }
      : kind === 'twist' ? { pointsAwarded: value }
      : { status: editStatus, updatedAt: now, updatedBy: adminUser?.uid || '' };
    setSavingEdit(true);
    try {
      await update(ref(rtdb, entryToEdit.deletePath), patch);
      await refreshLedgerAfterChange();
      setEntryToEdit(null);
      notify('Entry Updated', 'The entry was updated and scores recalculated.');
    } catch (err: any) {
      notify('Error', err?.message || 'Failed to update entry.');
    } finally {
      setSavingEdit(false);
    }
  };

  // Add selected members to team
  const handleAddSelectedMembers = async (targetTeamId: string) => {
    if (!targetTeamId) {
      Alert.alert('Error', 'Please select a target team.');
      return;
    }
    if (selectedMemberUidsToAdd.length === 0) {
      Alert.alert('Required', 'Please select at least one member to add.');
      return;
    }

    const team = teams.find((t) => t.id === targetTeamId);
    if (!team) return;

    // Ensure selected members do not already belong to another team
    const validUidsToAdd = selectedMemberUidsToAdd.filter((uid) => {
      const info = userToTeamMap[uid];
      return !info || info.teamId === targetTeamId;
    });

    if (validUidsToAdd.length === 0) {
      Alert.alert('Cannot Add', 'Selected member(s) already belong to another team.');
      return;
    }

    try {
      setSavingRoster(true);
      const existingUids = Array.isArray(team.memberUids) ? team.memberUids : [];
      const combined = Array.from(new Set([...existingUids, ...validUidsToAdd]));

      await assignMembersToTeam(targetTeamId, combined);

      setSelectedMemberUidsToAdd([]);
      setMemberSearchQuery('');
      setSavingRoster(false);
      setRosterActiveTab('current');
      triggerBackgroundSync();

      Alert.alert(
        'Members Added!',
        `Successfully added ${validUidsToAdd.length} member(s) to "${team.name}".`,
      );
    } catch {
      setSavingRoster(false);
      Alert.alert('Error', 'Failed to assign members to team.');
    }
  };

  // Assign Commissioner across multiple teams (Item 35)
  const handleAssignCommissioner = async () => {
    if (!selectedCommUid || selectedCommTeamIds.length === 0) {
      Alert.alert('Required', 'Please choose a commissioner member and at least one team.');
      return;
    }

    try {
      await assignCommissionerToTeams(selectedCommUid, selectedCommTeamIds);
      setCommModalVisible(false);
      setSelectedCommUid('');
      setSelectedCommTeamIds([]);
      triggerBackgroundSync();
      Alert.alert('Success', 'Commissioner assigned across selected teams successfully.');
    } catch {
      Alert.alert('Error', 'Failed to assign commissioner.');
    }
  };

  // Filtered active members for misc points multi-select
  const filteredMiscMembers = useMemo(() => {
    const q = miscMemberSearch.trim().toLowerCase();
    if (!q) return activeUsers;
    return activeUsers.filter(
      (u) =>
        (u.name && u.name.toLowerCase().includes(q)) ||
        (u.businessName && u.businessName.toLowerCase().includes(q))
    );
  }, [activeUsers, miscMemberSearch]);

  const toggleMiscMember = (uid: string) => {
    setMiscTargetMemberUids((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

  const handleSelectAllFilteredMiscMembers = () => {
    const filteredUids = filteredMiscMembers.map((u) => u.uid);
    const allSelected = filteredUids.length > 0 && filteredUids.every((uid) => miscTargetMemberUids.includes(uid));
    if (allSelected) {
      setMiscTargetMemberUids((prev) => prev.filter((uid) => !filteredUids.includes(uid)));
    } else {
      setMiscTargetMemberUids((prev) => Array.from(new Set([...prev, ...filteredUids])));
    }
  };

  // Open Misc Points Modal
  const openMiscPointsModal = () => {
    setMiscTargetType('team');
    setMiscTargetTeamId(tournamentTeams[0]?.id || teams[0]?.id || '');
    setMiscTargetMemberUids([]);
    setMiscMemberSearch('');
    setMiscPointsAmt('50');
    setMiscReason('');
    setMiscModalVisible(true);
  };

  // Grant Misc Points by Jay Thakar (Item 38)
  const handleGrantMiscPoints = async () => {
    const pts = parseInt(miscPointsAmt, 10);
    if (isNaN(pts) || pts <= 0) {
      Alert.alert('Required', 'Please enter a valid points amount.');
      return;
    }

    if (miscTargetType === 'team') {
      if (!miscTargetTeamId) {
        Alert.alert('Required', 'Please select a team from the dropdown.');
        return;
      }
      if (!miscReason.trim()) {
        Alert.alert('Required', 'Please enter a reason / occasion for granting points.');
        return;
      }

      const targetTeam = teams.find((t) => t.id === miscTargetTeamId);
      const teamName = targetTeam?.name || 'Team';

      try {
        setGrantingMisc(true);
        await grantJayThakarMiscPoints({
          teamId: miscTargetTeamId,
          memberName: `${teamName} (Team Award)`,
          points: pts,
          reason: miscReason.trim(),
        });

        setMiscModalVisible(false);
        setMiscTargetMemberUids([]);
        setMiscMemberSearch('');
        setMiscTargetTeamId('');
        setMiscReason('');
        await triggerBackgroundSync();
        const scoreRes = await recalculateTournamentScores();
        updateScoreBreakdownsFromRes(scoreRes);

        Alert.alert(
          'Points Granted! 🏆',
          `Successfully granted ${pts} miscellaneous event points to team "${teamName}".`,
        );
      } catch {
        Alert.alert('Error', 'Failed to grant miscellaneous points to team.');
      } finally {
        setGrantingMisc(false);
      }
      return;
    }

    // Member option
    if (miscTargetMemberUids.length === 0) {
      Alert.alert('Required', 'Please select at least one member.');
      return;
    }
    if (!miscReason.trim()) {
      Alert.alert('Required', 'Please enter a reason / occasion for granting points.');
      return;
    }

    try {
      setGrantingMisc(true);
      for (const uid of miscTargetMemberUids) {
        const member = allUsers.find((u) => u.uid === uid);
        const teamId = miscTargetTeamId || member?.gameTeamId || userToTeamMap[uid]?.teamId || undefined;
        await grantJayThakarMiscPoints({
          memberUid: uid,
          memberName: member?.name || 'Member',
          teamId,
          points: pts,
          reason: miscReason.trim(),
        });
      }

      setMiscModalVisible(false);
      setMiscTargetMemberUids([]);
      setMiscMemberSearch('');
      setMiscTargetTeamId('');
      setMiscReason('');
      await triggerBackgroundSync();
      const scoreRes = await recalculateTournamentScores();
      updateScoreBreakdownsFromRes(scoreRes);

      Alert.alert(
        'Points Granted! ⭐',
        `Successfully granted ${pts} points each to ${miscTargetMemberUids.length} member(s).`,
      );
    } catch {
      Alert.alert('Error', 'Failed to grant miscellaneous points.');
    } finally {
      setGrantingMisc(false);
    }
  };

  // Save Twist (Draft or Published) (Item 41, 45)
  const handleSaveTwist = async () => {
    if (!twistTitle.trim()) {
      Alert.alert('Required', 'Please enter a twist title.');
      return;
    }

    try {
      const now = new Date().toISOString();
      const fields = {
        title: twistTitle.trim(),
        description: twistDesc.trim(),
        points: parseInt(twistPoints, 10) || 100,
        status: twistStatus,
      };
      const editing = editingTwistId ? twists.find((t) => t.id === editingTwistId) : undefined;
      if (editing) {
        await updateRecord(`gameTwists/${editing.id}`, {
          ...fields,
          updatedAt: now,
          // first publish of a draft stamps its release time
          ...(twistStatus === 'published' && !editing.publishedAt && editing.status !== 'published' ? { publishedAt: now } : {}),
        });
      } else {
        const twistId = `twist_${Date.now()}`;
        const newTwist: GameTwist = {
          id: twistId,
          tournamentId: tournament?.id || 'bbcn_cup_2026',
          ...fields,
          createdBy: adminUser?.name || 'Admin',
          createdAt: now,
          ...(twistStatus === 'published' ? { publishedAt: now } : {}),
        };
        await createRecord(`gameTwists/${twistId}`, newTwist);
      }
      setTwistModalVisible(false);
      setEditingTwistId(null);
      setTwistTitle('');
      setTwistDesc('');
      notify('Success', editing ? 'Twist challenge updated.' : `Twist challenge ${twistStatus === 'draft' ? 'saved as draft' : 'published'}!`);
    } catch (err: any) {
      notify('Error', `Failed to save twist: ${err?.message || 'unknown error'}`);
    }
  };

  const openTwistForm = (twist?: GameTwist) => {
    setEditingTwistId(twist?.id ?? null);
    setTwistTitle(twist?.title ?? '');
    setTwistDesc(twist?.description ?? '');
    setTwistPoints(String(twist?.points ?? 100));
    setTwistStatus(twist?.status ?? 'published');
    setTwistModalVisible(true);
  };

  // Review Twist Entry (Approve / Reject) (Item 46)
  const handleReviewEntry = async (entry: GameTwistEntry, newStatus: 'approved' | 'rejected') => {
    try {
      await reviewGameTwistEntry({
        entryId: entry.id,
        status: newStatus,
        reviewerName: adminUser?.name || 'Tournament Admin',
        reviewNotes: newStatus === 'approved' ? 'Verified by Tournament Admin' : 'Insufficient verification proof',
      });
      triggerBackgroundSync(); // server recalculation adds an approved entry's points to member and team
      const wasApproved = entry.status === 'approved';
      notify(
        'Updated',
        `Entry marked as ${newStatus}.${
          newStatus === 'approved'
            ? ' Points are added to the member and team within a minute.'
            : wasApproved
            ? ' Its points are removed from the member and team within a minute.'
            : ''
        }`,
      );
    } catch (err: any) {
      notify('Error', `Failed to review entry: ${err?.message || 'unknown error'}`);
    }
  };

  // Save Custom Elimination Deadline
  const handleSaveDeadline = async () => {
    if (!deadlineDate) {
      Alert.alert('Date Required', 'Please select a date for the elimination deadline.');
      return;
    }
    const target = selectedTournament || tournament;
    if (!target) {
      Alert.alert('Error', 'No tournament selected.');
      return;
    }
    try {
      setSavingDeadline(true);
      const timeStr = deadlineTime || '23:59';
      const [year, month, day] = deadlineDate.split('-').map(Number);
      const [hour, minute] = timeStr.split(':').map(Number);
      const d = new Date(year, month - 1, day, hour || 0, minute || 0, 0);
      const iso = d.toISOString();

      await updateRecord(`gameTournaments/${target.id}`, {
        weeklyEliminationDeadline: iso,
      });
      if (selectedTournament?.id === target.id) {
        setSelectedTournament({ ...selectedTournament, weeklyEliminationDeadline: iso });
      }
      await loadTournament();
      setSavingDeadline(false);
      setEliminationModalVisible(false);
      triggerBackgroundSync();
      Alert.alert('Deadline Updated! ⏰', `Custom elimination deadline set to ${d.toLocaleString('en-IN')}`);
    } catch (err: any) {
      setSavingDeadline(false);
      Alert.alert('Update Error', err?.message || 'Failed to update elimination deadline.');
    }
  };

  // Clear Custom Elimination Deadline
  const handleClearDeadline = async () => {
    const target = selectedTournament || tournament;
    if (!target) return;
    try {
      setSavingDeadline(true);
      await updateRecord(`gameTournaments/${target.id}`, {
        weeklyEliminationDeadline: null as any,
      });
      if (selectedTournament?.id === target.id) {
        setSelectedTournament({ ...selectedTournament, weeklyEliminationDeadline: null as any });
      }
      setDeadlineDate('');
      await loadTournament();
      setSavingDeadline(false);
      setEliminationModalVisible(false);
      triggerBackgroundSync();
      Alert.alert('Deadline Cleared ⏰', 'Elimination deadline has been removed. No team elimination is scheduled.');
    } catch (err: any) {
      setSavingDeadline(false);
      Alert.alert('Error', err?.message || 'Failed to clear elimination deadline.');
    }
  };

  // Eliminate Lowest Team Now (Instant)
  const handleEliminateLowestTeamNow = async () => {
    const target = selectedTournament || tournament;
    if (!target) return;
    Alert.alert(
      'Eliminate Lowest Team Now?',
      'This will immediately eliminate the active team with the lowest score and distribute its members across surviving teams. Are you sure?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Eliminate Now',
          style: 'destructive',
          onPress: async () => {
            try {
              setSavingDeadline(true);
              const pastIso = new Date(Date.now() - 60000).toISOString();
              await updateRecord(`gameTournaments/${target.id}`, {
                weeklyEliminationDeadline: pastIso,
              });
              const res = await checkAndProcessEliminationIfDue();
              setSavingDeadline(false);
              setEliminationModalVisible(false);
              triggerBackgroundSync();
              if (res.processed) {
                Alert.alert(
                  'Team Eliminated 🏆',
                  `Team "${res.eliminatedTeamName}" had the lowest points and has been eliminated. Members distributed across surviving teams.`
                );
              } else {
                Alert.alert('Elimination Info', res.reason || 'No team was eliminated.');
              }
            } catch (err: any) {
              setSavingDeadline(false);
              Alert.alert('Elimination Error', err?.message || 'Failed to process elimination.');
            }
          },
        },
      ]
    );
  };




  // Excel Multi-sheet Workbook Export (Matching ALL IN ONE RECORDS_final round.xlsx & POINT STRUCTURE.xlsx)
  const handleExportExcel = async () => {
    try {
      const res = await recalculateTournamentScores();
      const xml = generateTournamentWorkbookXml({
        tournamentName: tournament?.name || 'BBC Tournament Game',
        teams: res.teams,
        members: res.members,
        overallStats: res.overallStats,
      });

      await downloadXmlSpreadsheet(
        `BBL_ALL_IN_ONE_RECORDS_${new Date().toISOString().slice(0, 10)}.xls`,
        xml
      );
    } catch {
      // Fallback export if needed
      const excelColumns: ExcelColumn<GameTeam>[] = [
        {
          header: 'Rank',
          key: 'id',
          type: 'String',
          getValue: (team) => `#${rankedTeams.indexOf(team) + 1}`,
        },
        {
          header: 'Team Name',
          key: 'name',
          type: 'String',
          getValue: (team) => team.name || '',
        },
        {
          header: 'Team Sponsor',
          key: 'sponsorName',
          type: 'String',
          getValue: (team) => team.sponsorName || 'N/A',
        },
        {
          header: 'Commissioner',
          key: 'commissionerUid',
          type: 'String',
          getValue: (team) => {
            const user = allUsers.find((u) => u.uid === team.commissionerUid);
            return user?.name || 'Commissioner';
          },
        },
        {
          header: 'Members Enrolled',
          key: 'memberUids',
          type: 'Number',
          getValue: (team) => (Array.isArray(team.memberUids) ? team.memberUids.length : 0),
          includeInTotal: true,
          totalFormula: 'SUM',
        },
        {
          header: 'B2B',
          key: 'b2b',
          type: 'Number',
          getValue: (team: any) => team.b2b ?? teamScoreBreakdowns[team.id]?.r2rCount ?? 0,
          includeInTotal: true,
          totalFormula: 'SUM',
        },
        {
          header: 'Referrals',
          key: 'referrals',
          type: 'Number',
          getValue: (team: any) => team.referrals ?? teamScoreBreakdowns[team.id]?.referralsCount ?? 0,
          includeInTotal: true,
          totalFormula: 'SUM',
        },
        {
          header: 'Total Business (₹)',
          key: 'totalBusiness',
          type: 'Number',
          getValue: (team: any) => team.totalBusiness ?? getTeamTotalBusiness(teamScoreBreakdowns[team.id]),
          includeInTotal: true,
          totalFormula: 'SUM',
        },
        {
          header: 'Referral Business (₹)',
          key: 'refBusiness',
          type: 'Number',
          getValue: (team: any) => team.refBusiness ?? teamScoreBreakdowns[team.id]?.refBusinessAmount ?? 0,
          includeInTotal: true,
          totalFormula: 'SUM',
        },
        {
          header: 'Visitors',
          key: 'visitors',
          type: 'Number',
          getValue: (team: any) => team.visitors ?? teamScoreBreakdowns[team.id]?.visitorsCount ?? 0,
          includeInTotal: true,
          totalFormula: 'SUM',
        },
        {
          header: 'Inductions',
          key: 'inductions',
          type: 'Number',
          getValue: (team: any) => team.inductions ?? teamScoreBreakdowns[team.id]?.inductionsCount ?? 0,
          includeInTotal: true,
          totalFormula: 'SUM',
        },
        {
          header: 'Points Accumulated',
          key: 'points',
          type: 'Number',
          getValue: (team) => Number(team.points) || 0,
          includeInTotal: true,
          totalFormula: 'SUM',
        },
        {
          header: 'Elimination Status',
          key: 'isEliminated',
          type: 'String',
          getValue: (team) => (team.isEliminated ? 'ELIMINATED' : 'ACTIVE'),
        },
      ];

      await downloadExcelSpreadsheet({
        filename: `BBC_Admin_Tournament_${new Date().toISOString().slice(0, 10)}.xls`,
        sheetName: 'Tournament Standings',
        title: `${tournament?.name || 'BBC Tournament Game'} - Official Standings`,
        columns: excelColumns,
        data: rankedTeams,
        includeSummaryRow: true,
      });
    }
  };

  // Filtered tournaments list for Tournaments section
  const filteredTournaments = useMemo(() => {
    let list = [...allTournaments];
    if (tournamentStatusFilter !== 'all') {
      list = list.filter((t) => t.status === tournamentStatusFilter);
    }
    if (tournamentSearch.trim()) {
      const q = tournamentSearch.trim().toLowerCase();
      list = list.filter((t) => (t.name || '').toLowerCase().includes(q));
    }
    return list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  }, [allTournaments, tournamentStatusFilter, tournamentSearch]);

  const tournamentColumns = [
    {
      key: 'name',
      label: 'Tournament Name',
      sortable: true,
      render: (t: GameTournament) => (
        <TouchableOpacity
          onPress={() => setSelectedTournament(t)}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}
          activeOpacity={0.7}
        >
          <Ionicons name="trophy" size={18} color="#F59E0B" />
          <Text style={{ ...typography.bodySmallMedium, fontWeight: '700', color: colors.primary }}>
            {t.name || 'Unnamed Tournament'}
          </Text>
        </TouchableOpacity>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      width: 120,
      render: (t: GameTournament) => {
        const st = t.status || 'draft';
        const badgeColor = st === 'active' ? colors.success : st === 'completed' ? colors.textSecondary : colors.warning;
        const badgeLabel = st === 'active' ? 'Active' : st === 'completed' ? 'Completed' : 'Draft';
        return <AdminStatusBadge label={badgeLabel} color={badgeColor} />;
      },
    },
    {
      key: 'teamsCount',
      label: 'Teams',
      width: 110,
      render: (t: GameTournament) => {
        const count = teams.filter((tm) => tm.tournamentId === t.id || (!tm.tournamentId && t.id === 'bbcn_cup_2026')).length;
        return (
          <View style={{ backgroundColor: '#EFF6FF', borderColor: '#BFDBFE', borderWidth: 1, paddingHorizontal: 8, paddingVertical: 2, borderRadius: borderRadius.sm, alignSelf: 'flex-start' }}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primary }}>{count} Teams</Text>
          </View>
        );
      },
    },
    {
      key: 'weeklyEliminationDeadline',
      label: 'Elimination Deadline',
      width: 180,
      render: (t: GameTournament) => (
        <Text style={{ ...typography.caption, color: colors.textSecondary }}>
          {t.weeklyEliminationDeadline
            ? new Date(t.weeklyEliminationDeadline).toLocaleDateString('en-IN', {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })
            : 'Not set'}
        </Text>
      ),
    },
    {
      key: 'createdAt',
      label: 'Created',
      width: 120,
      render: (t: GameTournament) => (
        <Text style={{ ...typography.caption, color: colors.textTertiary }}>
          {t.createdAt ? new Date(t.createdAt).toLocaleDateString('en-IN') : 'N/A'}
        </Text>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      width: 220,
      render: (t: GameTournament) => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <TouchableOpacity
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              backgroundColor: colors.primary,
              paddingHorizontal: 8,
              paddingVertical: 5,
              borderRadius: borderRadius.sm,
            }}
            onPress={() => setSelectedTournament(t)}
            activeOpacity={0.8}
          >
            <Text style={{ fontSize: 12, fontWeight: '700', color: '#FFFFFF' }}>Open</Text>
            <Ionicons name="arrow-forward" size={12} color="#FFFFFF" />
          </TouchableOpacity>
          {t.status === 'active' ? (
            <TouchableOpacity
              onPress={() => setEndTournamentModal(t)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 3,
                backgroundColor: '#FEE2E2',
                borderColor: '#FCA5A5',
                borderWidth: 1,
                paddingHorizontal: 7,
                paddingVertical: 4,
                borderRadius: borderRadius.sm,
              }}
              activeOpacity={0.8}
            >
              <Ionicons name="flag" size={12} color="#DC2626" />
              <Text style={{ fontSize: 11, fontWeight: '700', color: '#DC2626' }}>End</Text>
            </TouchableOpacity>
          ) : t.status === 'completed' ? (
            <TouchableOpacity
              onPress={() => setReopenTournamentModal(t)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 3,
                backgroundColor: '#DCFCE7',
                borderColor: '#86EFAC',
                borderWidth: 1,
                paddingHorizontal: 7,
                paddingVertical: 4,
                borderRadius: borderRadius.sm,
              }}
              activeOpacity={0.8}
            >
              <Ionicons name="refresh" size={12} color="#16A34A" />
              <Text style={{ fontSize: 11, fontWeight: '700', color: '#16A34A' }}>Reopen</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            onPress={() => openEditTournamentModal(t)}
            style={{ padding: 5 }}
            activeOpacity={0.7}
          >
            <Ionicons name="create-outline" size={16} color={colors.textSecondary} />
          </TouchableOpacity>
          {canAdminDelete(adminUser, isGlobalAdmin) && (
            <TouchableOpacity
              onPress={() => setDeleteTournamentModal(t)}
              style={{ padding: 5 }}
              activeOpacity={0.7}
            >
              <Ionicons name="trash-outline" size={16} color={colors.error} />
            </TouchableOpacity>
          )}
        </View>
      ),
    },
  ];

  const renderStatDetailView = () => {
    if (!selectedStatMetric || !selectedTournament) return null;
    const meta = STAT_METRIC_TITLES[selectedStatMetric];
    const isBusiness = selectedStatMetric === 'totalBusiness' || selectedStatMetric === 'refBusiness';

    const hasActiveFilters =
      statTimeFilter !== 'all' ||
      !!statChapterFilter ||
      !!statTeamFilter ||
      !!statMemberFilter ||
      !!statSearchQuery.trim();

    const distinctTeamsCount = new Set(filteredMetricEntries.map((e) => e.teamId)).size;
    const distinctMembersCount = new Set(filteredMetricEntries.map((e) => e.memberUid).filter(Boolean)).size;

    return (
      <AdminLayout
        title={`${meta.label} — ${selectedTournament.name}`}
        activeScreen="AdminGame"
      >
        {/* Back button & Action buttons */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md, flexWrap: 'wrap', gap: spacing.sm }}>
          <TouchableOpacity
            style={styles.backToTournamentsBtn}
            onPress={() => setSelectedStatMetric(null)}
            activeOpacity={0.7}
          >
            <Ionicons name="arrow-back" size={16} color={colors.primary} />
            <Text style={styles.backToTournamentsText}>Back to Tournament Overview</Text>
          </TouchableOpacity>

          <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
            <TouchableOpacity
              style={styles.actionBtnMisc}
              onPress={() => {
                setLoadingScores(true);
                recalculateTournamentScores()
                  .then((scoreRes) => updateScoreBreakdownsFromRes(scoreRes))
                  .catch(() => {})
                  .finally(() => setLoadingScores(false));
              }}
              activeOpacity={0.8}
            >
              <Ionicons name="refresh-outline" size={16} color="#FFFFFF" />
              <Text style={styles.actionBtnText}>Refresh Scores</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.actionBtnExcel}
              onPress={handleExportMetricExcel}
              activeOpacity={0.8}
            >
              <Ionicons name="download-outline" size={16} color="#FFFFFF" />
              <Text style={styles.actionBtnText}>Export Excel</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Metric Switcher Bar */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, paddingBottom: spacing.sm, marginBottom: spacing.xs }}
        >
          {(Object.keys(STAT_METRIC_TITLES) as StatMetricKey[]).map((key) => {
            const m = STAT_METRIC_TITLES[key];
            const isSelected = selectedStatMetric === key;
            return (
              <TouchableOpacity
                key={key}
                style={[
                  styles.metricSwitchChip,
                  isSelected && { backgroundColor: m.color, borderColor: m.color },
                ]}
                onPress={() => setSelectedStatMetric(key)}
                activeOpacity={0.7}
              >
                <Ionicons
                  name={m.icon}
                  size={16}
                  color={isSelected ? '#FFFFFF' : m.color}
                />
                <Text
                  style={[
                    styles.metricSwitchChipText,
                    isSelected && { color: '#FFFFFF', fontWeight: '700' },
                  ]}
                >
                  {m.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Metric Header Card */}
        <View style={styles.statMetricHeaderCard}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View style={[styles.statMetricIconCircle, { backgroundColor: meta.bg }]}>
              <Ionicons name={meta.icon} size={28} color={meta.color} />
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <Text style={styles.statMetricTitle}>{meta.label}</Text>
                <View style={[styles.statMetricBadge, { backgroundColor: meta.bg }]}>
                  <Text style={[styles.statMetricBadgeText, { color: meta.color }]}>
                    {filteredMetricEntries.length} {filteredMetricEntries.length === 1 ? 'Entry' : 'Entries'}
                  </Text>
                </View>
              </View>
              <Text style={styles.statMetricSubtitle}>{meta.subtitle}</Text>
            </View>
          </View>
        </View>

        {/* Metric Summary KPI Row */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginBottom: spacing.md }}>
          <AdminKPICard
            title="Matching Entries"
            value={filteredMetricEntries.length}
            icon="list-outline"
            iconColor={meta.color}
            iconBg={meta.bg}
          />
          {isBusiness && (
            <AdminKPICard
              title="Total Volume"
              value={`₹${totalMetricAmount.toLocaleString('en-IN')}`}
              icon="cash-outline"
              iconColor="#16A34A"
              iconBg="#DCFCE7"
            />
          )}
          <AdminKPICard
            title="Total Points"
            value={totalMetricPoints.toLocaleString('en-IN')}
            icon="trophy-outline"
            iconColor="#F59E0B"
            iconBg="#FEF3C7"
          />
          <AdminKPICard
            title="Contributing Teams"
            value={distinctTeamsCount}
            icon="people-outline"
            iconColor="#7C3AED"
            iconBg="#F3E8FF"
          />
          <AdminKPICard
            title="Active Members"
            value={distinctMembersCount}
            icon="person-outline"
            iconColor="#0D9488"
            iconBg="#CCFBF1"
          />
        </View>

        {/* Filters Card Container */}
        <View style={styles.statFilterCard}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Ionicons name="filter" size={18} color={colors.primary} />
              <Text style={{ ...typography.bodySmallMedium, color: colors.text, fontWeight: '700' }}>
                Filter Entries ({filteredMetricEntries.length} of {metricTotalCount})
              </Text>
            </View>
            {hasActiveFilters && (
              <TouchableOpacity onPress={handleResetStatFilters} activeOpacity={0.7}>
                <Text style={{ fontSize: 12, color: colors.error, fontWeight: '700' }}>
                  Clear All Filters
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Search bar */}
          <SearchBar
            value={statSearchQuery}
            onChangeText={setStatSearchQuery}
            placeholder="Search member, team, chapter or details..."
          />

          {/* Dropdown Filters Row */}
          <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.md, flexWrap: 'wrap', zIndex: 10 }}>
            <View style={{ flex: 1, minWidth: 150 }}>
              <AdminDropdownField
                label="Chapter"
                value={statChapterFilter}
                options={chapterFilterOptions}
                onSelect={(v) => selectStatFilter('chapter', v)}
              />
            </View>

            <View style={{ flex: 1, minWidth: 150 }}>
              <AdminDropdownField
                label="Team"
                value={statTeamFilter}
                options={teamFilterOptions}
                onSelect={(v) => selectStatFilter('team', v)}
              />
            </View>

            <View style={{ flex: 1, minWidth: 150 }}>
              <AdminDropdownField
                label="Member"
                value={statMemberFilter}
                options={memberFilterOptions}
                onSelect={(v) => selectStatFilter('member', v)}
                searchable
                searchPlaceholder="Search member name..."
              />
            </View>
          </View>

          {/* AdminTimeFilterBar (same as AdminTransactionScreen) */}
          <View style={{ marginTop: spacing.md }}>
            <AdminTimeFilterBar
              value={statTimeFilter}
              onChange={setStatTimeFilter}
              customStart={statCustomStart}
              customEnd={statCustomEnd}
              onCustomStartChange={setStatCustomStart}
              onCustomEndChange={setStatCustomEnd}
            />
          </View>
        </View>

        {/* Table of Entries */}
        <AdminDataTable
          key={`stat_table_${selectedStatMetric}`}
          columns={statTableColumns}
          data={filteredMetricEntries}
          initialSortKey="awardedPoints"
          initialSortAsc={false}
          keyExtractor={(item) => item.id}
          pageSize={15}
          loading={loadingScores}
          emptyMessage={`No ${meta.label} entries found matching the selected filters.`}
        />

        {/* Modal for Deleting Entry (if admin clicks delete) */}
        <AdminModal
          visible={!!entryToDelete}
          title="Delete Awarded Point Entry? 🗑️"
          message={
            entryToDelete
              ? `Are you sure you want to delete this point entry for "${entryToDelete.memberName}"?\n\n• Category: ${entryToDelete.typeLabel}\n• Description: ${entryToDelete.description}\n• Points: ${entryToDelete.awardedPoints} PTS\n• Date: ${entryToDelete.date}\n\nThe record moves to the archive (you can restore it there) and the points are removed immediately.`
              : ''
          }
          confirmLabel={deletingEntry ? 'Deleting...' : 'Delete & Move to Archive'}
          confirmColor={colors.error}
          onConfirm={handleConfirmDeleteEntry}
          onCancel={() => setEntryToDelete(null)}
        />
      </AdminLayout>
    );
  };

  if (!selectedTournament) {
    return (
      <AdminLayout title="BBC Tournament Game" activeScreen="AdminGame">
        <View style={styles.sectionHeaderRow}>
          <View>
            <Text style={styles.sectionTitle}>Tournaments</Text>
            <Text style={styles.sectionSubtitle}>
              Create and manage BBL tournaments, track team leaderboards, and schedule elimination cutoffs.
            </Text>
          </View>
          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={openCreateTournamentModal}
            activeOpacity={0.8}
          >
            <Ionicons name="add" size={16} color="#FFFFFF" />
            <Text style={styles.primaryBtnText}>Create Tournament</Text>
          </TouchableOpacity>
        </View>

        {/* KPI Cards Row */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginBottom: spacing.lg }}>
          <AdminKPICard
            title="Total Tournaments"
            value={allTournaments.length}
            icon="trophy-outline"
            iconColor={colors.primary}
            iconBg={colors.primaryFaded}
          />
          <AdminKPICard
            title="Active Tournaments"
            value={allTournaments.filter((t) => t.status === 'active').length}
            icon="play-circle-outline"
            iconColor={colors.success}
            iconBg="#DCFCE7"
          />
          <AdminKPICard
            title="Completed"
            value={allTournaments.filter((t) => t.status === 'completed').length}
            icon="checkmark-done-circle-outline"
            iconColor={colors.textSecondary}
            iconBg="#F1F5F9"
          />
          <AdminKPICard
            title="Total Teams"
            value={teams.length - leftoverTeams.length}
            icon="people-outline"
            iconColor="#7C3AED"
            iconBg="#F3E8FF"
          />
        </View>

        {leftoverTeams.length > 0 && (
          <View style={styles.leftoverBanner}>
            <Text style={styles.leftoverText}>
              {leftoverTeams.length} team(s) belong to tournaments that were deleted ({leftoverTeams.map((t) => t.name).join(', ')}).
              They are not counted above. Remove them to keep scores and eliminations clean.
            </Text>
            <TouchableOpacity
              style={styles.secondaryBtn}
              onPress={handleRemoveLeftoverTeams}
              disabled={removingLeftoverTeams}
              accessibilityRole="button"
              accessibilityLabel="Remove teams left over from deleted tournaments"
            >
              <Text style={styles.secondaryBtnText}>{removingLeftoverTeams ? 'Removing...' : 'Remove leftover teams'}</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Tournaments Search & Filter Bar */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md, flexWrap: 'wrap', gap: spacing.sm }}>
          <View style={styles.searchBox}>
            <Ionicons name="search" size={16} color={colors.textTertiary} />
            <TextInput
              style={styles.searchInput}
              value={tournamentSearch}
              onChangeText={setTournamentSearch}
              placeholder="Search tournaments by name..."
              placeholderTextColor={colors.textTertiary}
            />
            {tournamentSearch ? (
              <TouchableOpacity onPress={() => setTournamentSearch('')}>
                <Ionicons name="close-circle" size={16} color={colors.textTertiary} />
              </TouchableOpacity>
            ) : null}
          </View>

          <View style={{ flexDirection: 'row', gap: 6 }}>
            {(['all', 'active', 'draft', 'completed'] as const).map((st) => (
              <TouchableOpacity
                key={st}
                style={[
                  styles.tab,
                  tournamentStatusFilter === st && styles.tabActive,
                  { paddingHorizontal: 12, paddingVertical: 6 },
                ]}
                onPress={() => setTournamentStatusFilter(st)}
              >
                <Text
                  style={[
                    styles.tabText,
                    tournamentStatusFilter === st && styles.tabTextActive,
                    { textTransform: 'capitalize' },
                  ]}
                >
                  {st}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Tournaments Data Table */}
        <AdminDataTable
          columns={tournamentColumns}
          data={filteredTournaments}
          keyExtractor={(item) => item.id}
          loading={tournamentsLoading}
          emptyMessage="No tournaments found. Click '+ Create Tournament' above."
        />

        {/* Create / Edit Tournament Modal */}
        <AdminModal
          visible={createTournamentModalVisible}
          title={editingTournamentModal ? 'Edit Tournament' : 'Create Tournament'}
          confirmLabel={savingTournament ? 'Saving...' : editingTournamentModal ? 'Save Changes' : 'Create Tournament'}
          confirmColor={colors.primary}
          onConfirm={handleSaveTournament}
          onCancel={() => {
            setCreateTournamentModalVisible(false);
            setEditingTournamentModal(null);
          }}
        >
          <ScrollView style={{ maxHeight: 440 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
            <View style={{ gap: spacing.md, paddingBottom: spacing.md }}>
              <AdminFormField
                label="Tournament Name *"
                value={tournName}
                onChangeText={setTournName}
                placeholder="e.g. BBC Premier League 2026"
              />

              <AdminDropdownField
                label="Status *"
                value={tournStatus}
                options={[
                  { key: 'active', label: 'Active (Live)' },
                  { key: 'draft', label: 'Draft' },
                  { key: 'completed', label: 'Completed' },
                ]}
                onSelect={(val) => setTournStatus(val as any)}
              />

              <View>
                <Text style={{ ...typography.bodySmallMedium, marginBottom: spacing.xs, color: colors.text }}>
                  Elimination Deadline Date (Optional - Custom Only)
                </Text>
                <DatePickerField value={tournDeadlineDate} onChange={setTournDeadlineDate} />
              </View>

              <View>
                <Text style={{ ...typography.bodySmallMedium, marginBottom: spacing.xs, color: colors.text }}>
                  Elimination Deadline Time (Optional)
                </Text>
                <TimePickerField value={tournDeadlineTime} onChange={setTournDeadlineTime} />
              </View>

              <AdminFormField
                label="Rules / Description"
                value={tournRules}
                onChangeText={setTournRules}
                placeholder="Tournament rules and guidelines..."
                multiline
                numberOfLines={3}
              />
            </View>
          </ScrollView>
        </AdminModal>

        {/* Delete Tournament Modal */}
        <AdminModal
          visible={!!deleteTournamentModal}
          title="Delete Tournament"
          confirmLabel={deletingTournament ? 'Deleting...' : 'Delete Tournament'}
          confirmColor={colors.error}
          onConfirm={() => deleteTournamentModal && handleDeleteTournament(deleteTournamentModal)}
          onCancel={() => setDeleteTournamentModal(null)}
        >
          <View style={{ gap: spacing.sm, paddingVertical: spacing.sm }}>
            <Text style={{ ...typography.bodyMedium, color: colors.text }}>
              Are you sure you want to delete <Text style={{ fontWeight: '700' }}>"{deleteTournamentModal?.name}"</Text>?
            </Text>
            <Text style={{ ...typography.caption, color: colors.error }}>
              This will remove the tournament configuration from the system.
            </Text>
          </View>
        </AdminModal>

        {renderEndTournamentModal()}
        {renderReopenTournamentModal()}
      </AdminLayout>
    );
  }

  if (selectedStatMetric && selectedTournament) {
    return renderStatDetailView();
  }

  return (
    <AdminLayout title={`BBC Tournament: ${selectedTournament.name}`} activeScreen="AdminGame">
      {/* Back to Tournaments button */}
      <TouchableOpacity
        style={styles.backToTournamentsBtn}
        onPress={() => setSelectedTournament(null)}
        activeOpacity={0.7}
      >
        <Ionicons name="arrow-back" size={16} color={colors.primary} />
        <Text style={styles.backToTournamentsText}>Back to All Tournaments</Text>
      </TouchableOpacity>

      {/* Top Tournament Summary Bar */}
      <View style={styles.topSummaryCard}>
        <View style={{ flex: 1, minWidth: 260 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Ionicons name="trophy" size={24} color="#F59E0B" />
            <Text style={styles.tournamentTitle}>{selectedTournament.name || tournament?.name || 'BBC Premier League'}</Text>
            <View
              style={{
                backgroundColor: selectedTournament.status === 'active' ? '#DCFCE7' : selectedTournament.status === 'completed' ? '#F3F4F6' : '#FEF3C7',
                borderColor: selectedTournament.status === 'active' ? '#86EFAC' : selectedTournament.status === 'completed' ? '#D1D5DB' : '#FCD34D',
                borderWidth: 1,
                paddingHorizontal: 8,
                paddingVertical: 2,
                borderRadius: borderRadius.sm,
              }}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: '700',
                  color: selectedTournament.status === 'active' ? '#16A34A' : selectedTournament.status === 'completed' ? '#4B5563' : '#D97706',
                  textTransform: 'uppercase',
                }}
              >
                {selectedTournament.status || 'Active'}
              </Text>
            </View>
          </View>
          <Text style={styles.tournamentDeadlineText}>
            ⏰ Elimination Deadline (Custom):{' '}
            {selectedTournament.weeklyEliminationDeadline
              ? new Date(selectedTournament.weeklyEliminationDeadline).toLocaleString('en-IN')
              : 'None scheduled'}
          </Text>
        </View>

        <View style={styles.topButtonsRow}>
          {selectedTournament.status === 'active' ? (
            <TouchableOpacity
              style={[styles.actionBtnPrimary, { backgroundColor: '#DC2626' }]}
              onPress={() => setEndTournamentModal(selectedTournament)}
              activeOpacity={0.8}
            >
              <Ionicons name="flag-outline" size={16} color="#FFFFFF" />
              <Text style={styles.actionBtnText}>End Tournament</Text>
            </TouchableOpacity>
          ) : selectedTournament.status === 'completed' ? (
            <TouchableOpacity
              style={[styles.actionBtnPrimary, { backgroundColor: '#059669' }]}
              onPress={() => setReopenTournamentModal(selectedTournament)}
              activeOpacity={0.8}
            >
              <Ionicons name="refresh-outline" size={16} color="#FFFFFF" />
              <Text style={styles.actionBtnText}>Reopen Tournament</Text>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity
            style={[styles.actionBtnPrimary, { backgroundColor: scoresHidden ? '#0F766E' : '#475569' }]}
            onPress={toggleScoreVisibility}
            disabled={savingScoreVisibility}
            activeOpacity={0.8}
            accessibilityLabel={scoresHidden ? "Show all teams' scores to members" : "Hide other teams' scores from members"}
          >
            <Ionicons name={scoresHidden ? 'eye-outline' : 'eye-off-outline'} size={16} color="#FFFFFF" />
            <Text style={styles.actionBtnText}>
              {savingScoreVisibility ? 'Saving…' : scoresHidden ? "Show All Teams' Scores" : "Hide Other Teams' Scores"}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.actionBtnPrimary, { backgroundColor: '#7C3AED' }]}
            onPress={() => setRulesModalVisible(true)}
            activeOpacity={0.8}
          >
            <Ionicons name="book-outline" size={16} color="#FFFFFF" />
            <Text style={styles.actionBtnText}>Point Structure (BBL)</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.actionBtnPrimary, { backgroundColor: '#B91C1C' }]}
            onPress={openEliminationModal}
            activeOpacity={0.8}
          >
            <Ionicons name="timer-outline" size={16} color="#FFFFFF" />
            <Text style={styles.actionBtnText}>Set Elimination</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.actionBtnMisc}
            onPress={openMiscPointsModal}
            activeOpacity={0.8}
          >
            <Ionicons name="star" size={16} color="#FFFFFF" />
            <Text style={styles.actionBtnText}>Grant Misc Points ({JAY_THAKAR_NAME})</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.actionBtnExcel}
            onPress={handleExportExcel}
            activeOpacity={0.8}
          >
            <Ionicons name="download-outline" size={16} color="#FFFFFF" />
            <Text style={styles.actionBtnText}>Export Excel (3 Sheets)</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Period for the stat cards and standings (same filter as Business Transactions) */}
      <View style={{ marginBottom: spacing.md }}>
        <AdminTimeFilterBar
          value={mainTimeFilter}
          onChange={setMainTimeFilter}
          customStart={mainCustomStart}
          customEnd={mainCustomEnd}
          onCustomStartChange={setMainCustomStart}
          onCustomEndChange={setMainCustomEnd}
        />
        {mainTimeFilter !== 'all' ? (
          <Text style={{ fontSize: 12, color: colors.textSecondary, marginTop: 6 }}>
            Showing activity and points earned in this period. Eliminations always use total points.
          </Text>
        ) : null}
      </View>

      {/* Tournament Stats Cards */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginBottom: spacing.lg }}>
        <AdminKPICard
          title="B2B"
          value={tournamentStats.b2b}
          icon="chatbubbles-outline"
          iconColor="#2563EB"
          iconBg="#DBEAFE"
          onPress={() => openStatMetric('b2b')}
        />
        <AdminKPICard
          title="Referrals"
          value={tournamentStats.referrals}
          icon="swap-horizontal-outline"
          iconColor="#7C3AED"
          iconBg="#F3E8FF"
          onPress={() => openStatMetric('referrals')}
        />
        <AdminKPICard
          title="Total Business"
          value={`₹${tournamentStats.totalBusiness.toLocaleString('en-IN')}`}
          icon="cash-outline"
          iconColor="#16A34A"
          iconBg="#DCFCE7"
          onPress={() => openStatMetric('totalBusiness')}
        />
        <AdminKPICard
          title="Referral Business"
          value={`₹${tournamentStats.refBusiness.toLocaleString('en-IN')}`}
          icon="trending-up-outline"
          iconColor="#0D9488"
          iconBg="#CCFBF1"
          onPress={() => openStatMetric('refBusiness')}
        />
        <AdminKPICard
          title="Visitors"
          value={tournamentStats.visitors}
          icon="eye-outline"
          iconColor="#D97706"
          iconBg="#FEF3C7"
          onPress={() => openStatMetric('visitors')}
        />
        <AdminKPICard
          title="Inductions"
          value={tournamentStats.inductions}
          icon="shield-checkmark-outline"
          iconColor="#DC2626"
          iconBg="#FEE2E2"
          onPress={() => openStatMetric('inductions')}
        />
      </View>

      {/* Tabs */}
      <View style={styles.tabBar}>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'teams' && styles.tabActive]}
          onPress={() => setActiveTab('teams')}
        >
          <Text style={[styles.tabText, activeTab === 'teams' && styles.tabTextActive]}>
            Teams ({tournamentTeams.length})
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'twists' && styles.tabActive]}
          onPress={() => setActiveTab('twists')}
        >
          <Text style={[styles.tabText, activeTab === 'twists' && styles.tabTextActive]}>
            Twists ({twists.length}) & Review Entries ({twistEntries.filter((e) => e.status === 'pending').length} pending)
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tab, activeTab === 'misc_points' && styles.tabActive]}
          onPress={() => setActiveTab('misc_points')}
        >
          <Text style={[styles.tabText, activeTab === 'misc_points' && styles.tabTextActive]}>
            Jay Thakar Points Log ({miscPoints.length})
          </Text>
        </TouchableOpacity>
      </View>

      {/* TAB 1: TEAMS MANAGEMENT */}
      {activeTab === 'teams' && (
        <View>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Tournament Teams & Leaderboard</Text>
            <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={openQuickAssignModal}
              >
                <Ionicons name="person-add-outline" size={16} color={colors.primary} />
                <Text style={styles.secondaryBtnText}>Add Members to Team</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.secondaryBtn}
                onPress={() => setCommModalVisible(true)}
              >
                <Ionicons name="person-circle-outline" size={16} color={colors.primary} />
                <Text style={styles.secondaryBtnText}>Assign Multi-Team Commissioner</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.primaryBtn}
                onPress={openCreateTeamModal}
              >
                <Ionicons name="add" size={16} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>Create Team</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Teams Table */}
          <AdminDataTable
            columns={[
              {
                key: 'rank',
                label: 'Rank',
                width: 80,
                render: (item: GameTeam) => <Text style={{ fontWeight: '800' }}>#{rankedTeams.findIndex((t) => t.id === item.id) + 1}</Text>,
              },
              {
                key: 'name',
                label: 'Team Name',
                sortable: true,
                width: 180,
                render: (item: GameTeam) => (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: item.color || colors.primary }} />
                    <Text style={{ fontWeight: '700', color: colors.text }}>{item.name}</Text>
                  </View>
                ),
              },
              {
                key: 'chapterName',
                label: 'Chapter',
                width: 140,
                render: (item: GameTeam) => {
                  const chName = item.chapterName || (item.chapterId ? getChapterName(item.chapterId, chapters) : 'General');
                  return (
                    <View style={{ backgroundColor: '#F1F5F9', paddingHorizontal: 8, paddingVertical: 3, borderRadius: borderRadius.sm, alignSelf: 'flex-start' }}>
                      <Text style={{ fontSize: 12, color: colors.textSecondary, fontWeight: '600' }} numberOfLines={1}>
                        {chName}
                      </Text>
                    </View>
                  );
                },
              },
              {
                key: 'titleSponsorName',
                label: 'Title Sponsor',
                width: 160,
                render: (item: GameTeam) => (
                  <Text
                    style={{
                      ...typography.captionMedium,
                      color: item.titleSponsorUid || item.titleSponsorName ? '#B45309' : colors.textTertiary,
                      fontWeight: item.titleSponsorUid || item.titleSponsorName ? '700' : '400',
                    }}
                    numberOfLines={1}
                  >
                    {item.titleSponsorName ? `⭐ ${item.titleSponsorName}` : 'None'}
                  </Text>
                ),
              },
              { key: 'sponsorName', label: 'Team Sponsor', width: 150 },
              {
                key: 'commissionerUid',
                label: 'Commissioner',
                width: 170,
                render: (item: GameTeam) => {
                  const comm = allUsers.find((u) => u.uid === item.commissionerUid);
                  return (
                    <Text style={{ ...typography.captionMedium, color: comm ? '#7E22CE' : colors.textTertiary }}>
                      {comm?.name || 'Not assigned'}
                    </Text>
                  );
                },
              },
              {
                key: 'memberUids',
                label: 'Members',
                width: 140,
                render: (item: GameTeam) => {
                  const count = item.memberUids?.length || 0;
                  return (
                    <TouchableOpacity
                      onPress={() => openManageMembersModal(item)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 6,
                        backgroundColor: count === 0 ? '#FEF3C7' : '#EFF6FF',
                        paddingHorizontal: 8,
                        paddingVertical: 4,
                        borderRadius: borderRadius.sm,
                        borderWidth: 1,
                        borderColor: count === 0 ? '#FDE68A' : '#BFDBFE',
                        alignSelf: 'flex-start',
                      }}
                    >
                      <Ionicons
                        name={count === 0 ? 'person-add-outline' : 'people'}
                        size={14}
                        color={count === 0 ? '#B45309' : colors.primary}
                      />
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: '700',
                          color: count === 0 ? '#B45309' : colors.primary,
                        }}
                      >
                        {count === 0 ? '+ Add Members' : `${count} Members`}
                      </Text>
                    </TouchableOpacity>
                  );
                },
              },
              {
                key: 'b2b',
                label: 'B2B',
                sortable: true,
                width: 80,
                render: (item: any) => (
                  <Text style={{ fontWeight: '700', color: colors.text }}>
                    {item.b2b ?? teamScoreBreakdowns[item.id]?.r2rCount ?? 0}
                  </Text>
                ),
              },
              {
                key: 'referrals',
                label: 'Referrals',
                sortable: true,
                width: 95,
                render: (item: any) => (
                  <Text style={{ fontWeight: '700', color: colors.text }}>
                    {item.referrals ?? teamScoreBreakdowns[item.id]?.referralsCount ?? 0}
                  </Text>
                ),
              },
              {
                key: 'totalBusiness',
                label: 'Total Business',
                sortable: true,
                width: 130,
                render: (item: any) => {
                  const amt = item.totalBusiness ?? getTeamTotalBusiness(teamScoreBreakdowns[item.id]);
                  return (
                    <Text style={{ fontWeight: '700', color: '#16A34A' }}>
                      ₹{amt.toLocaleString('en-IN')}
                    </Text>
                  );
                },
              },
              {
                key: 'refBusiness',
                label: 'Referral Business',
                sortable: true,
                width: 140,
                render: (item: any) => {
                  const amt = item.refBusiness ?? teamScoreBreakdowns[item.id]?.refBusinessAmount ?? 0;
                  return (
                    <Text style={{ fontWeight: '700', color: '#0D9488' }}>
                      ₹{amt.toLocaleString('en-IN')}
                    </Text>
                  );
                },
              },
              {
                key: 'visitors',
                label: 'Visitors',
                sortable: true,
                width: 85,
                render: (item: any) => (
                  <Text style={{ fontWeight: '700', color: colors.text }}>
                    {item.visitors ?? teamScoreBreakdowns[item.id]?.visitorsCount ?? 0}
                  </Text>
                ),
              },
              {
                key: 'inductions',
                label: 'Inductions',
                sortable: true,
                width: 95,
                render: (item: any) => (
                  <Text style={{ fontWeight: '700', color: colors.text }}>
                    {item.inductions ?? teamScoreBreakdowns[item.id]?.inductionsCount ?? 0}
                  </Text>
                ),
              },
              {
                key: 'points',
                label: 'Points',
                sortable: true,
                width: 110,
                render: (item: any) => (
                  <Text style={{ ...typography.bodySmallMedium, color: colors.primary, fontWeight: '800' }}>
                    {item.points || 0}
                  </Text>
                ),
              },
              {
                key: 'isEliminated',
                label: 'Status',
                width: 130,
                render: (item: GameTeam) => (
                  <AdminStatusBadge
                    label={item.isEliminated ? 'ELIMINATED' : 'ACTIVE'}
                    color={item.isEliminated ? colors.error : colors.success}
                  />
                ),
              },
              {
                key: 'actions',
                label: 'Actions',
                width: 360,
                render: (item: GameTeam) => (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <TouchableOpacity
                      onPress={() => openEditTeamModal(item)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 4,
                        paddingVertical: 5,
                        paddingHorizontal: 8,
                        backgroundColor: '#F1F5F9',
                        borderRadius: borderRadius.sm,
                        borderWidth: 1,
                        borderColor: '#CBD5E1',
                      }}
                    >
                      <Ionicons name="create-outline" size={13} color={colors.text} />
                      <Text style={{ fontSize: 11, color: colors.text, fontWeight: '700' }}>
                        Edit
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => openManageMembersModal(item)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 4,
                        paddingVertical: 5,
                        paddingHorizontal: 10,
                        backgroundColor: colors.primary,
                        borderRadius: borderRadius.sm,
                      }}
                    >
                      <Ionicons name="person-add" size={13} color="#FFFFFF" />
                      <Text style={{ fontSize: 11, color: '#FFFFFF', fontWeight: '700' }}>
                        + Add Members
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => openTeamPointsModal(item)}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 4,
                        paddingVertical: 5,
                        paddingHorizontal: 10,
                        backgroundColor: '#EEF2FF',
                        borderRadius: borderRadius.sm,
                        borderWidth: 1,
                        borderColor: '#C7D2FE',
                      }}
                    >
                      <Ionicons name="bar-chart" size={13} color="#4F46E5" />
                      <Text style={{ fontSize: 11, color: '#4F46E5', fontWeight: '700' }}>
                        View Points
                      </Text>
                    </TouchableOpacity>
                    {(canAdminDelete(adminUser, isGlobalAdmin) || isAdmin) && (
                      <TouchableOpacity
                        onPress={() => (setDeleteTeamRedistribute(true), setDeleteTeamModal(item))}
                        style={{ padding: 4 }}
                        activeOpacity={0.7}
                      >
                        <Ionicons name="trash-outline" size={18} color={colors.error} />
                      </TouchableOpacity>
                    )}
                  </View>
                ),
              },
            ]}
            data={rankedTeams}
            keyExtractor={(item) => item.id}
            paginate={false}
            loading={teamsLoading}
            emptyMessage="No teams found. Click '+ Create Team' above."
          />

          <Text style={[styles.sectionTitle, { marginTop: spacing.lg, marginBottom: spacing.md }]}>
            Members Moved on Elimination
          </Text>
          <AdminDataTable
            columns={[
              { key: 'member', label: 'Member Name', width: 200, sortable: true },
              { key: 'chapter', label: 'Chapter', width: 140, sortable: true },
              { key: 'points', label: 'Points', width: 110, sortable: true },
              { key: 'from', label: 'Eliminated Team', width: 240, sortable: true },
              { key: 'to', label: 'Moved To', width: 240, sortable: true },
              { key: 'date', label: 'Eliminated On', width: 180 },
              {
                key: 'description',
                label: 'Description',
                width: 320,
                render: (item: any) => (
                  <Text style={{ ...typography.bodySmall, color: colors.text }}>{item.description}</Text>
                ),
              },
            ]}
            data={rankedTeams.flatMap((team) =>
              (team.movedMembers || []).map((m) => {
                const user = allUsers.find((u) => u.uid === m.memberUid);
                const withChapter = (name: string, chapterId?: string) => {
                  const chapter = chapters.find((c) => c.id === chapterId)?.name;
                  return chapter ? `${name} (${chapter})` : name;
                };
                return {
                  id: `${team.id}_${m.memberUid}`,
                  member: user?.name || 'Member',
                  chapter: chapters.find((c) => c.id === user?.chapterId)?.name || user?.chapterName || '—',
                  // Points earned for the eliminated team, as they stood at elimination.
                  points: m.points ?? '—',
                  from: withChapter(team.name, team.chapterId),
                  to: withChapter(m.targetTeamName, rankedTeams.find((t) => t.id === m.targetTeamId)?.chapterId),
                  date: team.eliminatedAt ? new Date(team.eliminatedAt).toLocaleString('en-IN') : '',
                  description: `Team before elimination: ${team.name}\nTeam after elimination: ${m.targetTeamName}`,
                };
              }),
            )}
            keyExtractor={(item) => item.id}
            paginate={false}
            loading={teamsLoading}
            emptyMessage="No members have been moved by an elimination yet."
          />
        </View>
      )}

      {/* TAB 2: TWISTS & SUBMISSION REVIEWS (Items 41, 45, 46) */}
      {activeTab === 'twists' && (
        <View>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.sectionTitle}>Twist Challenges Management</Text>
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={() => openTwistForm()}
            >
              <Ionicons name="add" size={16} color="#FFFFFF" />
              <Text style={styles.primaryBtnText}>Create Twist</Text>
            </TouchableOpacity>
          </View>

          {/* Twists List */}
          <View style={{ marginBottom: spacing.xl }}>
            <AdminDataTable
              columns={[
                { key: 'title', label: 'Twist Title', width: 220 },
                { key: 'description', label: 'Challenge Description', width: 300 },
                {
                  key: 'points',
                  label: 'Points',
                  width: 100,
                  render: (item: GameTwist) => (
                    <Text style={{ fontWeight: '800', color: colors.warning }}>+{item.points} PTS</Text>
                  ),
                },
                {
                  key: 'status',
                  label: 'Status',
                  width: 120,
                  render: (item: GameTwist) => (
                    <AdminStatusBadge
                      label={item.status === 'draft' ? 'Draft' : 'Published'}
                      color={item.status === 'draft' ? colors.warning : colors.success}
                    />
                  ),
                },
                {
                  key: 'actions',
                  label: 'Actions',
                  width: 120,
                  render: (item: GameTwist) => (
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <TouchableOpacity onPress={() => openTwistForm(item)} accessibilityLabel="Edit twist">
                        <Ionicons name="create-outline" size={18} color={colors.primary} />
                      </TouchableOpacity>
                      {item.status === 'draft' && (
                        <TouchableOpacity
                          onPress={() => updateRecord(`gameTwists/${item.id}`, { status: 'published', publishedAt: item.publishedAt || new Date().toISOString() })}
                        >
                          <Ionicons name="cloud-upload-outline" size={18} color={colors.primary} />
                        </TouchableOpacity>
                      )}
                      {canAdminDelete(adminUser, isGlobalAdmin) && (
                        <TouchableOpacity onPress={() => removeRecord(`gameTwists/${item.id}`)}>
                          <Ionicons name="trash-outline" size={18} color={colors.error} />
                        </TouchableOpacity>
                      )}
                    </View>
                  ),
                },
              ]}
              data={sortedTwists}
              keyExtractor={(item) => item.id}
              loading={twistsLoading}
              emptyMessage="No twists created yet."
            />
          </View>

          {/* Submissions Review (Item 46) */}
          <Text style={[styles.sectionTitle, { marginBottom: spacing.md }]}>Member Proof Submissions Review</Text>
          <AdminDataTable
            columns={[
              { key: 'twistTitle', label: 'Twist Title', width: 180 },
              { key: 'memberName', label: 'Member', width: 160 },
              { key: 'teamName', label: 'Team', width: 140 },
              { key: 'proofText', label: 'Proof Submitted', width: 240 },
              {
                key: 'pointsAwarded',
                label: 'Points',
                width: 90,
                render: (item: GameTwistEntry) => <Text style={{ fontWeight: '700' }}>+{item.pointsAwarded || 50}</Text>,
              },
              {
                key: 'status',
                label: 'Status',
                width: 110,
                render: (item: GameTwistEntry) => (
                  <AdminStatusBadge
                    label={item.status.toUpperCase()}
                    color={
                      item.status === 'approved'
                        ? colors.success
                        : item.status === 'rejected'
                        ? colors.error
                        : colors.warning
                    }
                  />
                ),
              },
              {
                key: 'actions',
                label: 'Review Actions',
                width: 180,
                render: (item: GameTwistEntry) => (
                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                    {item.status === 'pending' || item.status === 'draft' ? (
                      <>
                        <TouchableOpacity
                          style={styles.reviewApproveBtn}
                          onPress={() => handleReviewEntry(item, 'approved')}
                        >
                          <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                          <Text style={styles.reviewBtnText}>Approve</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.reviewRejectBtn}
                          onPress={() => handleReviewEntry(item, 'rejected')}
                        >
                          <Ionicons name="close" size={14} color="#FFFFFF" />
                          <Text style={styles.reviewBtnText}>Reject</Text>
                        </TouchableOpacity>
                      </>
                    ) : (
                      // Reviewed: allow changing the decision; server scoring follows the new status.
                      <TouchableOpacity
                        style={item.status === 'approved' ? styles.reviewRejectBtn : styles.reviewApproveBtn}
                        onPress={() => handleReviewEntry(item, item.status === 'approved' ? 'rejected' : 'approved')}
                        accessibilityLabel={`Change review to ${item.status === 'approved' ? 'rejected' : 'approved'}`}
                      >
                        <Ionicons name="swap-horizontal" size={14} color="#FFFFFF" />
                        <Text style={styles.reviewBtnText}>
                          {item.status === 'approved' ? 'Change to Reject' : 'Change to Approve'}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ),
              },
            ]}
            data={twistEntries}
            keyExtractor={(item) => item.id}
            loading={entriesLoading}
            emptyMessage="No twist proof submissions."
          />
        </View>
      )}

      {/* TAB 3: JAY THAKAR MISC POINTS LOG (Items 38, 39) */}
      {activeTab === 'misc_points' && (
        <View>
          <View style={styles.sectionHeaderRow}>
            <View>
              <Text style={styles.sectionTitle}>Miscellaneous Points Log</Text>
              <Text style={styles.sectionSubtitle}>
                Points granted by {JAY_THAKAR_NAME} ({JAY_THAKAR_EMAIL}) reflecting in tournament and member profiles.
              </Text>
            </View>
            <TouchableOpacity
              style={styles.actionBtnMisc}
              onPress={openMiscPointsModal}
            >
              <Ionicons name="add" size={16} color="#FFFFFF" />
              <Text style={styles.actionBtnText}>Grant Points</Text>
            </TouchableOpacity>
          </View>

          <AdminDataTable
            columns={[
              {
                key: 'createdAt',
                label: 'Date',
                width: 120,
                render: (item: GameMiscPointsEvent) => (
                  <Text>{new Date(item.createdAt).toLocaleDateString('en-IN')}</Text>
                ),
              },
              { key: 'memberName', label: 'Member Name', width: 180 },
              {
                key: 'teamId',
                label: 'Credited Team',
                width: 160,
                render: (item: GameMiscPointsEvent) => {
                  const team = teams.find((t) => t.id === item.teamId);
                  return <Text>{team?.name || 'Personal only'}</Text>;
                },
              },
              { key: 'reason', label: 'Reason / Event Occasion', width: 260 },
              {
                key: 'points',
                label: 'Points',
                width: 100,
                render: (item: GameMiscPointsEvent) => (
                  <Text style={{ fontWeight: '800', color: colors.success }}>+{item.points} PTS</Text>
                ),
              },
              {
                key: 'grantedBy',
                label: 'Granted By',
                width: 200,
                render: (item: GameMiscPointsEvent) => (
                  <Text style={{ ...typography.captionMedium, color: colors.primary, fontWeight: '700' }}>
                    {item.grantedBy} ({item.grantedByEmail})
                  </Text>
                ),
              },
            ]}
            data={miscPoints}
            keyExtractor={(item) => item.id}
            emptyMessage="No miscellaneous points recorded yet."
          />
        </View>
      )}

      {/* MODAL 1: Create or Edit Team */}
      <AdminModal
        visible={teamModalVisible}
        title={editingTeam ? 'Edit Tournament Team' : 'Create Tournament Team'}
        confirmLabel={editingTeam ? 'Save Changes' : 'Create Team'}
        confirmColor={colors.primary}
        onConfirm={handleSaveTeam}
        onCancel={() => {
          setTeamModalVisible(false);
          setEditingTeam(null);
        }}
      >
        <ScrollView
          style={{ maxHeight: 440 }}
          nestedScrollEnabled
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ gap: spacing.md, paddingBottom: spacing.md }}>
            <AdminFormField
              label="Team Name *"
              value={teamName}
              onChangeText={setTeamName}
              placeholder="e.g. Royal Brahmins XI"
            />
            <AdminDropdownField
              label="Chapter *"
              value={teamChapterId}
              options={chapterOptions}
              onSelect={handleSelectChapter}
            />
            {teamChapterName ? (
              <View
                style={{
                  backgroundColor: '#EFF6FF',
                  borderColor: '#BFDBFE',
                  borderWidth: 1,
                  padding: spacing.xs,
                  paddingHorizontal: spacing.sm,
                  borderRadius: borderRadius.sm,
                  marginTop: -spacing.xs,
                }}
              >
                <Text style={{ fontSize: 12, color: colors.primary, fontWeight: '700' }}>
                  ✓ Team Chapter: {teamChapterName}
                </Text>
                <Text style={{ fontSize: 11, color: colors.textSecondary, marginTop: 2 }}>
                  All members and sponsors must belong to this chapter. Assign commissioners with Assign Multi-Team Commissioner.
                </Text>
              </View>
            ) : (
              <View
                style={{
                  backgroundColor: '#FFFBEB',
                  borderColor: '#FDE68A',
                  borderWidth: 1,
                  padding: spacing.xs,
                  paddingHorizontal: spacing.sm,
                  borderRadius: borderRadius.sm,
                  marginTop: -spacing.xs,
                }}
              >
                <Text style={{ fontSize: 12, color: '#B45309', fontWeight: '500' }}>
                  ⚠️ Select a Chapter above first to choose Title Sponsor and Team Sponsor.
                </Text>
              </View>
            )}

            <AdminSearchableDropdown
              label="Title Sponsor (3.0X Points - Select Member from Chapter)"
              value={teamTitleSponsorUid}
              options={titleSponsorOptions}
              onSelect={handleSelectTitleSponsor}
              placeholder={teamChapterId ? "Type to search and select Title Sponsor..." : "Select Chapter first..."}
            />
            {teamTitleSponsorName ? (
              <View
                style={{
                  backgroundColor: '#FEF3C7',
                  borderColor: '#FDE68A',
                  borderWidth: 1,
                  padding: spacing.xs,
                  paddingHorizontal: spacing.sm,
                  borderRadius: borderRadius.sm,
                  marginTop: -spacing.xs,
                }}
              >
                <Text style={{ fontSize: 12, color: '#B45309', fontWeight: '700' }}>
                  ⭐ Title Sponsor: {teamTitleSponsorName} (3.0X Multiplier)
                </Text>
              </View>
            ) : null}

            <AdminSearchableDropdown
              label="Team Sponsor (2.0X Points - Select Member from Chapter)"
              value={teamSponsorUid}
              options={teamSponsorOptions}
              onSelect={handleSelectSponsor}
              placeholder={teamChapterId ? "Type to search and select Team Sponsor..." : "Select Chapter first..."}
            />
            {teamSponsorName ? (
              <View
                style={{
                  backgroundColor: '#F0FDF4',
                  borderColor: '#BBF7D0',
                  borderWidth: 1,
                  padding: spacing.xs,
                  paddingHorizontal: spacing.sm,
                  borderRadius: borderRadius.sm,
                  marginTop: -spacing.xs,
                }}
              >
                <Text style={{ fontSize: 12, color: colors.success, fontWeight: '700' }}>
                  ✓ Selected Sponsor: {teamSponsorName} (2.0X Multiplier)
                </Text>
              </View>
            ) : null}

          </View>
        </ScrollView>
      </AdminModal>

      {/* MODAL 2: Assign Multi-team Commissioner (Item 35) */}
      <AdminModal
        visible={commModalVisible}
        title="Assign Single Commissioner Across Multiple Teams"
        confirmLabel="Assign Commissioner"
        confirmColor={colors.primary}
        onConfirm={handleAssignCommissioner}
        onCancel={() => setCommModalVisible(false)}
      >
        <ScrollView style={{ maxHeight: 380 }}>
          <Text style={{ ...typography.caption, color: colors.textSecondary, marginBottom: spacing.sm }}>
            Select an active member to act as Commissioner across multiple teams simultaneously:
          </Text>

          <AdminDropdownField
            label="Commissioner Member *"
            value={selectedCommUid}
            options={activeUsers.map((u) => ({ key: u.uid, label: `${u.name} (${u.email})` }))}
            onSelect={setSelectedCommUid}
          />

          <Text style={{ ...typography.bodySmallMedium, marginTop: spacing.md, marginBottom: spacing.xs }}>
            Select Teams to Supervise:
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {teams.map((t) => {
              const selected = selectedCommTeamIds.includes(t.id);
              return (
                <TouchableOpacity
                  key={t.id}
                  style={{
                    backgroundColor: selected ? colors.primary : '#F1F5F9',
                    paddingHorizontal: 12,
                    paddingVertical: 6,
                    borderRadius: borderRadius.md,
                  }}
                  onPress={() => {
                    setSelectedCommTeamIds((prev) =>
                      prev.includes(t.id) ? prev.filter((id) => id !== t.id) : [...prev, t.id]
                    );
                  }}
                >
                  <Text style={{ color: selected ? '#FFFFFF' : colors.text, fontWeight: selected ? '700' : '500' }}>
                    {t.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </ScrollView>
      </AdminModal>

      {/* MODAL 3: Grant Misc Points by Jay Thakar (Item 38) */}
      <AdminModal
        visible={miscModalVisible}
        title={`Grant Miscellaneous Points — ${JAY_THAKAR_NAME}`}
        confirmLabel={
          grantingMisc
            ? 'Granting...'
            : miscTargetType === 'member' && miscTargetMemberUids.length > 1
            ? `Grant to ${miscTargetMemberUids.length} Members`
            : 'Grant Points'
        }
        confirmColor={colors.success}
        onConfirm={handleGrantMiscPoints}
        onCancel={() => setMiscModalVisible(false)}
        maxWidth={540}
      >
        <ScrollView style={{ maxHeight: 460 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
          <View style={styles.authBadge}>
            <Ionicons name="checkmark-circle" size={16} color="#047857" />
            <Text style={styles.authBadgeText}>Authorized Grantor: {JAY_THAKAR_NAME} ({JAY_THAKAR_EMAIL})</Text>
          </View>

          {/* Radio Button: Team vs Members Individually */}
          <View style={{ marginTop: spacing.md }}>
            <Text style={{ ...typography.bodySmallMedium, color: colors.text, marginBottom: spacing.xs }}>
              Grant Points To: *
            </Text>
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <TouchableOpacity
                accessibilityRole="radio"
                accessibilityState={{ selected: miscTargetType === 'team' }}
                style={[styles.miscRadioOption, miscTargetType === 'team' && styles.miscRadioOptionSelected]}
                onPress={() => {
                  setMiscTargetType('team');
                  if (!miscTargetTeamId) {
                    setMiscTargetTeamId(tournamentTeams[0]?.id || teams[0]?.id || '');
                  }
                }}
              >
                <Ionicons
                  name={miscTargetType === 'team' ? 'radio-button-on' : 'radio-button-off'}
                  size={18}
                  color={miscTargetType === 'team' ? colors.primary : colors.textSecondary}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.miscRadioOptionTitle}>Team</Text>
                  <Text style={styles.miscRadioOptionSub}>Direct to team</Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                accessibilityRole="radio"
                accessibilityState={{ selected: miscTargetType === 'member' }}
                style={[styles.miscRadioOption, miscTargetType === 'member' && styles.miscRadioOptionSelected]}
                onPress={() => {
                  setMiscTargetType('member');
                  setMiscTargetTeamId('');
                }}
              >
                <Ionicons
                  name={miscTargetType === 'member' ? 'radio-button-on' : 'radio-button-off'}
                  size={18}
                  color={miscTargetType === 'member' ? colors.primary : colors.textSecondary}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.miscRadioOptionTitle}>Members Individually</Text>
                  <Text style={styles.miscRadioOptionSub}>Single or multiple</Text>
                </View>
              </TouchableOpacity>
            </View>
          </View>

          {miscTargetType === 'team' ? (
            /* TEAM OPTION: Dropdown to select team + points amount field */
            <>
              <View style={{ marginTop: spacing.md }}>
                <AdminDropdownField
                  label="Select Team *"
                  value={miscTargetTeamId}
                  options={(tournamentTeams.length > 0 ? tournamentTeams : teams).map((t) => ({
                    key: t.id,
                    label: t.name,
                  }))}
                  onSelect={setMiscTargetTeamId}
                />
              </View>

              <View style={{ marginTop: spacing.md }}>
                <AdminFormField
                  label="Points Amount *"
                  value={miscPointsAmt}
                  onChangeText={setMiscPointsAmt}
                  keyboardType="numeric"
                  placeholder="e.g. 50, 100, 200"
                />
              </View>

              <View style={{ marginTop: spacing.md }}>
                <AdminFormField
                  label="Reason / Occasion *"
                  value={miscReason}
                  onChangeText={setMiscReason}
                  placeholder="e.g. Best team presentation, event hosting"
                />
              </View>
            </>
          ) : (
            /* MEMBER OPTION: Multi-select member list + optional recipient team + points amount + reason */
            <>
              <View style={{ marginTop: spacing.md }}>
                <Text style={{ ...typography.bodySmallMedium, color: colors.text, marginBottom: 4 }}>
                  Recipient Members * ({miscTargetMemberUids.length} selected)
                </Text>

                {/* Search bar */}
                <View style={styles.miscMemberSearchRow}>
                  <Ionicons name="search" size={16} color={colors.textSecondary} />
                  <TextInput
                    style={styles.miscMemberSearchInput}
                    placeholder="Search by name or business..."
                    placeholderTextColor={colors.textSecondary}
                    value={miscMemberSearch}
                    onChangeText={setMiscMemberSearch}
                  />
                  {miscMemberSearch.length > 0 && (
                    <TouchableOpacity onPress={() => setMiscMemberSearch('')}>
                      <Ionicons name="close-circle" size={16} color={colors.textSecondary} />
                    </TouchableOpacity>
                  )}
                </View>

                {/* Quick actions */}
                <View style={styles.miscMemberActionRow}>
                  <Text style={styles.miscMemberCountText}>
                    Showing {filteredMiscMembers.length} member{filteredMiscMembers.length === 1 ? '' : 's'}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: spacing.md }}>
                    <TouchableOpacity onPress={handleSelectAllFilteredMiscMembers}>
                      <Text style={styles.miscMemberActionLink}>
                        {filteredMiscMembers.length > 0 &&
                        filteredMiscMembers.every((m) => miscTargetMemberUids.includes(m.uid))
                          ? 'Deselect Filtered'
                          : 'Select Filtered'}
                      </Text>
                    </TouchableOpacity>
                    {miscTargetMemberUids.length > 0 && (
                      <TouchableOpacity onPress={() => setMiscTargetMemberUids([])}>
                        <Text style={[styles.miscMemberActionLink, { color: colors.error }]}>Clear All</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>

                {/* Scrollable list */}
                <ScrollView
                  style={styles.miscMemberList}
                  nestedScrollEnabled
                  keyboardShouldPersistTaps="handled"
                >
                  {filteredMiscMembers.length === 0 ? (
                    <Text style={styles.miscMemberEmptyText}>No members match "{miscMemberSearch}"</Text>
                  ) : (
                    filteredMiscMembers.map((u) => {
                      const isSelected = miscTargetMemberUids.includes(u.uid);
                      const userTeamName = userToTeamMap[u.uid]?.teamName;
                      return (
                        <TouchableOpacity
                          key={u.uid}
                          style={[styles.miscMemberItem, isSelected && styles.miscMemberItemSelected]}
                          onPress={() => toggleMiscMember(u.uid)}
                          activeOpacity={0.7}
                        >
                          <Ionicons
                            name={isSelected ? 'checkbox' : 'square-outline'}
                            size={18}
                            color={isSelected ? colors.primary : colors.textSecondary}
                          />
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.miscMemberItemName, isSelected && styles.miscMemberItemNameSelected]}>
                              {u.name}
                            </Text>
                            <Text style={styles.miscMemberItemSub}>
                              {u.businessName || 'Member'}
                              {userTeamName ? ` • ${userTeamName}` : ''}
                            </Text>
                          </View>
                        </TouchableOpacity>
                      );
                    })
                  )}
                </ScrollView>
              </View>

              <View style={{ marginTop: spacing.md }}>
                <AdminDropdownField
                  label="Recipient Team (Optional)"
                  value={miscTargetTeamId}
                  options={[
                    { key: '', label: "Auto (Each member's assigned team)" },
                    ...(tournamentTeams.length > 0 ? tournamentTeams : teams).map((t) => ({
                      key: t.id,
                      label: t.name,
                    })),
                  ]}
                  onSelect={setMiscTargetTeamId}
                />
              </View>

              <View style={{ marginTop: spacing.md }}>
                <AdminFormField
                  label="Points Amount *"
                  value={miscPointsAmt}
                  onChangeText={setMiscPointsAmt}
                  keyboardType="numeric"
                  placeholder="e.g. 50, 100, 200"
                />
              </View>

              <View style={{ marginTop: spacing.md }}>
                <AdminFormField
                  label="Reason / Occasion *"
                  value={miscReason}
                  onChangeText={setMiscReason}
                  placeholder="e.g. Special festival host, exceptional cross-chapter referral"
                />
              </View>
            </>
          )}
        </ScrollView>
      </AdminModal>

      {/* MODAL 4: Create Twist (Draft / Publish) (Items 41, 45) */}
      <AdminModal
        visible={twistModalVisible}
        title={editingTwistId ? "Edit Twist Challenge" : "Create Twist Challenge"}
        confirmLabel={editingTwistId ? "Save Changes" : "Save Twist"}
        confirmColor={colors.primary}
        onConfirm={handleSaveTwist}
        onCancel={() => { setTwistModalVisible(false); setEditingTwistId(null); }}
      >
        <View style={{ gap: spacing.md }}>
          <AdminFormField
            label="Twist Title *"
            value={twistTitle}
            onChangeText={setTwistTitle}
            placeholder="e.g. Bring 3 Visitors to this week's meet"
          />
          <AdminFormField
            label="Description *"
            value={twistDesc}
            onChangeText={setTwistDesc}
            placeholder="Detail instructions for members to earn this twist bonus"
            multiline
            numberOfLines={3}
          />
          <AdminFormField
            label="Award Points *"
            value={twistPoints}
            onChangeText={setTwistPoints}
            keyboardType="numeric"
            placeholder="e.g. 150"
          />
          <AdminDropdownField
            label="Publish Status (Item 45) *"
            value={twistStatus}
            options={[
              { key: 'published', label: 'Published (Live to all members)' },
              { key: 'draft', label: 'Draft (Save for later)' },
            ]}
            onSelect={(val) => setTwistStatus(val as any)}
          />
        </View>
      </AdminModal>

      {/* MODAL 5: Team Elimination Custom Deadline */}
      <AdminModal
        visible={eliminationModalVisible}
        title="Custom Elimination Deadline"
        confirmLabel={savingDeadline ? 'Saving...' : 'Set Deadline'}
        confirmColor={colors.primary}
        onConfirm={handleSaveDeadline}
        onCancel={() => setEliminationModalVisible(false)}
      >
        <ScrollView style={{ maxHeight: 480 }} keyboardShouldPersistTaps="handled">
          <View style={{ padding: spacing.xs, gap: spacing.md }}>
            <View style={styles.deadlineInfoCard}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Ionicons name="timer-outline" size={20} color={colors.primary} />
                <Text style={styles.deadlineCardTitle}>Current Elimination Deadline</Text>
              </View>
              <Text style={styles.deadlineCardValue}>
                {(selectedTournament || tournament)?.weeklyEliminationDeadline
                  ? new Date((selectedTournament || tournament)!.weeklyEliminationDeadline).toLocaleString('en-IN', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })
                  : 'None scheduled (auto-elimination disabled)'}
              </Text>
            </View>

            {(selectedTournament || tournament)?.weeklyEliminationDeadline && (
              <TouchableOpacity
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  backgroundColor: '#FEE2E2',
                  borderColor: '#FCA5A5',
                  borderWidth: 1,
                  paddingVertical: 8,
                  borderRadius: borderRadius.md,
                }}
                onPress={handleClearDeadline}
                activeOpacity={0.8}
              >
                <Ionicons name="close-circle-outline" size={16} color="#DC2626" />
                <Text style={{ fontSize: 13, fontWeight: '700', color: '#DC2626' }}>
                  Clear Current Elimination Deadline
                </Text>
              </TouchableOpacity>
            )}

            <View>
              <Text style={styles.formFieldLabel}>Select Elimination Date *</Text>
              <DatePickerField value={deadlineDate} onChange={setDeadlineDate} />
            </View>

            <View>
              <Text style={styles.formFieldLabel}>Select Elimination Cutoff Time *</Text>
              <TimePickerField value={deadlineTime} onChange={setDeadlineTime} />
            </View>

            <TouchableOpacity
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                backgroundColor: '#FEF2F2',
                borderColor: '#EF4444',
                borderWidth: 1,
                paddingVertical: 10,
                borderRadius: borderRadius.md,
                marginTop: spacing.xs,
              }}
              onPress={handleEliminateLowestTeamNow}
              activeOpacity={0.8}
            >
              <Ionicons name="flash-outline" size={16} color="#DC2626" />
              <Text style={{ fontSize: 13, fontWeight: '700', color: '#DC2626' }}>
                Eliminate Lowest Team Now (Instant)
              </Text>
            </TouchableOpacity>

            <View style={styles.deadlineHelperBox}>
              <Ionicons name="information-circle-outline" size={18} color="#0284C7" />
              <Text style={styles.deadlineHelperText}>
                Custom Elimination: Only deadlines explicitly set by the admin will trigger team elimination. No automatic weekly recurring eliminations will run. Once a deadline passes and the lowest team is eliminated, the deadline clears until you set a new one.
              </Text>
            </View>
          </View>
        </ScrollView>
      </AdminModal>

      {/* MODAL 6: Manage Team Roster & Add Members */}
      <AdminModal
        visible={rosterModalVisible}
        title={currentModalTeam ? `Team Roster — ${currentModalTeam.name}` : 'Manage Team Members'}
        confirmLabel={
          rosterActiveTab === 'add'
            ? savingRoster
              ? 'Adding...'
              : `Add ${selectedMemberUidsToAdd.length} Members`
            : 'Done'
        }
        confirmColor={colors.primary}
        onConfirm={() => {
          if (rosterActiveTab === 'add' && currentModalTeam && selectedMemberUidsToAdd.length > 0) {
            handleAddSelectedMembers(currentModalTeam.id);
          } else {
            setRosterModalVisible(false);
          }
        }}
        onCancel={() => setRosterModalVisible(false)}
      >
        <ScrollView style={{ maxHeight: 480 }}>
          {/* Team Switcher dropdown */}
          {teams.length > 1 && (
            <View style={{ marginBottom: spacing.md }}>
              <AdminDropdownField
                label="Selected Team"
                value={currentModalTeam?.id || ''}
                options={teams.map((t) => ({ key: t.id, label: `${t.name} (${t.memberUids?.length || 0} members)` }))}
                onSelect={(id) => {
                  const t = teams.find((item) => item.id === id);
                  if (t) {
                    setSelectedTeamForRoster(t);
                    setSelectedMemberUidsToAdd([]);
                  }
                }}
              />
            </View>
          )}

          {/* Chapter requirement banner */}
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              backgroundColor: '#EFF6FF',
              borderColor: '#BFDBFE',
              borderWidth: 1,
              padding: spacing.xs,
              paddingHorizontal: spacing.sm,
              borderRadius: borderRadius.sm,
              marginBottom: spacing.sm,
            }}
          >
            <Ionicons name="business" size={14} color={colors.primary} />
            <Text style={{ fontSize: 12, color: colors.primary, fontWeight: '700' }}>
              Chapter: {currentModalTeam?.chapterName || (currentModalTeam?.chapterId ? getChapterName(currentModalTeam.chapterId, chapters) : 'All Chapters')}
            </Text>
            <Text style={{ fontSize: 11, color: colors.textSecondary, marginLeft: 'auto' }}>
              Members restricted to this chapter
            </Text>
          </View>

          {/* Sub tabs: Current Roster vs Add Members */}
          <View style={styles.rosterTabBar}>
            <TouchableOpacity
              style={[styles.rosterTab, rosterActiveTab === 'current' && styles.rosterTabActive]}
              onPress={() => setRosterActiveTab('current')}
            >
              <Text
                style={[
                  styles.rosterTabText,
                  rosterActiveTab === 'current' && styles.rosterTabTextActive,
                ]}
              >
                Enrolled Members ({currentTeamMembers.length})
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.rosterTab, rosterActiveTab === 'add' && styles.rosterTabActive]}
              onPress={() => setRosterActiveTab('add')}
            >
              <Text
                style={[
                  styles.rosterTabText,
                  rosterActiveTab === 'add' && styles.rosterTabTextActive,
                ]}
              >
                + Add Members {selectedMemberUidsToAdd.length > 0 ? `(${selectedMemberUidsToAdd.length})` : ''}
              </Text>
            </TouchableOpacity>
          </View>

          {/* TAB: Current Enrolled Roster */}
          {rosterActiveTab === 'current' && (
            <View style={{ marginTop: spacing.sm }}>
              {currentTeamMembers.length === 0 ? (
                <View style={styles.emptyRosterBox}>
                  <Ionicons name="people-outline" size={32} color={colors.textTertiary} />
                  <Text style={styles.emptyRosterText}>No members enrolled in this team yet.</Text>
                  <TouchableOpacity
                    style={[styles.primaryBtn, { alignSelf: 'center', marginTop: spacing.md }]}
                    onPress={() => setRosterActiveTab('add')}
                  >
                    <Ionicons name="person-add" size={14} color="#FFFFFF" />
                    <Text style={styles.primaryBtnText}>Add Members Now</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={{ gap: spacing.xs }}>
                  {currentTeamMembers.map((member) => (
                    <View key={member.uid} style={styles.memberRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.memberName}>{member.name}</Text>
                        <Text style={styles.memberSubtitle}>
                          {member.businessName ? `${member.businessName} • ` : ''}
                          {member.phone || member.email}
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={styles.removeMemberBtn}
                        onPress={() => currentModalTeam && handleRemoveMember(currentModalTeam.id, member.uid, member.name)}
                      >
                        <Ionicons name="trash-outline" size={15} color={colors.error} />
                        <Text style={styles.removeMemberText}>Remove</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}

          {/* TAB: Add New Members */}
          {rosterActiveTab === 'add' && (
            <View style={{ marginTop: spacing.sm }}>
              <Text style={{ ...typography.caption, color: colors.textSecondary, marginBottom: spacing.xs }}>
                Select members to enroll into "{currentModalTeam?.name}".
              </Text>

              {/* Search input */}
              <View style={styles.searchBox}>
                <Ionicons name="search" size={16} color={colors.textTertiary} />
                <TextInput
                  style={styles.searchInput}
                  value={memberSearchQuery}
                  onChangeText={setMemberSearchQuery}
                  placeholder="Search by name, business, or email..."
                  placeholderTextColor={colors.textTertiary}
                />
                {memberSearchQuery ? (
                  <TouchableOpacity onPress={() => setMemberSearchQuery('')}>
                    <Ionicons name="close-circle" size={16} color={colors.textTertiary} />
                  </TouchableOpacity>
                ) : null}
              </View>

              {/* Selection summary */}
              {selectedMemberUidsToAdd.length > 0 && (
                <View style={styles.selectionBanner}>
                  <Text style={styles.selectionBannerText}>
                    ✓ {selectedMemberUidsToAdd.length} member(s) selected
                  </Text>
                  <TouchableOpacity onPress={() => setSelectedMemberUidsToAdd([])}>
                    <Text style={styles.clearSelectionText}>Clear</Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* Members List */}
              <View style={{ maxHeight: 260 }}>
                {availableMembersToAdd.length === 0 ? (
                  <Text style={styles.emptySearchText}>No matching members found.</Text>
                ) : (
                  availableMembersToAdd.slice(0, 50).map((user) => {
                    const isSelected = selectedMemberUidsToAdd.includes(user.uid);
                    const memberTeamInfo = userToTeamMap[user.uid];
                    const isInOtherTeam = !!memberTeamInfo && memberTeamInfo.teamId !== currentModalTeam?.id;

                    return (
                      <TouchableOpacity
                        key={user.uid}
                        disabled={isInOtherTeam}
                        style={[
                          styles.memberSelectRow,
                          isSelected && styles.memberSelectRowActive,
                          isInOtherTeam && styles.memberSelectRowDisabled,
                          Platform.OS === 'web' && isInOtherTeam ? ({ cursor: 'not-allowed' } as any) : null,
                        ]}
                        onPress={() => {
                          if (isInOtherTeam) return;
                          setSelectedMemberUidsToAdd((prev) =>
                            prev.includes(user.uid)
                              ? prev.filter((id) => id !== user.uid)
                              : [...prev, user.uid]
                          );
                        }}
                        activeOpacity={isInOtherTeam ? 1 : 0.7}
                      >
                        <Ionicons
                          name={
                            isInOtherTeam
                              ? 'lock-closed'
                              : isSelected
                              ? 'checkbox'
                              : 'square-outline'
                          }
                          size={isInOtherTeam ? 16 : 20}
                          color={
                            isInOtherTeam
                              ? '#94A3B8'
                              : isSelected
                              ? colors.primary
                              : colors.textTertiary
                          }
                          style={isInOtherTeam ? { marginHorizontal: 2 } : undefined}
                        />
                        <View style={{ flex: 1, marginLeft: 8 }}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                            <Text
                              style={[
                                styles.memberName,
                                isSelected && { color: colors.primary },
                                isInOtherTeam && { color: '#64748B' },
                              ]}
                            >
                              {user.name}
                            </Text>
                            {isInOtherTeam && memberTeamInfo?.teamName ? (
                              <View style={styles.inTeamBadge}>
                                <Text style={styles.inTeamBadgeText}>
                                  In team: {memberTeamInfo.teamName}
                                </Text>
                              </View>
                            ) : null}
                          </View>
                          <Text style={[styles.memberSubtitle, isInOtherTeam && { color: '#94A3B8' }]}>
                            {user.businessName ? `${user.businessName} • ` : ''}
                            {user.email || user.phone}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })
                )}
              </View>

              {/* Add Button */}
              {selectedMemberUidsToAdd.length > 0 && (
                <TouchableOpacity
                  style={[styles.primaryBtn, { marginTop: spacing.md, justifyContent: 'center' }]}
                  onPress={() => currentModalTeam && handleAddSelectedMembers(currentModalTeam.id)}
                  disabled={savingRoster}
                >
                  <Ionicons name="person-add" size={16} color="#FFFFFF" />
                  <Text style={styles.primaryBtnText}>
                    {savingRoster ? 'Adding...' : `Add ${selectedMemberUidsToAdd.length} Members to Team`}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </ScrollView>
      </AdminModal>
      {/* MODAL 7: BBL Point Structure Reference Slider */}
      <AdminModal
        visible={rulesModalVisible}
        title="Official BBL Point Structure"
        confirmLabel="Close"
        confirmColor={colors.primary}
        onConfirm={() => setRulesModalVisible(false)}
        onCancel={() => setRulesModalVisible(false)}
        maxWidth={800}
      >
        <View style={styles.sliderContainer}>
          {/* Slide Switcher Header / Tabs */}
          <View style={styles.sliderTabRow}>
            {BBL_POINT_STRUCTURE_IMAGES.map((item, idx) => {
              const isActive = pointStructureSlideIndex === idx;
              return (
                <TouchableOpacity
                  key={item.id}
                  style={[styles.sliderTabBtn, isActive && styles.sliderTabBtnActive]}
                  onPress={() => setPointStructureSlideIndex(idx)}
                  activeOpacity={0.7}
                >
                  <Ionicons
                    name={isActive ? 'document-text' : 'document-text-outline'}
                    size={16}
                    color={isActive ? '#FFFFFF' : colors.textSecondary}
                  />
                  <Text style={[styles.sliderTabBtnText, isActive && styles.sliderTabBtnTextActive]}>
                    {item.title}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Main Slide Display with Left/Right Arrows */}
          <View style={styles.sliderMainView}>
            {/* Previous Button */}
            <TouchableOpacity
              style={[
                styles.sliderNavBtn,
                styles.sliderNavBtnLeft,
                pointStructureSlideIndex === 0 && styles.sliderNavBtnDisabled,
              ]}
              disabled={pointStructureSlideIndex === 0}
              onPress={() => setPointStructureSlideIndex((prev) => Math.max(0, prev - 1))}
              activeOpacity={0.7}
              accessibilityLabel="Previous image"
            >
              <Ionicons
                name="chevron-back"
                size={24}
                color={pointStructureSlideIndex === 0 ? '#94A3B8' : '#1E293B'}
              />
            </TouchableOpacity>

            {/* Scrollable / Zoomable Image View */}
            <ScrollView
              style={styles.sliderImageScroll}
              contentContainerStyle={styles.sliderImageContent}
              maximumZoomScale={3}
              minimumZoomScale={1}
              showsHorizontalScrollIndicator={false}
              showsVerticalScrollIndicator={false}
            >
              <Image
                source={BBL_POINT_STRUCTURE_IMAGES[pointStructureSlideIndex].source}
                style={styles.sliderImage}
                resizeMode="contain"
              />
            </ScrollView>

            {/* Next Button */}
            <TouchableOpacity
              style={[
                styles.sliderNavBtn,
                styles.sliderNavBtnRight,
                pointStructureSlideIndex === BBL_POINT_STRUCTURE_IMAGES.length - 1 && styles.sliderNavBtnDisabled,
              ]}
              disabled={pointStructureSlideIndex === BBL_POINT_STRUCTURE_IMAGES.length - 1}
              onPress={() =>
                setPointStructureSlideIndex((prev) =>
                  Math.min(BBL_POINT_STRUCTURE_IMAGES.length - 1, prev + 1)
                )
              }
              activeOpacity={0.7}
              accessibilityLabel="Next image"
            >
              <Ionicons
                name="chevron-forward"
                size={24}
                color={
                  pointStructureSlideIndex === BBL_POINT_STRUCTURE_IMAGES.length - 1
                    ? '#94A3B8'
                    : '#1E293B'
                }
              />
            </TouchableOpacity>
          </View>

          {/* Slide Indicator Dots & Counter */}
          <View style={styles.sliderFooter}>
            <View style={styles.sliderDotsRow}>
              {BBL_POINT_STRUCTURE_IMAGES.map((_, idx) => (
                <TouchableOpacity
                  key={idx}
                  onPress={() => setPointStructureSlideIndex(idx)}
                  style={[
                    styles.sliderDot,
                    pointStructureSlideIndex === idx && styles.sliderDotActive,
                  ]}
                />
              ))}
            </View>
            <Text style={styles.sliderCounterText}>
              Page {pointStructureSlideIndex + 1} of {BBL_POINT_STRUCTURE_IMAGES.length}
            </Text>
          </View>
        </View>
      </AdminModal>

      {/* MODAL 8: Delete Team Confirmation */}
      <AdminModal
        visible={!!deleteTeamModal}
        title="Delete Team"
        message={`How should team "${deleteTeamModal?.name}" be deleted?`}
        confirmLabel={
          deletingTeam
            ? 'Deleting...'
            : deleteTeamRedistribute ? 'Delete & Redistribute' : 'Delete Only'
        }
        confirmColor={colors.error}
        onConfirm={confirmDeleteTeam}
        onCancel={() => setDeleteTeamModal(null)}
      >
        <View style={{ gap: spacing.sm }}>
          {[
            { value: true, title: 'Delete & redistribute members', hint: 'Members are spread across the remaining teams and each takes their own points along.' },
            { value: false, title: 'Delete only', hint: 'Members become unassigned (add them to teams later). The team\'s points are dropped.' },
          ].map((opt) => {
            const selected = deleteTeamRedistribute === opt.value;
            return (
              <TouchableOpacity
                key={opt.title}
                onPress={() => setDeleteTeamRedistribute(opt.value)}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                style={[styles.deleteOption, selected && styles.deleteOptionSelected]}
              >
                <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={18} color={selected ? colors.error : colors.textSecondary} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.deleteOptionTitle}>{opt.title}</Text>
                  <Text style={styles.deleteOptionHint}>{opt.hint}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </AdminModal>

      {/* MODAL 9: Remove Member Confirmation */}
      <AdminModal
        visible={!!removeMemberTarget}
        title="Remove Member from Team"
        message={`Are you sure you want to remove ${removeMemberTarget?.memberName} from this team?`}
        confirmLabel={removingMember ? 'Removing...' : 'Remove'}
        confirmColor={colors.error}
        onConfirm={confirmRemoveMember}
        onCancel={() => setRemoveMemberTarget(null)}
      />

      {/* MODAL 10: Team Points & Individual Member Point Entries */}
      <Modal
        visible={pointsModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setPointsModalVisible(false)}
      >
        <View style={styles.pointsModalBackdrop}>
          <View style={styles.pointsModalContainer}>
            {/* Header */}
            <View style={styles.pointsModalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
                <View
                  style={[
                    styles.teamColorPill,
                    { backgroundColor: selectedTeamForPoints?.color || '#B91C1C' },
                  ]}
                />
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <Text style={styles.pointsModalTitle}>
                      {selectedTeamForPoints?.name || 'Team'} — Points Ledger
                    </Text>
                    <View style={styles.pointsTotalBadge}>
                      <Ionicons name="trophy" size={14} color="#B45309" />
                      <Text style={styles.pointsTotalBadgeText}>
                        {teamPointsBreakdown ? `${teamPointsBreakdown.totalPoints} PTS` : `${selectedTeamForPoints?.points || 0} PTS`}
                      </Text>
                    </View>
                  </View>
                  <Text style={styles.pointsModalSubtitle}>
                    Team Sponsor: {selectedTeamForPoints?.sponsorName || 'N/A'} • Points awarded ONLY from activities at or after joining
                  </Text>
                </View>
              </View>

              <TouchableOpacity
                onPress={() => setPointsModalVisible(false)}
                style={styles.modalCloseButton}
                activeOpacity={0.7}
              >
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {/* Member Filter Chips */}
            <View style={styles.memberFilterContainer}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8, paddingHorizontal: spacing.md, paddingVertical: 10 }}
              >
                <TouchableOpacity
                  onPress={() => setSelectedMemberFilterUid('all')}
                  style={[
                    styles.memberChip,
                    selectedMemberFilterUid === 'all' && styles.memberChipActive,
                  ]}
                  activeOpacity={0.8}
                >
                  <Text
                    style={[
                      styles.memberChipText,
                      selectedMemberFilterUid === 'all' && styles.memberChipTextActive,
                    ]}
                  >
                    All Members ({teamPointsBreakdown?.awardedEntries?.length || 0})
                  </Text>
                </TouchableOpacity>

                {(teamPointsBreakdown?.members || []).map((m) => (
                  <TouchableOpacity
                    key={m.uid}
                    onPress={() => setSelectedMemberFilterUid(m.uid)}
                    style={[
                      styles.memberChip,
                      selectedMemberFilterUid === m.uid && styles.memberChipActive,
                    ]}
                    activeOpacity={0.8}
                  >
                    <Text
                      style={[
                        styles.memberChipText,
                        selectedMemberFilterUid === m.uid && styles.memberChipTextActive,
                      ]}
                    >
                      {m.name} ({m.totalPoints} pts)
                    </Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>

            {/* Entries List or Loader */}
            {loadingPointsBreakdown ? (
              <View style={styles.pointsLoadingContainer}>
                <ActivityIndicator size="large" color={colors.primary} />
                <Text style={styles.pointsLoadingText}>
                  Calculating points from database records since team join date...
                </Text>
              </View>
            ) : (
              <ScrollView style={styles.pointsListScroll} contentContainerStyle={{ padding: spacing.md, paddingBottom: 24 }}>
                {(() => {
                  const filteredEntries = (teamPointsBreakdown?.awardedEntries || []).filter((e) => {
                    if (selectedMemberFilterUid === 'all') return true;
                    return e.memberUid === selectedMemberFilterUid;
                  });

                  if (filteredEntries.length === 0) {
                    return (
                      <View style={styles.emptyPointsContainer}>
                        <Ionicons name="stats-chart-outline" size={44} color={colors.textTertiary} />
                        <Text style={styles.emptyPointsTitle}>No Point Entries Recorded</Text>
                        <Text style={styles.emptyPointsSubtitle}>
                          {selectedMemberFilterUid === 'all'
                            ? 'Points are dynamically calculated ONLY from activities that occurred at or after each user joined this team. Historical activities before joining are ignored.'
                            : 'This member has not logged any activities since joining the team.'}
                        </Text>
                      </View>
                    );
                  }

                  return (
                    <View style={{ gap: 10 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 }}>
                        <Text style={{ ...typography.captionSmall, color: colors.textSecondary, fontWeight: '700' }}>
                          AWARDED POINT ENTRIES ({filteredEntries.length})
                        </Text>
                        <Text style={{ ...typography.captionSmall, color: colors.textTertiary }}>
                          Admin can delete any entry to recalculate points
                        </Text>
                      </View>

                      {filteredEntries.map((entry) => {
                        const isPenalty = entry.awardedPoints < 0;
                        let typeBg = '#EFF6FF';
                        let typeText = '#1D4ED8';
                        let typeBorder = '#BFDBFE';

                        if (entry.type === 'business') {
                          typeBg = '#ECFDF5';
                          typeText = '#047857';
                          typeBorder = '#A7F3D0';
                        } else if (entry.type === 'referral') {
                          typeBg = '#FFFBEB';
                          typeText = '#B45309';
                          typeBorder = '#FDE68A';
                        } else if (entry.type === 'visitor') {
                          typeBg = '#F5F3FF';
                          typeText = '#6D28D9';
                          typeBorder = '#DDD6FE';
                        } else if (entry.type === 'induction') {
                          typeBg = '#FDF2F8';
                          typeText = '#BE185D';
                          typeBorder = '#FBCFE8';
                        } else if (entry.type === 'attendance') {
                          typeBg = '#F8FAFC';
                          typeText = '#334155';
                          typeBorder = '#CBD5E1';
                        } else if (entry.type === 'penalty') {
                          typeBg = '#FEF2F2';
                          typeText = '#B91C1C';
                          typeBorder = '#FECACA';
                        } else if (entry.type === 'twist') {
                          typeBg = '#FFF7ED';
                          typeText = '#C2410C';
                          typeBorder = '#FED7AA';
                        }

                        return (
                          <View key={entry.id} style={styles.entryRowCard}>
                            <View style={{ flex: 1, gap: 4 }}>
                              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <View style={[styles.entryTypeTag, { backgroundColor: typeBg, borderColor: typeBorder }]}>
                                  <Text style={[styles.entryTypeTagText, { color: typeText }]}>
                                    {entry.typeLabel}
                                  </Text>
                                </View>
                                <Text style={styles.entryDateText}>
                                  📅 {entry.date}
                                </Text>
                                <View style={styles.entryMultiplierPill}>
                                  <Text style={styles.entryMultiplierPillText}>
                                    {entry.multiplier}X
                                  </Text>
                                </View>
                              </View>

                              <Text style={styles.entryMemberName}>
                                {entry.memberName}
                              </Text>

                              <Text style={styles.entryDescription}>
                                {entry.description}
                              </Text>
                              {visitorContact(entry) ? (
                                <Text style={styles.entryDescription} selectable>
                                  {visitorContact(entry)}
                                </Text>
                              ) : null}

                              <Text style={styles.entryCalculationFormula}>
                                Base: {entry.basePoints.toLocaleString('en-IN')} pts × {entry.multiplier}X
                                {entry.rawAmount ? ` • Amount: ₹${entry.rawAmount.toLocaleString('en-IN')}` : ''}
                              </Text>
                            </View>

                            <View style={styles.entryPointsColumn}>
                              <Text style={[styles.entryPointsValue, { color: isPenalty ? colors.error : colors.success }]}>
                                {entry.awardedPoints > 0 ? `+${entry.awardedPoints.toLocaleString('en-IN')}` : entry.awardedPoints.toLocaleString('en-IN')} PTS
                              </Text>

                              {entry.canDelete && ledgerEditKind(entry.deletePath) && (
                                <TouchableOpacity
                                  onPress={() => openEditEntry(entry)}
                                  style={[styles.deleteEntryBtn, { borderColor: colors.primary }]}
                                  activeOpacity={0.7}
                                >
                                  <Ionicons name="create-outline" size={13} color={colors.primary} />
                                  <Text style={[styles.deleteEntryBtnText, { color: colors.primary }]}>Edit</Text>
                                </TouchableOpacity>
                              )}
                              {entry.canDelete && (
                                <TouchableOpacity
                                  onPress={() => setEntryToDelete(entry)}
                                  style={styles.deleteEntryBtn}
                                  activeOpacity={0.7}
                                >
                                  <Ionicons name="trash-outline" size={13} color={colors.error} />
                                  <Text style={styles.deleteEntryBtnText}>Delete</Text>
                                </TouchableOpacity>
                              )}
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  );
                })()}
              </ScrollView>
            )}

            {/* Footer */}
            <View style={styles.pointsModalFooter}>
              <Text style={{ ...typography.captionSmall, color: colors.textSecondary, flex: 1 }}>
                Deleted entries move to the archive and can be restored. Weekly penalties are calculated and cannot be edited.
              </Text>
              <TouchableOpacity
                onPress={() => setArchiveVisible(true)}
                style={[styles.pointsModalCloseBtn, { backgroundColor: colors.textSecondary }]}
                activeOpacity={0.8}
              >
                <Text style={styles.pointsModalCloseBtnText}>
                  Archive ({ledgerArchive.filter((a) => a.entry?.teamId === selectedTeamForPoints?.id).length})
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setPointsModalVisible(false)}
                style={styles.pointsModalCloseBtn}
                activeOpacity={0.8}
              >
                <Text style={styles.pointsModalCloseBtnText}>Close</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL 11: Confirm Delete Point Entry */}
      <AdminModal
        visible={!!entryToDelete}
        title="Delete Awarded Point Entry? 🗑️"
        message={
          entryToDelete
            ? `Are you sure you want to delete this point entry for "${entryToDelete.memberName}"?\n\n• Category: ${entryToDelete.typeLabel}\n• Description: ${entryToDelete.description}\n• Points: ${entryToDelete.awardedPoints} PTS\n• Date: ${entryToDelete.date}\n\nThe record moves to the archive (you can restore it there) and the points are removed immediately.`
            : ''
        }
        confirmLabel={deletingEntry ? 'Deleting...' : 'Delete & Move to Archive'}
        confirmColor={colors.error}
        onConfirm={handleConfirmDeleteEntry}
        onCancel={() => setEntryToDelete(null)}
      />

      {/* Edit a ledger entry: only the value that drives its points */}
      <AdminModal
        visible={!!entryToEdit}
        title="Edit Point Entry"
        message={
          entryToEdit
            ? `${entryToEdit.memberName} • ${entryToEdit.typeLabel}\n${entryToEdit.description}\nCurrently ${entryToEdit.awardedPoints} PTS. Points are recalculated from the new value.`
            : ''
        }
        confirmLabel={savingEdit ? 'Saving...' : 'Save Changes'}
        confirmColor={colors.primary}
        onConfirm={handleSaveEditEntry}
        onCancel={() => setEntryToEdit(null)}
      >
        {entryToEdit && ledgerEditKind(entryToEdit.deletePath) === 'attendance' ? (
          <AdminDropdownField
            label="Attendance Status"
            value={editStatus}
            options={[
              { key: 'present', label: 'Present' },
              { key: 'late', label: 'Late' },
              { key: 'absent', label: 'Absent' },
            ]}
            onSelect={setEditStatus}
          />
        ) : (
          <AdminFormField
            label={
              entryToEdit && ledgerEditKind(entryToEdit.deletePath) === 'business'
                ? 'Business Amount (₹) *'
                : 'Points *'
            }
            value={editAmount}
            onChangeText={setEditAmount}
            keyboardType="numeric"
          />
        )}
        {entryToEdit && ledgerEditKind(entryToEdit.deletePath) === 'misc' ? (
          <AdminFormField label="Reason / Occasion *" value={editReason} onChangeText={setEditReason} />
        ) : null}
      </AdminModal>

      {/* Archive of deleted ledger entries, with restore */}
      <AdminModal
        visible={archiveVisible}
        title={`Deleted Entries Archive${selectedTeamForPoints ? ` — ${selectedTeamForPoints.name}` : ''}`}
        confirmLabel="Close"
        confirmColor={colors.primary}
        onConfirm={() => setArchiveVisible(false)}
        onCancel={() => setArchiveVisible(false)}
        maxWidth={640}
      >
        <ScrollView style={{ maxHeight: 420 }}>
          {(() => {
            const items = ledgerArchive
              .filter((a) => !selectedTeamForPoints || a.entry?.teamId === selectedTeamForPoints.id)
              .sort((a, b) => (b.deletedAt || '').localeCompare(a.deletedAt || ''));
            if (items.length === 0) {
              return <Text style={styles.emptyPointsSubtitle}>No deleted entries for this team.</Text>;
            }
            return items.map((a) => (
              <View key={a.id} style={[styles.entryRowCard, { marginBottom: 8 }]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={styles.entryMemberName}>{a.entry?.memberName || 'Member'}</Text>
                  <Text style={styles.entryDescription}>
                    {a.entry?.typeLabel || 'Entry'} • {a.entry?.description || a.deletePath}
                  </Text>
                  <Text style={styles.entryCalculationFormula}>
                    {a.entry?.awardedPoints ?? 0} PTS • deleted{' '}
                    {new Date(a.deletedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} by {a.deletedBy}
                  </Text>
                </View>
                <TouchableOpacity
                  onPress={() => handleRestoreArchivedEntry(a)}
                  disabled={restoringArchiveId === a.id}
                  style={[styles.deleteEntryBtn, { borderColor: colors.success }]}
                  activeOpacity={0.7}
                >
                  <Ionicons name="refresh-outline" size={13} color={colors.success} />
                  <Text style={[styles.deleteEntryBtnText, { color: colors.success }]}>
                    {restoringArchiveId === a.id ? 'Restoring…' : 'Restore'}
                  </Text>
                </TouchableOpacity>
              </View>
            ));
          })()}
        </ScrollView>
      </AdminModal>

      {/* Create / Edit Tournament Modal */}
      <AdminModal
        visible={createTournamentModalVisible}
        title={editingTournamentModal ? 'Edit Tournament' : 'Create Tournament'}
        confirmLabel={savingTournament ? 'Saving...' : editingTournamentModal ? 'Save Changes' : 'Create Tournament'}
        confirmColor={colors.primary}
        onConfirm={handleSaveTournament}
        onCancel={() => {
          setCreateTournamentModalVisible(false);
          setEditingTournamentModal(null);
        }}
      >
        <ScrollView style={{ maxHeight: 440 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
          <View style={{ gap: spacing.md, paddingBottom: spacing.md }}>
            <AdminFormField
              label="Tournament Name *"
              value={tournName}
              onChangeText={setTournName}
              placeholder="e.g. BBC Premier League 2026"
            />

            <AdminDropdownField
              label="Status *"
              value={tournStatus}
              options={[
                { key: 'active', label: 'Active (Live)' },
                { key: 'draft', label: 'Draft' },
                { key: 'completed', label: 'Completed' },
              ]}
              onSelect={(val) => setTournStatus(val as any)}
            />

            <View>
              <Text style={{ ...typography.bodySmallMedium, marginBottom: spacing.xs, color: colors.text }}>
                Elimination Deadline Date (Optional - Custom Only)
              </Text>
              <DatePickerField value={tournDeadlineDate} onChange={setTournDeadlineDate} />
            </View>

            <View>
              <Text style={{ ...typography.bodySmallMedium, marginBottom: spacing.xs, color: colors.text }}>
                Elimination Deadline Time (Optional)
              </Text>
              <TimePickerField value={tournDeadlineTime} onChange={setTournDeadlineTime} />
            </View>

            <AdminFormField
              label="Rules / Description"
              value={tournRules}
              onChangeText={setTournRules}
              placeholder="Tournament rules and guidelines..."
              multiline
              numberOfLines={3}
            />
          </View>
        </ScrollView>
      </AdminModal>

      {/* Delete Tournament Modal */}
      <AdminModal
        visible={!!deleteTournamentModal}
        title="Delete Tournament"
        confirmLabel={deletingTournament ? 'Deleting...' : 'Delete Tournament'}
        confirmColor={colors.error}
        onConfirm={() => deleteTournamentModal && handleDeleteTournament(deleteTournamentModal)}
        onCancel={() => setDeleteTournamentModal(null)}
      >
        <View style={{ gap: spacing.sm, paddingVertical: spacing.sm }}>
          <Text style={{ ...typography.bodyMedium, color: colors.text }}>
            Are you sure you want to delete <Text style={{ fontWeight: '700' }}>"{deleteTournamentModal?.name}"</Text>?
          </Text>
          <Text style={{ ...typography.caption, color: colors.error }}>
            This will remove the tournament configuration from the system.
          </Text>
        </View>
      </AdminModal>

      {renderEndTournamentModal()}
      {renderReopenTournamentModal()}
    </AdminLayout>
  );
};

export default AdminGameScreen;

const styles = StyleSheet.create({
  leftoverBanner: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm,
    backgroundColor: '#FFFBEB', borderColor: '#FDE68A', borderWidth: 1, borderRadius: borderRadius.md,
    padding: spacing.sm, marginBottom: spacing.md,
  },
  leftoverText: { flex: 1, minWidth: 220, fontSize: 13, color: '#92400E' },
  deleteOption: {
    flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, padding: spacing.sm,
    borderWidth: 1, borderColor: colors.border, borderRadius: borderRadius.md,
  },
  deleteOptionSelected: { borderColor: colors.error, backgroundColor: '#FEF2F2' },
  deleteOptionTitle: { fontSize: 14, fontWeight: '600', color: colors.text },
  deleteOptionHint: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
  backToTournamentsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    marginBottom: spacing.md,
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: '#EFF6FF',
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  backToTournamentsText: {
    ...typography.captionMedium,
    color: colors.primary,
    fontWeight: '700',
  },
  topSummaryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: borderRadius.lg,
    padding: spacing.lg,
    marginBottom: spacing.md,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: spacing.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  tournamentTitle: {
    ...typography.h3,
    color: colors.text,
  },
  tournamentDeadlineText: {
    ...typography.captionMedium,
    color: colors.textSecondary,
    marginTop: 4,
  },
  topButtonsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  actionBtnPrimary: {
    backgroundColor: '#DC2626',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: borderRadius.md,
  },
  actionBtnMisc: {
    backgroundColor: '#059669',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: borderRadius.md,
  },
  actionBtnExcel: {
    backgroundColor: colors.success,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: borderRadius.md,
  },
  actionBtnText: {
    ...typography.captionMedium,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  tabBar: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: spacing.md,
  },
  tab: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: borderRadius.md,
    backgroundColor: '#F1F5F9',
  },
  tabActive: {
    backgroundColor: colors.primary,
  },
  tabText: {
    ...typography.captionMedium,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  tabTextActive: {
    color: '#FFFFFF',
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  sectionTitle: {
    ...typography.h3,
    color: colors.text,
  },
  sectionSubtitle: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  primaryBtn: {
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: borderRadius.md,
  },
  primaryBtnText: {
    ...typography.captionMedium,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  secondaryBtn: {
    backgroundColor: colors.primaryFaded,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: borderRadius.md,
  },
  secondaryBtnText: {
    ...typography.captionMedium,
    color: colors.primary,
    fontWeight: '700',
  },
  reviewApproveBtn: {
    backgroundColor: colors.success,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: borderRadius.sm,
  },
  reviewRejectBtn: {
    backgroundColor: colors.error,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: borderRadius.sm,
  },
  reviewBtnText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  miscRadioOption: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: spacing.sm,
    borderRadius: borderRadius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: '#FFFFFF',
  },
  miscRadioOptionSelected: {
    borderColor: colors.primary,
    backgroundColor: '#EFF6FF',
  },
  miscRadioOptionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.text,
  },
  miscRadioOptionSub: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1,
  },
  miscMemberSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.sm,
    height: 38,
    marginBottom: 6,
  },
  miscMemberSearchInput: {
    flex: 1,
    fontSize: 13,
    color: colors.text,
    paddingVertical: 0,
  },
  miscMemberActionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  miscMemberCountText: {
    fontSize: 11,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  miscMemberActionLink: {
    fontSize: 12,
    color: colors.primary,
    fontWeight: '700',
  },
  miscMemberList: {
    maxHeight: 180,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: borderRadius.md,
    backgroundColor: '#FAFAFA',
  },
  miscMemberEmptyText: {
    padding: spacing.md,
    fontSize: 12,
    color: colors.textSecondary,
    textAlign: 'center',
    fontStyle: 'italic',
  },
  miscMemberItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    backgroundColor: '#FFFFFF',
  },
  miscMemberItemSelected: {
    backgroundColor: '#EFF6FF',
  },
  miscMemberItemName: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  miscMemberItemNameSelected: {
    color: colors.primary,
    fontWeight: '700',
  },
  miscMemberItemSub: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 1,
  },
  authBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#D1FAE5',
    padding: 10,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  authBadgeText: {
    ...typography.captionMedium,
    color: '#065F46',
    fontWeight: '700',
  },
  pickerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.sm,
    minHeight: 44,
  },
  pickerIcon: {
    marginRight: spacing.sm,
  },
  formFieldLabel: {
    ...typography.captionMedium,
    color: colors.text,
    fontWeight: '700',
    marginBottom: spacing.xs,
  },
  deadlineInfoCard: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: borderRadius.md,
    padding: spacing.md,
    gap: 4,
  },
  deadlineCardTitle: {
    ...typography.captionMedium,
    color: '#1E40AF',
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  deadlineCardValue: {
    ...typography.bodyMedium,
    color: '#1E3A8A',
    fontWeight: '800',
    marginTop: 2,
  },
  deadlineHelperBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#F0F9FF',
    borderColor: '#BAE6FD',
    borderWidth: 1,
    borderRadius: borderRadius.md,
    padding: spacing.sm,
    gap: 8,
    marginTop: spacing.xs,
  },
  deadlineHelperText: {
    ...typography.caption,
    color: '#0369A1',
    flex: 1,
    lineHeight: 18,
  },
  rosterTabBar: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingBottom: spacing.xs,
  },
  rosterTab: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: borderRadius.sm,
  },
  rosterTabActive: {
    backgroundColor: colors.primaryFaded,
  },
  rosterTabText: {
    ...typography.captionMedium,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  rosterTabTextActive: {
    color: colors.primary,
    fontWeight: '700',
  },
  emptyRosterBox: {
    padding: spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: borderRadius.md,
  },
  emptyRosterText: {
    ...typography.caption,
    color: colors.textTertiary,
    marginTop: spacing.xs,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingHorizontal: 10,
    backgroundColor: '#F8FAFC',
    borderRadius: borderRadius.sm,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  memberName: {
    ...typography.bodySmallMedium,
    color: colors.text,
    fontWeight: '600',
  },
  memberSubtitle: {
    ...typography.captionSmall,
    color: colors.textSecondary,
    marginTop: 1,
  },
  removeMemberBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: borderRadius.xs,
    backgroundColor: '#FEE2E2',
  },
  removeMemberText: {
    fontSize: 11,
    color: colors.error,
    fontWeight: '700',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderRadius: borderRadius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    marginBottom: spacing.xs,
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: colors.text,
    paddingHorizontal: spacing.xs,
    paddingVertical: 2,
  },
  selectionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.primaryFaded,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: borderRadius.sm,
    marginVertical: spacing.xs,
  },
  selectionBannerText: {
    ...typography.captionSmall,
    color: colors.primary,
    fontWeight: '700',
  },
  clearSelectionText: {
    ...typography.captionSmall,
    color: colors.primary,
    textDecorationLine: 'underline',
  },
  memberSelectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: borderRadius.sm,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  memberSelectRowActive: {
    backgroundColor: colors.primaryFaded + '30',
  },
  memberSelectRowDisabled: {
    opacity: 0.55,
    backgroundColor: '#F8FAFC',
  },
  inTeamBadge: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 7,
    paddingVertical: 1.5,
    borderRadius: borderRadius.xs,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  inTeamBadgeText: {
    fontSize: 9.5,
    color: '#64748B',
    fontWeight: '700',
  },
  transferBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: borderRadius.xs,
  },
  transferBadgeText: {
    fontSize: 9,
    color: '#B45309',
    fontWeight: '700',
  },
  emptySearchText: {
    ...typography.caption,
    color: colors.textTertiary,
    textAlign: 'center',
    paddingVertical: spacing.lg,
  },
  pointsModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.md,
  },
  pointsModalContainer: {
    width: '100%',
    maxWidth: 960,
    maxHeight: '90%',
    backgroundColor: '#FFFFFF',
    borderRadius: borderRadius.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  pointsModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#F8FAFC',
  },
  teamColorPill: {
    width: 14,
    height: 38,
    borderRadius: borderRadius.xs,
  },
  pointsModalTitle: {
    ...typography.h3,
    color: colors.text,
  },
  pointsModalSubtitle: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  pointsTotalBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: borderRadius.sm,
  },
  pointsTotalBadgeText: {
    ...typography.captionMedium,
    color: '#92400E',
    fontWeight: '800',
  },
  modalCloseButton: {
    padding: 6,
    borderRadius: borderRadius.md,
    backgroundColor: '#F1F5F9',
  },
  memberFilterContainer: {
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  memberChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: borderRadius.full,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  memberChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  memberChipText: {
    ...typography.captionMedium,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  memberChipTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  pointsLoadingContainer: {
    padding: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pointsLoadingText: {
    marginTop: 12,
    ...typography.captionMedium,
    color: colors.textSecondary,
  },
  pointsListScroll: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  emptyPointsContainer: {
    padding: 40,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    marginTop: spacing.md,
  },
  emptyPointsTitle: {
    ...typography.bodyMedium,
    fontWeight: '700',
    color: colors.text,
    marginTop: spacing.sm,
  },
  emptyPointsSubtitle: {
    ...typography.caption,
    color: colors.textTertiary,
    textAlign: 'center',
    maxWidth: 520,
    marginTop: spacing.xs,
    lineHeight: 18,
  },
  entryRowCard: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    padding: spacing.md,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: spacing.md,
  },
  entryTypeTag: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: borderRadius.xs,
    borderWidth: 1,
  },
  entryTypeTagText: {
    fontSize: 10,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  entryDateText: {
    ...typography.captionSmall,
    color: colors.textSecondary,
  },
  entryMultiplierPill: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: borderRadius.xs,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  entryMultiplierPillText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  entryMemberName: {
    ...typography.bodySmallMedium,
    color: colors.text,
    fontWeight: '700',
  },
  entryDescription: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  entryCalculationFormula: {
    fontSize: 11,
    color: colors.textTertiary,
  },
  entryPointsColumn: {
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    minWidth: 100,
  },
  entryPointsValue: {
    ...typography.bodyMedium,
    fontWeight: '800',
  },
  deleteEntryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: borderRadius.xs,
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  deleteEntryBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.error,
  },
  pointsModalFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.md,
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    gap: spacing.md,
  },
  pointsModalCloseBtn: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 20,
    paddingVertical: 8,
    borderRadius: borderRadius.md,
  },
  pointsModalCloseBtnText: {
    ...typography.captionMedium,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  sliderContainer: {
    alignItems: 'center',
    width: '100%',
  },
  sliderTabRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
    width: '100%',
    justifyContent: 'center',
    flexWrap: 'wrap',
  },
  sliderTabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  sliderTabBtnActive: {
    backgroundColor: '#7C3AED',
    borderColor: '#6D28D9',
  },
  sliderTabBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  sliderTabBtnTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  sliderMainView: {
    width: '100%',
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0F172A',
    borderRadius: 12,
    overflow: 'hidden',
    paddingVertical: 8,
  },
  sliderImageScroll: {
    width: '100%',
    maxHeight: 520,
  },
  sliderImageContent: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  sliderImage: {
    width: '100%',
    height: 480,
    maxWidth: 720,
  },
  sliderNavBtn: {
    position: 'absolute',
    top: '50%',
    marginTop: -20,
    zIndex: 10,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 4,
  },
  sliderNavBtnLeft: {
    left: 10,
  },
  sliderNavBtnRight: {
    right: 10,
  },
  sliderNavBtnDisabled: {
    opacity: 0.25,
  },
  sliderFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    marginTop: 12,
    paddingHorizontal: 8,
  },
  sliderDotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sliderDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#CBD5E1',
  },
  sliderDotActive: {
    width: 22,
    backgroundColor: '#7C3AED',
  },
  sliderCounterText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  metricSwitchChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: borderRadius.md,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.border,
  },
  metricSwitchChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.text,
  },
  statMetricHeaderCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: borderRadius.lg,
    padding: spacing.lg,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  statMetricIconCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statMetricTitle: {
    ...typography.h3,
    color: colors.text,
  },
  statMetricSubtitle: {
    ...typography.bodySmall,
    color: colors.textSecondary,
    marginTop: 2,
  },
  statMetricBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: borderRadius.sm,
  },
  statMetricBadgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  statFilterCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: borderRadius.lg,
    padding: spacing.lg,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
});
