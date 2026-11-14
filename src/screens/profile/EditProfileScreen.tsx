import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Alert, ScrollView, TouchableOpacity, ActivityIndicator, Platform, ToastAndroid, TextInput as RNTextInput } from 'react-native';
import { useTranslation } from 'react-i18next';
import { StackScreenProps } from '@react-navigation/stack';
import { Ionicons } from '@expo/vector-icons';
import { ref, update } from 'firebase/database';
import * as ImagePicker from 'expo-image-picker';
import { rtdb } from '../../../firebase.config';
import { ScreenWrapper } from '../../components/layout/ScreenWrapper';
import { Header } from '../../components/layout/Header';
import { Section } from '../../components/layout/Section';
import { TextInput } from '../../components/ui/TextInput';
import { Button } from '../../components/ui/Button';
import { Avatar } from '../../components/ui/Avatar';
import { Chip } from '../../components/ui/Chip';
import { Card } from '../../components/ui/Card';
import { downloadBioSheetPdf } from '../../utils/bioSheetPdf';
import { useAuthStore } from '../../stores/authStore';
import { useBusinessConfig } from '../../hooks/useRealtimeData';
import { useDropdownMaxHeight } from '../../hooks/useKeyboardHeight';
import { uploadProfilePhoto } from '../../services/firebase/storage';
import { colors, typography, spacing, borderRadius, shadows } from '../../theme';
import type { ProfileStackParamList, User } from '../../types';
import { normalizeStringArray, normalizeTextLower } from '../../utils/helpers';
import { getCurrentUser } from '../../services/firebase/auth';
import { getUser } from '../../services/firebase/userProfile';

type Props = StackScreenProps<ProfileStackParamList, 'EditProfile'>;

const normalizeTag = (value: string): string => value.trim().replace(/\s+/g, ' ');
const hasTag = (tags: string[], value: string): boolean =>
  tags.some((tag) => tag.toLowerCase() === value.toLowerCase());

