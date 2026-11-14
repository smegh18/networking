import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Share,
  Platform,
  Alert,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, typography, spacing, borderRadius, shadows } from '../../theme';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { openWhatsAppShare } from '../../utils/helpers';
import { downloadBioSheetPdf, generateBioSheetTextSummary } from '../../utils/bioSheetPdf';
import type { User } from '../../types';

interface BioSheetViewProps {
  user: User;
  chapterName?: string;
  onEditBioSheet?: () => void;
  isCurrentUser?: boolean;
}

export const BioSheetView: React.FC<BioSheetViewProps> = ({
  user,
  chapterName,
  onEditBioSheet,
  isCurrentUser = false,
}) => {
  const [isDownloading, setIsDownloading] = useState(false);

  const bio = user.bioSheet || {};
  const gains = bio.gains || {};
  const tops = bio.tops || {};

  const handleDownload = async () => {
    setIsDownloading(true);
    try {
      await downloadBioSheetPdf(user, chapterName);
    } catch (err) {
      console.error('Failed to download bio sheet PDF:', err);
      Alert.alert('Download Error', 'Could not export member bio sheet as PDF.');
    } finally {
      setIsDownloading(false);
    }
  };

  const handleWhatsAppShare = async () => {
    try {
      const text = generateBioSheetTextSummary(user, chapterName);
      await openWhatsAppShare(text);
    } catch (err) {
      console.error('Failed to share via WhatsApp:', err);
    }
  };

  const handleNativeShare = async () => {
    try {
      const text = generateBioSheetTextSummary(user, chapterName);
      await Share.share({
        title: `BBCN Bio Sheet - ${user.name || 'Member'}`,
        message: text,
      });
    } catch (err) {
      console.error('Failed to share:', err);
    }
  };

  const renderSectionHeader = (
    title: string,
    icon: keyof typeof Ionicons.glyphMap,
    color: string = colors.primary
  ) => (
    <View style={styles.sectionHeaderRow}>
      <View style={[styles.sectionIconWrap, { backgroundColor: color + '15' }]}>
        <Ionicons name={icon} size={18} color={color} />
      </View>
      <Text style={styles.sectionTitle}>{title}</Text>
    </View>
  );

  const renderInfoRow = (
    label: string,
    value?: string | number,
    icon?: keyof typeof Ionicons.glyphMap
  ) => {
    if (!value && value !== 0) return null;
    return (
      <View style={styles.infoRow}>
        <View style={styles.labelWrap}>
          {icon && (
            <Ionicons
              name={icon}
              size={14}
              color={colors.textTertiary}
              style={{ marginRight: 6 }}
            />
          )}
          <Text style={styles.infoLabel}>{label}:</Text>
        </View>
        <Text style={styles.infoValue} numberOfLines={3} selectable>
          {String(value)}
        </Text>
      </View>
    );
  };

  const hasLegacyNotes =
    bio.aboutMe ||
    bio.yearsInBusiness ||
    bio.previousJobs ||
    bio.burningDesire ||
    bio.secretToSuccess ||
    bio.unknownFact ||
    bio.hobbies ||
    tops.idealReferral ||
    tops.topProduct ||
    tops.goldenGoose ||
    gains.goals ||
    gains.accomplishments ||
    gains.skills;

  const resolvedCityState = [
    user.location?.city || user.city,
    user.location?.state,
  ]
    .filter(Boolean)
    .join(', ');

  const resolvedRole = (user.leadershipRole || user.role || 'Member')
    .replace(/_/g, ' ')
    .toUpperCase();

  const primaryService = user.category || (user.services && user.services[0]);

  return (
    <View style={styles.container}>
      {/* Top Header & Quick Action Buttons */}
      <View style={styles.topActionsRow}>
        <View style={{ flex: 1, marginRight: spacing.sm }}>
          <Text style={styles.headerTitle}>Member Bio Sheet</Text>
          <Text style={styles.headerSubtitle}>
            B-2-B meeting preparation & profile sheet
          </Text>
        </View>
        <View style={styles.buttonGroup}>
          <TouchableOpacity
            style={styles.actionIconButton}
            onPress={handleDownload}
            activeOpacity={0.7}
            disabled={isDownloading}
          >
            {isDownloading ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <>
                <Ionicons name="document-text-outline" size={16} color="#FFFFFF" />
                <Text style={styles.actionIconButtonText}>PDF</Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.whatsAppButton}
            onPress={handleWhatsAppShare}
            activeOpacity={0.7}
          >
            <Ionicons name="logo-whatsapp" size={16} color="#FFFFFF" />
            <Text style={styles.whatsAppButtonText}>Share</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Prominent Download Sheet Card */}
      <Card style={styles.downloadHeroCard}>
        <View style={styles.downloadHeroHeader}>
          <View style={styles.downloadHeroIconWrap}>
            <Ionicons name="document-text" size={28} color={colors.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.downloadHeroTitle}>Download Bio Sheet</Text>
            <Text style={styles.downloadHeroSubtitle}>
              Download {isCurrentUser ? 'your' : `${user.name || 'member'}'s`} profile info in PDF format for 1-to-1 B2B meetings.
            </Text>
          </View>
        </View>

        <View style={styles.downloadHeroButtonsRow}>
          <Button
            title={isDownloading ? 'Preparing PDF...' : 'Download Bio Sheet (PDF)'}
            onPress={handleDownload}
            loading={isDownloading}
            icon="download-outline"
            style={styles.downloadMainBtn}
          />
          <TouchableOpacity
            style={styles.shareAltBtn}
            onPress={Platform.OS === 'web' ? handleWhatsAppShare : handleNativeShare}
            activeOpacity={0.8}
          >
            <Ionicons
              name={Platform.OS === 'web' ? 'logo-whatsapp' : 'share-social-outline'}
              size={18}
              color={colors.primary}
            />
            <Text style={styles.shareAltBtnText}>
              {Platform.OS === 'web' ? 'WhatsApp' : 'Share'}
            </Text>
          </TouchableOpacity>
        </View>
      </Card>

      {/* Section 1: Personal & Membership Details */}
      <Card style={styles.card}>
        {renderSectionHeader('Personal & Membership Details', 'person-circle-outline')}
        {renderInfoRow('Member Name', user.name, 'person-outline')}
        {renderInfoRow('Mobile Phone', user.phone, 'call-outline')}
        {renderInfoRow('Email Address', user.email, 'mail-outline')}
        {renderInfoRow('Date of Birth', user.dateOfBirth, 'calendar-outline')}
        {renderInfoRow('Chapter', chapterName || user.chapterName || user.chapterId, 'business-outline')}
        {renderInfoRow('Chapter Role', resolvedRole, 'ribbon-outline')}
        {renderInfoRow('City / Location', resolvedCityState, 'location-outline')}
        {renderInfoRow(
          'Sponsored By',
          user.sponsoredByName || user.sponsoredBy,
          'people-outline'
        )}
      </Card>

      {/* Section 2: Business Information */}
      <Card style={styles.card}>
        {renderSectionHeader('Business Information', 'briefcase-outline', '#C8102E')}
        {renderInfoRow('Business Name', user.businessName, 'storefront-outline')}
        {renderInfoRow('Business Cluster', user.businessCategory, 'folder-outline')}
        {renderInfoRow('Core Service / Category', primaryService, 'construct-outline')}
        {user.services && user.services.length > 1
          ? renderInfoRow('Additional Services', user.services.slice(1).join(', '), 'list-outline')
          : null}
        {renderInfoRow('Company Type', user.companyType, 'shield-checkmark-outline')}
        {renderInfoRow('Business Address', user.businessAddress, 'map-outline')}
        {renderInfoRow('Business Area', user.businessArea, 'navigate-outline')}
        {user.businessDescription ? (
          <View style={styles.descBlock}>
            <Text style={styles.descLabel}>About Business:</Text>
            <Text style={styles.descText} selectable>
              {user.businessDescription}
            </Text>
          </View>
        ) : null}
        {user.businessTags && user.businessTags.length > 0
          ? renderInfoRow('Business Tags', user.businessTags.join(', '), 'pricetag-outline')
          : null}
      </Card>

      {/* Section 3: Digital & Social Connect */}
      <Card style={styles.card}>
        {renderSectionHeader('Digital & Social Connect', 'globe-outline', '#2563EB')}
        {renderInfoRow('WhatsApp', user.socialLinks?.whatsapp || user.phone, 'logo-whatsapp')}
        {renderInfoRow('LinkedIn', user.socialLinks?.linkedin, 'logo-linkedin')}
        {renderInfoRow('Instagram', user.socialLinks?.instagram, 'logo-instagram')}
        {renderInfoRow('Facebook', user.socialLinks?.facebook, 'logo-facebook')}
        {renderInfoRow('Google Business', user.socialLinks?.google, 'logo-google')}
      </Card>

      {/* Section 4: Referral Triggers & B-2-B Notes (if available) */}
      {hasLegacyNotes ? (
        <Card style={styles.card}>
          {renderSectionHeader('Referral Triggers & Background', 'sparkles-outline', '#EA580C')}
          {bio.aboutMe ? renderInfoRow('About Me', bio.aboutMe, 'information-circle-outline') : null}
          {bio.yearsInBusiness ? renderInfoRow('Years in Business', bio.yearsInBusiness, 'time-outline') : null}
          {bio.previousJobs ? renderInfoRow('Previous Experience', bio.previousJobs, 'newspaper-outline') : null}
          {bio.hobbies ? renderInfoRow('Hobbies & Interests', bio.hobbies, 'football-outline') : null}
          {bio.burningDesire ? (
            <View style={styles.insightBox}>
              <Text style={styles.insightTitle}>🔥 Burning Desire</Text>
              <Text style={styles.insightText}>{bio.burningDesire}</Text>
            </View>
          ) : null}
          {bio.secretToSuccess ? (
            <View style={[styles.insightBox, { backgroundColor: '#F0FDF4', borderColor: '#BBF7D0' }]}>
              <Text style={[styles.insightTitle, { color: '#15803D' }]}>🔑 Key to Success</Text>
              <Text style={styles.insightText}>{bio.secretToSuccess}</Text>
            </View>
          ) : null}
          {tops.idealReferral ? renderInfoRow('Ideal Referral / Client', tops.idealReferral, 'locate-outline') : null}
          {tops.topProduct ? renderInfoRow('Top Product / Service', tops.topProduct, 'cube-outline') : null}
          {tops.goldenGoose ? renderInfoRow('Golden Goose Partner', tops.goldenGoose, 'trophy-outline') : null}
          {gains.goals ? renderInfoRow('Goals', gains.goals, 'trending-up-outline') : null}
          {gains.accomplishments ? renderInfoRow('Accomplishments', gains.accomplishments, 'checkmark-circle-outline') : null}
          {gains.skills ? renderInfoRow('Skills', gains.skills, 'hardware-chip-outline') : null}
        </Card>
      ) : null}

      {/* Bottom Full-Width Download Action */}
      <View style={styles.bottomDownloadWrap}>
        <Button
          title={isDownloading ? 'Generating PDF...' : 'Download Member Bio Sheet (PDF)'}
          onPress={handleDownload}
          loading={isDownloading}
          icon="download-outline"
          fullWidth
          size="lg"
        />
        <Text style={styles.bottomDownloadHint}>
          Generates a printable PDF document ready for 1-to-1 meetings, chapter records, or sharing.
        </Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingVertical: spacing.sm,
  },
  topActionsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  headerTitle: {
    ...typography.h4,
    fontWeight: '700',
    color: colors.text,
  },
  headerSubtitle: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
  },
  buttonGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  actionIconButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: borderRadius.full,
    gap: 4,
    ...shadows.sm,
  },
  actionIconButtonText: {
    ...typography.caption,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  whatsAppButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#25D366',
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: borderRadius.full,
    gap: 4,
    ...shadows.sm,
  },
  whatsAppButtonText: {
    ...typography.caption,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  downloadHeroCard: {
    padding: spacing.lg,
    marginBottom: spacing.md,
    backgroundColor: '#FFF8F8',
    borderColor: '#FECDD3',
    borderWidth: 1,
    borderRadius: borderRadius.lg,
  },
  downloadHeroHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  downloadHeroIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.primary + '15',
    alignItems: 'center',
    justifyContent: 'center',
  },
  downloadHeroTitle: {
    ...typography.h4,
    fontWeight: '700',
    color: colors.primary,
  },
  downloadHeroSubtitle: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
    lineHeight: 18,
  },
  downloadHeroButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.md,
    gap: spacing.sm,
  },
  downloadMainBtn: {
    flex: 1,
  },
  shareAltBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: '#FFFFFF',
    gap: 6,
  },
  shareAltBtnText: {
    ...typography.bodyMedium,
    fontWeight: '600',
    color: colors.primary,
  },
  card: {
    padding: spacing.lg,
    marginBottom: spacing.md,
    borderRadius: borderRadius.lg,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  sectionIconWrap: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  sectionTitle: {
    ...typography.bodySemiBold,
    fontWeight: '700',
    color: colors.text,
  },
  infoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: spacing.xs + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderLight,
  },
  labelWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '40%',
    paddingRight: spacing.xs,
  },
  infoLabel: {
    ...typography.caption,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  infoValue: {
    ...typography.bodyMedium,
    color: colors.text,
    fontWeight: '600',
    width: '60%',
    textAlign: 'right',
  },
  descBlock: {
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderLight,
  },
  descLabel: {
    ...typography.caption,
    color: colors.textSecondary,
    fontWeight: '600',
    marginBottom: 4,
  },
  descText: {
    ...typography.body,
    color: colors.text,
    lineHeight: 20,
  },
  insightBox: {
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FED7AA',
    borderRadius: borderRadius.md,
    padding: spacing.md,
    marginTop: spacing.sm,
    marginBottom: spacing.xs,
  },
  insightTitle: {
    ...typography.caption,
    fontWeight: '700',
    color: '#C2410C',
    marginBottom: 4,
  },
  insightText: {
    ...typography.body,
    color: colors.text,
    lineHeight: 20,
  },
  bottomDownloadWrap: {
    marginTop: spacing.md,
    marginBottom: spacing['2xl'],
    alignItems: 'center',
  },
  bottomDownloadHint: {
    ...typography.caption,
    color: colors.textTertiary,
    marginTop: spacing.xs,
    textAlign: 'center',
    paddingHorizontal: spacing.md,
  },
});
