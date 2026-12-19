import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, TouchableOpacity } from 'react-native';
import { StackScreenProps } from '@react-navigation/stack';
import { AdminLayout } from '../components/layout/AdminLayout';
import { AdminKPICard } from '../components/ui/AdminKPICard';
import AdminDropdownField from '../components/ui/AdminDropdownField';
import { ADMIN_LAYOUT } from '../constants/layout';
import { colors, typography, spacing, borderRadius, shadows } from '../../theme';
import { getAdminDashboardStats, getAllChapters } from '../services/adminFirestore';
import { useAdminAuth } from '../hooks/useAdminAuth';
import { Ionicons } from '@expo/vector-icons';
import { buildStatsReportHtml, downloadStatsPdf } from '../utils/statsPdf';
import type { AdminStackParamList, AdminDashboardStats } from '../types/admin';
import type { Chapter } from '../../types';

type Props = StackScreenProps<AdminStackParamList, 'AdminDashboard'>;

const DEFAULT_STATS: AdminDashboardStats = {
  totalUsers: 0,
  totalChapters: 0,
  totalEvents: 0,
  totalMeetings: 0,
  totalReferrals: 0,
  totalAds: 0,
  totalAsks: 0,
  activeUsers: 0,
  pendingReferrals: 0,
  completedReferrals: 0,
  upcomingEvents: 0,
  referralTotalAmount: 0,
  totalCities: 0,
  totalMembers: 0,
  totalBusiness: 0,
  totalB2B: 0,
  totalVisitors: 0,
  referralsBusiness: 0,
  cityBusiness: 0,
};

