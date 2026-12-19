import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert } from 'react-native';
import { StackScreenProps } from '@react-navigation/stack';
import { AdminLayout } from '../components/layout/AdminLayout';
import {
  AdminDropdownField,
  AdminFormField,
  AdminMultiSelectDropdownField,
} from '../components/ui/AdminFormField';
import { AdminSearchableDropdown } from '../components/ui/AdminSearchableDropdown';
import { AdminImageUpload } from '../components/ui/AdminImageUpload';
import { ADMIN_LAYOUT } from '../constants/layout';
import { colors, typography, spacing, borderRadius } from '../../theme';
import { createAd, updateAd, getAllAds, getAllEventsAdmin, getAllUsersAdmin } from '../services/adminFirestore';
import { uploadAdImage, uploadAdminAdImage } from '../../services/firebase/storage';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import type { AdminStackParamList } from '../types/admin';
import type { Chapter, Event, User, Ad } from '../../types';

type Props = StackScreenProps<AdminStackParamList, 'AdminAdForm'>;

const AdminAdFormScreen: React.FC<Props> = ({ navigation, route }) => {
  const adId = route.params?.adId;
  const isEdit = !!adId;

  const { items: rawChapters } = useRealtimeCollection<Chapter>('chapters');
  const chapters = useMemo(
    () => rawChapters.filter((c) => !!c?.id && !!String(c.name || '').trim()),
    [rawChapters],
  );
  const chapterOptions = useMemo(
    () => chapters.map((c) => ({ key: c.id, label: c.name })),
    [chapters],
  );

  const [adType, setAdType] = useState<'banner' | 'fullscreen'>('banner');
  const isFullscreen = adType === 'fullscreen';
  const [targetType, setTargetType] = useState<'user' | 'event' | 'url'>('url');
  const [targetId, setTargetId] = useState('');
  const [redirectUrl, setRedirectUrl] = useState('');
  const [targetAudience, setTargetAudience] = useState<'all' | 'specific_chapters'>('all');
  const [selectedChapterIds, setSelectedChapterIds] = useState<string[]>([]);

  const [users, setUsers] = useState<User[]>([]);
  const [events, setEvents] = useState<Event[]>([]);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [imageURL, setImageURL] = useState('');
  const [localImageUri, setLocalImageUri] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState('');
  const [placement, setPlacement] = useState<NonNullable<Ad['placement']>>('home_carousel');
  const [sponsorType, setSponsorType] = useState<NonNullable<Ad['sponsorType']>>('regular');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    loadTargets();
    if (isEdit && adId) {
      loadAd(adId);
    }
  }, [adId]);

  const loadTargets = async () => {
    try {
      const [usersData, eventsData] = await Promise.all([
        getAllUsersAdmin(),
        getAllEventsAdmin(),
      ]);
      setUsers(usersData);
      setEvents(eventsData);
    } catch {
      // Non-fatal. Admin can still edit text fields even if dropdowns fail to load.
    }
  };

  const loadAd = async (id: string) => {
    try {
      const ads = await getAllAds();
      const ad = ads.find((a) => a.id === id);
      if (ad) {
        setAdType(ad.adType || 'banner');
        setTitle(ad.title || '');
        setDescription(ad.description || '');
        setBusinessName(ad.businessName || '');
        setImageURL(ad.imageURL || '');
        setLocalImageUri(null);
        setExpiresAt(ad.expiresAt?.split('T')[0] || '');
        setPlacement(ad.placement || 'home_carousel');
        setSponsorType(ad.sponsorType || 'regular');

        const url = (ad.redirectUrl || ad.targetUrl || '').trim();
        setRedirectUrl(url);

        const type = (ad.targetType || (url ? 'url' : 'user')) as 'user' | 'event' | 'url';
        setTargetType(type);
        setTargetId((ad.targetId || ad.userId || '').trim());

        // Chapter targeting setup
        if (
          ad.targetAudience === 'specific_chapters' ||
          (Array.isArray(ad.chapterIds) && ad.chapterIds.length > 0 && !ad.chapterIds.includes('all'))
        ) {
          setTargetAudience('specific_chapters');
          const ids = ad.chapterIds
            ? ad.chapterIds.filter((cid) => cid !== 'all')
            : ad.chapterId && ad.chapterId !== 'all'
              ? [ad.chapterId]
              : [];
          setSelectedChapterIds(ids);
        } else if (ad.chapterId && ad.chapterId !== 'all') {
          setTargetAudience('specific_chapters');
          setSelectedChapterIds([ad.chapterId]);
        } else {
          setTargetAudience('all');
          setSelectedChapterIds([]);
        }
      }
    } catch (err) {
      Alert.alert('Error', 'Failed to load ad.');
    }
  };

  const handleSave = async () => {
    if (isFullscreen) {
      if (!redirectUrl.trim()) {
        Alert.alert('Error', 'Please enter a Redirect URL for this full screen ad.');
        return;
      }
      if (!localImageUri && !imageURL.trim()) {
        Alert.alert('Error', 'Please add an image for this full screen ad.');
        return;
      }
    } else if (!title.trim() || !businessName.trim()) {
      Alert.alert('Error', 'Title and Business Name are required.');
      return;
    }

    if (targetAudience === 'specific_chapters' && selectedChapterIds.length === 0) {
      Alert.alert('Error', 'Please select at least one chapter, or choose "All Users (All Chapters)".');
      return;
    }

    if (!isFullscreen && targetType === 'url' && !redirectUrl.trim()) {
      Alert.alert('Error', 'Please enter a Redirect / Website URL for this banner.');
      return;
    }

    if (!isFullscreen && targetType === 'event' && !targetId.trim() && !redirectUrl.trim()) {
      Alert.alert('Error', 'Please select an event or enter a redirect URL for this banner.');
      return;
    }

    if (!isFullscreen && targetType === 'user' && !targetId.trim() && !redirectUrl.trim()) {
      Alert.alert('Error', 'Please select a target user or enter a redirect URL for this banner.');
      return;
    }

    try {
      setSaving(true);
      let finalImageURL = imageURL.trim();

      if (localImageUri) {
        if (isEdit && adId) {
          finalImageURL = await uploadAdImage(adId, localImageUri);
        } else {
          finalImageURL = await uploadAdminAdImage(localImageUri);
        }
      }

      const finalTargetId = targetId.trim();
      const finalRedirectUrl = redirectUrl.trim();
      const isAll =
        targetAudience === 'all' ||
        selectedChapterIds.length === 0 ||
        (chapters.length > 0 && selectedChapterIds.length === chapters.length);

      const syncedChapterIds = isAll ? ['all'] : selectedChapterIds;
      const syncedChapterId = isAll ? 'all' : (selectedChapterIds[0] || '');

      const expiresIso = expiresAt
        ? expiresAt.trim() + 'T23:59:59Z'
        : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

      // Full screen ads: image, URL, title, description, expiry and chapter targeting.
      const adData = isFullscreen ? {
        adType: 'fullscreen' as const,
        title: title.trim() || 'Full Screen Ad',
        description: description.trim(),
        businessName: businessName.trim(),
        imageURL: finalImageURL,
        userId: '',
        targetType: 'url' as const,
        targetId: '',
        redirectUrl: finalRedirectUrl,
        targetUrl: finalRedirectUrl,
        targetAudience: isAll ? ('all' as const) : ('specific_chapters' as const),
        chapterIds: syncedChapterIds,
        chapterId: syncedChapterId,
        active: true,
        expiresAt: expiresIso,
      } : {
        adType: 'banner' as const,
        title: title.trim(),
        description: description.trim(),
        businessName: businessName.trim(),
        imageURL: finalImageURL,
        userId: targetType === 'user' ? finalTargetId : '',
        targetType,
        targetId: finalTargetId,
        redirectUrl: finalRedirectUrl,
        targetUrl: finalRedirectUrl,
        targetAudience: isAll ? ('all' as const) : ('specific_chapters' as const),
        chapterIds: syncedChapterIds,
        chapterId: syncedChapterId,
        placement,
        sponsorType,
        active: true,
        expiresAt: expiresIso,
      };

      if (isEdit && adId) {
        await updateAd(adId, adData);
        Alert.alert('Success', 'Ad updated.', [{ text: 'OK', onPress: () => navigation.goBack() }]);
      } else {
        await createAd(adData);
        Alert.alert('Success', 'Ad created.', [{ text: 'OK', onPress: () => navigation.goBack() }]);
      }
    } catch (err) {
      Alert.alert('Error', 'Failed to save ad.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <AdminLayout
      title={isEdit ? 'Edit Ad' : 'Create Ad'}
      activeScreen="AdminAds"
      showBackButton
      onBack={() => navigation.goBack()}
    >
      <View style={styles.formContainer}>
        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>Ad Type</Text>
          <AdminDropdownField
            label="Type *"
            value={adType}
            options={[
              { key: 'banner', label: 'Banner' },
              { key: 'fullscreen', label: 'Full Screen (shown when the app opens)' },
            ]}
            onSelect={(val) => setAdType(val as 'banner' | 'fullscreen')}
          />
        </View>

        {/* Audience / Chapter Targeting Section (both ad types) */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>Chapter Targeting</Text>
          <Text style={styles.sectionSubtitle}>
            Specify whether all users or only members in specific chapters will see this ad.
          </Text>

          <AdminDropdownField
            label="Target Audience *"
            value={targetAudience}
            options={[
              { key: 'all', label: 'All Users (All Chapters)' },
              { key: 'specific_chapters', label: 'Specific Chapter(s)' },
            ]}
            onSelect={(value) => {
              const val = value as 'all' | 'specific_chapters';
              setTargetAudience(val);
              if (val === 'all') {
                setSelectedChapterIds([]);
              } else if (selectedChapterIds.length === 0 && chapters.length > 0) {
                setSelectedChapterIds([chapters[0].id]);
              }
            }}
          />

          {targetAudience === 'specific_chapters' && (
            <AdminMultiSelectDropdownField
              label="Select Chapters *"
              values={selectedChapterIds}
              options={chapterOptions}
              onChange={setSelectedChapterIds}
              placeholder="Select targeted chapters..."
              selectAllLabel="All Chapters Selected"
            />
          )}
        </View>

        {isFullscreen ? (
          <View style={styles.sectionCard}>
            <Text style={styles.sectionTitle}>Full Screen Ad</Text>
            <Text style={styles.sectionSubtitle}>
              Shown on the dashboard when the app opens. Tapping the image opens the URL; users can close it with the X button.
            </Text>
            <AdminFormField
              label="Title"
              value={title}
              onChangeText={setTitle}
              placeholder="Ad title"
              icon="text-outline"
            />
            <AdminFormField
              label="Description"
              value={description}
              onChangeText={setDescription}
              placeholder="Ad description"
              multiline
              numberOfLines={3}
            />
            <AdminFormField
              label="Redirect URL *"
              value={redirectUrl}
              onChangeText={setRedirectUrl}
              placeholder="https://example.com"
              icon="globe-outline"
            />
            <AdminImageUpload
              label="Image *"
              imageSource={localImageUri || imageURL}
              onImageSelected={(uri) => setLocalImageUri(uri)}
              onRemove={() => {
                setLocalImageUri(null);
                setImageURL('');
              }}
              uploading={saving && !!localImageUri}
            />
            <AdminFormField
              label="Expires (YYYY-MM-DD)"
              value={expiresAt}
              onChangeText={setExpiresAt}
              placeholder="2026-12-31"
              icon="calendar-outline"
            />
          </View>
        ) : (
        <>

        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>Banner Click Action & URL</Text>
          <Text style={styles.sectionSubtitle}>
            Choose where users will be redirected upon clicking this banner on their dashboard.
          </Text>

          <AdminDropdownField
            label="Banner Destination Type *"
            value={targetType}
            options={[
              { key: 'url', label: 'Website / External Link' },
              { key: 'user', label: 'User / Business Profile' },
              { key: 'event', label: 'Event' },
            ]}
            onSelect={(value) => {
              setTargetType(value as 'user' | 'event' | 'url');
              if (value === 'url') {
                setTargetId('');
              }
            }}
          />

          {/* Redirection URL Input */}
          <AdminFormField
            label={targetType === 'url' ? 'Redirect URL *' : 'Redirect / Website URL (Optional)'}
            value={redirectUrl}
            onChangeText={setRedirectUrl}
            placeholder="https://example.com or any web link"
            icon="globe-outline"
          />
          <Text style={styles.fieldHint}>
            When users click this banner, they will be redirected to this URL.
          </Text>

          {targetType === 'user' && (
            <View style={{ marginTop: spacing.md }}>
              <AdminSearchableDropdown
                label="Target User (Optional if URL provided)"
                value={targetId}
                options={users.map((u) => ({
                  key: u.uid,
                  label: `${u.name} (${u.businessName || 'Business'})`,
                }))}
                onSelect={(uid) => {
                  setTargetId(uid);
                  const u = users.find((x) => x.uid === uid);
                  if (u && !businessName.trim()) setBusinessName(u.businessName || u.name || '');
                }}
                placeholder="Search and select user..."
              />
            </View>
          )}

          {targetType === 'event' && (
            <View style={{ marginTop: spacing.md }}>
              <AdminSearchableDropdown
                label="Target Event (Optional if URL provided)"
                value={targetId}
                options={events.map((e) => ({
                  key: e.id,
                  label: `${e.title} (${(e.date || '').slice(0, 10)})`,
                }))}
                onSelect={(eventId) => {
                  setTargetId(eventId);
                  const e = events.find((x) => x.id === eventId);
                  if (e && !businessName.trim()) setBusinessName(e.title || 'Event');
                }}
                placeholder="Search and select event..."
              />
            </View>
          )}
        </View>

        {/* Ad Details Section */}
        <View style={styles.sectionCard}>
          <Text style={styles.sectionTitle}>Ad Information</Text>

          <AdminFormField
            label="Ad Title *"
            value={title}
            onChangeText={setTitle}
            placeholder="Enter ad title"
            icon="megaphone-outline"
          />
          <AdminFormField
            label="Business Name *"
            value={businessName}
            onChangeText={setBusinessName}
            placeholder="Business name"
            icon="briefcase-outline"
          />

          <AdminDropdownField
            label="Placement Zone *"
            value={placement}
            options={[
              { key: 'home_carousel', label: 'Home Carousel (Main Dashboard)' },
              { key: 'game_screen', label: 'Game / Tournament Screen (Tournament Sponsor)' },
              { key: 'sponsor_banner', label: 'Sponsor Banner (Dedicated Strip)' },
              { key: 'events_screen', label: 'Events Screen' },
              { key: 'footer', label: 'Footer Sponsor' },
            ]}
            onSelect={(val) => setPlacement(val as any)}
          />

          <AdminDropdownField
            label="Sponsor Tier / Type"
            value={sponsorType}
            options={[
              { key: 'regular', label: 'Regular Sponsor / Advertiser' },
              { key: 'title_sponsor', label: 'Title Sponsor (Tournament / Premier)' },
              { key: 'team_sponsor', label: 'Team Sponsor (Game Event)' },
            ]}
            onSelect={(val) => setSponsorType(val as any)}
          />
          <AdminFormField
            label="Description"
            value={description}
            onChangeText={setDescription}
            placeholder="Ad description"
            multiline
            numberOfLines={3}
          />
          <AdminImageUpload
            label="Ad Image / Banner"
            imageSource={localImageUri || imageURL}
            onImageSelected={(uri) => setLocalImageUri(uri)}
            onRemove={() => {
              setLocalImageUri(null);
              setImageURL('');
            }}
            uploading={saving && !!localImageUri}
          />
          <AdminFormField
            label="Expires (YYYY-MM-DD)"
            value={expiresAt}
            onChangeText={setExpiresAt}
            placeholder="2026-12-31"
            icon="calendar-outline"
          />
        </View>
        </>
        )}

        <TouchableOpacity
          style={[styles.saveButton, saving && { opacity: 0.6 }]}
          onPress={handleSave}
          disabled={saving}
          activeOpacity={0.7}
        >
          <Text style={styles.saveButtonText}>
            {saving ? 'Saving...' : isEdit ? 'Update Ad' : 'Create Ad'}
          </Text>
        </TouchableOpacity>
      </View>
    </AdminLayout>
  );
};

export default AdminAdFormScreen;

const styles = StyleSheet.create({
  formContainer: {
    width: '100%',
    maxWidth: 720,
    paddingBottom: spacing['4xl'],
  },
  sectionCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: borderRadius.lg,
    padding: spacing.xl,
    marginBottom: spacing.xl,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  sectionTitle: {
    ...typography.h4,
    color: colors.text,
    marginBottom: 4,
  },
  sectionSubtitle: {
    ...typography.bodySmall,
    color: colors.textSecondary,
    marginBottom: spacing.lg,
  },
  fieldHint: {
    ...typography.caption,
    color: colors.textTertiary,
    marginTop: -spacing.sm,
    marginBottom: spacing.sm,
    marginLeft: spacing.xs,
  },
  saveButton: {
    backgroundColor: colors.primary,
    paddingVertical: spacing.md + 2,
    borderRadius: borderRadius.md,
    alignItems: 'center',
    marginTop: spacing.md,
  },
  saveButtonText: {
    ...typography.bodyMedium,
    color: colors.textInverse,
    fontWeight: '700',
  },
});
