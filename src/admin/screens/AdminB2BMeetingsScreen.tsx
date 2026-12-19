import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, useWindowDimensions } from 'react-native';
import { StackScreenProps } from '@react-navigation/stack';
import { Ionicons } from '@expo/vector-icons';

import { AdminLayout } from '../components/layout/AdminLayout';
import { AdminKPICard } from '../components/ui/AdminKPICard';
import { AdminDataTable } from '../components/ui/AdminDataTable';
import { AdminTabFilter } from '../components/ui/AdminTabFilter';
import { AdminStatusBadge } from '../components/ui/AdminStatusBadge';
import { AdminModal } from '../components/ui/AdminModal';
import AdminDropdownField from '../components/ui/AdminDropdownField';
import { AdminTimeFilterBar } from '../components/ui/AdminTimeFilterBar';
import { SearchBar } from '../../components/ui/SearchBar';
import { ADMIN_LAYOUT } from '../constants/layout';

import { colors, spacing, typography, borderRadius } from '../../theme';
import { useFirestoreListener } from '../hooks/useFirestoreListener';
import { useAdminUsers } from '../hooks/useAdminUsers';
import { useAdminAuth } from '../hooks/useAdminAuth';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import { deleteMeeting } from '../services/adminFirestore';
import { canAdminDelete, filterMeetingsByAdminScope } from '../utils/adminRBAC';
import { getTimeFilterRange, isWithinTimeRange, type TimeFilterOption } from '../utils/timeFilter';
import { normalizeTextLower } from '../../utils/helpers';
import { downloadExcelSpreadsheet, type ExcelColumn } from '../../utils/excelExport';

import type { AdminStackParamList } from '../types/admin';
import type { Chapter, Meeting, User } from '../../types';

type Props = StackScreenProps<AdminStackParamList, 'AdminB2BMeetings'>;

const STATUS_COLORS: Record<string, string> = {
  pending: colors.warning,
  accepted: colors.primary,
  completed: colors.success,
  rejected: colors.error,
};

const meetingDate = (m: Meeting) => m.scheduledDate || m.createdAt || '';
const formatDate = (value: string) => {
  const d = value ? new Date(value) : null;
  return d && !isNaN(d.getTime())
    ? d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' })
    : 'N/A';
};

