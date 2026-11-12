import React from 'react';
import { View, Text, StyleSheet, Modal, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { colors, typography, spacing, borderRadius, shadows } from '../../theme';
import { applyAppUpdate } from '../../services/updates';

interface AppUpdateModalProps {
  visible: boolean;
  onDismiss: () => void;
  channel?: string | null;
  runtimeVersion?: string | null;
}

export const AppUpdateModal: React.FC<AppUpdateModalProps> = ({
  visible,
  onDismiss,
  channel,
  runtimeVersion,
}) => {
  const { t } = useTranslation();

  if (!visible) return null;

  const handleRestart = async () => {
    onDismiss();
    await applyAppUpdate();
  };

  return (
    <Modal
      transparent
      animationType="fade"
      visible={visible}
      onRequestClose={onDismiss}
    >
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.iconContainer}>
            <Ionicons name="rocket-outline" size={44} color={colors.primary} />
          </View>

          <Text style={styles.title}>{t('settings.updateAvailable', 'Update Ready to Install')}</Text>

          <Text style={styles.message}>
            {t(
              'settings.updateAvailableMessage',
              'A new update has been downloaded. Restart the app now to apply the latest features and improvements.',
            )}
          </Text>

          {(channel || runtimeVersion) && (
            <View style={styles.metaRow}>
              {channel ? (
                <View style={styles.metaBadge}>
                  <Text style={styles.metaBadgeLabel}>{t('settings.channel', 'Channel')}:</Text>
                  <Text style={styles.metaBadgeValue}>{channel}</Text>
                </View>
              ) : null}
              {runtimeVersion ? (
                <View style={styles.metaBadge}>
                  <Text style={styles.metaBadgeLabel}>{t('settings.version', 'Version')}:</Text>
                  <Text style={styles.metaBadgeValue}>{runtimeVersion}</Text>
                </View>
              ) : null}
            </View>
          )}

          <TouchableOpacity style={styles.restartButton} onPress={handleRestart} activeOpacity={0.8}>
            <Ionicons name="refresh-outline" size={18} color="#fff" style={styles.buttonIcon} />
            <Text style={styles.restartButtonText}>{t('settings.restartNow', 'Restart Now')}</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.laterButton} onPress={onDismiss} activeOpacity={0.7}>
            <Text style={styles.laterButtonText}>{t('settings.later', 'Later (Apply on next launch)')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: borderRadius.xl,
    padding: spacing['2xl'],
    width: '100%',
    maxWidth: 380,
    alignItems: 'center',
    ...shadows.lg,
  },
  iconContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: `${colors.primary}15`,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  title: {
    ...typography.h3,
    color: colors.text,
    textAlign: 'center',
    marginBottom: spacing.sm,
  },
  message: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: spacing.lg,
  },
  metaRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  metaBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.surfaceVariant,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: borderRadius.sm,
  },
  metaBadgeLabel: {
    ...typography.caption,
    color: colors.textTertiary,
  },
  metaBadgeValue: {
    ...typography.captionMedium,
    color: colors.text,
  },
  restartButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primary,
    borderRadius: borderRadius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xl,
    width: '100%',
    minHeight: 48,
    marginBottom: spacing.sm,
  },
  buttonIcon: {
    marginRight: spacing.xs,
  },
  restartButtonText: {
    ...typography.bodyMedium,
    color: '#fff',
  },
  laterButton: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  laterButtonText: {
    ...typography.bodySmall,
    color: colors.textTertiary,
  },
});
