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
import { SearchBar } from '../../components/ui/SearchBar';
import { ADMIN_LAYOUT } from '../constants/layout';

import { colors, spacing, typography, borderRadius } from '../../theme';
import { useFirestoreListener } from '../hooks/useFirestoreListener';
import { deleteBusinessTransaction } from '../services/adminFirestore';

import type { AdminStackParamList } from '../types/admin';
import type { Business, Chapter, User } from '../../types';
import { normalizeTextLower } from '../../utils/helpers';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import { useAdminUsers } from '../hooks/useAdminUsers';
import { useAdminAuth } from '../hooks/useAdminAuth';
import { canAdminDelete } from '../utils/adminRBAC';
import { downloadExcelSpreadsheet, type ExcelColumn } from '../../utils/excelExport';
import AdminDropdownField from '../components/ui/AdminDropdownField';
import { AdminTimeFilterBar } from '../components/ui/AdminTimeFilterBar';
import { getTimeFilterRange, isWithinTimeRange, type TimeFilterOption } from '../utils/timeFilter';

type Props = StackScreenProps<AdminStackParamList, 'AdminTransactions'>;

// Same labels members see in their business list; old records without a type were B2B.
const BUSINESS_TYPE_LABELS: Record<string, string> = {
  one_on_one: 'B2B',
  ask_board: 'Ask Board',
  referral: 'Referral',
  lead: 'Leads',
};
const businessTypeLabel = (type?: string) => BUSINESS_TYPE_LABELS[type || 'one_on_one'] || type || 'B2B';

