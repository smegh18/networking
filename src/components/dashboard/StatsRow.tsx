import React from 'react';
import { View, StyleSheet, Platform, useWindowDimensions } from 'react-native';
import { useTranslation } from 'react-i18next';
import { StatCard } from '../ui/StatCard';
import { colors, spacing, breakpoints } from '../../theme';
import { DashboardStats } from '../../types';

interface StatsRowProps {
  stats: DashboardStats;
}

/** Format raw amount in Rupees to full complete currency string (e.g. ₹1,50,000) without truncation */
function formatAmountStr(amount: number): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return '₹0';
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export const StatsRow: React.FC<StatsRowProps> = ({ stats }) => {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const isWeb = Platform.OS === 'web' && width > breakpoints.lg;
  const isMobile = !isWeb;

  const items = [
    { title: t('dashboard.bbcTotal'), value: formatAmountStr(stats.bbcTotal ?? 0), icon: 'briefcase-outline' as const, color: colors.statsGiven },
    { title: t('dashboard.chapterBusiness'), value: formatAmountStr(stats.chapterBusiness ?? 0), icon: 'business-outline' as const, color: colors.statsReceived },
    { title: t('dashboard.cityBusiness'), value: formatAmountStr(stats.cityBusiness ?? 0), icon: 'location-outline' as const, color: colors.statsReferralGiven },
    { title: t('dashboard.businessGivenAmount', 'Total Business Given'), value: formatAmountStr(stats.businessGivenAmount ?? 0), icon: 'arrow-up-circle-outline' as const, color: colors.success },
    { title: t('dashboard.businessReceivedAmount', 'Total Business Received'), value: formatAmountStr(stats.businessReceivedAmount ?? 0), icon: 'arrow-down-circle-outline' as const, color: colors.accent },
  ];

  const renderStat = (item: (typeof items)[0], index: number, style?: object) => (
    <StatCard
      key={index}
      title={item.title}
      value={item.value}
      icon={item.icon}
      color={item.color}
      compact={isMobile}
      style={style}
    />
  );

  if (isWeb) {
    return (
      <View style={styles.webContainer}>
        {items.map((item, index) => renderStat(item, index, styles.webCard))}
      </View>
    );
  }

  const firstRow = items.slice(0, 3);
  const secondRow = items.slice(3, 5);

  return (
    <View style={styles.mobileContainer}>
      <View style={styles.mobileRow}>
        {firstRow.map((item, index) => renderStat(item, index, styles.mobileStatThree))}
      </View>
      <View style={styles.mobileRow}>
        {secondRow.map((item, index) => renderStat(item, index + 3, styles.mobileStatTwo))}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  mobileContainer: {
    gap: spacing.sm,
    backgroundColor: 'transparent',
  },
  mobileRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: 'transparent',
  },
  mobileStatThree: {
    flex: 1,
    minWidth: 0,
    marginHorizontal: 3,
  },
  mobileStatTwo: {
    flex: 1,
    minWidth: 0,
    marginHorizontal: 3,
  },
  webContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  webCard: {
    flex: 1,
    minWidth: 140,
  },
});
