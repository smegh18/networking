import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ScrollView,
  Platform,
} from 'react-native';
import { StackScreenProps } from '@react-navigation/stack';
import { Ionicons } from '@expo/vector-icons';
import { AdminLayout } from '../components/layout/AdminLayout';
import { AdminDataTable } from '../components/ui/AdminDataTable';
import { AdminModal } from '../components/ui/AdminModal';
import { AdminFormField } from '../components/ui/AdminFormField';
import { ADMIN_LAYOUT } from '../constants/layout';
import { colors, typography, spacing, borderRadius } from '../../theme';
import {
  getAllChapters,
  createChapter,
  updateChapter,
  deleteChapter,
} from '../services/adminFirestore';
import { useAdminAuth } from '../hooks/useAdminAuth';
import { canAdminDelete } from '../utils/adminRBAC';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import { downloadExcelSpreadsheet, type ExcelColumn } from '../../utils/excelExport';
import type { AdminStackParamList } from '../types/admin';
import type { Chapter, Business, Meeting, Referral, VisitorInvite, User } from '../../types';

type Props = StackScreenProps<AdminStackParamList, 'AdminChapters'>;

type TimeFilterOption = 'all' | 'this_month' | 'last_month' | 'this_quarter' | 'this_year' | 'custom';

interface ChapterAggregatedRow extends Chapter {
  b2bCount: number;
  referralsCount: number;
  businessTotalAmount: number;
  visitorsCount: number;
  calculatedMemberCount: number;
  formattedLocation: string;
  formattedLaunchDate: string;
}