/** All B-2-B meetings, with the same filters as Business Transactions. */
const AdminB2BMeetingsScreen: React.FC<Props> = () => {
  const { width } = useWindowDimensions();
  const isCompact = width < 900;

  const { data: allMeetings, loading } = useFirestoreListener<Meeting>('meetings');
  const { items: chapters } = useRealtimeCollection<Chapter>('chapters');
  const { items: users } = useAdminUsers();
  const { user: adminUser, isGlobalAdmin } = useAdminAuth();

  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState('all');
  const [deleteModal, setDeleteModal] = useState<Meeting | null>(null);
  const [selectedState, setSelectedState] = useState('');
  const [selectedCity, setSelectedCity] = useState('');
  const [selectedChapter, setSelectedChapter] = useState('');
  const [timeFilter, setTimeFilter] = useState<TimeFilterOption>('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');

  const userMap = useMemo(() => new Map(users.map((u) => [u.uid, u])), [users]);
  const chapterMap = useMemo(() => new Map(chapters.map((c) => [c.id, c])), [chapters]);
  const nameOf = (uid: string, fallback: string) => userMap.get(uid)?.name || fallback || 'Member';
  const chapterOf = (uid: string) => chapterMap.get(userMap.get(uid)?.chapterId || '')?.name || '';

  // Chapter admins only see meetings involving their chapter; then the time filter.
  const periodMeetings = useMemo(() => {
    const range = getTimeFilterRange(timeFilter, customStartDate, customEndDate);
    return filterMeetingsByAdminScope(allMeetings, users, adminUser, isGlobalAdmin).filter((m) =>
      isWithinTimeRange(meetingDate(m), range),
    );
  }, [allMeetings, users, adminUser, isGlobalAdmin, timeFilter, customStartDate, customEndDate]);

  const availableStates = useMemo(
    () =>
      Array.from(new Set(chapters.map((c) => c.location?.state).filter(Boolean) as string[]))
        .sort()
        .map((s) => ({ key: s, label: s })),
    [chapters],
  );
  const availableCities = useMemo(
    () =>
      Array.from(
        new Set(
          chapters
            .filter((c) => !selectedState || c.location?.state === selectedState)
            .map((c) => c.location?.city)
            .filter(Boolean) as string[],
        ),
      )
        .sort()
        .map((c) => ({ key: c, label: c })),
    [chapters, selectedState],
  );
  const availableChapters = useMemo(
    () =>
      chapters
        .filter((c) => (!selectedState || c.location?.state === selectedState) && (!selectedCity || c.location?.city === selectedCity))
        .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
        .map((c) => ({ key: c.id, label: c.name || 'Unnamed Chapter' })),
    [chapters, selectedState, selectedCity],
  );

  // Members in the chosen chapter / city / state; null = no location filter.
  const targetUserIds = useMemo(() => {
    const isChapterAdmin = !isGlobalAdmin && adminUser?.leadershipRole === 'president';
    const chapterId = isChapterAdmin ? adminUser?.chapterId : selectedChapter;
    const chapterIds = new Set<string>();
    if (chapterId) chapterIds.add(chapterId);
    else if (selectedState || selectedCity) {
      chapters.forEach((c) => {
        if ((!selectedState || c.location?.state === selectedState) && (!selectedCity || c.location?.city === selectedCity)) {
          chapterIds.add(c.id);
        }
      });
    }
    if (chapterIds.size === 0) return null;
    return new Set(users.filter((u: User) => u.chapterId && chapterIds.has(u.chapterId)).map((u) => u.uid));
  }, [chapters, users, selectedState, selectedCity, selectedChapter, adminUser, isGlobalAdmin]);

  const locationMeetings = useMemo(
    () =>
      targetUserIds
        ? periodMeetings.filter((m) => targetUserIds.has(m.requesterId) || targetUserIds.has(m.requesteeId))
        : periodMeetings,
    [periodMeetings, targetUserIds],
  );

  const filteredMeetings = useMemo(() => {
    let result = [...locationMeetings].sort((a, b) => meetingDate(b).localeCompare(meetingDate(a)));
    if (activeTab !== 'all') result = result.filter((m) => (m.status || 'pending') === activeTab);
    if (search.trim()) {
      const q = normalizeTextLower(search);
      result = result.filter((m) =>
        [nameOf(m.requesterId, m.requesterName), nameOf(m.requesteeId, m.requesteeName), chapterOf(m.requesterId), chapterOf(m.requesteeId)]
          .some((v) => normalizeTextLower(v).includes(q)),
      );
    }
    return result;
    // nameOf/chapterOf read userMap/chapterMap
  }, [locationMeetings, activeTab, search, userMap, chapterMap]);

  const count = (status: string) => locationMeetings.filter((m) => (m.status || 'pending') === status).length;
  const stats = {
    // Same rule as the dashboard's B-2-B card: everything except rejected.
    total: locationMeetings.filter((m) => m.status !== 'rejected').length,
    held: count('accepted') + count('completed'),
    pending: count('pending'),
    rejected: count('rejected'),
  };

  const tabs = [
    { key: 'all', label: 'All', count: locationMeetings.length },
    { key: 'pending', label: 'Pending', count: stats.pending },
    { key: 'accepted', label: 'Accepted', count: count('accepted') },
    { key: 'completed', label: 'Completed', count: count('completed') },
    { key: 'rejected', label: 'Rejected', count: stats.rejected },
  ];

  const columns = [
    {
      key: 'scheduledDate',
      label: 'Date',
      width: 160,
      render: (m: Meeting) => (
        <View>
          <Text style={styles.dateText}>{formatDate(meetingDate(m))}</Text>
          {m.scheduledTime ? <Text style={styles.chapterText}>{m.scheduledTime}</Text> : null}
        </View>
      ),
    },
    {
      key: 'requesterName',
      label: 'Requested By',
      width: 220,
      render: (m: Meeting) => (
        <View>
          <Text style={styles.nameText}>{nameOf(m.requesterId, m.requesterName)}</Text>
          <Text style={styles.chapterText}>{chapterOf(m.requesterId)}</Text>
        </View>
      ),
    },
    {
      key: 'requesteeName',
      label: 'Met With',
      width: 220,
      render: (m: Meeting) => (
        <View>
          <Text style={styles.nameText}>{nameOf(m.requesteeId, m.requesteeName)}</Text>
          <Text style={styles.chapterText}>{chapterOf(m.requesteeId)}</Text>
        </View>
      ),
    },
    {
      key: 'notes',
      label: 'Notes',
      width: 240,
      render: (m: Meeting) => (
        <Text style={styles.chapterText} numberOfLines={2}>{m.notes || '—'}</Text>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      width: 130,
      render: (m: Meeting) => (
        <AdminStatusBadge label={m.status || 'pending'} color={STATUS_COLORS[m.status] || colors.warning} />
      ),
    },
    ...(canAdminDelete(adminUser, isGlobalAdmin)
      ? [{
          key: 'actions',
          label: 'Actions',
          width: 90,
          render: (m: Meeting) => (
            <TouchableOpacity onPress={() => setDeleteModal(m)} accessibilityLabel="Delete meeting">
              <Ionicons name="trash-outline" size={18} color={colors.error} />
            </TouchableOpacity>
          ),
        }]
      : []),
  ];

  const handleExportExcel = async () => {
    const excelColumns: ExcelColumn<Meeting>[] = [
      { header: 'Meeting ID', key: 'id', getValue: (m) => m.id || '' },
      { header: 'Date', key: 'scheduledDate', getValue: (m) => formatDate(meetingDate(m)) },
      { header: 'Time', key: 'scheduledTime', getValue: (m) => m.scheduledTime || '' },
      { header: 'Requested By', key: 'requesterName', getValue: (m) => nameOf(m.requesterId, m.requesterName) },
      { header: 'Requester Chapter', key: 'requesterChapter', getValue: (m) => chapterOf(m.requesterId) },
      { header: 'Met With', key: 'requesteeName', getValue: (m) => nameOf(m.requesteeId, m.requesteeName) },
      { header: 'Met With Chapter', key: 'requesteeChapter', getValue: (m) => chapterOf(m.requesteeId) },
      { header: 'Status', key: 'status', getValue: (m) => m.status || 'pending' },
      { header: 'Notes', key: 'notes', getValue: (m) => m.notes || '' },
    ];
    await downloadExcelSpreadsheet({
      filename: `BBCN_B2B_Meetings_${new Date().toISOString().slice(0, 10)}.xls`,
      sheetName: 'B2B Meetings',
      title: 'BBCN Brahmin Business Connect - B-2-B Meetings Report',
      columns: excelColumns,
      data: filteredMeetings,
    });
  };

  const handleDelete = async () => {
    if (!deleteModal || !canAdminDelete(adminUser, isGlobalAdmin)) {
      setDeleteModal(null);
      return;
    }
    await deleteMeeting(deleteModal.id);
    setDeleteModal(null);
  };

  return (
    <AdminLayout title="B-2-B Meetings" activeScreen="AdminB2BMeetings">
      <View style={styles.kpiRow}>
        <AdminKPICard title="Total B-2-B" value={stats.total} icon="chatbubbles" iconColor="#06B6D4" iconBg="#06B6D415" />
        <AdminKPICard title="Held" value={stats.held} icon="checkmark-circle" iconColor={colors.success} iconBg={colors.successLight} />
        <AdminKPICard title="Pending" value={stats.pending} icon="time" iconColor={colors.warning} iconBg={colors.warningLight} />
        <AdminKPICard title="Rejected" value={stats.rejected} icon="close-circle" iconColor={colors.error} iconBg={colors.errorLight} />
      </View>

      <View style={[styles.topBar, isCompact && styles.topBarCompact, { flexDirection: 'column', alignItems: 'stretch', zIndex: 20, elevation: 20 }]}>
        <SearchBar value={search} onChangeText={setSearch} placeholder="Search by member or chapter..." />
        <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.md, flexWrap: 'wrap', zIndex: 10 }}>
          <View style={{ flex: 1, minWidth: 150 }}>
            <AdminDropdownField
              value={selectedState}
              options={[{ key: '', label: 'All States' }, ...availableStates]}
              onSelect={(val) => { setSelectedState(val); setSelectedCity(''); setSelectedChapter(''); }}
            />
          </View>
          <View style={{ flex: 1, minWidth: 150 }}>
            <AdminDropdownField
              value={selectedCity}
              options={[{ key: '', label: 'All Cities' }, ...availableCities]}
              onSelect={(val) => { setSelectedCity(val); setSelectedChapter(''); }}
            />
          </View>
          <View style={{ flex: 1, minWidth: 150 }}>
            <AdminDropdownField
              value={selectedChapter}
              options={[{ key: '', label: 'All Chapters' }, ...availableChapters]}
              onSelect={setSelectedChapter}
            />
          </View>
        </View>
        <View style={{ marginTop: spacing.md }}>
          <AdminTimeFilterBar
            value={timeFilter}
            onChange={setTimeFilter}
            customStart={customStartDate}
            customEnd={customEndDate}
            onCustomStartChange={setCustomStartDate}
            onCustomEndChange={setCustomEndDate}
          />
        </View>
      </View>

      <View style={styles.tabRow}>
        <AdminTabFilter tabs={tabs} activeKey={activeTab} onSelect={setActiveTab} />
        <TouchableOpacity style={styles.exportButton} onPress={handleExportExcel} activeOpacity={0.8}>
          <Ionicons name="download-outline" size={16} color="#FFFFFF" />
          <Text style={styles.exportButtonText}>Export Excel</Text>
        </TouchableOpacity>
      </View>

      <AdminDataTable
        columns={columns}
        data={filteredMeetings}
        keyExtractor={(m) => m.id}
        loading={loading}
        paginate={false}
        fullWidth
        emptyMessage="No B-2-B meetings found"
      />

      <AdminModal
        visible={!!deleteModal}
        title="Delete Meeting"
        message="Are you sure you want to delete this B-2-B meeting?"
        confirmLabel="Delete"
        confirmColor={colors.error}
        onConfirm={handleDelete}
        onCancel={() => setDeleteModal(null)}
      />
    </AdminLayout>
  );
};

export default AdminB2BMeetingsScreen;

const styles = StyleSheet.create({
  kpiRow: {
    flexDirection: 'row',
    gap: ADMIN_LAYOUT.elementGap,
    marginBottom: ADMIN_LAYOUT.sectionGap,
    flexWrap: 'wrap',
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: ADMIN_LAYOUT.sectionGap,
    gap: ADMIN_LAYOUT.elementGap,
  },
  topBarCompact: {
    flexDirection: 'column',
    alignItems: 'stretch',
  },
  tabRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  nameText: {
    ...typography.bodySmallMedium,
    color: colors.text,
  },
  chapterText: {
    ...typography.caption,
    color: colors.textTertiary,
  },
  dateText: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  exportButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.success,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: borderRadius.md,
  },
  exportButtonText: {
    ...typography.captionMedium,
    color: '#FFFFFF',
    fontWeight: '600',
  },
});
