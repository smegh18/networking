import React, { useEffect, useState, useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert, ScrollView, Platform } from 'react-native';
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
import type { Ask, Referral } from '../../types';

type Props = StackScreenProps<AdminStackParamList, 'AdminAsks'>;

const AdminAsksScreen: React.FC<Props> = () => {
  const { user: adminUser, isGlobalAdmin } = useAdminAuth();
  const [asks, setAsks] = useState<Ask[]>([]);
  const [referrals, setReferrals] = useState<Referral[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('all');
  const [detailAsk, setDetailAsk] = useState<Ask | null>(null);
  const [deleteModal, setDeleteModal] = useState<Ask | null>(null);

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

  const filteredAsks = useMemo(() => {
    if (activeTab === 'all') return asks;
    if (activeTab === 'pending') return asks.filter((a) => a.status === 'pending');
    if (activeTab === 'approved') return asks.filter((a) => a.status === 'approved' || (!a.status && a.status !== 'rejected' && a.status !== 'closed'));
    if (activeTab === 'rejected') return asks.filter((a) => a.status === 'rejected');
    if (activeTab === 'closed') return asks.filter((a) => a.status === 'closed');
    return asks;
  }, [asks, activeTab]);

  const tabs = useMemo(() => [
    { key: 'all', label: 'All', count: asks.length },
    { key: 'pending', label: 'Pending Approval', count: asks.filter((a) => a.status === 'pending').length },
    { key: 'approved', label: 'Approved', count: asks.filter((a) => a.status === 'approved' || (!a.status && a.status !== 'rejected' && a.status !== 'closed')).length },
    { key: 'rejected', label: 'Rejected', count: asks.filter((a) => a.status === 'rejected').length },
    { key: 'closed', label: 'Closed', count: asks.filter((a) => a.status === 'closed').length },
  ], [asks]);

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
      key: 'status',
      label: 'Status',
      width: 140,
      render: (item: Ask) => {
        const s = item.status || 'approved';
        const config = {
          pending: { label: 'Pending', color: '#F59E0B' },
          approved: { label: 'Approved', color: '#10B981' },
          open: { label: 'Approved', color: '#10B981' },
          rejected: { label: 'Rejected', color: '#EF4444' },
          closed: { label: 'Closed', color: '#64748B' },
        }[s] || { label: s, color: '#64748B' };

        return <AdminStatusBadge label={config.label} color={config.color} />;
      },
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
      width: 130,
      render: (item: Ask) => {
        const isPending = item.status === 'pending';
        return (
          <View style={styles.actions}>
            {isPending && (
              <>
                <TouchableOpacity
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
      <View style={styles.topBar}>
        <AdminTabFilter tabs={tabs} activeKey={activeTab} onSelect={setActiveTab} />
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
                  label={
                    detailAsk.status === 'pending'
                      ? 'Pending Approval'
                      : detailAsk.status === 'rejected'
                      ? 'Rejected'
                      : detailAsk.status === 'closed'
                      ? 'Closed'
                      : 'Approved'
                  }
                  color={
                    detailAsk.status === 'pending'
                      ? '#F59E0B'
                      : detailAsk.status === 'rejected'
                      ? '#EF4444'
                      : detailAsk.status === 'closed'
                      ? '#64748B'
                      : '#10B981'
                  }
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
