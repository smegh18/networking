import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Switch, Alert, ActivityIndicator, Platform } from 'react-native';
import { useTranslation } from 'react-i18next';
import { StackScreenProps } from '@react-navigation/stack';
import { Ionicons } from '@expo/vector-icons';
import { ScreenWrapper } from '../../components/layout/ScreenWrapper';
import { Header } from '../../components/layout/Header';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { signOut } from '../../services/firebase/auth';
import { useAuthStore } from '../../stores/authStore';
import { colors, typography, spacing, borderRadius, layout, shadows } from '../../theme';
import type { ProfileStackParamList } from '../../types';
import { useAppUpdates } from '../../hooks/useAppUpdates';
import { AppUpdateModal } from '../../components/ui/AppUpdateModal';
import { DeleteAccountModal } from '../../components/profile/DeleteAccountModal';
import { setPushEnabled } from '../../services/firebase/messaging';
import { setMemberBlocked } from '../../services/moderation';
import { APP_VERSION, openPrivacyPolicy, openTerms } from '../../utils/legal';

type Props = StackScreenProps<ProfileStackParamList, 'Settings'>;

// ── Screen ─────────────────────────────────────────────────────────────────────

const SettingsScreen: React.FC<Props> = ({ navigation }) => {
  const { t } = useTranslation();
  const clearAuth = useAuthStore((s) => s.clearAuth);
  const user = useAuthStore((s) => s.user);
  const [savingPush, setSavingPush] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const blocked = Object.entries(user?.blockedUids ?? {});

  const handlePushToggle = async (enabled: boolean) => {
    if (!user?.uid || savingPush) return;
    setSavingPush(true);
    try {
      const token = await setPushEnabled(user.uid, enabled);
      const { user: current, setUser } = useAuthStore.getState();
      if (current?.uid === user.uid) setUser({ ...current, pushOptOut: !enabled, pushToken: token ?? undefined });
    } catch (err) {
      Alert.alert(t('common.error', 'Error'), err instanceof Error ? err.message : '');
    } finally {
      setSavingPush(false);
    }
  };

  const handleUnblock = (uid: string) => {
    setMemberBlocked(uid, null).catch(() =>
      Alert.alert(t('common.error', 'Error'), t('common.somethingWentWrong', 'Something went wrong')),
    );
  };

  const {
    isChecking,
    showModal,
    setShowModal,
    updateInfo,
    checkManually,
  } = useAppUpdates({ autoCheck: false });

  const handleLogout = () => {
    Alert.alert(t('settings.logoutTitle'), t('settings.logoutMessage'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('settings.logout'),
        style: 'destructive',
        onPress: async () => {
          try {
            await signOut();
          } finally {
            clearAuth();
          }
        },
      },
    ]);
  };

  const settingsSections = [
    {
      title: t('settings.preferences'),
      items: [
        {
          key: 'language',
          icon: 'language-outline' as keyof typeof Ionicons.glyphMap,
          label: t('settings.language'),
          type: 'navigate' as const,
          onPress: () => navigation.navigate('LanguageSettings'),
        },
        // The web app has no push notifications.
        ...(Platform.OS !== 'web' ? [{
          key: 'notifications',
          icon: 'notifications-outline' as keyof typeof Ionicons.glyphMap,
          label: t('settings.pushNotifications'),
          type: 'toggle' as const,
          value: !user?.pushOptOut,
          onToggle: handlePushToggle,
        }] : []),
      ],
    },
    {
      title: t('settings.updates', 'App Updates'),
      items: [
        {
          key: 'updates',
          icon: 'cloud-download-outline' as keyof typeof Ionicons.glyphMap,
          label: t('settings.checkForUpdates', 'Check for Updates'),
          type: 'action' as const,
          onPress: checkManually,
          subtitle: isChecking
            ? t('settings.checkingForUpdates', 'Checking for updates...')
            : updateInfo.channel
            ? `${t('settings.channel', 'Channel')}: ${updateInfo.channel}`
            : t('settings.otaUpdatesDescription', 'Get the latest features and bug fixes instantly'),
          loading: isChecking,
        },
      ],
    },
    {
      title: t('settings.about'),
      items: [
        {
          key: 'aboutApp',
          icon: 'information-circle-outline' as keyof typeof Ionicons.glyphMap,
          label: t('settings.aboutApp'),
          type: 'navigate' as const,
          onPress: () => {
            Alert.alert(
              t('settings.aboutApp'),
              `Brahmin Connect v${APP_VERSION}\n${updateInfo.channel ? `Channel: ${updateInfo.channel}\n` : ''}${t('settings.aboutAppDesc', 'Business networking platform for Brahmin entrepreneurs and professionals.')}`,
            );
          },
        },
        {
          key: 'privacy',
          icon: 'shield-outline' as keyof typeof Ionicons.glyphMap,
          label: t('settings.privacyPolicy'),
          type: 'navigate' as const,
          onPress: openPrivacyPolicy,
        },
        {
          key: 'terms',
          icon: 'document-text-outline' as keyof typeof Ionicons.glyphMap,
          label: t('settings.termsOfService'),
          type: 'navigate' as const,
          onPress: openTerms,
        },
        {
          key: 'aboutDeveloper',
          icon: 'code-slash-outline' as keyof typeof Ionicons.glyphMap,
          label: t('settings.aboutDeveloper'),
          type: 'navigate' as const,
          onPress: () => {
            Alert.alert(
              t('settings.aboutDeveloper'),
              t('settings.developerInfo', 'Built with passion for business networking.'),
            );
          },
        },
      ],
    },
  ];

  return (
    <ScreenWrapper uniformLayout>
      <Header title={t('settings.title')} onBack={() => navigation.goBack()} />

      {settingsSections.map((section) => (
        <View key={section.title} style={styles.section}>
          <Text style={styles.sectionTitle}>{section.title}</Text>
          <Card style={styles.sectionCard} padded={false}>
            {section.items.map((item, index) => (
              <TouchableOpacity
                key={item.key}
                style={[
                  styles.settingRow,
                  index < section.items.length - 1 && styles.settingRowBorder,
                ]}
                onPress={item.type === 'toggle' ? undefined : item.onPress}
                activeOpacity={item.type === 'toggle' ? 1 : 0.7}
                disabled={item.type === 'toggle' || (item.type === 'action' && item.loading)}
              >
                <View style={styles.settingLeft}>
                  <View style={styles.settingIcon}>
                    <Ionicons name={item.icon} size={22} color={colors.primary} />
                  </View>
                  <View style={styles.settingTextWrap}>
                    <Text style={styles.settingLabel}>{item.label}</Text>
                    {'subtitle' in item && item.subtitle ? (
                      <Text style={styles.settingSubtitle}>{item.subtitle}</Text>
                    ) : null}
                  </View>
                </View>
                {item.type === 'navigate' && (
                  <Ionicons name="chevron-forward" size={20} color={colors.textTertiary} />
                )}
                {item.type === 'action' && (
                  item.loading ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Ionicons name="refresh-outline" size={20} color={colors.primary} />
                  )
                )}
                {item.type === 'toggle' && (
                  <Switch
                    value={item.value}
                    onValueChange={item.onToggle}
                    trackColor={{ false: colors.border, true: colors.primaryLight }}
                    thumbColor={item.value ? colors.primary : colors.surface}
                  />
                )}
              </TouchableOpacity>
            ))}
          </Card>
        </View>
      ))}

      {blocked.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Blocked members</Text>
          <Card style={styles.sectionCard} padded={false}>
            {blocked.map(([uid, name]) => (
              <View key={uid} style={styles.settingRow}>
                <Text style={styles.settingLabel}>{name}</Text>
                <Button title="Unblock" size="sm" variant="outline" onPress={() => handleUnblock(uid)} />
              </View>
            ))}
          </Card>
        </View>
      ) : null}

      {/* Logout */}
      <Button
        title={t('settings.logout')}
        onPress={handleLogout}
        variant="danger"
        icon="log-out-outline"
        fullWidth
        style={styles.logoutButton}
      />

      <Button
        title={t('settings.deleteAccount')}
        onPress={() => setShowDelete(true)}
        variant="ghost"
        icon="trash-outline"
        fullWidth
        textStyle={{ color: colors.error }}
      />
      {showDelete ? <DeleteAccountModal onClose={() => setShowDelete(false)} /> : null}

      {/* Version */}
      <Text style={styles.version}>
        {t('settings.version')} {APP_VERSION} {updateInfo.channel ? `• ${updateInfo.channel}` : ''}
      </Text>

      {/* Update Prompt Modal */}
      <AppUpdateModal
        visible={showModal}
        onDismiss={() => setShowModal(false)}
        channel={updateInfo.channel}
        runtimeVersion={updateInfo.runtimeVersion}
      />
    </ScreenWrapper>
  );
};

export default SettingsScreen;

// ── Styles ─────────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  section: {
    marginBottom: spacing['3xl'],
  },
  sectionTitle: {
    ...typography.overline,
    color: colors.textTertiary,
    marginBottom: spacing.md,
    paddingHorizontal: spacing.xs,
  },
  sectionCard: {
    overflow: 'hidden',
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.xl,
  },
  settingRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  settingLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  settingIcon: {
    width: 40,
    height: 40,
    borderRadius: borderRadius.md,
    backgroundColor: colors.primaryFaded,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.lg,
  },
  settingLabel: {
    ...typography.body,
    color: colors.text,
  },
  settingTextWrap: {
    flex: 1,
    justifyContent: 'center',
  },
  settingSubtitle: {
    ...typography.caption,
    color: colors.textTertiary,
    marginTop: 2,
  },
  logoutButton: {
    marginTop: spacing.xl,
  },
  version: {
    ...typography.caption,
    color: colors.textTertiary,
    textAlign: 'center',
    marginTop: spacing['2xl'],
    marginBottom: spacing['4xl'],
  },
});