const AdminDashboardScreen: React.FC<Props> = ({ navigation }) => {
  const [globalStats, setGlobalStats] = useState<AdminDashboardStats>(DEFAULT_STATS);
  const [chapterStats, setChapterStats] = useState<AdminDashboardStats | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [selectedChapterId, setSelectedChapterId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const { user, isGlobalAdmin } = useAdminAuth();

  useEffect(() => {
    loadInitialData();
  }, [isGlobalAdmin, user?.chapterId]);

  const loadInitialData = async () => {
    try {
      setLoading(true);
      if (isGlobalAdmin) {
        const [globalData, chaptersList] = await Promise.all([
          getAdminDashboardStats(undefined, true),
          getAllChapters().catch(() => [] as Chapter[]),
        ]);
        setGlobalStats(globalData);
        setChapters(chaptersList);
      } else {
        const [globalData, chapterData, chaptersList] = await Promise.all([
          getAdminDashboardStats(undefined, true),
          getAdminDashboardStats(user || undefined, false, user?.chapterId),
          getAllChapters().catch(() => [] as Chapter[]),
        ]);
        setGlobalStats(globalData);
        setChapterStats(chapterData);
        setChapters(chaptersList);
      }
    } catch (err) {
      console.error('Failed to load stats:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleSelectChapter = async (chapterId: string) => {
    setSelectedChapterId(chapterId);
    if (!chapterId) {
      setChapterStats(null);
      return;
    }
    try {
      setLoading(true);
      const data = await getAdminDashboardStats(undefined, true, chapterId);
      setChapterStats(data);
    } catch (err) {
      console.error('Failed to load chapter stats:', err);
    } finally {
      setLoading(false);
    }
  };

  const formatAmount = (amount: number = 0) => {
    if (typeof amount !== 'number' || !Number.isFinite(amount)) return '₹0';
    return `₹${Math.round(amount).toLocaleString('en-IN')}`;
  };

  const distinctCitiesCount = React.useMemo(() => {
    const set = new Set<string>();
    chapters.forEach((c) => {
      let city = '';
      if (c.location) {
        if (typeof c.location === 'object' && c.location.city) {
          city = String(c.location.city).trim();
        } else if (typeof c.location === 'string') {
          city = (c.location as string).split(',')[0].trim();
        }
      }
      if (city) set.add(city.toLowerCase());
    });
    return set.size;
  }, [chapters]);

  const renderGlobalCards = (data: AdminDashboardStats) => (
    <View style={styles.statsSection}>
      <Text style={styles.sectionTitle}>Global Statistics</Text>
      
      <View style={styles.kpiRow}>
        <AdminKPICard
          title="CITIES"
          value={chapters.length > 0 ? distinctCitiesCount : (data.totalCities ?? 0)}
          icon="earth"
          iconColor={colors.primary}
          iconBg={colors.primaryFaded}
          onPress={() => navigation.navigate('AdminChapters')}
        />
        <AdminKPICard
          title="CHAPTERS"
          value={data.totalChapters ?? 0}
          icon="business"
          iconColor={colors.info}
          iconBg={colors.info + '15'}
          onPress={() => navigation.navigate('AdminChapters')}
        />
        <AdminKPICard
          title="MEMBERS"
          value={data.totalMembers ?? data.activeUsers ?? 0}
          icon="people"
          iconColor={colors.success}
          iconBg={colors.success + '15'}
          onPress={() => navigation.navigate('AdminUsers')}
        />
        <AdminKPICard
          title="REFERRALS"
          value={data.totalReferrals ?? 0}
          icon="git-network"
          iconColor="#8B5CF6"
          iconBg="#8B5CF615"
          onPress={() => navigation.navigate('AdminReferrals')}
        />
        <AdminKPICard
          title="BUSINESS"
          value={formatAmount(data.totalBusiness ?? 0)}
          icon="cash"
          iconColor={colors.success}
          iconBg={colors.success + '15'}
          onPress={() => navigation.navigate('AdminTransactions')}
        />
        <AdminKPICard
          title="B-2-B"
          value={data.totalB2B ?? data.totalMeetings ?? 0}
          icon="chatbubbles"
          iconColor="#06B6D4"
          iconBg="#06B6D415"
          onPress={() => navigation.navigate('AdminB2BMeetings')}
        />
        <AdminKPICard
          title="VISITORS"
          value={data.totalVisitors ?? 0}
          icon="person-add"
          iconColor={colors.warning}
          iconBg={colors.warning + '15'}
          onPress={() => navigation.navigate('AdminEventAttendanceList')}
        />
        <AdminKPICard
          title="REFERRALS BUSINESS"
          value={formatAmount(data.referralsBusiness ?? data.referralTotalAmount ?? 0)}
          icon="trending-up"
          iconColor="#EC4899"
          iconBg="#EC489915"
          onPress={() => navigation.navigate('AdminTransactions')}
        />
      </View>
    </View>
  );

  const renderChapterCards = (title: string, data: AdminDashboardStats) => (
    <View style={styles.statsSection}>
      <Text style={styles.sectionTitle}>{title}</Text>
      
      <View style={styles.kpiRow}>
        <AdminKPICard
          title="BUSINESS"
          value={formatAmount(data.totalBusiness ?? 0)}
          icon="cash"
          iconColor={colors.success}
          iconBg={colors.success + '15'}
          onPress={() => navigation.navigate('AdminTransactions')}
        />
        <AdminKPICard
          title="REFERRALS"
          value={data.totalReferrals ?? 0}
          icon="git-network"
          iconColor="#8B5CF6"
          iconBg="#8B5CF615"
          onPress={() => navigation.navigate('AdminReferrals')}
        />
        <AdminKPICard
          title="B-2-B"
          value={data.totalB2B ?? data.totalMeetings ?? 0}
          icon="chatbubbles"
          iconColor="#06B6D4"
          iconBg="#06B6D415"
          onPress={() => navigation.navigate('AdminB2BMeetings')}
        />
        <AdminKPICard
          title="CITY BUSINESS"
          value={formatAmount(data.cityBusiness ?? 0)}
          icon="location"
          iconColor="#6366F1"
          iconBg="#6366F115"
          onPress={() => navigation.navigate('AdminTransactions')}
        />
        <AdminKPICard
          title="VISITORS"
          value={data.totalVisitors ?? 0}
          icon="person-add"
          iconColor={colors.warning}
          iconBg={colors.warning + '15'}
          onPress={() => navigation.navigate('AdminEventAttendanceList')}
        />
        <AdminKPICard
          title="REFERRALS BUSINESS"
          value={formatAmount(data.referralsBusiness ?? data.referralTotalAmount ?? 0)}
          icon="trending-up"
          iconColor="#EC4899"
          iconBg="#EC489915"
          onPress={() => navigation.navigate('AdminTransactions')}
        />
      </View>
    </View>
  );

  const activeSummaryData = chapterStats || globalStats;
  const currentChapterName = chapters.find(
    (c) => c.id === (selectedChapterId || user?.chapterId),
  )?.name;

  return (
    <AdminLayout title="Dashboard" activeScreen="AdminDashboard">
      {loading && (
        <View style={styles.loadingBar}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={styles.loadingText}>Syncing data...</Text>
        </View>
      )}

      {isGlobalAdmin && (
        <View style={styles.filterSection}>
          <View style={styles.filterDropdownContainer}>
            <AdminDropdownField
              label="FILTER BY CHAPTER"
              value={selectedChapterId}
              options={[
                { key: '', label: 'All Chapters (Global View)' },
                ...chapters.map((c) => ({ key: c.id, label: c.name })),
              ]}
              onSelect={handleSelectChapter}
            />
          </View>
        </View>
      )}

      <View style={styles.pdfRow}>
        <TouchableOpacity
          style={styles.pdfButton}
          onPress={() =>
            downloadStatsPdf(buildStatsReportHtml('Global', globalStats, { cities: distinctCitiesCount, chapters: chapters.filter((c) => c.isActive !== false).length }))
          }
          accessibilityRole="button"
        >
          <Ionicons name="document-text-outline" size={16} color="#FFFFFF" />
          <Text style={styles.pdfButtonText}>Global PDF</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.pdfButton, !chapterStats && styles.pdfButtonDisabled]}
          disabled={!chapterStats}
          onPress={() =>
            chapterStats && downloadStatsPdf(buildStatsReportHtml(currentChapterName || 'Chapter', chapterStats))
          }
          accessibilityRole="button"
          accessibilityState={{ disabled: !chapterStats }}
        >
          <Ionicons name="document-text-outline" size={16} color="#FFFFFF" />
          <Text style={styles.pdfButtonText}>
            {chapterStats ? `Chapter PDF${currentChapterName ? ` (${currentChapterName})` : ''}` : 'Chapter PDF (select a chapter)'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Render Global Stats */}
      {renderGlobalCards(globalStats)}

      {/* If Chapter Admin or Super Admin has selected a chapter, render Chapter Stats */}
      {(!isGlobalAdmin || selectedChapterId) && chapterStats && (
        <>
          <View style={styles.divider} />
          {renderChapterCards(
            currentChapterName
              ? `Chapter Statistics - ${currentChapterName}`
              : 'Chapter Statistics',
            chapterStats,
          )}
        </>
      )}

      {/* Summary Cards */}
      <View style={styles.summaryRow}>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryTitle}>Referral Overview</Text>
          <TouchableOpacity
            style={styles.summaryItem}
            onPress={() => navigation.navigate('AdminReferrals')}
            activeOpacity={0.7}
          >
            <View style={[styles.summaryDot, { backgroundColor: colors.warning }]} />
            <Text style={styles.summaryLabel}>Pending Referrals</Text>
            <Text style={styles.summaryValue}>{activeSummaryData.pendingReferrals}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.summaryItem}
            onPress={() => navigation.navigate('AdminReferrals')}
            activeOpacity={0.7}
          >
            <View style={[styles.summaryDot, { backgroundColor: colors.success }]} />
            <Text style={styles.summaryLabel}>Completed Referrals</Text>
            <Text style={styles.summaryValue}>{activeSummaryData.completedReferrals}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.summaryItem}
            onPress={() => navigation.navigate('AdminTransactions')}
            activeOpacity={0.7}
          >
            <View style={[styles.summaryDot, { backgroundColor: colors.primary }]} />
            <Text style={styles.summaryLabel}>Referral Business</Text>
            <Text style={styles.summaryValue}>
              {formatAmount(activeSummaryData.referralsBusiness ?? activeSummaryData.referralTotalAmount)}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.summaryCard}>
          <Text style={styles.summaryTitle}>
            {chapterStats && (!isGlobalAdmin || selectedChapterId)
              ? 'Chapter Platform Stats'
              : 'Global Platform Stats'}
          </Text>
          <TouchableOpacity
            style={styles.summaryItem}
            onPress={() =>
              navigation.navigate(
                chapterStats && (!isGlobalAdmin || selectedChapterId) ? 'AdminUsers' : 'AdminChapters',
              )
            }
            activeOpacity={0.7}
          >
            <View style={[styles.summaryDot, { backgroundColor: colors.info }]} />
            <Text style={styles.summaryLabel}>
              {chapterStats && (!isGlobalAdmin || selectedChapterId) ? 'Members' : 'Chapters'}
            </Text>
            <Text style={styles.summaryValue}>
              {chapterStats && (!isGlobalAdmin || selectedChapterId)
                ? activeSummaryData.totalMembers
                : activeSummaryData.totalChapters}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.summaryItem}
            onPress={() => navigation.navigate('AdminEvents')}
            activeOpacity={0.7}
          >
            <View style={[styles.summaryDot, { backgroundColor: colors.accent }]} />
            <Text style={styles.summaryLabel}>Upcoming Events</Text>
            <Text style={styles.summaryValue}>{activeSummaryData.upcomingEvents}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.summaryItem}
            onPress={() => navigation.navigate('AdminAds')}
            activeOpacity={0.7}
          >
            <View style={[styles.summaryDot, { backgroundColor: '#8B5CF6' }]} />
            <Text style={styles.summaryLabel}>Active Ads</Text>
            <Text style={styles.summaryValue}>{activeSummaryData.totalAds}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.summaryItem}
            onPress={() => navigation.navigate('AdminAsks')}
            activeOpacity={0.7}
          >
            <View style={[styles.summaryDot, { backgroundColor: colors.warning }]} />
            <Text style={styles.summaryLabel}>Ask Board Posts</Text>
            <Text style={styles.summaryValue}>{activeSummaryData.totalAsks}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </AdminLayout>
  );
};

