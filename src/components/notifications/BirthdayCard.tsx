import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal, Alert, Linking, Image } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, typography, borderRadius, spacing, shadows } from '../../theme';
import { Avatar } from '../ui/Avatar';
import { shareToWhatsApp, openWhatsAppShare } from '../../utils/helpers';
import { User } from '../../types';

const WHATSAPP_GREEN = '#15803D';

interface BirthdayCardProps {
  user: User;
  onSendWish?: () => void;
}

export const BirthdayCard: React.FC<BirthdayCardProps> = ({ user, onSendWish }) => {
  const [posterVisible, setPosterVisible] = useState(false);

  const handleSharePoster = async () => {
    const message =
      `🎂 *HAPPY BIRTHDAY ${user.name.toUpperCase()}!* 🎂\n\n` +
      `Brahmin Business Connect (BBCN) wishes you a joyous birthday filled with happiness, health, and limitless business success!\n\n` +
      `• *Member:* ${user.name}\n` +
      `• *Business:* ${user.businessName || 'BBCN Business'}\n` +
      `• *Chapter:* ${user.location?.city || 'BBCN Chapter'}\n\n` +
      `_आयुष्मान् भव, दीर्घायुर्भव_ — May this year unlock immense prosperity and joy for you and your family! 🙏\n\n` +
      `Warmest wishes,\n*Brahmin Business Connect (BBCN)*`;

    const phone = user.socialLinks?.whatsapp || user.phone || '';
    await openWhatsAppShare(phone, message);
  };

  return (
    <>
      <View style={styles.card}>
        <View style={styles.confetti}>
          <Text style={styles.emoji}>🎂</Text>
        </View>
        <Avatar uri={user.photoURL} name={user.name} size="md" />
        <View style={styles.content}>
          <Text style={styles.name}>{user.name}</Text>
          <Text style={styles.business}>{user.businessName}</Text>
        </View>

        <View style={styles.actionsContainer}>
          <TouchableOpacity
            style={styles.posterButton}
            onPress={() => setPosterVisible(true)}
            activeOpacity={0.8}
          >
            <Ionicons name="image-outline" size={16} color={colors.primary} />
            <Text style={styles.posterText}>Poster</Text>
          </TouchableOpacity>

          {onSendWish && (
            <TouchableOpacity style={styles.wishButton} onPress={onSendWish} activeOpacity={0.8}>
              <Ionicons name="logo-whatsapp" size={16} color={WHATSAPP_GREEN} />
              <Text style={styles.whatsAppText}>Wish</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Birthday Poster Modal (Item 33) */}
      <Modal
        visible={posterVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setPosterVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.posterModalContent}>
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={() => setPosterVisible(false)}
            >
              <Ionicons name="close" size={22} color={colors.textSecondary} />
            </TouchableOpacity>

            {/* Poster Card Surface */}
            <View style={styles.posterCard}>
              {/* Header Ribbon */}
              <View style={styles.posterRibbon}>
                <Ionicons name="sparkles" size={14} color="#D97706" />
                <Text style={styles.posterRibbonText}>BBCN BIRTHDAY CELEBRATION</Text>
                <Ionicons name="sparkles" size={14} color="#D97706" />
              </View>

              <Text style={styles.posterCelebrationEmoji}>🎉 🎂 🎊</Text>
              <Text style={styles.posterHappyBirthday}>HAPPY BIRTHDAY</Text>

              {/* Gold avatar frame */}
              <View style={styles.avatarFrame}>
                <Avatar uri={user.photoURL} name={user.name} size="xl" />
              </View>

              <Text style={styles.posterMemberName}>{user.name}</Text>
              <Text style={styles.posterBusinessName}>{user.businessName}</Text>
              <Text style={styles.posterChapter}>{user.location?.city ? `${user.location.city} Chapter` : 'BBCN Network'}</Text>

              <View style={styles.posterBlessingBox}>
                <Text style={styles.posterSanskrit}>“ आयुष्मान् भव, दीर्घायुर्भव ”</Text>
                <Text style={styles.posterBlessingDesc}>
                  Wishing you abundant health, endless happiness, and soaring business prosperity!
                </Text>
              </View>

              <View style={styles.brandFooter}>
                <Image
                  source={require('../../../assets/logo.png')}
                  style={{ width: 32, height: 32 }}
                  resizeMode="contain"
                />
                <Text style={styles.brandFooterText}>Brahmin Business Connect</Text>
              </View>
            </View>

            {/* Poster Actions */}
            <View style={styles.posterActionsRow}>
              <TouchableOpacity
                style={styles.shareWhatsAppBtn}
                onPress={handleSharePoster}
                activeOpacity={0.8}
              >
                <Ionicons name="logo-whatsapp" size={18} color="#FFFFFF" />
                <Text style={styles.shareWhatsAppBtnText}>Share Birthday Poster</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: borderRadius.lg,
    padding: spacing.md,
    marginBottom: spacing.md,
    ...shadows.sm,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  confetti: {
    marginRight: spacing.sm,
  },
  emoji: {
    fontSize: 22,
  },
  content: {
    flex: 1,
    marginLeft: spacing.xs,
  },
  name: {
    ...typography.bodySemiBold,
    color: colors.text,
  },
  business: {
    ...typography.caption,
    color: colors.textSecondary,
  },
  actionsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  posterButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: borderRadius.full,
    backgroundColor: colors.primaryFaded,
    gap: 4,
  },
  posterText: {
    ...typography.captionMedium,
    color: colors.primary,
    fontWeight: '600',
  },
  wishButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: borderRadius.full,
    backgroundColor: '#DCFCE7',
    gap: 4,
  },
  whatsAppText: {
    ...typography.captionMedium,
    color: WHATSAPP_GREEN,
    fontWeight: '600',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  posterModalContent: {
    backgroundColor: '#FFFFFF',
    borderRadius: borderRadius.xl,
    padding: spacing.lg,
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    ...shadows.lg,
  },
  closeBtn: {
    alignSelf: 'flex-end',
    padding: 4,
  },
  posterCard: {
    width: '100%',
    backgroundColor: '#FFFBEB',
    borderRadius: borderRadius.lg,
    borderWidth: 2,
    borderColor: '#F59E0B',
    padding: spacing.lg,
    alignItems: 'center',
  },
  posterRibbon: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: '#FDE68A',
    marginBottom: spacing.xs,
  },
  posterRibbonText: {
    ...typography.captionSmall,
    color: '#92400E',
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  posterCelebrationEmoji: {
    fontSize: 26,
    marginTop: 4,
  },
  posterHappyBirthday: {
    ...typography.h3,
    color: '#B45309',
    fontWeight: '800',
    letterSpacing: 1,
    marginVertical: 4,
  },
  avatarFrame: {
    marginVertical: spacing.sm,
    padding: 4,
    borderRadius: 999,
    borderWidth: 3,
    borderColor: '#F59E0B',
    backgroundColor: '#FFFFFF',
  },
  posterMemberName: {
    ...typography.h3,
    color: colors.text,
    fontWeight: '700',
    textAlign: 'center',
  },
  posterBusinessName: {
    ...typography.bodySmallMedium,
    color: colors.primary,
    marginTop: 2,
    textAlign: 'center',
  },
  posterChapter: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  posterBlessingBox: {
    backgroundColor: '#FFFFFF',
    padding: spacing.md,
    borderRadius: borderRadius.md,
    marginTop: spacing.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#FDE68A',
    width: '100%',
  },
  posterSanskrit: {
    ...typography.bodySmallMedium,
    color: '#B45309',
    fontWeight: '700',
    fontStyle: 'italic',
  },
  posterBlessingDesc: {
    ...typography.captionSmall,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 16,
  },
  brandFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: spacing.md,
  },
  brandFooterText: {
    ...typography.captionMedium,
    color: colors.primary,
    fontWeight: '700',
  },
  posterActionsRow: {
    flexDirection: 'row',
    width: '100%',
    marginTop: spacing.lg,
  },
  shareWhatsAppBtn: {
    flex: 1,
    backgroundColor: '#25D366',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.md,
    ...shadows.sm,
  },
  shareWhatsAppBtnText: {
    ...typography.bodySmallMedium,
    color: '#FFFFFF',
    fontWeight: '700',
  },
});
