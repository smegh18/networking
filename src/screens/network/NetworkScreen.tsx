import React, { useMemo, useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableWithoutFeedback, Keyboard, Platform, RefreshControl } from 'react-native';
import { useTranslation } from 'react-i18next';
import { StackScreenProps } from '@react-navigation/stack';
import { ScreenWrapper } from '../../components/layout/ScreenWrapper';
import { SearchBar } from '../../components/ui/SearchBar';
import { BusinessCard } from '../../components/network/BusinessCard';
import { FilterBar } from '../../components/network/FilterBar';
import { EmptyState } from '../../components/ui/EmptyState';
import { useAuthStore } from '../../stores/authStore';
import { useBusinessConfig, useRealtimeCollection } from '../../hooks/useRealtimeData';
import { useDirectory } from '../../hooks/useMemberData';
import { refreshDirectory } from '../../services/firebase/directoryCache';
import { colors, typography, spacing, layout } from '../../theme';
import type { NetworkStackParamList, Chapter } from '../../types';
import { getUserChapterId } from '../../utils/chapter';
import { normalizeStringArray, normalizeText, normalizeTextLower } from '../../utils/helpers';
import { fetchPinCodeInfo } from '../../services/googlePlaces';

type Props = StackScreenProps<NetworkStackParamList, 'Network'>;

// Module-level cache to prevent refetching across re-renders/remounts
const pincodeAreasCache: Record<string, string[]> = {};

const NetworkScreen: React.FC<Props> = ({ navigation }) => {
  const { t } = useTranslation();
  const currentUser = useAuthStore((s) => s.user);
  const { config: businessConfig } = useBusinessConfig();
  const { items: users } = useDirectory();
  const { items: chapters } = useRealtimeCollection<Chapter>('chapters');

  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedChapter, setSelectedChapter] = useState('');
  const [selectedLocation, setSelectedLocation] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');

  const [resolvedAreas, setResolvedAreas] = useState<string[]>([]);
  const [areaToPincode, setAreaToPincode] = useState<Record<string, string>>({});

  useEffect(() => {
    let isMounted = true;
    const fetchAreas = async () => {
      const uniquePincodes = Array.from(new Set(users.map((user) => user.location?.pinCode).filter(Boolean))) as string[];
      if (uniquePincodes.length === 0) return;

      const newAreas = new Set<string>();
      const newMap: Record<string, string> = {};

      await Promise.all(
        uniquePincodes.map(async (pin) => {
          if (!pincodeAreasCache[pin]) {
            const info = await fetchPinCodeInfo(pin);
            if (info && info.areas) {
              pincodeAreasCache[pin] = info.areas.map(a => `${a}, ${info.city}`);
            } else {
              pincodeAreasCache[pin] = []; // cache empty to avoid refetching failures endlessly
            }
          }
          const areas = pincodeAreasCache[pin];
          areas.forEach((area) => {
            const normArea = normalizeText(area);
            if (normArea) {
              newAreas.add(normArea);
              newMap[normArea] = pin;
            }
          });
        })
      );

      if (isMounted) {
        setResolvedAreas(Array.from(newAreas).sort());
        setAreaToPincode(newMap);
      }
    };

    fetchAreas();
    return () => { isMounted = false; };
  }, [users]);

  const filteredMembers = useMemo(() => {
    const q = normalizeTextLower(searchQuery);
    return users
      .filter((user) => user.uid !== currentUser?.uid)
      .filter((user) => (user.isActive !== false))
      .filter((user) => !currentUser?.blockedUids?.[user.uid])
      .filter((user) => {
        if (!q) return true;
        return (
          normalizeTextLower(user.name).includes(q) ||
          normalizeTextLower(user.businessName).includes(q) ||
          normalizeTextLower(user.businessCategory).includes(q) ||
          normalizeStringArray(user.businessTags).some((tag) => normalizeTextLower(tag).includes(q))
        );
      })
      .filter((user) => (!selectedChapter || getUserChapterId(user.chapterId) === selectedChapter))
      .filter((user) => {
        if (!selectedLocation) return true;
        const mappedPin = areaToPincode[selectedLocation];
        if (mappedPin) {
          return user.location?.pinCode === mappedPin;
        }
        return normalizeText(user.location?.city) === selectedLocation || normalizeText(user.location?.area) === selectedLocation;
      })
      .filter((user) => (!selectedCategory || normalizeText(user.businessCategory) === selectedCategory));
  }, [currentUser?.uid, currentUser?.blockedUids, searchQuery, selectedCategory, selectedChapter, selectedLocation, users, areaToPincode]);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshDirectory();
    } finally {
      setRefreshing(false);
    }
  };

  const handleBackgroundPress = (e?: any) => {
    if (Platform.OS === 'web') {
        const target = e?.nativeEvent?.target || e?.target;
        if (target && typeof target.tagName === 'string') {
            const tag = target.tagName.toUpperCase();
            if (tag === 'INPUT' || tag === 'TEXTAREA') {
                return;
            }
        }
    }
    Keyboard.dismiss();
  };

  return (
    <TouchableWithoutFeedback onPress={handleBackgroundPress} accessible={false}>
      <View style={{ flex: 1 }}>
        <ScreenWrapper scrollable={false} padded={false}>
          <View style={styles.searchContainer}>
            <SearchBar
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder={t('network.searchPlaceholder')}
              showFilter
              onFilterPress={() => navigation.navigate('Filter')}
            />
          </View>

          <ScrollView
            style={styles.scrollView}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
          >
            <View style={styles.filterBarWrap}>
              <FilterBar
                chapters={chapters
                  .map((ch) => ({ id: ch.id, name: normalizeText(ch.name) }))
                  .filter((ch) => !!ch.id && !!ch.name)}
                selectedChapter={selectedChapter}
                onChapterSelect={setSelectedChapter}
                locations={resolvedAreas}
                selectedLocation={selectedLocation}
                onLocationSelect={setSelectedLocation}
                categories={normalizeStringArray(businessConfig.businessCategories)}
                selectedCategory={selectedCategory}
                onCategorySelect={setSelectedCategory}
              />
            </View>
            <Text style={styles.resultText}>
              {filteredMembers.length} {t('network.members', 'Members')}
            </Text>
            {filteredMembers.length === 0 ? (
              <EmptyState
                icon="people-outline"
                title={t('network.noMembers')}
                message={t('network.noMembersMessage')}
              />
            ) : (
              filteredMembers.map((member) => (
                <View key={member.uid} style={styles.cardContainer}>
                  <BusinessCard
                    user={member}
                    onPress={() => navigation.navigate('BusinessProfile', { userId: member.uid })}
                  />
                </View>
              ))
            )}
          </ScrollView>
        </ScreenWrapper>
      </View>
    </TouchableWithoutFeedback>
  );
};

export default NetworkScreen;

const styles = StyleSheet.create({
  searchContainer: {
    paddingHorizontal: layout.screenPadding,
    paddingTop: spacing.xl,
    paddingBottom: spacing.lg,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: layout.screenPadding,
    paddingTop: spacing.sm,
    paddingBottom: spacing['4xl'],
  },
  filterBarWrap: {
    marginBottom: spacing.md,
  },
  resultText: {
    ...typography.bodySmall,
    color: colors.textSecondary,
    marginBottom: spacing.lg,
  },
  cardContainer: {
    marginBottom: spacing.lg,
  },
});
