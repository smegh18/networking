import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Platform, ScrollView, Image } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { colors, typography, spacing, borderRadius } from '../../../theme';
import { useAdminAuth } from '../../hooks/useAdminAuth';

interface NavItem {
  key: string;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  iconActive: keyof typeof Ionicons.glyphMap;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

interface AdminSidebarProps {
  activeScreen: string;
  onNavigate: (screen: string) => void;
  onLogout: () => void;
}

const NAV_SECTIONS: NavSection[] = [
  {
    title: 'OVERVIEW',
    items: [
      { key: 'AdminDashboard', label: 'Dashboard', icon: 'grid-outline', iconActive: 'grid' },
    ],
  },
  {
    title: 'MANAGEMENT',
    items: [
      { key: 'AdminUsers', label: 'Users', icon: 'people-outline', iconActive: 'people' },
      { key: 'AdminRoles', label: 'Role Management', icon: 'ribbon-outline', iconActive: 'ribbon' },
      { key: 'AdminChapters', label: 'Chapters', icon: 'business-outline', iconActive: 'business' },
      { key: 'AdminEvents', label: 'Events', icon: 'calendar-outline', iconActive: 'calendar' },
      { key: 'AdminEventAttendanceList', label: 'Event Attendance', icon: 'checkmark-circle-outline', iconActive: 'checkmark-circle' },
      { key: 'AdminReferrals', label: 'Referrals', icon: 'git-network-outline', iconActive: 'git-network' },
      { key: 'AdminTransactions', label: 'Business Transactions', icon: 'cash-outline', iconActive: 'cash' },
      { key: 'AdminWallet', label: 'Wallets', icon: 'wallet-outline', iconActive: 'wallet' },
      { key: 'AdminAds', label: 'Ads / Banners', icon: 'megaphone-outline', iconActive: 'megaphone' },
      { key: 'AdminGame', label: 'Tournament Game', icon: 'trophy-outline', iconActive: 'trophy' },
      { key: 'AdminAsks', label: 'Ask Board', icon: 'help-circle-outline', iconActive: 'help-circle' },
      { key: 'AdminBusinessConfig', label: 'Business Categories', icon: 'options-outline', iconActive: 'options' },
      { key: 'AdminCategoryRequests', label: 'Category Requests', icon: 'list-outline', iconActive: 'list' },
      { key: 'AdminReports', label: 'Reports', icon: 'flag-outline', iconActive: 'flag' },
    ],
  },
  {
    title: 'COMMUNICATION',
    items: [
      { key: 'AdminNotifications', label: 'Notifications', icon: 'notifications-outline', iconActive: 'notifications' },
    ],
  },
  {
    title: 'MEDIA',
    items: [
      { key: 'AdminCreateMedia', label: 'Create Media', icon: 'image-outline', iconActive: 'image' },
    ],
  },
];

export const AdminSidebar: React.FC<AdminSidebarProps> = ({
  activeScreen,
  onNavigate,
  onLogout,
}) => {
  const { t } = useTranslation();
  const { isGlobalAdmin } = useAdminAuth();
  if (Platform.OS !== 'web') return null;

  return (
    <View style={styles.sidebar}>
      {/* Brand */}
      <View style={styles.brand}>
        <View style={styles.logoContainer}>
          <Image
            source={require('../../../../assets/logo.png')}
            style={styles.logoImage}
            resizeMode="contain"
            accessibilityLabel={t('common.appName')}
          />
        </View>
        <View style={styles.brandText}>
          <Text style={styles.brandName}>{t('common.appName')}</Text>
          <Text style={styles.brandSub}>Admin Panel</Text>
        </View>
      </View>

      {/* Navigation */}
      <ScrollView style={styles.navScroll} showsVerticalScrollIndicator={false}>
        {NAV_SECTIONS.map((section) => (
          <View key={section.title} style={styles.navSection}>
            <Text style={styles.navSectionLabel}>{section.title}</Text>
            {section.items.filter((item) => item.key !== 'AdminWallet' || isGlobalAdmin).map((item) => {
              const isActive = activeScreen === item.key;
              return (
                <TouchableOpacity
                  key={item.key}
                  style={[styles.navItem, isActive && styles.navItemActive]}
                  onPress={() => onNavigate(item.key)}
                  activeOpacity={0.7}
                >
                  <Ionicons
                    name={isActive ? item.iconActive : item.icon}
                    size={20}
                    color={isActive ? colors.primary : colors.textSecondary}
                  />
                  <Text style={[styles.navLabel, isActive && styles.navLabelActive]}>
                    {item.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ))}
      </ScrollView>

      {/* Logout */}
      <TouchableOpacity style={styles.logoutButton} onPress={onLogout} activeOpacity={0.7}>
        <Ionicons name="log-out-outline" size={20} color={colors.error} />
        <Text style={styles.logoutText}>Logout</Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  sidebar: {
    width: 256,
    height: '100%',
    backgroundColor: colors.surface,
    borderRightWidth: 1,
    borderRightColor: colors.border,
    minHeight: 0,
  },
  brand: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.lg,
    paddingBottom: spacing.xl,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  logoContainer: {
    width: 44,
    height: 44,
    borderRadius: borderRadius.md,
    backgroundColor: colors.primaryFaded,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  logoImage: {
    width: 32,
    height: 32,
  },
  brandText: {
    marginLeft: spacing.md,
  },
  brandName: {
    ...typography.h4,
    color: colors.primary,
    fontWeight: '700',
  },
  brandSub: {
    ...typography.caption,
    color: colors.textTertiary,
    marginTop: 1,
  },
  navScroll: {
    flex: 1,
    minHeight: 0,
    paddingTop: spacing.md,
  },
  navSection: {
    paddingHorizontal: spacing.md,
    marginBottom: spacing.lg,
  },
  navSectionLabel: {
    ...typography.overline,
    color: colors.textTertiary,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.sm,
    fontSize: 11,
    letterSpacing: 1,
  },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.md,
    borderRadius: borderRadius.md,
    marginBottom: 2,
  },
  navItemActive: {
    backgroundColor: colors.primaryFaded,
  },
  navLabel: {
    ...typography.bodySmallMedium,
    color: colors.textSecondary,
    marginLeft: spacing.md,
  },
  navLabelActive: {
    color: colors.primary,
    fontWeight: '600',
  },
  logoutButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.xl,
    borderTopWidth: 1,
    borderTopColor: colors.borderLight,
  },
  logoutText: {
    ...typography.bodySmallMedium,
    color: colors.error,
    marginLeft: spacing.md,
  },
});