const EditProfileScreen: React.FC<Props> = ({ navigation }) => {
  const { t } = useTranslation();
  const authUser = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const { config: businessConfig } = useBusinessConfig();
  const didInitRef = useRef(false);
  const lastUidRef = useRef<string | null>(null);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [businessDescription, setBusinessDescription] = useState('');
  const [businessAddress, setBusinessAddress] = useState('');
  const [businessCategory, setBusinessCategory] = useState('');
  const [selectedServices, setSelectedServices] = useState<string[]>([]);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [customServicesByCategory, setCustomServicesByCategory] = useState<Record<string, string[]>>({});
  const [customTagsByCategory, setCustomTagsByCategory] = useState<Record<string, string[]>>({});
  const [serviceSearch, setServiceSearch] = useState('');
  const [tagSearch, setTagSearch] = useState('');
  const [serviceDropdownOpen, setServiceDropdownOpen] = useState(false);
  const [instagram, setInstagram] = useState('');
  const [facebook, setFacebook] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [linkedin, setLinkedin] = useState('');
  const [googleBusiness, setGoogleBusiness] = useState('');
  const [sponsoredBy, setSponsoredBy] = useState('');

  const [isSaving, setIsSaving] = useState(false);
  const [isDownloadingBio, setIsDownloadingBio] = useState(false);
  const [photoUri, setPhotoUri] = useState('');
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const serviceInputRef = useRef<RNTextInput | null>(null);
  const dropdownMaxHeight = useDropdownMaxHeight(250);
  const businessCategories = useMemo(
    () => normalizeStringArray(businessConfig.businessCategories),
    [businessConfig.businessCategories],
  );

  useEffect(() => {
    if (!authUser) {
      didInitRef.current = false;
      lastUidRef.current = null;
      return;
    }

    if (lastUidRef.current !== authUser.uid) {
      didInitRef.current = false;
      lastUidRef.current = authUser.uid;
    }

    if (didInitRef.current) return;
    setName(authUser.name || '');
    setPhone(authUser.phone || '');
    setBusinessName(authUser.businessName || '');
    setBusinessDescription(authUser.businessDescription || '');
    setBusinessAddress(authUser.businessAddress || '');
    setBusinessCategory(authUser.businessCategory || '');
    setSelectedServices(
      authUser.services && authUser.services.length > 0 ? [authUser.services[0]] : []
    );
    setSelectedTags(authUser.businessTags || []);
    setInstagram(authUser.socialLinks?.instagram || '');
    setFacebook(authUser.socialLinks?.facebook || '');
    setWhatsapp(authUser.socialLinks?.whatsapp || authUser.phone || '');
    setLinkedin(authUser.socialLinks?.linkedin || '');
    setGoogleBusiness(authUser.socialLinks?.google || '');
    setSponsoredBy(authUser.sponsoredByName || authUser.sponsoredBy || '');

    didInitRef.current = true;
  }, [authUser]);

  useEffect(() => {
    if (!authUser) return;
    setPhotoUri(authUser.photoURL || '');
  }, [authUser?.photoURL]);

  const allSubcategoryItems = useMemo(() => {
    const sbc = businessConfig.servicesByCategory || {};
    const items: { name: string; category: string }[] = [];
    const seen = new Set<string>();

    // If businessCategory is selected, list subcategories for this category first
    if (businessCategory) {
      const base = normalizeStringArray(sbc[businessCategory]);
      const custom = normalizeStringArray(customServicesByCategory[businessCategory]);
      [...base, ...custom].forEach((s) => {
        const clean = normalizeTag(s);
        if (clean && !seen.has(clean.toLowerCase())) {
          seen.add(clean.toLowerCase());
          items.push({ name: clean, category: businessCategory });
        }
      });
    }

    // Include subcategories from all other categories so user can search anything
    Object.keys(sbc).forEach((cat) => {
      if (cat === businessCategory) return;
      const base = normalizeStringArray(sbc[cat]);
      const custom = normalizeStringArray(customServicesByCategory[cat]);
      [...base, ...custom].forEach((s) => {
        const clean = normalizeTag(s);
        if (clean && !seen.has(clean.toLowerCase())) {
          seen.add(clean.toLowerCase());
          items.push({ name: clean, category: cat });
        }
      });
    });

    return items;
  }, [businessConfig.servicesByCategory, businessCategory, customServicesByCategory]);

  const filteredSubcategoryItems = useMemo(() => {
    const q = normalizeTextLower(serviceSearch);
    return allSubcategoryItems
      .filter((item) => !hasTag(selectedServices, item.name))
      .filter((item) => !q || normalizeTextLower(item.name).includes(q) || normalizeTextLower(item.category).includes(q));
  }, [allSubcategoryItems, selectedServices, serviceSearch]);

  const normalizedServiceSearch = normalizeTag(serviceSearch);
  const canCreateService =
    normalizedServiceSearch.length > 0 &&
    !filteredSubcategoryItems.some((s) => s.name.toLowerCase() === normalizedServiceSearch.toLowerCase()) &&
    !hasTag(selectedServices, normalizedServiceSearch);

  const normalizedTagSearch = normalizeTag(tagSearch);
  const canCreateTag = 
    normalizedTagSearch.length > 0 &&
    !selectedTags.some((t) => t.toLowerCase() === normalizedTagSearch.toLowerCase());

  const availableTagsForCategory = useMemo(() => {
    if (!businessCategory) return businessConfig.popularTags || [];
    const catTags = businessConfig.tagsByCategory?.[businessCategory] || [];
    const baseTags = catTags.length > 0 ? catTags : (businessConfig.popularTags || []);
    const customTags = customTagsByCategory[businessCategory] || [];
    return Array.from(new Set([...baseTags, ...customTags]));
  }, [businessCategory, businessConfig, customTagsByCategory]);

  const showServicesDropdown = serviceDropdownOpen
    && (serviceSearch.trim().length > 0 || filteredSubcategoryItems.length > 0 || canCreateService);

  const handleSelectSubcategory = (item: { name: string; category: string }) => {
    handleAddService(item.name);
    if (item.category) {
      setBusinessCategory(item.category);
    }
    setServiceSearch('');
    setServiceDropdownOpen(false);
  };

  const handleAddService = (service: string) => {
    const clean = normalizeTag(service);
    if (!clean) return;
    // Single category selection only
    setSelectedServices([clean]);
    setServiceSearch('');
    setServiceDropdownOpen(false);
  };

  const handleRemoveService = (_service?: string) => {
    setSelectedServices([]);
    setBusinessCategory('');
  };

  const handleClusterPress = () => {
    if (Platform.OS === 'android') {
      ToastAndroid.show(
        t('editProfile.pleaseSelectCategory', 'Please select category'),
        ToastAndroid.SHORT
      );
    } else {
      Alert.alert(
        t('editProfile.businessCluster', 'Business Cluster'),
        t('editProfile.pleaseSelectCategory', 'Please select category')
      );
    }
    setTimeout(() => {
      serviceInputRef.current?.focus();
      setServiceDropdownOpen(true);
    }, 150);
  };

  const handleCreateService = () => {
    if (!canCreateService) return;
    const newService = normalizedServiceSearch;
    const targetCategory = businessCategory || businessCategories[0] || 'General';
    setCustomServicesByCategory((prev) => {
      const current = prev[targetCategory] ?? [];
      if (hasTag(current, newService)) return prev;
      return { ...prev, [targetCategory]: [...current, newService] };
    });
    setBusinessCategory(targetCategory);
    handleAddService(newService);
  };

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  };

  const handleCreateTag = () => {
    if (!businessCategory || !canCreateTag) return;
    const newTag = normalizedTagSearch;
    setCustomTagsByCategory((prev) => {
      const current = prev[businessCategory] ?? [];
      if (hasTag(current, newTag)) return prev;
      return { ...prev, [businessCategory]: [...current, newTag] };
    });
    toggleTag(newTag);
    setTagSearch('');
  };

  const sanitizeForRTDB = (val: any): any => {
    if (val === undefined) return null;
    if (val === null || typeof val !== 'object') return val;
    if (Array.isArray(val)) return val.map(sanitizeForRTDB);
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) {
        out[k] = sanitizeForRTDB(v);
      }
    }
    return out;
  };

  const handleDownloadBioSheet = async () => {
    if (!authUser) return;
    setIsDownloadingBio(true);
    try {
      await downloadBioSheetPdf(authUser);
    } catch (err) {
      console.error('Failed to download bio sheet PDF:', err);
      Alert.alert(t('common.error'), 'Failed to export Bio Sheet PDF. Please try again.');
    } finally {
      setIsDownloadingBio(false);
    }
  };

  const handleSave = async () => {
    if (!authUser?.uid) {
      Alert.alert(t('common.error'), t('common.somethingWentWrong', 'Something went wrong'));
      return;
    }
    if (!name.trim() || !businessName.trim()) {
      Alert.alert(t('common.error'), t('editProfile.requiredFields'));
      return;
    }
    if (!businessCategory.trim() || selectedServices.length === 0) {
      Alert.alert(t('common.error'), t('editProfile.pleaseSelectCategory', 'Please select category'));
      return;
    }

    const parts = name.trim().split(/\s+/);
    const firstName = authUser.firstName || parts[0] || '';
    const lastName = authUser.lastName || parts.slice(1).join(' ');
    const now = new Date().toISOString();

    const payload: Partial<User> = {
      name: name.trim(),
      firstName,
      lastName,
      phone: phone.trim(),
      businessName: businessName.trim(),
      businessDescription: businessDescription.trim(),
      businessAddress: businessAddress.trim(),
      businessCategory: businessCategory.trim(),
      category: selectedServices.length > 0 ? selectedServices[0] : '',
      services: selectedServices.slice(0, 1),
      businessTags: selectedTags || [],
      socialLinks: {
        instagram: instagram.trim(),
        facebook: facebook.trim(),
        whatsapp: whatsapp.trim(),
        linkedin: linkedin.trim(),
        google: googleBusiness.trim(),
      },
      sponsoredBy: sponsoredBy.trim(),
      sponsoredByName: sponsoredBy.trim(),
      ...(authUser.bioSheet ? { bioSheet: authUser.bioSheet } : {}),
      updatedAt: now,
    };

    setIsSaving(true);
    try {
      const sanitized = sanitizeForRTDB(payload);
      await update(ref(rtdb, `users/${authUser.uid}`), sanitized as Record<string, unknown>);
      setUser({ ...authUser, ...payload });
      Alert.alert(t('editProfile.saved'), t('editProfile.savedMessage'), [
        { text: t('common.ok'), onPress: () => navigation.goBack() },
      ]);
    } catch (err) {
      console.error('Failed to save profile:', err);
      Alert.alert(t('common.error'), t('editProfile.saveError', 'Failed to save profile'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleChangePhoto = async () => {
    if (!authUser?.uid) {
      Alert.alert(t('common.error'), t('common.somethingWentWrong', 'Something went wrong'));
      return;
    }
    if (isUploadingPhoto) return;

    const previousUri = photoUri || authUser.photoURL || '';

    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert(
          t('common.permissionRequired', 'Permission required'),
          t('editProfile.photoPermission', 'Please allow access to your photos to change your profile picture.'),
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });

      const localUri = !result.canceled && result.assets?.[0]?.uri ? result.assets[0].uri : '';
      if (!localUri) return;

      setPhotoUri(localUri);
      setIsUploadingPhoto(true);

      const downloadUrl = await uploadProfilePhoto(authUser.uid, localUri);
      const now = new Date().toISOString();

      await update(ref(rtdb, `users/${authUser.uid}`), { photoURL: downloadUrl, updatedAt: now });
      setUser({ ...authUser, photoURL: downloadUrl, updatedAt: now });
      setPhotoUri(downloadUrl);
    } catch (err: unknown) {
      setPhotoUri(previousUri);
      const message =
        err && typeof (err as { message?: string }).message === 'string'
          ? (err as { message: string }).message
          : t('editProfile.photoUploadError', 'Failed to update profile photo');
      Alert.alert(t('common.error', 'Error'), message);
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  if (!authUser) {
    return (
      <ScreenWrapper uniformLayout>
        <Header title={t('editProfile.title')} onBack={() => navigation.goBack()} />
        <Text style={styles.emptyUserText}>{t('profile.noProfileData', 'No profile data found')}</Text>
      </ScreenWrapper>
    );
  }

  return (
    <ScreenWrapper uniformLayout>
      <Header title={t('editProfile.title')} onBack={() => navigation.goBack()} />

      <View style={styles.photoSection}>
        <View style={styles.photoWrapper}>
          <Avatar uri={photoUri || authUser.photoURL} name={name || authUser.email} size="xl" />
          {isUploadingPhoto ? (
            <View style={styles.photoUploadingOverlay}>
              <ActivityIndicator size="small" color={colors.textInverse} />
            </View>
          ) : null}
        </View>
        <TouchableOpacity
          style={[styles.changePhotoButton, isUploadingPhoto ? styles.changePhotoButtonDisabled : null]}
          onPress={handleChangePhoto}
          disabled={isUploadingPhoto}
          activeOpacity={0.8}
        >
          <Ionicons name="camera-outline" size={18} color={colors.primary} />
          <Text style={styles.changePhotoText}>
            {isUploadingPhoto ? t('common.loading', 'Loading...') : t('editProfile.changePhoto')}
          </Text>
        </TouchableOpacity>
      </View>

      <Section title={t('editProfile.personalInfo')}>
        <TextInput
          label={t('editProfile.fullName')}
          value={name}
          onChangeText={setName}
          icon="person-outline"
          placeholder={t('editProfile.fullNamePlaceholder')}
        />
        <TextInput
          label={t('editProfile.phone')}
          value={phone}
          onChangeText={setPhone}
          icon="call-outline"
          placeholder={t('editProfile.phonePlaceholder')}
          keyboardType="phone-pad"
        />
      </Section>

      <Section title={t('editProfile.businessInfo')}>
        <TextInput
          label={t('editProfile.businessName')}
          value={businessName}
          onChangeText={setBusinessName}
          icon="business-outline"
          placeholder={t('editProfile.businessNamePlaceholder')}
        />
        <TextInput
          label={t('editProfile.aboutBusiness', 'About Business')}
          value={businessDescription}
          onChangeText={setBusinessDescription}
          icon="document-text-outline"
          placeholder={t('editProfile.descriptionPlaceholder')}
          multiline
          numberOfLines={4}
          style={styles.textArea}
        />
        <TextInput
          label={t('profile.businessAddress', 'Business Address')}
          value={businessAddress}
          onChangeText={setBusinessAddress}
          icon="location-outline"
          placeholder={t('register.businessAddressPlaceholder', 'Enter your business address')}
          multiline
        />

        <Text style={styles.inputLabel}>{t('profile.category', 'Category')}</Text>
        <View style={styles.servicesDropdownWrapper}>
          <View
            style={[
              styles.serviceInputRow,
              serviceDropdownOpen && styles.serviceInputRowFocused,
            ]}
          >
            <Ionicons name="construct-outline" size={18} color={colors.textTertiary} style={styles.serviceSearchIcon} />
            <RNTextInput
              ref={serviceInputRef}
              style={styles.serviceSearchInput}
              value={serviceSearch}
              onChangeText={(text) => {
                setServiceSearch(text);
                setServiceDropdownOpen(true);
              }}
              onFocus={() => {
                setServiceDropdownOpen(true);
              }}
              onBlur={() => {
                setTimeout(() => setServiceDropdownOpen(false), 180);
              }}
              placeholder={t('editProfile.subCategorySearchPlaceholder', 'Search or select your category')}
              placeholderTextColor={colors.textTertiary}
            />
            {serviceSearch.trim().length > 0 ? (
              <TouchableOpacity
                onPress={() => {
                  setServiceSearch('');
                  setServiceDropdownOpen(true);
                  setTimeout(() => serviceInputRef.current?.focus(), 50);
                }}
              >
                <Ionicons name="close-circle" size={20} color={colors.textTertiary} />
              </TouchableOpacity>
            ) : (
              <Ionicons name="chevron-down" size={18} color={colors.textTertiary} />
            )}
          </View>

          {selectedServices.length > 0 ? (
            <View style={styles.selectedServicesWrap}>
              <View style={styles.selectedServiceChip}>
                <Text style={styles.selectedServiceChipText}>{selectedServices[0]}</Text>
                <TouchableOpacity onPress={() => handleRemoveService()}>
                  <Ionicons name="close-circle" size={16} color={colors.primary} />
                </TouchableOpacity>
              </View>
            </View>
          ) : null}

          {showServicesDropdown ? (
            <ScrollView style={[styles.servicesDropdownList, { maxHeight: dropdownMaxHeight }]} nestedScrollEnabled keyboardShouldPersistTaps="handled">
              {canCreateService ? (
                <TouchableOpacity style={styles.serviceCreateItem} onPress={handleCreateService}>
                  <Ionicons name="add-circle-outline" size={18} color={colors.primary} />
                  <Text style={styles.serviceCreateText}>
                    {t('editProfile.createServiceTag', 'Create "{{service}}"', { service: normalizedServiceSearch })}
                  </Text>
                </TouchableOpacity>
              ) : null}
              {filteredSubcategoryItems.length === 0 && !canCreateService ? (
                <Text style={styles.serviceEmptyText}>{t('editProfile.noServiceMatch', 'No matching categories found')}</Text>
              ) : (
                filteredSubcategoryItems.map((item) => (
                  <TouchableOpacity key={`${item.category}_${item.name}`} style={styles.servicesDropdownItem} onPress={() => handleSelectSubcategory(item)}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.servicesDropdownItemText}>{item.name}</Text>
                      {item.category ? (
                        <Text style={styles.subCategoryClusterBadge}>{item.category}</Text>
                      ) : null}
                    </View>
                    <Ionicons name="add" size={18} color={colors.textTertiary} />
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>
          ) : null}
        </View>

        <Text style={styles.inputLabel}>
          {t('editProfile.businessCluster', 'Business Cluster')}
          {businessCategory && selectedServices.length > 0 ? (
            <Text style={styles.autoFilledHint}> (Auto-filled from category)</Text>
          ) : null}
        </Text>
        <View style={styles.categoryDropdownWrapper}>
          <TouchableOpacity
            style={styles.categoryInputRow}
            activeOpacity={0.8}
            onPress={handleClusterPress}
          >
            <Ionicons name="grid-outline" size={18} color={colors.textTertiary} />
            <Text
              style={[
                styles.categorySearchInput,
                !businessCategory && { color: colors.textTertiary },
              ]}
              numberOfLines={1}
            >
              {businessCategory || t('editProfile.selectCategoryPlaceholder', 'Select category above to autofill cluster')}
            </Text>
            <Ionicons name="chevron-down" size={18} color={colors.textTertiary} />
          </TouchableOpacity>
        </View>
      </Section>

      {/* <Section title={t('editProfile.tags')}>
        <View style={styles.chipRow}>
          {availableTagsForCategory.map((tag) => (
            <Chip
              key={tag}
              label={tag}
              selected={selectedTags.includes(tag)}
              onPress={() => toggleTag(tag)}
            />
          ))}
        </View>
        <View style={[styles.serviceInputRow, { marginTop: spacing.md }]}>
          <Ionicons name="pricetag-outline" size={18} color={colors.textTertiary} />
          <RNTextInput
            style={styles.serviceSearchInput}
            value={tagSearch}
            onChangeText={setTagSearch}
            placeholder={t('editProfile.addCustomTag', 'Add a custom tag')}
            placeholderTextColor={colors.textTertiary}
            editable={!!businessCategory}
            onSubmitEditing={handleCreateTag}
            returnKeyType="done"
          />
          {canCreateTag && (
            <TouchableOpacity onPress={handleCreateTag} style={{ padding: spacing.xs }}>
              <Ionicons name="add-circle" size={24} color={colors.primary} />
            </TouchableOpacity>
          )}
        </View>
      </Section> */}

      <Section title={t('editProfile.socialLinks')}>
        <TextInput
          label="Instagram"
          value={instagram}
          onChangeText={setInstagram}
          icon="logo-instagram"
          placeholder={t('editProfile.instagramPlaceholder')}
        />
        <TextInput
          label="Facebook"
          value={facebook}
          onChangeText={setFacebook}
          icon="logo-facebook"
          placeholder={t('editProfile.facebookPlaceholder')}
        />
        <TextInput
          label="WhatsApp"
          value={whatsapp}
          onChangeText={setWhatsapp}
          icon="logo-whatsapp"
          placeholder={t('editProfile.whatsappPlaceholder')}
          keyboardType="phone-pad"
        />
        <TextInput
          label="LinkedIn"
          value={linkedin}
          onChangeText={setLinkedin}
          icon="logo-linkedin"
          placeholder={t('editProfile.linkedinPlaceholder')}
        />
        <TextInput
          label={t('register.googleBusiness', 'Google Business Profile')}
          value={googleBusiness}
          onChangeText={setGoogleBusiness}
          icon="logo-google"
          placeholder={t('register.googleBusinessPlaceholder', 'Google Business URL (optional)')}
          autoCapitalize="none"
        />
      </Section>

      {/* Sponsorship & Induction */}
      <Section title="Sponsorship Details">
        <TextInput
          label="Sponsored by"
          value={sponsoredBy}
          onChangeText={setSponsoredBy}
          icon="ribbon-outline"
          placeholder="Name of member who inducted/sponsored you"
        />
        <Text style={{ ...typography.caption, color: colors.textSecondary, marginTop: -spacing.sm, marginBottom: spacing.md }}>
          This credits the sponsoring member with an induction in chapter performance records.
        </Text>
      </Section>

      {/* Member Bio Sheet */}
      <Section title="Member Bio Sheet">
        <Card style={styles.bioSheetCard}>
          <View style={styles.bioSheetHeaderRow}>
            <View style={styles.bioSheetIconWrap}>
              <Ionicons name="document-text-outline" size={24} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.bioSheetCardTitle}>Download Member Bio Sheet</Text>
              <Text style={styles.bioSheetCardSubtitle}>
                Download your profile info in PDF format for 1-to-1 B2B networking meetings.
              </Text>
            </View>
          </View>
          <Button
            title="Download Bio Sheet (PDF)"
            onPress={handleDownloadBioSheet}
            loading={isDownloadingBio}
            icon="download-outline"
            variant="outline"
            style={{ marginTop: spacing.md }}
          />
        </Card>
      </Section>

      <Button
        title={t('editProfile.save')}
        onPress={handleSave}
        loading={isSaving}
        fullWidth
        icon="checkmark-outline"
        style={styles.saveButton}
      />
    </ScreenWrapper>
  );
};

export default EditProfileScreen;

const styles = StyleSheet.create({
  emptyUserText: {
    ...typography.body,
    color: colors.textTertiary,
    textAlign: 'center',
    marginTop: spacing['2xl'],
  },
  photoSection: {
    alignItems: 'center',
    marginBottom: spacing['3xl'],
  },
  photoWrapper: {
    position: 'relative',
  },
  photoUploadingOverlay: {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    borderRadius: 9999,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  changePhotoButton: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.lg,
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.xl,
    borderRadius: borderRadius.full,
    backgroundColor: colors.primaryFaded,
    gap: spacing.sm,
  },
  changePhotoButtonDisabled: {
    opacity: 0.7,
  },
  changePhotoText: {
    ...typography.bodySmallMedium,
    color: colors.primary,
  },
  textArea: {
    height: 100,
    textAlignVertical: 'top',
  },
  inputLabel: {
    ...typography.bodySmallMedium,
    color: colors.text,
    marginBottom: spacing.sm,
  },
  categoryDropdownWrapper: {
    marginBottom: spacing.lg,
  },
  categoryInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceVariant,
    borderRadius: borderRadius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    minHeight: 52,
    gap: spacing.sm,
  },
  categorySearchInput: {
    flex: 1,
    ...typography.body,
    color: colors.text,
    padding: 0,
    margin: 0,
  },
  categoryDropdownList: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginTop: spacing.sm,
    maxHeight: 250,
    overflow: 'hidden',
    ...shadows.md,
  },
  categoryDropdownItem: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  categoryDropdownItemText: {
    ...typography.body,
    color: colors.text,
  },
  servicesDropdownWrapper: {
    marginBottom: spacing.lg,
  },
  serviceInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceVariant,
    borderRadius: borderRadius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    minHeight: 52,
    gap: spacing.sm,
  },
  serviceInputRowFocused: {
    borderColor: colors.primary,
  },
  serviceInputRowDisabled: {
    opacity: 0.75,
  },
  serviceSearchIcon: {
    marginRight: spacing.xs,
  },
  serviceSearchInput: {
    flex: 1,
    ...typography.body,
    color: colors.text,
    paddingVertical: spacing.md,
    padding: 0,
    margin: 0,
  },
  selectedServicesWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: spacing.sm,
  },
  selectedServiceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primaryFaded,
    borderRadius: borderRadius.full,
    borderWidth: 1,
    borderColor: colors.primaryFaded,
    paddingVertical: spacing.xs + 1,
    paddingHorizontal: spacing.md,
    marginRight: spacing.sm,
    marginBottom: spacing.sm,
    gap: spacing.xs,
  },
  selectedServiceChipText: {
    ...typography.captionMedium,
    color: colors.primary,
  },
  servicesDropdownList: {
    backgroundColor: colors.surface,
    borderRadius: borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginTop: spacing.sm,
    maxHeight: 250,
    overflow: 'hidden',
    ...shadows.md,
  },
  serviceCreateItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
    gap: spacing.sm,
  },
  serviceCreateText: {
    ...typography.bodyMedium,
    color: colors.primary,
  },
  servicesDropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderLight,
  },
  servicesDropdownItemText: {
    ...typography.body,
    color: colors.text,
    flex: 1,
    marginRight: spacing.md,
  },
  subCategoryClusterBadge: {
    fontSize: 11,
    color: colors.primary,
    marginTop: 2,
    fontWeight: '500',
  },
  autoFilledHint: {
    fontSize: 12,
    color: colors.success,
    fontWeight: '500',
  },
  serviceEmptyText: {
    ...typography.body,
    color: colors.textTertiary,
    textAlign: 'center',
    paddingVertical: spacing.xl,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  bioSheetCard: {
    padding: spacing.lg,
    backgroundColor: colors.card,
    borderRadius: borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  bioSheetHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  bioSheetIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primary + '15',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bioSheetCardTitle: {
    ...typography.h4,
    color: colors.text,
    fontWeight: '700',
  },
  bioSheetCardSubtitle: {
    ...typography.caption,
    color: colors.textSecondary,
    marginTop: 2,
    lineHeight: 18,
  },
  saveButton: {
    marginTop: spacing.xl,
    marginBottom: spacing['4xl'],
  },
});