const AdminTransactionScreen: React.FC<Props> = ({ navigation }) => {
  const { width } = useWindowDimensions();
  const isCompact = width < 900;
  
  const { data: transactions, loading } = useFirestoreListener<Business>('business');
  const { items: chapters } = useRealtimeCollection<Chapter>('chapters');
  const { items: users } = useAdminUsers();
  const { user: adminUser, isGlobalAdmin } = useAdminAuth();
  
  const [search, setSearch] = useState('');
  const [activeTab, setActiveTab] = useState('all');
  const [deleteModal, setDeleteModal] = useState<Business | null>(null);

  const [selectedState, setSelectedState] = useState('');
  const [selectedCity, setSelectedCity] = useState('');
  const [selectedChapter, setSelectedChapter] = useState('');

  // Same time filter as the Chapters screen; applies to the table, totals and tab counts.
  const [timeFilter, setTimeFilter] = useState<TimeFilterOption>('all');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const periodTransactions = useMemo(() => {
    const range = getTimeFilterRange(timeFilter, customStartDate, customEndDate);
    return transactions.filter((t) => isWithinTimeRange(t.date || t.createdAt, range));
  }, [transactions, timeFilter, customStartDate, customEndDate]);

  const availableStates = useMemo(() => {
    const states = new Set<string>();
    chapters.forEach((c) => {
      if (c.location?.state) states.add(c.location.state);
    });
    return Array.from(states).sort().map(s => ({ key: s, label: s }));
  }, [chapters]);

  const availableCities = useMemo(() => {
    const cities = new Set<string>();
    chapters.forEach((c) => {
      if ((!selectedState || c.location?.state === selectedState) && c.location?.city) {
        cities.add(c.location.city);
      }
    });
    return Array.from(cities).sort().map(c => ({ key: c, label: c }));
  }, [chapters, selectedState]);

  const availableChapters = useMemo(() => {
    const validChapters = chapters.filter(c => {
      if (selectedState && c.location?.state !== selectedState) return false;
      if (selectedCity && c.location?.city !== selectedCity) return false;
      return true;
    });
    return validChapters.sort((a, b) => (a.name || '').localeCompare(b.name || '')).map(c => ({ key: c.id, label: c.name || 'Unnamed Chapter' }));
  }, [chapters, selectedState, selectedCity]);

  const chapterMap = useMemo(() => {
    const map: Record<string, Chapter> = {};
    chapters.forEach(c => map[c.id] = c);
    return map;
  }, [chapters]);

  const filteredTransactions = useMemo(() => {
    let result = [...periodTransactions].sort((a, b) => (b.date || '').localeCompare(a.date || ''));

    if (activeTab === 'pending') {
      result = result.filter((t) => t.status === 'pending');
    } else if (activeTab === 'approved') {
      result = result.filter((t) => t.status === 'approved');
    }

    if (search.trim()) {
      const q = normalizeTextLower(search);
      result = result.filter(
        (t) =>
          normalizeTextLower(t.givenByName).includes(q) ||
          normalizeTextLower(t.givenToName).includes(q) ||
          normalizeTextLower(t.chapterName || '').includes(q)
      );
    }

    let targetChapterIds = new Set<string>();
    
    // Determine the active scope for filtering (either from dropdowns or chapter admin restriction)
    const isChapterAdmin = !isGlobalAdmin && adminUser?.leadershipRole === 'president';
    const effectiveSelectedChapter = isChapterAdmin ? adminUser?.chapterId : selectedChapter;
    
    if (effectiveSelectedChapter) {
      targetChapterIds.add(effectiveSelectedChapter);
    } else if (selectedCity || selectedState) {
      chapters.forEach(c => {
        const matchState = !selectedState || c.location?.state === selectedState;
        const matchCity = !selectedCity || c.location?.city === selectedCity;
        if (matchState && matchCity) {
          targetChapterIds.add(c.id);
        }
      });
    }

    const isFiltered = targetChapterIds.size > 0;
    const targetUserIds = new Set<string>();
    if (isFiltered) {
      users.forEach(u => {
        if (u.chapterId && targetChapterIds.has(u.chapterId)) {
          targetUserIds.add(u.uid);
        }
      });
    }

    if (isFiltered) {
      result = result.filter(t => {
        const givenByTarget = t.chapterId && targetChapterIds.has(t.chapterId);
        const receivedByTarget = targetUserIds.has(t.givenToId);
        return givenByTarget || receivedByTarget;
      });
    }

    return result;
  }, [periodTransactions, activeTab, search, selectedState, selectedCity, selectedChapter, chapters, users, adminUser, isGlobalAdmin]);

  const stats = useMemo(() => {
    let totalBusiness = 0;
    let businessGiven = 0;
    let businessReceived = 0;
    
    const isChapterAdmin = !isGlobalAdmin && adminUser?.leadershipRole === 'president';
    const effectiveSelectedChapter = isChapterAdmin ? adminUser?.chapterId : selectedChapter;

    let targetChapterIds = new Set<string>();
    if (effectiveSelectedChapter) {
      targetChapterIds.add(effectiveSelectedChapter);
    } else if (selectedCity || selectedState) {
      chapters.forEach(c => {
        const matchState = !selectedState || c.location?.state === selectedState;
        const matchCity = !selectedCity || c.location?.city === selectedCity;
        if (matchState && matchCity) {
          targetChapterIds.add(c.id);
        }
      });
    }

    const isFiltered = targetChapterIds.size > 0;
    const targetUserIds = new Set<string>();
    if (isFiltered) {
      users.forEach(u => {
        if (u.chapterId && targetChapterIds.has(u.chapterId)) {
          targetUserIds.add(u.uid);
        }
      });
    }
    
    periodTransactions.forEach(t => {
      if (t.status === 'approved') {
        const amt = Number(t.amount) || 0;
        if (!isFiltered) {
          totalBusiness += amt;
          businessGiven += amt;
          businessReceived += amt;
        } else {
          const givenByTarget = t.chapterId && targetChapterIds.has(t.chapterId);
          const receivedByTarget = targetUserIds.has(t.givenToId);
          
          if (givenByTarget) businessGiven += amt;
          if (receivedByTarget) businessReceived += amt;
          // In a filtered context, total business is the sum of unique transactions involved
          if (givenByTarget || receivedByTarget) totalBusiness += amt;
        }
      }
    });

    return {
      totalBusiness,
      businessGiven,
      businessReceived,
    };
  }, [periodTransactions, selectedState, selectedCity, selectedChapter, chapters, users, adminUser, isGlobalAdmin]);

  const tabs = useMemo(
    () => [
      { key: 'all', label: 'All', count: periodTransactions.length },
      {
        key: 'pending',
        label: 'Pending',
        count: periodTransactions.filter((t) => t.status === 'pending').length,
      },
      {
        key: 'approved',
        label: 'Approved',
        count: periodTransactions.filter((t) => t.status === 'approved').length,
      },
    ],
    [periodTransactions]
  );

  const formatAmount = (amount: number) => {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0,
    }).format(amount);
  };

  const columns = useMemo(
    () => [
      {
        key: 'date',
        label: 'Date',
        width: 140,
        render: (item: Business) => {
          const d = item.date ? new Date(item.date) : null;
          const validDate = d && !isNaN(d.getTime());
          return (
            <Text style={styles.dateText}>
              {validDate ? d.toLocaleDateString('en-IN', { 
                month: 'short', 
                day: 'numeric', 
                year: 'numeric' 
              }) : 'N/A'}
            </Text>
          );
        },
      },
      {
        key: 'givenByName',
        label: 'From',
        width: 200,
        render: (item: Business) => {
          const actualUser = users.find(u => u.uid === item.givenById);
          return (
            <View>
              <Text style={styles.nameText}>{actualUser?.name || item.givenByName}</Text>
              <Text style={styles.chapterText}>{item.chapterName}</Text>
            </View>
          );
        },
      },
      {
        key: 'givenToName',
        label: 'To',
        width: 280,
        render: (item: Business) => {
          const actualUser = users.find(u => u.uid === item.givenToId);
          return (
            <Text style={styles.nameText}>{actualUser?.name || item.givenToName}</Text>
          );
        },
      },
      {
        key: 'type',
        label: 'Type',
        width: 130,
        render: (item: Business) => (
          <Text style={styles.nameText}>{businessTypeLabel(item.type)}</Text>
        ),
      },
      {
        key: 'amount',
        label: 'Amount',
        width: 180,
        render: (item: Business) => (
          <Text style={styles.amountText}>{formatAmount(item.amount)}</Text>
        ),
      },
      {
        key: 'status',
        label: 'Status',
        width: 150,
        render: (item: Business) => (
          <AdminStatusBadge
            label={item.status || 'pending'}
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
        label: 'Actions',
        width: 160,
        render: (item: Business) => (
          <View style={styles.actions}>
            <TouchableOpacity
              onPress={() =>
                navigation.navigate('AdminTransactionForm', { transactionId: item.id })
              }
            >
              <Ionicons name="create-outline" size={18} color={colors.primary} />
            </TouchableOpacity>
            {canAdminDelete(adminUser, isGlobalAdmin) && (
              <TouchableOpacity onPress={() => setDeleteModal(item)}>
                <Ionicons name="trash-outline" size={18} color={colors.error} />
              </TouchableOpacity>
            )}
          </View>
        ),
      },
    ],
    [navigation, adminUser, isGlobalAdmin, users]
  );

  const handleExportExcel = async () => {
    const excelColumns: ExcelColumn<Business>[] = [
      {
        header: 'Transaction ID',
        key: 'id',
        getValue: (b) => b.id || '',
      },
      {
        header: 'Date',
        key: 'date',
        getValue: (b) => (b.date ? new Date(b.date).toLocaleDateString('en-IN') : 'N/A'),
      },
      {
        header: 'Given By (From)',
        key: 'givenByName',
        getValue: (b) => {
          const user = users.find((u) => u.uid === b.givenById);
          return user?.name || b.givenByName || '';
        },
      },
      {
        header: 'From Chapter',
        key: 'chapterName',
        getValue: (b) => b.chapterName || '',
      },
      {
        header: 'Given To',
        key: 'givenToName',
        getValue: (b) => {
          const user = users.find((u) => u.uid === b.givenToId);
          return user?.name || b.givenToName || '';
        },
      },
      {
        header: 'Amount (INR)',
        key: 'amount',
        type: 'Number',
        getValue: (b) => Number(b.amount) || 0,
        includeInTotal: true,
        totalFormula: 'SUM',
      },
      {
        header: 'Status',
        key: 'status',
        getValue: (b) => b.status || 'pending',
      },
      {
        header: 'Business Type',
        key: 'type',
        getValue: (b) => businessTypeLabel(b.type),
      },
    ];

    await downloadExcelSpreadsheet({
      filename: `BBCN_Business_Transactions_${new Date().toISOString().slice(0, 10)}.xls`,
      sheetName: 'Transactions',
      title: 'BBCN Brahmin Business Connect - Business Transactions Report',
      columns: excelColumns,
      data: filteredTransactions,
      includeSummaryRow: true,
    });
  };

  const handleDelete = async () => {
    if (!deleteModal) return;
    if (!canAdminDelete(adminUser, isGlobalAdmin)) {
      setDeleteModal(null);
      return;
    }
    await deleteBusinessTransaction(deleteModal.id);
    setDeleteModal(null);
  };

  return (
    <AdminLayout title="Business Transactions" activeScreen="AdminTransactions">
      <View style={styles.kpiRow}>
        <AdminKPICard
          title="Total Business"
          value={formatAmount(stats.totalBusiness)}
          icon="cash"
          iconColor={colors.primary}
          iconBg={colors.primaryFaded}
        />
        <AdminKPICard
          title="Business Given"
          value={formatAmount(stats.businessGiven)}
          icon="arrow-up-circle"
          iconColor={colors.success}
          iconBg={colors.successLight}
        />
        <AdminKPICard
          title="Business Received"
          value={formatAmount(stats.businessReceived)}
          icon="arrow-down-circle"
          iconColor={colors.accent}
          iconBg={colors.accentFaded}
        />
      </View>

      <View style={[styles.topBar, isCompact && styles.topBarCompact, { flexDirection: 'column', alignItems: 'stretch', zIndex: 20, elevation: 20 }]}>
        <View style={styles.searchWrap}>
          <SearchBar
            value={search}
            onChangeText={setSearch}
            placeholder="Search by name or chapter..."
          />
        </View>
        <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.md, flexWrap: 'wrap', zIndex: 10 }}>
          <View style={{ flex: 1, minWidth: 150 }}>
            <AdminDropdownField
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
            <AdminDropdownField
              value={selectedCity}
              options={[{ key: '', label: 'All Cities' }, ...availableCities]}
              onSelect={(val) => {
                setSelectedCity(val);
                setSelectedChapter('');
              }}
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

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md, flexWrap: 'wrap', gap: spacing.sm }}>
        <AdminTabFilter
          tabs={tabs}
          activeKey={activeTab}
          onSelect={setActiveTab}
        />
        <TouchableOpacity
          style={styles.exportButton}
          onPress={handleExportExcel}
          activeOpacity={0.8}
        >
          <Ionicons name="download-outline" size={16} color="#FFFFFF" />
          <Text style={styles.exportButtonText}>Export Excel (=SUM)</Text>
        </TouchableOpacity>
      </View>

      <AdminDataTable
        columns={columns}
        data={filteredTransactions}
        keyExtractor={(item) => item.id}
        loading={loading}
        paginate={false}
        fullWidth
      />

      <AdminModal
        visible={!!deleteModal}
        title="Delete Transaction"
        message="Are you sure you want to delete this transaction?"
        confirmLabel="Delete"
        confirmColor={colors.error}
        onConfirm={handleDelete}
        onCancel={() => setDeleteModal(null)}
      />
    </AdminLayout>
  );
};

export default AdminTransactionScreen;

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
  searchWrap: {
    flex: 1,
  },
  nameText: {
    ...typography.bodySmallMedium,
    color: colors.text,
  },
  chapterText: {
    ...typography.caption,
    color: colors.textTertiary,
  },
  amountText: {
    ...typography.bodySemiBold,
    color: colors.primary,
  },
  dateText: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  actions: {
    flexDirection: 'row',
    gap: 16,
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
