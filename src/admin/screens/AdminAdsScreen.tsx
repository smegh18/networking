import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert, Image } from 'react-native';
import { StackScreenProps } from '@react-navigation/stack';
import { Ionicons } from '@expo/vector-icons';
import { AdminLayout } from '../components/layout/AdminLayout';
import { AdminDataTable } from '../components/ui/AdminDataTable';
import { AdminStatusBadge } from '../components/ui/AdminStatusBadge';
import { AdminModal } from '../components/ui/AdminModal';
import { ADMIN_LAYOUT } from '../constants/layout';
import { colors, typography, spacing, borderRadius } from '../../theme';
import { getAllAds, deleteAd, toggleAdActive } from '../services/adminFirestore';
import { useAdminAuth } from '../hooks/useAdminAuth';
import { canAdminDelete } from '../utils/adminRBAC';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import { getAdAudienceLabel, isUniversalAd } from '../../utils/adAudience';
import type { AdminStackParamList } from '../types/admin';
import type { Ad, Chapter } from '../../types';

type Props = StackScreenProps<AdminStackParamList, 'AdminAds'>;

const AdminAdsScreen: React.FC<Props> = ({ navigation }) => {
  const { user: adminUser, isGlobalAdmin } = useAdminAuth();
  const [ads, setAds] = useState<Ad[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleteModal, setDeleteModal] = useState<Ad | null>(null);

  const { items: chapters } = useRealtimeCollection<Chapter>('chapters');

  useEffect(() => {
    loadAds();
  }, []);

  const loadAds = async () => {
    try {
      setLoading(true);
      const data = await getAllAds();
      setAds(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleToggle = async (ad: Ad) => {
    try {
      await toggleAdActive(ad.id, !ad.active);
      await loadAds();
    } catch (err) {
      Alert.alert('Error', 'Failed to toggle ad status.');
    }
  };

  const handleDelete = async () => {
    if (!deleteModal) return;
    if (!canAdminDelete(adminUser, isGlobalAdmin)) {
      setDeleteModal(null);
      Alert.alert('Unauthorized', 'Only super administrators can delete ads.');
      return;
    }
    try {
      await deleteAd(deleteModal.id);
      setDeleteModal(null);
      await loadAds();
    } catch (err) {
      Alert.alert('Error', 'Failed to delete ad.');
    }
  };

  const columns = [
    {
      key: 'imageURL',
      label: 'Preview',
      width: 140,
      render: (item: Ad) =>
        item.imageURL ? (
          <Image source={{ uri: item.imageURL }} style={styles.thumbnail} resizeMode="cover" />
        ) : (
          <View style={styles.noImage}>
            <Ionicons name="image-outline" size={20} color={colors.textTertiary} />
          </View>
        ),
    },
    { key: 'title', label: 'Title', sortable: true, width: 220 },
    { key: 'businessName', label: 'Business', sortable: true, width: 200 },
    {
      key: 'targetAudience',
      label: 'Audience / Chapters',
      width: 220,
      render: (item: Ad) => {
        const isAll = isUniversalAd(item);
        return (
          <View style={styles.audienceCell}>
            <Ionicons
              name={isAll ? 'globe-outline' : 'business-outline'}
              size={15}
              color={isAll ? colors.info : colors.primary}
            />
            <Text style={styles.audienceText} numberOfLines={1}>
              {getAdAudienceLabel(item, chapters)}
            </Text>
          </View>
        );
      },
    },
    {
      key: 'redirectUrl',
      label: 'Redirect / Target',
      width: 200,
      render: (item: Ad) => {
        const url = (item.redirectUrl || item.targetUrl || '').trim();
        if (url) {
          return (
            <View style={styles.linkCell}>
              <Ionicons name="link-outline" size={15} color={colors.primary} />
              <Text style={styles.linkText} numberOfLines={1}>
                {url.replace(/^https?:\/\//, '')}
              </Text>
            </View>
          );
        }
        if (item.targetType === 'event') {
          return (
            <View style={styles.linkCell}>
              <Ionicons name="calendar-outline" size={15} color={colors.textSecondary} />
              <Text style={styles.targetText}>Event</Text>
            </View>
          );
        }
        return (
          <View style={styles.linkCell}>
            <Ionicons name="person-outline" size={15} color={colors.textSecondary} />
            <Text style={styles.targetText}>User Profile</Text>
          </View>
        );
      },
    },
    {
      key: 'adType',
      label: 'Ad Type',
      width: 130,
      render: (item: Ad) => (
        <AdminStatusBadge
          label={item.adType === 'fullscreen' ? 'FULL SCREEN' : 'BANNER'}
          color={item.adType === 'fullscreen' ? colors.primary : colors.info}
        />
      ),
    },
    {
      key: 'placement',
      label: 'Placement & Type',
      width: 170,
      render: (item: Ad) => (
        <View style={{ gap: 4 }}>
          <AdminStatusBadge
            label={item.adType === 'fullscreen'
              ? 'APP LAUNCH POP-UP'
              : item.placement ? item.placement.replace('_', ' ').toUpperCase() : 'HOME CAROUSEL'}
            color={colors.info}
          />
          {item.adType !== 'fullscreen' && item.sponsorType && item.sponsorType !== 'regular' && (
            <AdminStatusBadge
              label={item.sponsorType.replace('_', ' ').toUpperCase()}
              color={colors.warning}
            />
          )}
        </View>
      ),
    },
    {
      key: 'active',
      label: 'Status',
      width: 130,
      render: (item: Ad) => (
        <AdminStatusBadge
          label={item.active ? 'Active' : 'Inactive'}
          color={item.active ? colors.success : colors.textTertiary}
        />
      ),
    },
    {
      key: 'expiresAt',
      label: 'Expires',
      sortable: true,
      width: 180,
      render: (item: Ad) => (
        <Text style={styles.dateText}>
          {item.expiresAt
            ? new Date(item.expiresAt).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' })
            : '—'}
        </Text>
      ),
    },
  ];

  return (
    <AdminLayout title="Ad Management" activeScreen="AdminAds">
      <View style={styles.topBar}>
        <Text style={styles.countText}>{ads.length} ads total</Text>
        <TouchableOpacity
          style={styles.addButton}
          onPress={() => navigation.navigate('AdminAdForm', {})}
          activeOpacity={0.7}
        >
          <Ionicons name="add" size={18} color={colors.textInverse} />
          <Text style={styles.addButtonText}>Create Ad</Text>
        </TouchableOpacity>
      </View>

      <AdminDataTable
        columns={columns}
        data={ads}
        keyExtractor={(item) => item.id}
        loading={loading}
        emptyMessage="No ads found"
        paginate={false}
        fullWidth
        actions={(item) => (
          <View style={styles.actionRow}>
            <TouchableOpacity onPress={() => handleToggle(item)} activeOpacity={0.7}>
              <Ionicons
                name={item.active ? 'pause-circle-outline' : 'play-circle-outline'}
                size={18}
                color={item.active ? colors.warning : colors.success}
              />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => navigation.navigate('AdminAdForm', { adId: item.id })}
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

      <AdminModal
        visible={!!deleteModal}
        title="Delete Ad"
        message={`Are you sure you want to delete "${deleteModal?.title}"?`}
        confirmLabel="Delete"
        confirmColor={colors.error}
        onConfirm={handleDelete}
        onCancel={() => setDeleteModal(null)}
      />
    </AdminLayout>
  );
};

export default AdminAdsScreen;

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: ADMIN_LAYOUT.sectionGap,
  },
  countText: {
    ...typography.body,
    color: colors.textSecondary,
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
  thumbnail: {
    width: 100,
    height: 56,
    borderRadius: 6,
    backgroundColor: colors.surfaceVariant,
  },
  noImage: {
    width: 100,
    height: 56,
    borderRadius: 4,
    backgroundColor: colors.surfaceVariant,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateText: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  audienceCell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  audienceText: {
    ...typography.bodySmall,
    color: colors.text,
    flex: 1,
  },
  linkCell: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  linkText: {
    ...typography.bodySmall,
    color: colors.primary,
    flex: 1,
    textDecorationLine: 'underline',
  },
  targetText: {
    ...typography.bodySmall,
    color: colors.textSecondary,
  },
  actionRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
});
