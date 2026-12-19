import React, { useEffect, useState, useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert, ScrollView, Linking, useWindowDimensions } from 'react-native';
import { StackScreenProps } from '@react-navigation/stack';
import { Ionicons } from '@expo/vector-icons';
import { AdminLayout } from '../components/layout/AdminLayout';
import { AdminDataTable } from '../components/ui/AdminDataTable';
import { AdminTabFilter } from '../components/ui/AdminTabFilter';
import { AdminStatusBadge } from '../components/ui/AdminStatusBadge';
import { AdminModal } from '../components/ui/AdminModal';
import { AdminFormField, AdminDropdownField } from '../components/ui/AdminFormField';
import { ADMIN_LAYOUT } from '../constants/layout';
import { colors, typography, spacing, borderRadius } from '../../theme';
import { REFERRAL_STATUSES } from '../../utils/constants';
import { getAllReferrals, updateReferralAdmin, deleteReferral } from '../services/adminFirestore';
import { useAdminAuth } from '../hooks/useAdminAuth';
import { canAdminDelete } from '../utils/adminRBAC';
import { downloadExcelSpreadsheet, type ExcelColumn } from '../../utils/excelExport';
import type { AdminStackParamList } from '../types/admin';
import type { Referral, Chapter } from '../../types';
import { SearchBar } from '../../components/ui/SearchBar';
import FilterDropdown from '../components/ui/AdminDropdownField';
import { AdminTimeFilterBar } from '../components/ui/AdminTimeFilterBar';
import { getTimeFilterRange, isWithinTimeRange, type TimeFilterOption } from '../utils/timeFilter';
import { normalizeTextLower } from '../../utils/helpers';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import { useAdminUsers } from '../hooks/useAdminUsers';

type Props = StackScreenProps<AdminStackParamList, 'AdminReferrals'>;