const AdminChaptersScreen: React.FC<Props> = () => {
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [loading, setLoading] = useState(true);
  const { isGlobalAdmin, user: adminUser } = useAdminAuth();

  // Real-time collections for metrics calculation
  const { items: allUsers } = useRealtimeCollection<User>('users', 'uid');
  const { items: allBusiness } = useRealtimeCollection<Business>('business');
  const { items: allMeetings } = useRealtimeCollection<Meeting>('meetings');
  const { items: allReferrals } = useRealtimeCollection<Referral>('referrals');
  const { items: allVisitors } = useRealtimeCollection<VisitorInvite>('visitorInvites');

  // Time & Date filter state (Requirement 38)
  const [timeFilter, setTimeFilter] = useState<TimeFilterOption>('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');

  // Chapter form state
  const [chapterModal, setChapterModal] = useState(false);
  const [editChapter, setEditChapter] = useState<Chapter | null>(null);
  const [chapterName, setChapterName] = useState('');
  const [chapterCity, setChapterCity] = useState('');
  const [chapterState, setChapterState] = useState('');
  const [dateOfLaunch, setDateOfLaunch] = useState('');

  // Delete modal state
  const [deleteItem, setDeleteItem] = useState<{ id: string; name: string } | null>(null);

  useEffect(() => {
    loadData();
  }, [isGlobalAdmin, adminUser?.chapterId]);

  const loadData = async () => {
    try {
      setLoading(true);
      let chaptersData = await getAllChapters();
      if (!isGlobalAdmin && adminUser?.chapterId) {
        chaptersData = chaptersData.filter((c) => c.id === adminUser.chapterId);
      }
      setChapters(chaptersData);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  // Determine active date range based on filter
  const dateRange = useMemo(() => {
    const now = new Date();
    if (timeFilter === 'this_month') {
      const start = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
      const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59).toISOString();
      return { start, end };
    }
    if (timeFilter === 'last_month') {
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1).toISOString();
      const end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59).toISOString();
      return { start, end };
    }
    if (timeFilter === 'this_quarter') {
      const currentQuarter = Math.floor(now.getMonth() / 3);
      const start = new Date(now.getFullYear(), currentQuarter * 3, 1).toISOString();
      const end = new Date(now.getFullYear(), (currentQuarter + 1) * 3, 0, 23, 59, 59).toISOString();
      return { start, end };
    }
    if (timeFilter === 'this_year') {
      const start = new Date(now.getFullYear(), 0, 1).toISOString();
      const end = new Date(now.getFullYear(), 11, 31, 23, 59, 59).toISOString();
      return { start, end };
    }
    if (timeFilter === 'custom') {
      return {
        start: customStartDate ? new Date(customStartDate).toISOString() : '',
        end: customEndDate ? new Date(customEndDate + 'T23:59:59').toISOString() : '',
      };
    }
    return { start: '', end: '' };
  }, [timeFilter, customStartDate, customEndDate]);

  const isWithinFilter = (dateStr?: string): boolean => {
    if (!dateStr || !dateRange.start) return true;
    try {
      const d = new Date(dateStr).toISOString();
      if (dateRange.start && d < dateRange.start) return false;
      if (dateRange.end && d > dateRange.end) return false;
      return true;
    } catch {
      return true;
    }
  };

  // Build aggregated chapter rows with B2B, Referrals, Business, Visitors
  const aggregatedChapters = useMemo<ChapterAggregatedRow[]>(() => {
    // Map users to chapters
    const userToChapterMap: Record<string, string> = {};
    const chapterMembersCount: Record<string, number> = {};

    allUsers.forEach((u) => {
      if (u.chapterId) {
        userToChapterMap[u.uid] = u.chapterId;
        if (!u.isDummy) {
          chapterMembersCount[u.chapterId] = (chapterMembersCount[u.chapterId] || 0) + 1;
        }
      }
    });

    return chapters.map((ch) => {
      const chId = ch.id;

      // 1. B2B count
      const b2bCount = allMeetings.filter((m) => {
        if (m.type !== 'b2b' && m.type !== 'one_on_one') return false;
        if (m.status === 'rejected') return false;
        const reqCh = userToChapterMap[m.requesterId];
        const resCh = userToChapterMap[m.requesteeId];
        const isInChapter = reqCh === chId || resCh === chId;
        if (!isInChapter) return false;
        const date = m.scheduledDate || m.createdAt;
        return isWithinFilter(date);
      }).length;

      // 2. Referrals count
      const referralsCount = allReferrals.filter((r) => {
        const givCh = userToChapterMap[r.giverId];
        const recCh = userToChapterMap[r.receiverId];
        const isInChapter = givCh === chId || recCh === chId;
        if (!isInChapter) return false;
        return isWithinFilter(r.createdAt);
      }).length;

      // 3. Total Business (₹)
      const businessTotalAmount = allBusiness.filter((b) => {
        const matchesChapter =
          b.chapterId === chId ||
          userToChapterMap[b.givenById] === chId ||
          userToChapterMap[b.givenToId] === chId;
        if (!matchesChapter) return false;
        if (b.status && b.status !== 'approved') return false;
        return isWithinFilter(b.date || b.createdAt);
      }).reduce((sum, b) => sum + (Number(b.amount) || 0), 0);

      // 4. Visitors count
      const visitorsCount = allVisitors.filter((v) => {
        const inviterCh = userToChapterMap[v.inviterUid];
        if (inviterCh !== chId) return false;
        return isWithinFilter(v.createdAt);
      }).length;

      const formattedLocation = [ch.location?.city, ch.location?.state].filter(Boolean).join(', ') || '-';
      const formattedLaunchDate = ch.dateOfLaunch
        ? new Date(ch.dateOfLaunch).toLocaleDateString('en-IN', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          })
        : '-';

      return {
        ...ch,
        b2bCount,
        referralsCount,
        businessTotalAmount,
        visitorsCount,
        calculatedMemberCount: chapterMembersCount[chId] || ch.memberCount || 0,
        formattedLocation,
        formattedLaunchDate,
      };
    });
  }, [chapters, allUsers, allMeetings, allReferrals, allBusiness, allVisitors, dateRange]);

  // Chapter handlers
  const openChapterForm = (chapter?: Chapter) => {
    if (chapter) {
      setEditChapter(chapter);
      setChapterName(chapter.name);
      setChapterCity(chapter.location?.city || '');
      setChapterState(chapter.location?.state || '');
      setDateOfLaunch(chapter.dateOfLaunch || '');
    } else {
      setEditChapter(null);
      setChapterName('');
      setChapterCity('');
      setChapterState('');
      setDateOfLaunch(new Date().toISOString().split('T')[0]);
    }
    setChapterModal(true);
  };

  const handleSaveChapter = async () => {
    if (!chapterName.trim()) {
      Alert.alert('Error', 'Chapter name is required.');
      return;
    }
    try {
      if (editChapter) {
        await updateChapter(editChapter.id, {
          name: chapterName.trim(),
          location: { city: chapterCity.trim(), state: chapterState.trim() },
          dateOfLaunch: dateOfLaunch.trim() || undefined,
        });
      } else {
        await createChapter({
          name: chapterName.trim(),
          location: { city: chapterCity.trim(), state: chapterState.trim() },
          dateOfLaunch: dateOfLaunch.trim() || undefined,
          memberCount: 0,
        });
      }
      setChapterModal(false);
      await loadData();
    } catch (err) {
      Alert.alert('Error', 'Failed to save chapter.');
    }
  };

  const handleDelete = async () => {
    if (!deleteItem) return;
    if (!canAdminDelete(adminUser, isGlobalAdmin)) {
      Alert.alert('Permission Denied', 'Only Super Admin can delete chapters.');
      setDeleteItem(null);
      return;
    }
    try {
      await deleteChapter(deleteItem.id);
      setDeleteItem(null);
      await loadData();
    } catch (err) {
      Alert.alert('Error', 'Failed to delete chapter.');
    }
  };

  // Requirement 37: Excel sheet with automatic formulae download
  const handleExportExcel = async () => {
    const columns: ExcelColumn<ChapterAggregatedRow>[] = [
      { header: 'Chapter Name', key: 'name', getValue: (c) => c.name },
      { header: 'Location', key: 'formattedLocation', getValue: (c) => c.formattedLocation },
      { header: 'Date of Launch', key: 'formattedLaunchDate', getValue: (c) => c.formattedLaunchDate },
      { header: 'Members', key: 'calculatedMemberCount', getValue: (c) => c.calculatedMemberCount, includeInTotal: true },
      { header: 'B2B Meetings', key: 'b2bCount', getValue: (c) => c.b2bCount, includeInTotal: true },
      { header: 'Referrals', key: 'referralsCount', getValue: (c) => c.referralsCount, includeInTotal: true },
      { header: 'Business (₹)', key: 'businessTotalAmount', getValue: (c) => c.businessTotalAmount, includeInTotal: true },
      { header: 'Visitors', key: 'visitorsCount', getValue: (c) => c.visitorsCount, includeInTotal: true },
    ];

    await downloadExcelSpreadsheet({
      sheetName: 'Chapter Report',
      title: 'Brahmin Business Connect - Chapters Performance Report',
      filename: `BBCN_Chapters_Report_${new Date().toISOString().split('T')[0]}.xls`,
      columns,
      data: aggregatedChapters,
      includeSummaryRow: true,
    });
  };

  const formatCurrency = (val: number) => {
    if (!val) return '₹0';
    if (val >= 10000000) return `₹${(val / 10000000).toFixed(2)} Cr`;
    if (val >= 100000) return `₹${(val / 100000).toFixed(2)} L`;
    if (val >= 1000) return `₹${(val / 1000).toFixed(1)} K`;
    return `₹${val.toLocaleString('en-IN')}`;
  };

  // Table columns for Requirement 38:
  // B2B, Referrals, Business, Visitors, Date of Launch, Location
  const chapterColumns = [
    { key: 'name', label: 'Chapter Name', sortable: true, width: 220 },
    {
      key: 'location',
      label: 'Location',
      width: 180,
      render: (item: ChapterAggregatedRow) => (
        <Text style={styles.cellText}>{item.formattedLocation}</Text>
      ),
    },
    {
      key: 'dateOfLaunch',
      label: 'Date of Launch',
      sortable: true,
      width: 140,
      render: (item: ChapterAggregatedRow) => (
        <Text style={styles.cellText}>{item.formattedLaunchDate}</Text>
      ),
    },
    {
      key: 'calculatedMemberCount',
      label: 'Members',
      sortable: true,
      width: 100,
      render: (item: ChapterAggregatedRow) => (
        <Text style={styles.badgeNumber}>{item.calculatedMemberCount}</Text>
      ),
    },
    {
      key: 'b2bCount',
      label: 'B2B',
      sortable: true,
      width: 90,
      render: (item: ChapterAggregatedRow) => (
        <View style={styles.statBadge}>
          <Text style={styles.statBadgeText}>{item.b2bCount}</Text>
        </View>
      ),
    },
    {
      key: 'referralsCount',
      label: 'Referrals',
      sortable: true,
      width: 100,
      render: (item: ChapterAggregatedRow) => (
        <View style={[styles.statBadge, { backgroundColor: '#EEF2FF' }]}>
          <Text style={[styles.statBadgeText, { color: '#4F46E5' }]}>{item.referralsCount}</Text>
        </View>
      ),
    },
    {
      key: 'businessTotalAmount',
      label: 'Business',
      sortable: true,
      width: 140,
      render: (item: ChapterAggregatedRow) => (
        <Text style={styles.businessAmountText}>
          {formatCurrency(item.businessTotalAmount)}
        </Text>
      ),
    },
    {
      key: 'visitorsCount',
      label: 'Visitors',
      sortable: true,
      width: 90,
      render: (item: ChapterAggregatedRow) => (
        <View style={[styles.statBadge, { backgroundColor: '#ECFDF5' }]}>
          <Text style={[styles.statBadgeText, { color: '#059669' }]}>{item.visitorsCount}</Text>
        </View>
      ),
    },
  ];

  const timeFilterLabels: Record<TimeFilterOption, string> = {
    all: 'All Time',
    this_month: 'This Month',
    last_month: 'Last Month',
    this_quarter: 'This Quarter',
    this_year: 'This Year',
    custom: 'Custom Range',
  };

  return (
    <AdminLayout title="Chapters" activeScreen="AdminChapters">
      {/* Top Header Row with Actions */}
      <View style={styles.sectionHeader}>
        <View>
          <Text style={styles.sectionTitle}>Chapters Section</Text>
          <Text style={styles.sectionSubtitle}>
            Overview of B2B, Referrals, Business, Visitors and Launch Dates
          </Text>
        </View>

        <View style={styles.headerActions}>
          {/* Excel Download Button (Requirement 37) */}
          <TouchableOpacity
            style={styles.excelButton}
            onPress={handleExportExcel}
            activeOpacity={0.7}
          >
            <Ionicons name="document-text-outline" size={18} color="#FFFFFF" />
            <Text style={styles.excelButtonText}>Download Excel</Text>
          </TouchableOpacity>

          {/* Add Chapter (Super Admin Only) */}
          {isGlobalAdmin && (
            <TouchableOpacity
              style={styles.addButton}
              onPress={() => openChapterForm()}
              activeOpacity={0.7}
            >
              <Ionicons name="add" size={18} color={colors.textInverse} />
              <Text style={styles.addButtonText}>Add Chapter</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Time and Date Filter Bar (Requirement 38) */}
      <View style={styles.filterBar}>
        <View style={styles.filterGroup}>
          <Ionicons name="time-outline" size={16} color={colors.textSecondary} />
          <Text style={styles.filterLabel}>Time Filter:</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterPills}>
            {(['all', 'this_month', 'last_month', 'this_quarter', 'this_year', 'custom'] as TimeFilterOption[]).map(
              (key) => (
                <TouchableOpacity
                  key={key}
                  style={[styles.pill, timeFilter === key && styles.pillActive]}
                  onPress={() => setTimeFilter(key)}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.pillText, timeFilter === key && styles.pillTextActive]}>
                    {timeFilterLabels[key]}
                  </Text>
                </TouchableOpacity>
              )
            )}
          </ScrollView>
        </View>

        {timeFilter === 'custom' && (
          <View style={styles.customDateRow}>
            <View style={styles.customDateItem}>
              <AdminFormField
                label="From Date"
                value={customStartDate}
                onChangeText={setCustomStartDate}
                placeholder="YYYY-MM-DD"
              />
            </View>
            <View style={styles.customDateItem}>
              <AdminFormField
                label="To Date"
                value={customEndDate}
                onChangeText={setCustomEndDate}
                placeholder="YYYY-MM-DD"
              />
            </View>
          </View>
        )}
      </View>

      {/* Data Table */}
      <AdminDataTable
        columns={chapterColumns}
        data={aggregatedChapters}
        keyExtractor={(item) => item.id}
        loading={loading}
        emptyMessage="No chapters found"
        paginate={false}
        fullWidth
        actions={(item) => (
          <View style={styles.actionRow}>
            {isGlobalAdmin && (
              <TouchableOpacity
                onPress={() => openChapterForm(item)}
                activeOpacity={0.7}
                style={styles.iconButton}
              >
                <Ionicons name="create-outline" size={18} color={colors.primary} />
              </TouchableOpacity>
            )}
            {/* Req 27: Presidents cannot delete anything, only super admin can */}
            {canAdminDelete(adminUser, isGlobalAdmin) && (
              <TouchableOpacity
                onPress={() => setDeleteItem({ id: item.id, name: item.name })}
                activeOpacity={0.7}
                style={styles.iconButton}
              >
                <Ionicons name="trash-outline" size={18} color={colors.error} />
              </TouchableOpacity>
            )}
          </View>
        )}
      />

      {/* Chapter Create / Edit Modal */}
      <AdminModal
        visible={chapterModal}
        title={editChapter ? 'Edit Chapter' : 'Add Chapter'}
        confirmLabel="Save Chapter"
        onConfirm={handleSaveChapter}
        onCancel={() => setChapterModal(false)}
      >
        <AdminFormField
          label="Chapter Name"
          value={chapterName}
          onChangeText={setChapterName}
          placeholder="e.g. Surat Titans"
        />
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <AdminFormField
              label="City"
              value={chapterCity}
              onChangeText={setChapterCity}
              placeholder="e.g. Surat"
            />
          </View>
          <View style={{ flex: 1 }}>
            <AdminFormField
              label="State"
              value={chapterState}
              onChangeText={setChapterState}
              placeholder="e.g. Gujarat"
            />
          </View>
        </View>
        <AdminFormField
          label="Date of Launch"
          value={dateOfLaunch}
          onChangeText={setDateOfLaunch}
          placeholder="YYYY-MM-DD"
        />
        {!editChapter && (
          <View style={styles.dummyNoticeBox}>
            <Ionicons name="information-circle-outline" size={18} color={colors.primary} />
            <Text style={styles.dummyNoticeText}>
              A default dummy profile will be automatically created in this chapter upon saving.
            </Text>
          </View>
        )}
      </AdminModal>

      {/* Delete Modal */}
      <AdminModal
        visible={!!deleteItem}
        title="Confirm Delete"
        message={`Are you sure you want to delete chapter "${deleteItem?.name}"?`}
        confirmLabel="Delete Chapter"
        confirmColor={colors.error}
        onConfirm={handleDelete}
        onCancel={() => setDeleteItem(null)}
      />
    </AdminLayout>
  );
};

