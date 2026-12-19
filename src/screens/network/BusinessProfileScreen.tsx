import React, { useMemo } from 'react';
import { View, Text, StyleSheet, Alert, Linking, FlatList, Image, Platform } from 'react-native';
import { useTranslation } from 'react-i18next';
import { StackScreenProps } from '@react-navigation/stack';
import { Ionicons } from '@expo/vector-icons';
import { ScreenWrapper } from '../../components/layout/ScreenWrapper';
import { Header } from '../../components/layout/Header';
import { Section } from '../../components/layout/Section';
import { ProfileHeader } from '../../components/profile/ProfileHeader';
import { SocialLinks } from '../../components/profile/SocialLinks';
import { TagsList } from '../../components/profile/TagsList';
import { BioSheetView } from '../../components/profile/BioSheetView';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { LoadingSpinner } from '../../components/ui/LoadingSpinner';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import { useUserProfile } from '../../hooks/useMemberData';
import { useAuthStore } from '../../stores/authStore';
import { getChapterName } from '../../utils/chapter';
import { saveToContacts } from '../../services/contacts';
import { ReportBlockButton } from '../../components/ui/ReportBlockButton';
import { openWhatsApp, openWhatsAppShare } from '../../utils/helpers';
import { colors, typography, spacing, borderRadius } from '../../theme';
import type { NetworkStackParamList, Chapter } from '../../types';

type Props = StackScreenProps<NetworkStackParamList, 'BusinessProfile'>;

const BusinessProfileScreen: React.FC<Props> = ({ navigation, route }) => {
  const { t } = useTranslation();
  const { userId } = route.params;
  const authUser = useAuthStore((s) => s.user);
  const { items: chapters } = useRealtimeCollection<Chapter>('chapters');
  const { user, loading } = useUserProfile(userId);
  const chapterName = useMemo(
    () => (user ? getChapterName(user.chapterId, chapters) : undefined),
    [user?.chapterId, chapters],
  );

  const handleScheduleMeeting = () => {
    const tabNav = navigation.getParent();
    if (!tabNav || !user?.uid) return;
    (tabNav as any).navigate('DashboardTab', {
      screen: 'ScheduleMeeting',
      params: { userId: user.uid },
    });
  };

  const handleCall = async () => {
    const phone = user?.phone?.trim();
    if (!phone) return;
    try {
      await Linking.openURL(`tel:${phone}`);
    } catch {
      Alert.alert(t('common.error', 'Error'), t('network.callFailed', 'Unable to place call'));
    }
  };

  const handleWhatsApp = async () => {
    const phone = user?.socialLinks?.whatsapp || user?.phone;
    if (!phone) return;
    await openWhatsAppShare(phone, `Hello ${user.name}, connecting with you via Brahmin Business Connect (BBCN).`);
  };

  const handleSaveNumber = async () => {
    if (!user) return;
    try {
      if (!(await saveToContacts(user))) return;
      Alert.alert(
        t('profile.contactSaved', 'Contact Saved'),
        t('profile.contactSavedMessage', 'Business contact has been saved.'),
      );
    } catch (err) {
      Alert.alert(t('common.error', 'Error'), err instanceof Error ? err.message : '');
    }
  };

  const renderPhotoCarousel = () => {
    if (!user?.businessPhotos?.length) {
      return <Text style={styles.emptyPhotosText}>{t('profile.noPhotos', 'No business photos yet')}</Text>;
    }
    return (
      <FlatList
        data={user.businessPhotos}
        keyExtractor={(_, index) => `${user.uid}_photo_${index}`}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.carouselContent}
        renderItem={({ item }) => (
          <View style={styles.carouselItem}>
            <Image source={{ uri: item }} style={styles.carouselImage} resizeMode="cover" />
          </View>
        )}
      />
    );
  };

  if (!user) {
    return (
      <ScreenWrapper>
        <Header title={t('network.businessProfile')} onBack={() => navigation.goBack()} />
        {loading ? <LoadingSpinner /> : <EmptyState icon="person-outline" title={t('network.noMembers')} message={t('network.noMembersMessage')} />}
      </ScreenWrapper>
    );
  }

  return (
    <ScreenWrapper>
      <Header title={t('network.businessProfile')} onBack={() => navigation.goBack()} />

      <View style={styles.reportRow}>
        <ReportBlockButton
          targetType="member"
          targetId={user.uid}
          targetUid={user.uid}
          targetName={user.name}
          onBlocked={() => navigation.goBack()}
        />
      </View>

      <ProfileHeader user={user} chapterName={chapterName} />

      <Section title={t('profile.businessInfo')}>
        <Card>
          <View style={styles.infoRow}>
            <Ionicons name="briefcase-outline" size={18} color={colors.textTertiary} />
            <View style={styles.infoContent}>
              <Text style={styles.infoLabel}>Business Cluster</Text>
              <Text style={styles.infoValue}>{user.businessCategory || '-'}</Text>
            </View>
          </View>
          <View style={styles.infoRow}>
            <Ionicons name="apps-outline" size={18} color={colors.textTertiary} />
            <View style={styles.infoContent}>
              <Text style={styles.infoLabel}>Category</Text>
              {(user.services && user.services.length > 0) || user.category ? (
                <View style={styles.subCategoryChipsWrap}>
                  <View style={styles.subCategoryChip}>
                    <Text style={styles.subCategoryChipText}>
                      {user.services?.[0] || user.category}
                    </Text>
                  </View>
                </View>
              ) : (
                <Text style={styles.infoValue}>-</Text>
              )}
            </View>
          </View>
          <View style={styles.infoRow}>
            <Ionicons name="location-outline" size={18} color={colors.textTertiary} />
            <View style={styles.infoContent}>
              <Text style={styles.infoLabel}>{t('profile.location', 'Location')}</Text>
              <Text style={styles.infoValue}>
                {[user.location?.city, user.location?.state].filter(Boolean).join(', ') || '-'}
              </Text>
            </View>
          </View>
          <View style={styles.infoRow}>
            <Ionicons name="home-outline" size={18} color={colors.textTertiary} />
            <View style={styles.infoContent}>
              <Text style={styles.infoLabel}>{t('profile.businessAddress', 'Business Address')}</Text>
              <Text style={styles.infoValue}>{user.businessAddress || '-'}</Text>
            </View>
          </View>
          <View style={styles.divider} />
          <Text style={styles.descriptionLabel}>{t('profile.businessDescription')}</Text>
          <Text style={styles.description}>
            {user.businessDescription || t('profile.noDescription', 'No description added yet')}
          </Text>
        </Card>
      </Section>

      {user.services && user.services.length > 0 ? (
        <Section title={t('profile.servicesOffered')}>
          <TagsList tags={user.services} />
        </Section>
      ) : null}

      {/* <Section title={t('profile.tags')}>
        <TagsList tags={user.businessTags || []} />
      </Section> */}

      <Section title={t('profile.businessPhotos')}>
        {renderPhotoCarousel()}
      </Section>

      <Section title="Member Bio Sheet">
        <BioSheetView
          user={user}
          chapterName={chapterName}
          isCurrentUser={authUser?.uid === user.uid}
        />
      </Section>

      <Section title={t('profile.socialLinks')}>
        <SocialLinks
          links={user.socialLinks}
          businessAddress={user.businessAddress}
          businessArea={user.businessArea}
          location={user.location}
        />
      </Section>

      <Section title={t('network.connect')}>
        <View style={styles.connectGrid}>
          <Button
            title={t('dashboard.scheduleMeeting', 'Schedule B2B')}
            onPress={handleScheduleMeeting}
            icon="calendar-outline"
            size="md"
            style={styles.connectButton}
          />
          <Button
            title={t('network.call', 'Call')}
            onPress={handleCall}
            icon="call-outline"
            variant="outline"
            size="md"
            style={styles.connectButton}
          />
          <Button
            title={t('network.whatsapp', 'WhatsApp')}
            onPress={handleWhatsApp}
            icon="logo-whatsapp"
            variant="outline"
            size="md"
            style={styles.connectButton}
          />
          {Platform.OS !== 'web' ? (
            <Button
              title={t('network.saveNumber', 'Save Number')}
              onPress={handleSaveNumber}
              icon="person-add-outline"
              variant="outline"
              size="md"
              style={styles.connectButton}
            />
          ) : null}
        </View>
      </Section>
    </ScreenWrapper>
  );
};