export default AdminDashboardScreen;

const styles = StyleSheet.create({
  loadingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: ADMIN_LAYOUT.sectionGap,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.primaryFaded,
    borderRadius: borderRadius.md,
  },
  loadingText: {
    ...typography.bodySmall,
    color: colors.primary,
  },
  pdfRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: ADMIN_LAYOUT.sectionGap,
  },
  pdfButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: borderRadius.md,
  },
  pdfButtonDisabled: {
    opacity: 0.5,
  },
  pdfButtonText: {
    ...typography.captionMedium,
    color: '#FFFFFF',
    fontWeight: '600',
  },
  filterSection: {
    marginBottom: spacing.lg,
    zIndex: 20,
  },
  filterDropdownContainer: {
    maxWidth: 320,
    zIndex: 20,
  },
  kpiRow: {
    flexDirection: 'row',
    gap: ADMIN_LAYOUT.elementGap,
    marginBottom: ADMIN_LAYOUT.sectionGap,
    flexWrap: 'wrap',
  },
  summaryRow: {
    flexDirection: 'row',
    gap: ADMIN_LAYOUT.elementGap,
    flexWrap: 'wrap',
    marginTop: spacing.md,
  },
  summaryCard: {
    flex: 1,
    minWidth: 280,
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    padding: spacing.xl,
    borderWidth: 1,
    borderColor: colors.borderLight,
    ...shadows.sm,
  },
  summaryTitle: {
    ...typography.h4,
    color: colors.text,
    marginBottom: ADMIN_LAYOUT.elementGap,
  },
  summaryItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  summaryDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: spacing.md,
  },
  summaryLabel: {
    ...typography.body,
    color: colors.textSecondary,
    flex: 1,
  },
  statsSection: {
    marginBottom: spacing.xl,
  },
  sectionTitle: {
    ...typography.h3,
    color: colors.text,
    marginBottom: spacing.md,
    paddingHorizontal: spacing.sm,
  },
  divider: {
    height: 1,
    backgroundColor: colors.borderLight,
    marginVertical: spacing.xl,
    marginHorizontal: spacing.sm,
  },
  summaryValue: {
    ...typography.bodySemiBold,
    color: colors.text,
  },
  errorText: {
    ...typography.body,
    color: colors.error,
    textAlign: 'center',
    paddingVertical: 40,
  },
});


