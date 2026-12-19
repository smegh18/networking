import React, { useEffect, useState, useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert, ScrollView, Platform, useWindowDimensions } from 'react-native';
import { StackScreenProps } from '@react-navigation/stack';
import { Ionicons } from '@expo/vector-icons';
import { AdminLayout } from '../components/layout/AdminLayout';
import { AdminDataTable } from '../components/ui/AdminDataTable';
import { AdminTabFilter } from '../components/ui/AdminTabFilter';
import { AdminStatusBadge } from '../components/ui/AdminStatusBadge';
import { AdminModal } from '../components/ui/AdminModal';
import { ADMIN_LAYOUT } from '../constants/layout';
import { colors, typography, spacing, borderRadius } from '../../theme';
import { getAllAsks, getAllReferrals, deleteAsk, updateAskStatus } from '../services/adminFirestore';
import { useAdminAuth } from '../hooks/useAdminAuth';
import { canAdminDelete } from '../utils/adminRBAC';
import type { AdminStackParamList } from '../types/admin';
import type { Ask, Referral, Chapter } from '../../types';
import { SearchBar } from '../../components/ui/SearchBar';
import FilterDropdown from '../components/ui/AdminDropdownField';
import { AdminFormField } from '../components/ui/AdminFormField';
import { AdminTimeFilterBar } from '../components/ui/AdminTimeFilterBar';
import { getTimeFilterRange, isWithinTimeRange, type TimeFilterOption } from '../utils/timeFilter';
import { normalizeTextLower } from '../../utils/helpers';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import { updateRecord } from '../../services/firebase/realtimeDb';
import { downloadExcelSpreadsheet, type ExcelColumn } from '../../utils/excelExport';
import { useAdminUsers } from '../hooks/useAdminUsers';

/** Completed once the ask's business is recorded (closed); rejected asks stay Rejected; everything else is Pending. */
const askStatusLabel = (a: Ask) => (a.status === 'closed' ? 'Completed' : a.status === 'rejected' ? 'Rejected' : 'Pending');
const STATUS_COLORS: Record<string, string> = { Completed: '#10B981', Pending: '#F59E0B', Rejected: '#EF4444' };

type AskRow = Ask & { chapterId: string; chapterName: string; statusLabel: string };

type Props = StackScreenProps<AdminStackParamList, 'AdminAsks'>;