export default BusinessProfileScreen;

const styles = StyleSheet.create({
  reportRow: {
    alignItems: 'flex-end',
    paddingHorizontal: spacing.md,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  infoContent: {
    marginLeft: spacing.lg,
  },
  infoLabel: {
    ...typography.caption,
    color: colors.textTertiary,
  },
  infoValue: {
    ...typography.bodyMedium,
    color: colors.text,
    marginTop: 2,
  },
  divider: {
    height: 1,
    backgroundColor: colors.borderLight,
    marginBottom: spacing.md,
  },
  descriptionLabel: {
    ...typography.caption,
    color: colors.textTertiary,
    marginBottom: spacing.xs,
  },
  description: {
    ...typography.body,
    color: colors.textSecondary,
    lineHeight: 24,
  },
  connectGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  connectButton: {
    minWidth: 180,
    flexGrow: 1,
  },
  carouselContent: {
    paddingRight: spacing.md,
  },
  carouselItem: {
    width: 300,
    height: 200,
    borderRadius: borderRadius.md,
    overflow: 'hidden',
    marginRight: spacing.md,
    backgroundColor: colors.surfaceVariant,
  },
  carouselImage: {
    width: '100%',
    height: '100%',
  },
  emptyPhotosText: {
    ...typography.body,
    color: colors.textTertiary,
  },
  subCategoryChipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  subCategoryChip: {
    backgroundColor: colors.primaryFaded,
    borderColor: `${colors.primary}30`,
    borderWidth: 1,
    borderRadius: borderRadius.sm,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  subCategoryChipText: {
    ...typography.captionMedium,
    color: colors.primary,
    fontSize: 12,
  },
});
