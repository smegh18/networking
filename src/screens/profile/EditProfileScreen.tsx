import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Alert, ScrollView, TouchableOpacity, ActivityIndicator, TextInput as RNTextInput } from 'react-native';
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
import { useAuthStore } from '../../stores/authStore';
import { useBusinessConfig } from '../../hooks/useRealtimeData';
import { useDropdownMaxHeight } from '../../hooks/useKeyboardHeight';
import { uploadProfilePhoto } from '../../services/firebase/storage';
import { colors, typography, spacing, borderRadius, shadows } from '../../theme';
import type { ProfileStackParamList, User } from '../../types';
import { normalizeStringArray, normalizeTextLower } from '../../utils/helpers';
import { getCurrentUser } from '../../services/firebase/auth';
import { getUser } from '../../services/firebase/userProfile';
import { createCategoryRequest } from '../../admin/services/adminFirestore';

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

  // Bio sheet states
  const [aboutMe, setAboutMe] = useState('');
  const [yearsInBusiness, setYearsInBusiness] = useState('');
  const [previousJobs, setPreviousJobs] = useState('');
  const [spouseName, setSpouseName] = useState('');
  const [children, setChildren] = useState('');
  const [pets, setPets] = useState('');
  const [hobbies, setHobbies] = useState('');
  const [cityOfResidence, setCityOfResidence] = useState('');
  const [yearsInCity, setYearsInCity] = useState('');
  const [burningDesire, setBurningDesire] = useState('');
  const [secretToSuccess, setSecretToSuccess] = useState('');
  const [unknownFact, setUnknownFact] = useState('');
  const [gainsGoals, setGainsGoals] = useState('');
  const [gainsAccomplishments, setGainsAccomplishments] = useState('');
  const [gainsInterests, setGainsInterests] = useState('');
  const [gainsNetworks, setGainsNetworks] = useState('');
  const [gainsSkills, setGainsSkills] = useState('');
  const [topsIdealReferral, setTopsIdealReferral] = useState('');
  const [topsTopProduct, setTopsTopProduct] = useState('');
  const [topsGoldenGoose, setTopsGoldenGoose] = useState('');

  const [isSaving, setIsSaving] = useState(false);
  const [isSavingBio, setIsSavingBio] = useState(false);
  const [photoUri, setPhotoUri] = useState('');
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [categorySearch, setCategorySearch] = useState('');
  const [categoryDropdownOpen, setCategoryDropdownOpen] = useState(false);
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
    setCategorySearch(authUser.businessCategory || '');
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

    const bio = authUser.bioSheet || {};
    setAboutMe(bio.aboutMe || '');
    setYearsInBusiness(bio.yearsInBusiness || '');
    setPreviousJobs(bio.previousJobs || '');
    setSpouseName(bio.spouseName || '');
    setChildren(bio.children || '');
    setPets(bio.pets || '');
    setHobbies(bio.hobbies || '');
    setCityOfResidence(bio.cityOfResidence || '');
    setYearsInCity(bio.yearsInCity || '');
    setBurningDesire(bio.burningDesire || '');
    setSecretToSuccess(bio.secretToSuccess || '');
    setUnknownFact(bio.unknownFact || '');
    setGainsGoals(bio.gains?.goals || '');
    setGainsAccomplishments(bio.gains?.accomplishments || '');
    setGainsInterests(bio.gains?.interests || '');
    setGainsNetworks(bio.gains?.networks || '');
    setGainsSkills(bio.gains?.skills || '');
    setTopsIdealReferral(bio.tops?.idealReferral || '');
    setTopsTopProduct(bio.tops?.topProduct || '');
    setTopsGoldenGoose(bio.tops?.goldenGoose || '');

    didInitRef.current = true;
  }, [authUser]);

  useEffect(() => {
    if (!authUser) return;
    setPhotoUri(authUser.photoURL || '');
  }, [authUser?.photoURL]);

  const filteredCategories = useMemo(() => {
    const q = normalizeTextLower(categorySearch);
    if (!q) return businessCategories;
    return businessCategories.filter((cat) => normalizeTextLower(cat).includes(q));
  }, [businessCategories, categorySearch]);
  const normalizedCategorySearch = normalizeTag(categorySearch);
  const canCreateCategory = !!normalizedCategorySearch
    && !businessCategories.some((cat) => normalizeTextLower(cat) === normalizeTextLower(normalizedCategorySearch));

  const showCategoryDropdown = categoryDropdownOpen && !businessCategory;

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
    if (item.category && (!businessCategory || selectedServices.length === 0)) {
      setBusinessCategory(item.category);
      setCategorySearch(item.category);
    }
    setServiceSearch('');
    setServiceDropdownOpen(false);
  };

  const handleSelectCategory = (cat: string) => {
    setBusinessCategory(cat);
    setCategorySearch(cat);
    setCategoryDropdownOpen(false);
  };

  const handleRequestCategory = async () => {
    if (!normalizedCategorySearch || !canCreateCategory) return;

    try {
      const uid = getCurrentUser()?.uid;
      const user = uid ? await getUser(uid) : null;

      if (!uid || !user) {
        Alert.alert(
          t('common.error', 'Error'),
          t('register.sessionExpired', 'Session expired. Please sign in again.')
        );
        return;
      }

      await createCategoryRequest({
        category: normalizedCategorySearch,
        requestedById: uid,
        requestedByName: `${user.firstName ?? ''} ${user.lastName ?? ''}`.trim() || user.name || '',
        requestedByBusinessName: user.businessName || '',
        status: 'pending',
      });

      Alert.alert(
        t('register.categoryRequestSentTitle'),
        t('register.categoryRequestSentMessage')
      );

      // Clear the search but don't set the category since it's not approved yet
      setCategorySearch('');
      setCategoryDropdownOpen(false);
    } catch (err) {
      console.error('Failed to submit category request:', err);
      Alert.alert(
        t('common.error', 'Error'),
        t('register.categoryRequestFailed', 'Failed to send category request. Please try again.')
      );
    }
  };

  const handleClearCategory = () => {
    setBusinessCategory('');
    setCategorySearch('');
    setCategoryDropdownOpen(false);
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
  };

  const handleCreateService = () => {
    if (!canCreateService) return;
    const newService = normalizedServiceSearch;
    const targetCategory = businessCategory || 'General';
    setCustomServicesByCategory((prev) => {
      const current = prev[targetCategory] ?? [];
      if (hasTag(current, newService)) return prev;
      return { ...prev, [targetCategory]: [...current, newService] };
    });
    if (!businessCategory) {
      setBusinessCategory(targetCategory);
      setCategorySearch(targetCategory);
    }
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

  const handleSaveBioSheet = async () => {
    if (!authUser?.uid) {
      Alert.alert(t('common.error'), t('common.somethingWentWrong', 'Something went wrong'));
      return;
    }
    const now = new Date().toISOString();
    const bioPayload = {
      aboutMe: (aboutMe || '').trim(),
      yearsInBusiness: (yearsInBusiness || '').trim(),
      previousJobs: (previousJobs || '').trim(),
      spouseName: (spouseName || '').trim(),
      children: (children || '').trim(),
      pets: (pets || '').trim(),
      hobbies: (hobbies || '').trim(),
      cityOfResidence: (cityOfResidence || '').trim(),
      yearsInCity: (yearsInCity || '').trim(),
      burningDesire: (burningDesire || '').trim(),
      secretToSuccess: (secretToSuccess || '').trim(),
      unknownFact: (unknownFact || '').trim(),
      gains: {
        goals: (gainsGoals || '').trim(),
        accomplishments: (gainsAccomplishments || '').trim(),
        interests: (gainsInterests || '').trim(),
        networks: (gainsNetworks || '').trim(),
        skills: (gainsSkills || '').trim(),
      },
      tops: {
        idealReferral: (topsIdealReferral || '').trim(),
        topProduct: (topsTopProduct || '').trim(),
        goldenGoose: (topsGoldenGoose || '').trim(),
      },
      updatedAt: now,
    };

    setIsSavingBio(true);
    try {
      const sanitizedBio = sanitizeForRTDB(bioPayload);
      await update(ref(rtdb, `users/${authUser.uid}`), {
        bioSheet: sanitizedBio,
        updatedAt: now,
      });
      setUser({ ...authUser, bioSheet: sanitizedBio, updatedAt: now });
      Alert.alert(
        t('common.success', 'Success'),
        'Member Bio Sheet saved successfully!',
        [{ text: t('common.ok', 'OK') }]
      );
    } catch (err) {
      console.error('Failed to save bio sheet:', err);
      Alert.alert(t('common.error'), 'Failed to save Bio Sheet. Please try again.');
    } finally {
      setIsSavingBio(false);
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
    if (!businessCategory.trim()) {
      Alert.alert(t('common.error'), t('editProfile.clusterRequired', 'Please select a business cluster'));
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
      bioSheet: {
        aboutMe: aboutMe.trim(),
        yearsInBusiness: yearsInBusiness.trim(),
        previousJobs: previousJobs.trim(),
        spouseName: spouseName.trim(),
        children: children.trim(),
        pets: pets.trim(),
        hobbies: hobbies.trim(),
        cityOfResidence: cityOfResidence.trim(),
        yearsInCity: yearsInCity.trim(),
        burningDesire: burningDesire.trim(),
        secretToSuccess: secretToSuccess.trim(),
        unknownFact: unknownFact.trim(),
        gains: {
          goals: gainsGoals.trim(),
          accomplishments: gainsAccomplishments.trim(),
          interests: gainsInterests.trim(),
          networks: gainsNetworks.trim(),
          skills: gainsSkills.trim(),
        },
        tops: {
          idealReferral: topsIdealReferral.trim(),
          topProduct: topsTopProduct.trim(),
          goldenGoose: topsGoldenGoose.trim(),
        },
        updatedAt: now,
      },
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
                setCategoryDropdownOpen(false);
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
          <View style={styles.categoryInputRow}>
            <Ionicons name="grid-outline" size={18} color={colors.textTertiary} />
            <RNTextInput
              style={styles.categorySearchInput}
              value={businessCategory || categorySearch}
              onChangeText={(text) => {
                if (!businessCategory) {
                  setCategorySearch(text);
                  setCategoryDropdownOpen(true);
                }
              }}
              onFocus={() => {
                if (!businessCategory) setCategoryDropdownOpen(true);
              }}
              onBlur={() => {
                setTimeout(() => setCategoryDropdownOpen(false), 180);
              }}
              placeholder={t('editProfile.selectCategory', 'Select business cluster')}
              placeholderTextColor={colors.textTertiary}
              editable={!businessCategory}
            />
            {businessCategory ? (
              <TouchableOpacity onPress={handleClearCategory}>
                <Ionicons name="close-circle" size={20} color={colors.textTertiary} />
              </TouchableOpacity>
            ) : (
              <Ionicons name="chevron-down" size={18} color={colors.textTertiary} />
            )}
          </View>

          {showCategoryDropdown && (filteredCategories.length > 0 || canCreateCategory) ? (
            <ScrollView style={[styles.categoryDropdownList, { maxHeight: dropdownMaxHeight }]} nestedScrollEnabled keyboardShouldPersistTaps="handled">
              {canCreateCategory ? (
                <TouchableOpacity style={styles.serviceCreateItem} onPress={handleRequestCategory}>
                  <Ionicons name="add-circle-outline" size={18} color={colors.primary} />
                  <Text style={styles.serviceCreateText}>
                    {t('register.requestCategoryTag', 'Request "{{category}}"', { category: normalizedCategorySearch })}
                  </Text>
                </TouchableOpacity>
              ) : null}
              {filteredCategories.map((cat) => (
                <TouchableOpacity key={cat} style={styles.categoryDropdownItem} onPress={() => handleSelectCategory(cat)}>
                  <Text style={styles.categoryDropdownItemText}>{cat}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          ) : null}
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
      <Section title="Member Bio Sheet (B-2-B Profile)">
        <TextInput
          label="About Me (Executive Summary)"
          value={aboutMe}
          onChangeText={setAboutMe}
          placeholder="Short overview about who you are and your business..."
          multiline
          numberOfLines={3}
        />
        <TextInput
          label="Years in Business"
          value={yearsInBusiness}
          onChangeText={setYearsInBusiness}
          icon="time-outline"
          placeholder="e.g. 8 years"
        />
        <TextInput
          label="Previous Types of Jobs"
          value={previousJobs}
          onChangeText={setPreviousJobs}
          icon="briefcase-outline"
          placeholder="e.g. Senior Software Architect, Consultant"
        />
        <TextInput
          label="City of Residence"
          value={cityOfResidence}
          onChangeText={setCityOfResidence}
          icon="home-outline"
          placeholder="e.g. Surat, Gujarat"
        />
        <TextInput
          label="Years in City"
          value={yearsInCity}
          onChangeText={setYearsInCity}
          icon="calendar-outline"
          placeholder="e.g. 15 years"
        />
        <TextInput
          label="Spouse / Partner Name"
          value={spouseName}
          onChangeText={setSpouseName}
          icon="heart-outline"
          placeholder="Spouse / Partner name (optional)"
        />
        <TextInput
          label="Children"
          value={children}
          onChangeText={setChildren}
          icon="people-outline"
          placeholder="Names / Ages (optional)"
        />
        <TextInput
          label="Pets"
          value={pets}
          onChangeText={setPets}
          icon="paw-outline"
          placeholder="Pets (optional)"
        />
        <TextInput
          label="Hobbies & Interests"
          value={hobbies}
          onChangeText={setHobbies}
          icon="football-outline"
          placeholder="e.g. Cricket, Traveling, Classical Music"
        />
        <TextInput
          label="Burning Desire (Core Ambition)"
          value={burningDesire}
          onChangeText={setBurningDesire}
          icon="flame-outline"
          placeholder="What is your biggest burning desire?"
        />
        <TextInput
          label="Key to Success"
          value={secretToSuccess}
          onChangeText={setSecretToSuccess}
          icon="key-outline"
          placeholder="What is your personal key or philosophy for success?"
        />
        <TextInput
          label="Something No One Knows About Me"
          value={unknownFact}
          onChangeText={setUnknownFact}
          icon="bulb-outline"
          placeholder="A fun, surprising fact about yourself..."
        />

        <Text style={{ ...typography.bodyMedium, fontWeight: '700', color: colors.primary, marginTop: spacing.lg, marginBottom: spacing.sm }}>
          GAINS Profile
        </Text>
        <TextInput
          label="Goals"
          value={gainsGoals}
          onChangeText={setGainsGoals}
          placeholder="Business and personal goals for this year..."
          multiline
        />
        <TextInput
          label="Accomplishments"
          value={gainsAccomplishments}
          onChangeText={setGainsAccomplishments}
          placeholder="Key achievements and milestones..."
          multiline
        />
        <TextInput
          label="Interests"
          value={gainsInterests}
          onChangeText={setGainsInterests}
          placeholder="Areas of personal and professional interest..."
          multiline
        />
        <TextInput
          label="Networks"
          value={gainsNetworks}
          onChangeText={setGainsNetworks}
          placeholder="Associations, clubs, communities you belong to..."
          multiline
        />
        <TextInput
          label="Skills"
          value={gainsSkills}
          onChangeText={setGainsSkills}
          placeholder="Core talents and specialized skills..."
          multiline
        />

        <Text style={{ ...typography.bodyMedium, fontWeight: '700', color: colors.primary, marginTop: spacing.lg, marginBottom: spacing.sm }}>
          TOPS Profile (Referral Opportunities)
        </Text>
        <TextInput
          label="Ideal Referral / Client"
          value={topsIdealReferral}
          onChangeText={setTopsIdealReferral}
          placeholder="Who is your target ideal client or referral?"
          multiline
        />
        <TextInput
          label="Top Product or Service"
          value={topsTopProduct}
          onChangeText={setTopsTopProduct}
          placeholder="What is your best-selling or highest-impact offering?"
          multiline
        />
        <TextInput
          label="Golden Goose (Dream Referral Partner)"
          value={topsGoldenGoose}
          onChangeText={setTopsGoldenGoose}
          placeholder="Who could refer you business repeatedly?"
          multiline
        />

        <Button
          title="Save Bio Sheet"
          onPress={handleSaveBioSheet}
          loading={isSavingBio}
          icon="checkmark-circle-outline"
          style={{ marginTop: spacing.xl, marginBottom: spacing.sm }}
        />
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
  saveButton: {
    marginTop: spacing.xl,
    marginBottom: spacing['4xl'],
  },
});