const AdminAsksScreen: React.FC<Props> = () => {
  const { user: adminUser, isGlobalAdmin } = useAdminAuth();
  const [asks, setAsks] = useState<Ask[]>([]);
  const [referrals, setReferrals] = useState<Referral[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('all');
  const [detailAsk, setDetailAsk] = useState<Ask | null>(null);
  const [deleteModal, setDeleteModal] = useState<Ask | null>(null);
  const [editAsk, setEditAsk] = useState<Ask | null>(null);
  const [editForm, setEditForm] = useState({ service: '', category: '', description: '' });
  const [editError, setEditError] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const { width } = useWindowDimensions();
  const isCompact = width < 900;
  const { items: chapters } = useRealtimeCollection<Chapter>('chapters');
  const { items: users } = useAdminUsers();

  // Same search and filters as the Business Transactions screen.
  const [search, setSearch] = useState('');
  const [selectedState, setSelectedState] = useState('');
  const [selectedCity, setSelectedCity] = useState('');
  const [selectedChapter, setSelectedChapter] = useState('');
  const [timeFilter, setTimeFilter] = useState<TimeFilterOption>('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      setLoading(true);
      const [asksData, referralsData] = await Promise.all([getAllAsks(), getAllReferrals()]);
      setAsks(asksData);
      setReferrals(referralsData);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleApproveAsk = async (ask: Ask) => {
    try {
      await updateAskStatus(ask.id, 'approved');
      Alert.alert('Success', `Ask for "${ask.service}" has been approved.`);
      await loadData();
    } catch (err) {
      Alert.alert('Error', 'Failed to approve ask.');
    }
  };

  const handleRejectAsk = async (ask: Ask) => {
    try {
      await updateAskStatus(ask.id, 'rejected');
      Alert.alert('Success', `Ask for "${ask.service}" has been rejected.`);
      await loadData();
    } catch (err) {
      Alert.alert('Error', 'Failed to reject ask.');
    }
  };

  // An ask's chapter is its asker's chapter.
  const userChapterId = useMemo(() => {
    const map: Record<string, string> = {};
    users.forEach((u) => {
      if (u.uid && u.chapterId) map[u.uid] = u.chapterId;
    });
    return map;
  }, [users]);
  const chapterNameById = useMemo(() => {
    const map: Record<string, string> = {};
    chapters.forEach((c) => {
      map[c.id] = c.name || '';
    });
    return map;
  }, [chapters]);

  const availableStates = useMemo(
    () => Array.from(new Set(chapters.map((c) => c.location?.state).filter(Boolean) as string[]))
      .sort().map((v) => ({ key: v, label: v })),
    [chapters],
  );
  const availableCities = useMemo(
    () => Array.from(new Set(chapters
      .filter((c) => !selectedState || c.location?.state === selectedState)
      .map((c) => c.location?.city).filter(Boolean) as string[]))
      .sort().map((v) => ({ key: v, label: v })),
    [chapters, selectedState],
  );
  const availableChapters = useMemo(
    () => chapters
      .filter((c) => (!selectedState || c.location?.state === selectedState) && (!selectedCity || c.location?.city === selectedCity))
      .sort((a, b) => (a.name || '').localeCompare(b.name || ''))
      .map((c) => ({ key: c.id, label: c.name || 'Unnamed Chapter' })),
    [chapters, selectedState, selectedCity],
  );

  // Rows carry chapterName and statusLabel so the table can sort by them.
  const periodAsks = useMemo<AskRow[]>(() => {
    const range = getTimeFilterRange(timeFilter, customStartDate, customEndDate);
    return asks
      .filter((a) => isWithinTimeRange(a.createdAt, range))
      .map((a) => {
        const chapterId = userChapterId[a.askerUid] || '';
        return { ...a, chapterId, chapterName: chapterNameById[chapterId] || '', statusLabel: askStatusLabel(a) };
      });
  }, [asks, timeFilter, customStartDate, customEndDate, userChapterId, chapterNameById]);

  const filteredAsks = useMemo(() => {
    let result = periodAsks;
    if (activeTab === 'pending') result = result.filter((a) => a.statusLabel === 'Pending');
    else if (activeTab === 'completed') result = result.filter((a) => a.statusLabel === 'Completed');
    else if (activeTab === 'approval') result = result.filter((a) => a.status === 'pending');
    else if (activeTab === 'rejected') result = result.filter((a) => a.statusLabel === 'Rejected');

    if (search.trim()) {
      const q = normalizeTextLower(search);
      result = result.filter(
        (a) =>
          normalizeTextLower(a.service).includes(q) ||
          normalizeTextLower(a.category).includes(q) ||
          normalizeTextLower(a.askerName).includes(q) ||
          normalizeTextLower(a.askerBusinessName).includes(q) ||
          normalizeTextLower(a.chapterName).includes(q),
      );
    }

    if (selectedChapter) {
      result = result.filter((a) => a.chapterId === selectedChapter);
    } else if (selectedCity || selectedState) {
      const ids = new Set(
        chapters
          .filter((c) => (!selectedState || c.location?.state === selectedState) && (!selectedCity || c.location?.city === selectedCity))
          .map((c) => c.id),
      );
      result = result.filter((a) => ids.has(a.chapterId));
    }
    return result;
  }, [periodAsks, activeTab, search, selectedState, selectedCity, selectedChapter, chapters]);

  const tabs = useMemo(() => [
    { key: 'all', label: 'All', count: periodAsks.length },
    { key: 'pending', label: 'Pending', count: periodAsks.filter((a) => a.statusLabel === 'Pending').length },
    { key: 'completed', label: 'Completed', count: periodAsks.filter((a) => a.statusLabel === 'Completed').length },
    { key: 'approval', label: 'Awaiting Approval', count: periodAsks.filter((a) => a.status === 'pending').length },
    { key: 'rejected', label: 'Rejected', count: periodAsks.filter((a) => a.statusLabel === 'Rejected').length },
  ], [periodAsks]);

  const referralCountByAsk = useMemo(() => {
    const map: Record<string, number> = {};
    referrals.forEach((r) => {
      if (r.askId) map[r.askId] = (map[r.askId] || 0) + 1;
    });
    return map;
  }, [referrals]);

  const handleExportExcel = async () => {
    const excelColumns: ExcelColumn<AskRow>[] = [
      { header: 'Date', key: 'createdAt', getValue: (a) => (a.createdAt ? new Date(a.createdAt).toLocaleDateString('en-IN') : '') },
      { header: 'Service', key: 'service', getValue: (a) => a.service || '' },
      { header: 'Category', key: 'category', getValue: (a) => a.category || '' },
      { header: 'Description', key: 'description', getValue: (a) => a.description || '' },
      { header: 'Asked By', key: 'askerName', getValue: (a) => a.askerName || '' },
      { header: 'Business', key: 'askerBusinessName', getValue: (a) => a.askerBusinessName || '' },
      { header: 'Chapter', key: 'chapterName', getValue: (a) => a.chapterName },
      { header: 'Phone', key: 'askerPhone', getValue: (a) => a.askerPhone || '' },
      { header: 'WhatsApp', key: 'askerWhatsapp', getValue: (a) => a.askerWhatsapp || '' },
      { header: 'Status', key: 'statusLabel', getValue: (a) => (a.status === 'pending' ? 'Pending (awaiting approval)' : a.statusLabel) },
      { header: 'Referrals Given', key: 'referrals', type: 'Number', getValue: (a) => referralCountByAsk[a.id] || 0 },
    ];
    await downloadExcelSpreadsheet({
      filename: `BBCN_Ask_Board_${new Date().toISOString().slice(0, 10)}.xls`,
      sheetName: 'Ask Board',
      title: 'BBCN Brahmin Business Connect - Ask Board',
      columns: excelColumns,
      data: filteredAsks,
    });
  };

  const openEdit = (ask: Ask) => {
    setEditAsk(ask);
    setEditForm({ service: ask.service || '', category: ask.category || '', description: ask.description || '' });
    setEditError('');
  };

  const handleSaveEdit = async () => {
    if (!editAsk || savingEdit) return;
    const service = editForm.service.trim();
    const category = editForm.category.trim();
    if (!service || !category) {
      setEditError('Service and category are required.');
      return;
    }
    setSavingEdit(true);
    try {
      await updateRecord(`asks/${editAsk.id}`, {
        service,
        category,
        description: editForm.description.trim(),
        updatedAt: new Date().toISOString(),
      });
      setEditAsk(null);
      await loadData();
    } catch (err: any) {
      setEditError(err?.message || 'Failed to save ask.');
    } finally {
      setSavingEdit(false);
    }
  };

  const referralsForAsk = useMemo(() => {
    if (!detailAsk) return [];
    return referrals.filter((r) => r.askId === detailAsk.id);
  }, [detailAsk, referrals]);

  const handleDelete = async () => {
    if (!deleteModal) return;
    if (!canAdminDelete(adminUser, isGlobalAdmin)) {
      setDeleteModal(null);
      Alert.alert('Unauthorized', 'Only super administrators can delete asks.');
      return;
    }
    try {
      await deleteAsk(deleteModal.id);
      setDeleteModal(null);
      setDetailAsk(null);
      await loadData();
    } catch (err) {
      Alert.alert('Error', 'Failed to delete ask.');
    }
  };

  const formatAmount = (amount: number) => {
    if (amount >= 100000) return `₹${(amount / 100000).toFixed(1)}L`;
    if (amount >= 1000) return `₹${(amount / 1000).toFixed(0)}K`;
    return `₹${amount}`;
  };

  const formatDateTime = (value: string | number) =>
    new Date(value).toLocaleString('en-IN', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });

  const columns = [
    { key: 'service', label: 'Service', sortable: true, width: 180 },
    { key: 'category', label: 'Category', sortable: true, width: 160 },
    {
      key: 'chapterName',
      label: 'Chapter',
      sortable: true,
      width: 150,
      render: (item: AskRow) => <Text style={styles.dateText}>{item.chapterName || '—'}</Text>,
    },
    {
      key: 'statusLabel',
      label: 'Status',
      sortable: true,
      width: 150,
      render: (item: AskRow) => (
        <View>
          <AdminStatusBadge label={item.statusLabel} color={STATUS_COLORS[item.statusLabel]} />
          {item.status === 'pending' ? <Text style={styles.approvalHint}>Awaiting approval</Text> : null}
        </View>
      ),
    },
    { key: 'description', label: 'Description', width: 220 },
    { key: 'askerName', label: 'Asked By', sortable: true, width: 150 },
    { key: 'askerBusinessName', label: 'Business', width: 160 },
    {
      key: 'createdAt',
      label: 'Date',
      sortable: true,
      width: 120,
      render: (item: Ask) => (
        <Text style={styles.dateText}>
          {new Date(item.createdAt).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' })}
        </Text>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      width: 150,
      render: (item: Ask) => {
        const isPending = item.status === 'pending';
        return (
          <View style={styles.actions}>
            <TouchableOpacity
              accessibilityLabel={`Edit ask ${item.service}`}
              onPress={(e) => {
                if (Platform.OS === 'web' && e.stopPropagation) e.stopPropagation();
                openEdit(item);
              }}
              activeOpacity={0.7}
              style={styles.actionIconBtn}
            >
              <Ionicons name="create-outline" size={18} color={colors.accent} />
            </TouchableOpacity>
            {isPending && (
              <>
                <TouchableOpacity
                  accessibilityLabel={`Approve ask ${item.service}`}
                  onPress={(e) => {
                    if (Platform.OS === 'web' && e.stopPropagation) e.stopPropagation();
                    handleApproveAsk(item);
                  }}
                  activeOpacity={0.7}
                  style={styles.actionIconBtn}
                >
                  <Ionicons name="checkmark-circle" size={20} color={colors.success} />
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityLabel={`Reject ask ${item.service}`}
                  onPress={(e) => {
                    if (Platform.OS === 'web' && e.stopPropagation) e.stopPropagation();
                    handleRejectAsk(item);
                  }}
                  activeOpacity={0.7}
                  style={styles.actionIconBtn}
                >
                  <Ionicons name="close-circle" size={20} color={colors.error} />
                </TouchableOpacity>
              </>
            )}
            {canAdminDelete(adminUser, isGlobalAdmin) && (
              <TouchableOpacity
                onPress={(e) => {
                  if (Platform.OS === 'web' && e.stopPropagation) e.stopPropagation();
                  setDeleteModal(item);
                  setDetailAsk(null);
                }}
                activeOpacity={0.7}
                style={styles.actionIconBtn}
              >
                <Ionicons name="trash-outline" size={18} color={colors.error} />
              </TouchableOpacity>
            )}
          </View>
        );
      },
    },
  ];

  return (
    <AdminLayout title="Ask Board" activeScreen="AdminAsks">
      <View style={[styles.topBar, isCompact && styles.topBarCompact, { zIndex: 20, elevation: 20 }]}>
        <SearchBar value={search} onChangeText={setSearch} placeholder="Search by service, category, member or chapter..." />
        <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.md, flexWrap: 'wrap', zIndex: 10 }}>
          <View style={{ flex: 1, minWidth: 150 }}>
            <FilterDropdown
              value={selectedState}
              options={[{ key: '', label: 'All States' }, ...availableStates]}
              onSelect={(val) => {
                setSelectedState(val);
                setSelectedCity('');
                setSelectedChapter('');
              }}
            />
          </View>
          <View style={{ flex: 1, minWidth: 150 }}>
            <FilterDropdown
              value={selectedCity}
              options={[{ key: '', label: 'All Cities' }, ...availableCities]}
              onSelect={(val) => {
                setSelectedCity(val);
                setSelectedChapter('');
              }}
            />
          </View>
          <View style={{ flex: 1, minWidth: 150 }}>
            <FilterDropdown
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

      <View style={styles.headerRow}>
        <AdminTabFilter tabs={tabs} activeKey={activeTab} onSelect={setActiveTab} />
        <TouchableOpacity style={styles.exportButton} onPress={handleExportExcel} activeOpacity={0.8}>
          <Ionicons name="download-outline" size={16} color="#FFFFFF" />
          <Text style={styles.exportButtonText}>Export Excel</Text>
        </TouchableOpacity>
      </View>

      <AdminDataTable
        columns={columns}
        data={filteredAsks}
        keyExtractor={(item) => item.id}
        loading={loading}
        emptyMessage="No asks found"
        onRowPress={(item) => setDetailAsk(item)}
      />

      {/* Ask Detail Modal */}
      <AdminModal
        visible={!!detailAsk}
        title="Ask Details"
        confirmLabel="Close"
        onConfirm={() => setDetailAsk(null)}
        onCancel={() => setDetailAsk(null)}
      >
        {detailAsk && (
          <ScrollView style={styles.detailScroll} showsVerticalScrollIndicator={false}>
            {detailAsk.status === 'pending' && (
              <View style={styles.modalApprovalBanner}>
                <Ionicons name="alert-circle-outline" size={20} color="#B45309" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalApprovalText}>
                    This Ask is pending admin approval and not yet visible to other members.
                  </Text>
                  <View style={styles.modalApprovalButtons}>
                    <TouchableOpacity
                      style={styles.modalApproveBtn}
                      onPress={() => {
                        handleApproveAsk(detailAsk);
                        setDetailAsk(null);
                      }}
                      activeOpacity={0.7}
                    >
                      <Ionicons name="checkmark" size={16} color={colors.textInverse} />
                      <Text style={styles.modalApproveBtnText}>Approve</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.modalRejectBtn}
                      onPress={() => {
                        handleRejectAsk(detailAsk);
                        setDetailAsk(null);
                      }}
                      activeOpacity={0.7}
                    >
                      <Ionicons name="close" size={16} color={colors.error} />
                      <Text style={styles.modalRejectBtnText}>Reject</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            )}

            <View style={styles.detailSection}>
              <Text style={styles.detailLabel}>Status</Text>
              <View style={{ marginTop: 4 }}>
                <AdminStatusBadge
                  label={detailAsk.status === 'pending' ? 'Pending (awaiting approval)' : askStatusLabel(detailAsk)}
                  color={STATUS_COLORS[askStatusLabel(detailAsk)]}
                />
              </View>
            </View>
            <View style={styles.detailSection}>
              <Text style={styles.detailLabel}>Service</Text>
              <Text style={styles.detailValue}>{detailAsk.service}</Text>
            </View>
            <View style={styles.detailSection}>
              <Text style={styles.detailLabel}>Category</Text>
              <Text style={styles.detailValue}>{detailAsk.category}</Text>
            </View>
            <View style={styles.detailSection}>
              <Text style={styles.detailLabel}>Description</Text>
              <Text style={styles.detailValue}>{detailAsk.description || '—'}</Text>
            </View>
            <View style={styles.detailSection}>
              <Text style={styles.detailLabel}>Asked By</Text>
              <Text style={styles.detailValue}>{detailAsk.askerName}</Text>
            </View>
            <View style={styles.detailSection}>
              <Text style={styles.detailLabel}>Business</Text>
              <Text style={styles.detailValue}>{detailAsk.askerBusinessName}</Text>
            </View>
            <View style={styles.detailSection}>
              <Text style={styles.detailLabel}>Phone</Text>
              <Text style={styles.detailValue}>{detailAsk.askerPhone || '—'}</Text>
            </View>
            <View style={styles.detailSection}>
              <Text style={styles.detailLabel}>WhatsApp</Text>
              <Text style={styles.detailValue}>{detailAsk.askerWhatsapp || '—'}</Text>
            </View>
            <View style={styles.detailSection}>
              <Text style={styles.detailLabel}>Posted</Text>
              <Text style={styles.detailValue}>{formatDateTime(detailAsk.createdAt)}</Text>
            </View>

            <Text style={styles.referralsTitle}>Referrals Given ({referralsForAsk.length})</Text>
            {referralsForAsk.length === 0 ? (
              <Text style={styles.noReferrals}>No referrals given for this ask yet.</Text>
            ) : (
              referralsForAsk.map((r) => (
                <View key={r.id} style={styles.referralCard}>
                  <View style={styles.referralRow}>
                    <Text style={styles.referralLabel}>From</Text>
                    <Text style={styles.referralValue}>{r.giverName}</Text>
                  </View>
                  <View style={styles.referralRow}>
                    <Text style={styles.referralLabel}>To</Text>
                    <Text style={styles.referralValue}>{r.receiverName}</Text>
                  </View>
                  <View style={styles.referralRow}>
                    <Text style={styles.referralLabel}>Contact</Text>
                    <Text style={styles.referralValue}>{r.contactName}</Text>
                  </View>
                  <View style={styles.referralRow}>
                    <Text style={styles.referralLabel}>Status</Text>
                    <Text style={styles.referralValue}>{r.status}</Text>
                  </View>
                </View>
              ))
            )}

            {canAdminDelete(adminUser, isGlobalAdmin) && (
              <TouchableOpacity
                style={styles.deleteButton}
                onPress={() => {
                  setDeleteModal(detailAsk);
                  setDetailAsk(null);
                }}
                activeOpacity={0.7}
              >
                <Ionicons name="trash-outline" size={18} color={colors.error} />
                <Text style={styles.deleteButtonText}>Delete Ask</Text>
              </TouchableOpacity>
            )}
          </ScrollView>
        )}
      </AdminModal>

      <AdminModal
        visible={!!editAsk}
        title="Edit Ask"
        confirmLabel={savingEdit ? 'Saving...' : 'Save'}
        onConfirm={handleSaveEdit}
        onCancel={() => {
          if (!savingEdit) setEditAsk(null);
        }}
      >
        <AdminFormField label="Service *" value={editForm.service} onChangeText={(service) => setEditForm((f) => ({ ...f, service }))} />
        <AdminFormField label="Category *" value={editForm.category} onChangeText={(category) => setEditForm((f) => ({ ...f, category }))} />
        <AdminFormField
          label="Description"
          value={editForm.description}
          multiline
          numberOfLines={4}
          onChangeText={(description) => setEditForm((f) => ({ ...f, description }))}
        />
        {editError ? <Text style={{ color: colors.error, marginTop: spacing.sm }}>{editError}</Text> : null}
      </AdminModal>

      <AdminModal
        visible={!!deleteModal}
        title="Delete Ask"
        message={`Are you sure you want to remove this ask by ${deleteModal?.askerName}?`}
        confirmLabel="Delete"
        confirmColor={colors.error}
        onConfirm={handleDelete}
        onCancel={() => setDeleteModal(null)}
      />
    </AdminLayout>
  );
};