const AdminReferralsScreen: React.FC<Props> = () => {
  const { user: adminUser, isGlobalAdmin } = useAdminAuth();
  const [referrals, setReferrals] = useState<Referral[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('all');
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

  // View / Edit / Delete modals
  const [detailReferral, setDetailReferral] = useState<Referral | null>(null);
  const [editReferral, setEditReferral] = useState<Referral | null>(null);
  const [deleteModal, setDeleteModal] = useState<Referral | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  // Edit form state
  const [editStatus, setEditStatus] = useState<Referral['status']>('pending');
  const [editContactName, setEditContactName] = useState('');
  const [editContactPhone, setEditContactPhone] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editDescription, setEditDescription] = useState('');

  useEffect(() => {
    loadReferrals();
  }, []);

  const loadReferrals = async () => {
    try {
      setLoading(true);
      const data = await getAllReferrals();
      setReferrals(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const openEditModal = (item: Referral) => {
    setEditReferral(item);
    setEditStatus(item.status);
    setEditContactName(item.contactName || '');
    setEditContactPhone(item.contactPhone || '');
    setEditAmount(String(item.amount || '0'));
    setEditDescription(item.businessDescription || '');
  };

  const handleSaveEdit = async () => {
    if (!editReferral) return;
    try {
      setSavingEdit(true);
      const numAmount = parseFloat(editAmount) || 0;
      await updateReferralAdmin(editReferral.id, {
        status: editStatus,
        contactName: editContactName.trim(),
        contactPhone: editContactPhone.trim(),
        amount: numAmount,
        businessDescription: editDescription.trim(),
      });
      setEditReferral(null);
      await loadReferrals();
      Alert.alert('Success', 'Referral updated successfully.');
    } catch (err) {
      Alert.alert('Error', 'Failed to update referral.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteModal) return;
    if (!canAdminDelete(adminUser, isGlobalAdmin)) {
      setDeleteModal(null);
      Alert.alert('Unauthorized', 'Only super administrators can delete referrals.');
      return;
    }
    try {
      await deleteReferral(deleteModal.id);
      setDeleteModal(null);
      setDetailReferral(null);
      await loadReferrals();
    } catch (err) {
      Alert.alert('Error', 'Failed to delete referral.');
    }
  };

  // A referral's chapter is the chapter of the member who gave it.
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

  // Rows carry chapterName so the table can sort by it.
  const periodReferrals = useMemo(() => {
    const range = getTimeFilterRange(timeFilter, customStartDate, customEndDate);
    return referrals
      .filter((r) => isWithinTimeRange(r.createdAt, range))
      .map((r) => {
        const chapterId = userChapterId[r.giverId] || '';
        return { ...r, chapterId, chapterName: chapterNameById[chapterId] || '' };
      });
  }, [referrals, timeFilter, customStartDate, customEndDate, userChapterId, chapterNameById]);

  const filteredReferrals = useMemo(() => {
    let result = activeTab === 'all' ? periodReferrals : periodReferrals.filter((r) => r.status === activeTab);

    if (search.trim()) {
      const q = normalizeTextLower(search);
      result = result.filter(
        (r) =>
          normalizeTextLower(r.giverName).includes(q) ||
          normalizeTextLower(r.receiverName).includes(q) ||
          normalizeTextLower(r.contactName).includes(q) ||
          normalizeTextLower(r.chapterName).includes(q),
      );
    }

    // Like Business Transactions: a referral is in scope when the giver's or the receiver's chapter is selected.
    const targetChapterIds = new Set<string>();
    if (selectedChapter) {
      targetChapterIds.add(selectedChapter);
    } else if (selectedCity || selectedState) {
      chapters.forEach((c) => {
        if ((!selectedState || c.location?.state === selectedState) && (!selectedCity || c.location?.city === selectedCity)) {
          targetChapterIds.add(c.id);
        }
      });
    }
    if (targetChapterIds.size > 0) {
      result = result.filter(
        (r) => targetChapterIds.has(r.chapterId) || targetChapterIds.has(userChapterId[r.receiverId] || ''),
      );
    }
    return result;
  }, [periodReferrals, activeTab, search, selectedState, selectedCity, selectedChapter, chapters, userChapterId]);

  const statusKeys = Object.keys(REFERRAL_STATUSES) as Array<keyof typeof REFERRAL_STATUSES>;
  const tabs = [
    { key: 'all', label: 'All', count: periodReferrals.length },
    ...statusKeys.map((key) => ({
      key,
      label: REFERRAL_STATUSES[key].label,
      count: periodReferrals.filter((r) => r.status === key).length,
    })),
  ];

  const formatAmount = (amount: number) => {
    if (!amount) return '₹0';
    if (amount >= 100000) return `₹${(amount / 100000).toFixed(1)}L`;
    if (amount >= 1000) return `₹${(amount / 1000).toFixed(0)}K`;
    return `₹${amount}`;
  };

  const totalConvertedAmount = filteredReferrals
    .filter((r) => r.status === 'completed')
    .reduce((sum, r) => sum + (r.amount || 0), 0);

  const handleExportExcel = async () => {
    const excelColumns: ExcelColumn<Referral>[] = [
      {
        header: 'Referral ID',
        key: 'id',
        getValue: (r) => r.id || '',
      },
      {
        header: 'Date',
        key: 'createdAt',
        getValue: (r) => (r.createdAt ? new Date(r.createdAt).toLocaleDateString('en-IN') : 'N/A'),
      },
      {
        header: 'From (Giver)',
        key: 'giverName',
        getValue: (r) => r.giverName || '',
      },
      {
        header: 'To (Receiver)',
        key: 'receiverName',
        getValue: (r) => r.receiverName || '',
      },
      {
        header: 'Chapter',
        key: 'chapterName',
        getValue: (r) => (r as Referral & { chapterName?: string }).chapterName || '',
      },
      {
        header: 'Contact Name',
        key: 'contactName',
        getValue: (r) => r.contactName || '',
      },
      {
        header: 'Contact Phone',
        key: 'contactPhone',
        getValue: (r) => r.contactPhone || '',
      },
      {
        header: 'Description',
        key: 'businessDescription',
        getValue: (r) => r.businessDescription || '',
      },
      {
        header: 'Referral Value (INR)',
        key: 'amount',
        type: 'Number',
        getValue: (r) => Number(r.amount) || 0,
        includeInTotal: true,
        totalFormula: 'SUM',
      },
      {
        header: 'Status',
        key: 'status',
        getValue: (r) => r.status || 'pending',
      },
      {
        header: 'Converted Business (INR)',
        key: 'converted',
        type: 'Number',
        getValue: (r) => (r.status === 'completed' ? Number(r.amount) || 0 : 0),
        includeInTotal: true,
        totalFormula: 'SUM',
      },
    ];

    await downloadExcelSpreadsheet({
      filename: `BBCN_Referrals_Report_${new Date().toISOString().slice(0, 10)}.xls`,
      sheetName: 'Referrals',
      title: 'BBCN Brahmin Business Connect - Referrals Performance Report',
      columns: excelColumns,
      data: filteredReferrals,
      includeSummaryRow: true,
    });
  };

  const columns = [
    { key: 'giverName', label: 'From', sortable: true, width: 140 },
    { key: 'receiverName', label: 'To', sortable: true, width: 140 },
    {
      key: 'chapterName',
      label: 'Chapter',
      sortable: true,
      width: 150,
      render: (item: Referral & { chapterName?: string }) => (
        <Text style={styles.nameText}>{item.chapterName || '—'}</Text>
      ),
    },
    {
      key: 'contactName',
      label: 'Contact & Phone',
      width: 170,
      render: (item: Referral) => (
        <View>
          <Text style={styles.nameText}>{item.contactName || 'N/A'}</Text>
          {item.contactPhone ? (
            <TouchableOpacity
              onPress={() => Linking.openURL(`tel:${item.contactPhone}`)}
              style={styles.phoneRow}
            >
              <Ionicons name="call-outline" size={12} color={colors.primary} />
              <Text style={styles.phoneText}>{item.contactPhone}</Text>
            </TouchableOpacity>
          ) : (
            <Text style={styles.noPhoneText}>No phone</Text>
          )}
        </View>
      ),
    },
    { key: 'businessDescription', label: 'Description', width: 180 },
    {
      key: 'status',
      label: 'Status',
      sortable: true,
      width: 120,
      render: (item: Referral) => {
        const config = REFERRAL_STATUSES[item.status as keyof typeof REFERRAL_STATUSES];
        return <AdminStatusBadge label={config?.label || item.status} color={config?.color || colors.textSecondary} />;
      },
    },
    {
      key: 'convertedBusiness',
      label: 'Converted Business',
      width: 160,
      render: (item: Referral) => {
        if (item.status === 'completed') {
          return (
            <View style={styles.convertedBadge}>
              <Ionicons name="checkmark-done-circle" size={14} color={colors.success} />
              <Text style={styles.convertedText}>{formatAmount(item.amount)} Converted</Text>
            </View>
          );
        }
        return <Text style={styles.pendingConvertedText}>In Progress</Text>;
      },
    },
    {
      key: 'createdAt',
      label: 'Date',
      sortable: true,
      width: 110,
      render: (item: Referral) => (
        <Text style={styles.dateText}>
          {new Date(item.createdAt).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' })}
        </Text>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      width: 120,
      render: (item: Referral) => (
        <View style={styles.actionRow}>
          <TouchableOpacity
            style={styles.actionIconBtn}
            onPress={() => setDetailReferral(item)}
          >
            <Ionicons name="eye-outline" size={18} color={colors.primary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.actionIconBtn}
            onPress={() => openEditModal(item)}
          >
            <Ionicons name="create-outline" size={18} color={colors.accent} />
          </TouchableOpacity>
          {canAdminDelete(adminUser, isGlobalAdmin) && (
            <TouchableOpacity
              style={styles.actionIconBtn}
              onPress={() => setDeleteModal(item)}
            >
              <Ionicons name="trash-outline" size={18} color={colors.error} />
            </TouchableOpacity>
          )}
        </View>
      ),
    },
  ];

  return (
    <AdminLayout title="Referral Management" activeScreen="AdminReferrals">
      <View style={[styles.topBar, isCompact && styles.topBarCompact, { zIndex: 20, elevation: 20 }]}>
        <SearchBar value={search} onChangeText={setSearch} placeholder="Search by name, contact or chapter..." />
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
        <TouchableOpacity
          style={styles.exportButton}
          onPress={handleExportExcel}
          activeOpacity={0.8}
        >
          <Ionicons name="download-outline" size={16} color="#FFFFFF" />
          <Text style={styles.exportButtonText}>Export Excel (=SUM)</Text>
        </TouchableOpacity>
      </View>

      {/* Summary KPI Bar */}
      <View style={styles.summaryBar}>
        <View style={styles.kpiChip}>
          <Text style={styles.kpiLabel}>Total Referrals:</Text>
          <Text style={styles.kpiValue}>{filteredReferrals.length}</Text>
        </View>
        <View style={styles.kpiChip}>
          <Text style={styles.kpiLabel}>Converted Business:</Text>
          <Text style={styles.kpiValuePrimary}>{formatAmount(totalConvertedAmount)}</Text>
        </View>
      </View>

      <AdminDataTable
        columns={columns}
        data={filteredReferrals}
        keyExtractor={(item) => item.id}
        loading={loading}
        emptyMessage="No referrals found"
        onRowPress={(item) => setDetailReferral(item)}
      />

      {/* Referral Detail Modal (Item 31 & 32) */}
      <AdminModal
        visible={!!detailReferral}
        title="Referral Details"
        confirmLabel="Edit Referral"
        onConfirm={() => {
          if (detailReferral) {
            const refItem = detailReferral;
            setDetailReferral(null);
            openEditModal(refItem);
          }
        }}
        onCancel={() => setDetailReferral(null)}
      >
        {detailReferral && (
          <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
            <View style={styles.detailSection}>
              <Text style={styles.detailLabel}>From (Referral Giver)</Text>
              <Text style={styles.detailValue}>{detailReferral.giverName}</Text>
            </View>
            <View style={styles.detailSection}>
              <Text style={styles.detailLabel}>To (Referral Receiver)</Text>
              <Text style={styles.detailValue}>{detailReferral.receiverName}</Text>
            </View>
            <View style={styles.detailSection}>
              <Text style={styles.detailLabel}>Contact Person</Text>
              <Text style={styles.detailValueBold}>{detailReferral.contactName || 'N/A'}</Text>
            </View>
            <View style={styles.detailSection}>
              <Text style={styles.detailLabel}>Contact Phone Number</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }}>
                <Text style={styles.detailValuePhone}>{detailReferral.contactPhone || 'No phone provided'}</Text>
                {detailReferral.contactPhone && (
                  <TouchableOpacity
                    onPress={() => Linking.openURL(`tel:${detailReferral.contactPhone}`)}
                    style={styles.quickCallBtn}
                  >
                    <Ionicons name="call" size={14} color="#FFFFFF" />
                    <Text style={styles.quickCallText}>Call</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
            <View style={styles.detailSection}>
              <Text style={styles.detailLabel}>Referral Description</Text>
              <Text style={styles.detailValue}>{detailReferral.businessDescription || 'No description'}</Text>
            </View>
            <View style={styles.detailSection}>
              <Text style={styles.detailLabel}>Referral Value</Text>
              <Text style={styles.detailValueAmount}>{formatAmount(detailReferral.amount)}</Text>
            </View>
            <View style={styles.detailSection}>
              <Text style={styles.detailLabel}>Status</Text>
              <View style={{ marginTop: 4 }}>
                <AdminStatusBadge
                  label={REFERRAL_STATUSES[detailReferral.status as keyof typeof REFERRAL_STATUSES]?.label || detailReferral.status}
                  color={REFERRAL_STATUSES[detailReferral.status as keyof typeof REFERRAL_STATUSES]?.color || colors.primary}
                />
              </View>
            </View>
            <View style={styles.detailSection}>
              <Text style={styles.detailLabel}>Converted Business</Text>
              <Text style={styles.detailValue}>
                {detailReferral.status === 'completed'
                  ? `₹${detailReferral.amount?.toLocaleString('en-IN') || 0} successfully converted into business`
                  : 'Referral is still in progress / pending conversion'}
              </Text>
            </View>
            <View style={styles.detailSection}>
              <Text style={styles.detailLabel}>Date Created</Text>
              <Text style={styles.detailValue}>{new Date(detailReferral.createdAt).toLocaleString('en-IN')}</Text>
            </View>
          </ScrollView>
        )}
      </AdminModal>

      {/* Referral Edit Modal (Item 31) */}
      <AdminModal
        visible={!!editReferral}
        title="Edit Referral"
        confirmLabel={savingEdit ? "Saving..." : "Save Changes"}
        confirmColor={colors.primary}
        onConfirm={handleSaveEdit}
        onCancel={() => setEditReferral(null)}
      >
        {editReferral && (
          <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
            <View style={{ marginBottom: spacing.md }}>
              <AdminDropdownField
                label="Referral Status *"
                value={editStatus}
                options={[
                  { key: 'pending', label: 'Pending' },
                  { key: 'contacted', label: 'Contacted' },
                  { key: 'completed', label: 'Completed (Business Converted)' },
                  { key: 'cancelled', label: 'Cancelled / Lost' },
                ]}
                onSelect={(val) => setEditStatus(val as any)}
              />
            </View>

            <View style={{ marginBottom: spacing.md }}>
              <AdminFormField
                label="Contact Person Name *"
                value={editContactName}
                onChangeText={setEditContactName}
                placeholder="Client / Contact Name"
                icon="person-outline"
              />
            </View>

            <View style={{ marginBottom: spacing.md }}>
              <AdminFormField
                label="Contact Phone Number *"
                value={editContactPhone}
                onChangeText={setEditContactPhone}
                placeholder="+91 98765 43210"
                keyboardType="phone-pad"
                icon="call-outline"
              />
            </View>

            <View style={{ marginBottom: spacing.md }}>
              <AdminFormField
                label="Referral Amount / Converted Value (INR) *"
                value={editAmount}
                onChangeText={setEditAmount}
                placeholder="e.g. 50000"
                keyboardType="numeric"
                icon="cash-outline"
              />
            </View>

            <View style={{ marginBottom: spacing.md }}>
              <AdminFormField
                label="Business Description"
                value={editDescription}
                onChangeText={setEditDescription}
                placeholder="Requirement or referral details"
                multiline
                numberOfLines={3}
              />
            </View>
          </ScrollView>
        )}
      </AdminModal>

      {/* Delete Confirmation Modal (Item 27) */}
      <AdminModal
        visible={!!deleteModal}
        title="Delete Referral"
        message={`Are you sure you want to delete the referral from "${deleteModal?.giverName}" to "${deleteModal?.receiverName}"?`}
        confirmLabel="Delete"
        confirmColor={colors.error}
        onConfirm={handleDelete}
        onCancel={() => setDeleteModal(null)}
      />
    </AdminLayout>
  );
};

export default AdminReferralsScreen;

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'column',
    alignItems: 'stretch',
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
    fontWeight: '600',
  },
  summaryBar: {
    flexDirection: 'row',
    gap: spacing.md,
    marginBottom: ADMIN_LAYOUT.sectionGap,
    flexWrap: 'wrap',
  },
  kpiChip: {
    backgroundColor: '#F8FAFC',
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  kpiLabel: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  kpiValue: {
    ...typography.bodySmallMedium,
    color: colors.text,
    fontWeight: '700',
  },
  kpiValuePrimary: {
    ...typography.bodySmallMedium,
    color: colors.primary,
    fontWeight: '700',
  },
  nameText: {
    ...typography.bodySmallMedium,
    color: colors.text,
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
  },
  phoneText: {
    ...typography.caption,
    color: colors.primary,
    fontWeight: '500',
  },
  noPhoneText: {
    ...typography.caption,
    color: colors.textTertiary,
    fontStyle: 'italic',
  },
  amountText: {
    ...typography.bodySmallMedium,
    color: colors.success,
    fontWeight: '600',
  },
  dateText: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  convertedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.successLight,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: borderRadius.sm,
    alignSelf: 'flex-start',
  },
  convertedText: {
    ...typography.captionSmall,
    color: colors.success,
    fontWeight: '600',
  },
  pendingConvertedText: {
    ...typography.captionSmall,
    color: colors.textTertiary,
    fontStyle: 'italic',
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  actionIconBtn: {
    padding: 2,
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
  detailValueBold: {
    ...typography.bodySmallMedium,
    color: colors.text,
    fontWeight: '700',
  },
  detailValuePhone: {
    ...typography.bodySmallMedium,
    color: colors.primary,
    fontWeight: '600',
  },
  detailValueAmount: {
    ...typography.bodyMedium,
    color: colors.success,
    fontWeight: '700',
  },
  quickCallBtn: {
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: borderRadius.full,
  },
  quickCallText: {
    ...typography.captionSmall,
    color: '#FFFFFF',
    fontWeight: '600',
  },
});