export default AdminChaptersScreen;

const styles = StyleSheet.create({
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
    flexWrap: 'wrap',
    gap: spacing.sm,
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
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.md,
    gap: spacing.xs,
  },
  addButtonText: {
    ...typography.captionMedium,
    color: colors.textInverse,
  },
  excelButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#107C41', // Excel official brand green
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.md,
    gap: spacing.xs,
  },
  excelButtonText: {
    ...typography.captionMedium,
    color: '#FFFFFF',
    fontWeight: '700',
  },
  filterBar: {
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: borderRadius.md,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  filterGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  filterLabel: {
    ...typography.bodySmall,
    fontWeight: '600',
    color: colors.text,
  },
  filterPills: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  pill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: borderRadius.full,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pillActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  pillText: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  pillTextActive: {
    color: colors.textInverse,
    fontWeight: '700',
  },
  customDateRow: {
    flexDirection: 'row',
    gap: spacing.md,
    marginTop: spacing.sm,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
  },
  customDateItem: {
    flex: 1,
  },
  dateInputLabel: {
    ...typography.caption,
    color: colors.textSecondary,
    marginBottom: 2,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  iconButton: {
    padding: 6,
    borderRadius: borderRadius.sm,
  },
  cellText: {
    ...typography.bodySmall,
    color: colors.text,
  },
  badgeNumber: {
    ...typography.bodySmall,
    fontWeight: '700',
    color: colors.text,
  },
  statBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: borderRadius.full,
    alignSelf: 'flex-start',
  },
  statBadgeText: {
    ...typography.caption,
    fontWeight: '700',
    color: '#D97706',
  },
  businessAmountText: {
    ...typography.bodySmall,
    fontWeight: '700',
    color: colors.success,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  dummyNoticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.primaryLight + '20',
    padding: spacing.sm,
    borderRadius: borderRadius.sm,
    marginTop: spacing.sm,
  },
  dummyNoticeText: {
    ...typography.caption,
    color: colors.primary,
    flex: 1,
  },
});