export default AdminAsksScreen;

const styles = StyleSheet.create({
  topBar: {
    marginBottom: ADMIN_LAYOUT.sectionGap,
  },
  topBarCompact: {
    alignItems: 'stretch',
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
    flexWrap: 'wrap',
    gap: spacing.sm,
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
    fontWeight: '700',
  },
  approvalHint: {
    ...typography.caption,
    color: '#B45309',
    marginTop: 2,
  },
  subtitle: {
    ...typography.body,
    color: colors.textSecondary,
    marginBottom: ADMIN_LAYOUT.sectionGap,
  },
  dateText: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  detailScroll: {
    maxHeight: 450,
  },
  modalApprovalBanner: {
    flexDirection: 'row',
    gap: spacing.sm,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: borderRadius.md,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  modalApprovalText: {
    ...typography.bodySmall,
    color: '#92400E',
    marginBottom: spacing.sm,
  },
  modalApprovalButtons: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  modalApproveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.success,
    borderRadius: borderRadius.sm,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  modalApproveBtnText: {
    ...typography.captionMedium,
    color: colors.textInverse,
    fontWeight: '700',
  },
  modalRejectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.error,
    borderRadius: borderRadius.sm,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  modalRejectBtnText: {
    ...typography.captionMedium,
    color: colors.error,
    fontWeight: '700',
  },
  detailSection: {
    marginBottom: spacing.md,
  },
  detailLabel: {
    ...typography.caption,
    color: colors.textTertiary,
    marginBottom: 2,
  },
  detailValue: {
    ...typography.bodySmall,
    color: colors.text,
  },
  referralsTitle: {
    ...typography.bodySmallMedium,
    color: colors.text,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  noReferrals: {
    ...typography.bodySmall,
    color: colors.textTertiary,
    fontStyle: 'italic',
  },
  referralCard: {
    backgroundColor: colors.surfaceVariant,
    borderRadius: borderRadius.md,
    padding: spacing.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  referralRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  referralLabel: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  referralValue: {
    ...typography.bodySmall,
    color: colors.text,
  },
  deleteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.xl,
    paddingVertical: spacing.sm,
    alignSelf: 'flex-start',
  },
  deleteButtonText: {
    ...typography.bodySmall,
    color: colors.error,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  actionIconBtn: {
    padding: 2,
  },
});
