import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Platform, useWindowDimensions, Linking, Alert } from 'react-native';
import { useTranslation } from 'react-i18next';
import { StackScreenProps } from '@react-navigation/stack';
import { CommonActions } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { ScreenWrapper } from '../../components/layout/ScreenWrapper';
import { Section } from '../../components/layout/Section';
import { Avatar } from '../../components/ui/Avatar';
import { SearchBar } from '../../components/ui/SearchBar';
import { AdCarousel } from '../../components/dashboard/AdCarousel';
import { FullScreenAd } from '../../components/dashboard/FullScreenAd';
import { StatsRow } from '../../components/dashboard/StatsRow';
import { QuickActions } from '../../components/dashboard/QuickActions';
import { EventCard } from '../../components/dashboard/EventCard';
import { AskBoard } from '../../components/dashboard/AskBoard';
import { EmptyState } from '../../components/ui/EmptyState';
import { useAuthStore } from '../../stores/authStore';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import { colors, typography, spacing, borderRadius, shadows } from '../../theme';
import { isEventVisibleToChapter } from '../../utils/eventAudience';
import { isAdVisibleToChapter } from '../../utils/adAudience';
import type {
  DashboardStackParamList,
  User,
  Ad,
  Event,
  DashboardStats,
  Chapter,
  Business,
  Meeting,
  Referral,
} from '../../types';

type Props = StackScreenProps<DashboardStackParamList, 'Dashboard'>;

// Module scope so each full screen ad shows once per app launch, not on every dashboard visit.
const closedFullScreenAdIds = new Set<string>();

const DashboardScreen: React.FC<Props> = ({ navigation }) => {
  const { t } = useTranslation();
  const { width } = useWindowDimensions();
  const isMobile = Platform.OS !== 'web' || width <= 900;
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const currentUser = useAuthStore((s) => s.user);

  const { items: ads } = useRealtimeCollection<Ad>('ads');
  const { items: events } = useRealtimeCollection<Event>('events');
  const { items: chapters } = useRealtimeCollection<Chapter>('chapters');
  const { items: users } = useRealtimeCollection<User>('users', 'uid');
  const { items: businessEntries } = useRealtimeCollection<Business>('business');
  const { items: meetings } = useRealtimeCollection<Meeting>('meetings');
  const { items: allReferrals } = useRealtimeCollection<Referral>('referrals');

  const onRefresh = () => {
    setRefreshing(true);
    setTimeout(() => setRefreshing(false), 600);
  };

  const stats = useMemo<DashboardStats>(() => {
    const safeUsers = users.filter(
      (u) => u.isActive !== false && u.profileComplete !== false && !!u.uid,
    );
    const safeUserIds = new Set(safeUsers.map((u) => u.uid));
    const safeChapterIds = new Set(
      chapters
        .filter((chapter) => !!chapter.id && !!String(chapter.name || '').trim())
        .map((chapter) => chapter.id),
    );

    // Count only approved business records that still point to real users/chapters.
    const approvedBusiness = businessEntries.filter((b) => {
      if (b.status && b.status !== 'approved') return false;
      if (!b.chapterId || !b.givenById || !b.givenToId) return false;
      if (!safeChapterIds.has(b.chapterId)) return false;
      if (!safeUserIds.has(b.givenById) || !safeUserIds.has(b.givenToId)) return false;
      if (b.referredById && !safeUserIds.has(b.referredById)) return false;
      return typeof b.amount === 'number' && Number.isFinite(b.amount) && b.amount > 0;
    });

    // Total business in the system
    const bbcTotal = approvedBusiness.reduce((sum, b) => sum + (b.amount || 0), 0);

    // Total business in the current user's chapter
    const chapterBusiness = currentUser?.chapterId
      ? approvedBusiness
        .filter((b) => b.chapterId === currentUser.chapterId)
        .reduce((sum, b) => sum + (b.amount || 0), 0)
      : 0;

    // Total business in the current user's city
    // Find all users in the current user's city
    const usersInCity = currentUser?.location?.city
      ? new Set(safeUsers.filter((u) => (u.location?.city || '') === currentUser.location?.city).map(u => u.uid))
      : new Set<string>();

    const cityBusiness = currentUser?.location?.city
      ? approvedBusiness
        .filter((b) => usersInCity.has(b.givenById) || usersInCity.has(b.givenToId) || (b.referredById && usersInCity.has(b.referredById)))
        .reduce((sum, b) => sum + (b.amount || 0), 0)
      : 0;

    const businessGiven = currentUser?.uid
      ? approvedBusiness.filter((b) => b.givenById === currentUser.uid || (b.type === 'referral' && b.referredById === currentUser.uid)).length
      : 0;
    const businessReceived = currentUser?.uid
      ? approvedBusiness.filter((b) => b.givenToId === currentUser.uid).length
      : 0;
    const businessGivenAmount = currentUser?.uid
      ? approvedBusiness
        .filter((b) => b.givenById === currentUser.uid || (b.type === 'referral' && b.referredById === currentUser.uid))
        .reduce((sum, b) => sum + (b.amount || 0), 0)
      : 0;
    const businessReceivedAmount = currentUser?.uid
      ? approvedBusiness
        .filter((b) => b.givenToId === currentUser.uid)
        .reduce((sum, b) => sum + (b.amount || 0), 0)
      : 0;
    return {
      bbcTotal,
      chapterBusiness,
      cityBusiness,
      businessGiven,
      businessReceived,
      businessGivenAmount,
      businessReceivedAmount,
    };
  }, [chapters, currentUser?.chapterId, currentUser?.location?.city, currentUser?.uid, users, businessEntries]);

  const upcomingEvents = useMemo(() => {
    const today = new Date().toISOString().split('T')[0];
    return events
      .filter((event) => (event.date || '').slice(0, 10) >= today)
      .filter((event) => isEventVisibleToChapter(event, currentUser?.chapterId))
      .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
      .slice(0, 6);
  }, [currentUser?.chapterId, events]);

  const unseenEventsCount = useMemo(() => {
    if (!currentUser?.uid) return 0;
    const today = new Date().toISOString().split('T')[0];
    return events
      .filter((event) => (event.date || '').slice(0, 10) >= today)
      .filter((event) => isEventVisibleToChapter(event, currentUser?.chapterId))
      .filter((event) => !event.viewedBy?.includes(currentUser.uid))
      .length;
  }, [currentUser?.uid, currentUser?.chapterId, events]);

  const interactionsCount = useMemo(() => {
    if (!currentUser?.uid) return 0;
    const today = new Date().toISOString().split('T')[0];
    return meetings.filter((meeting) => {
      if (meeting.requesteeId === currentUser.uid) {
        return meeting.status === 'pending';
      } else if (meeting.requesterId === currentUser.uid) {
        return (!meeting.viewedBy?.includes(currentUser.uid)) && (meeting.scheduledDate || '').slice(0, 10) >= today;
      }
      return false;
    }).length;
  }, [currentUser?.uid, meetings]);

  const referralCount = useMemo(() => {
    if (!currentUser?.uid) return 0;
    return allReferrals.filter((ref) => {
      if (ref.receiverId === currentUser.uid) {
        return ref.status === 'pending';
      } else if (ref.giverId === currentUser.uid) {
        return !ref.viewedBy?.includes(currentUser.uid);
      }
      return false;
    }).length;
  }, [currentUser?.uid, allReferrals]);

  const liveAds = useMemo(() => {
    const userChapterId = currentUser?.chapterId ? String(currentUser.chapterId).trim() : '';
    return ads
      .filter((ad) => {
        if (ad.active === false) return false;
        if (ad.adType === 'fullscreen') return false;
        if (ad.expiresAt) {
          const exp = new Date(ad.expiresAt).getTime();
          if (!isNaN(exp) && exp < Date.now()) return false;
        }
        return isAdVisibleToChapter(ad, userChapterId);
      })
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [ads, currentUser?.chapterId]);

  // Live full screen ads for this user's chapter, newest first; closing one shows the next.
  const [, setClosedCount] = useState(0);
  const fullScreenAds = useMemo(() => {
    const userChapterId = currentUser?.chapterId ? String(currentUser.chapterId).trim() : '';
    return ads
      .filter((ad) => {
        if (ad.adType !== 'fullscreen' || ad.active === false || !ad.imageURL) return false;
        const exp = ad.expiresAt ? new Date(ad.expiresAt).getTime() : NaN;
        if (!isNaN(exp) && exp < Date.now()) return false;
        return isAdVisibleToChapter(ad, userChapterId);
      })
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [ads, currentUser?.chapterId]);
  const fullScreenAd = fullScreenAds.find((ad) => !closedFullScreenAdIds.has(ad.id)) || null;
  const closeFullScreenAd = () => {
    if (!fullScreenAd) return;
    closedFullScreenAdIds.add(fullScreenAd.id);
    setClosedCount((n) => n + 1);
  };

  const tabNav = navigation.getParent();

  const getGreeting = (): string => {
    const hour = new Date().getHours();
    if (hour < 12) return t('dashboard.goodMorning');
    if (hour < 17) return t('dashboard.goodAfternoon');
    return t('dashboard.goodEvening');
  };

  const handleGoToProfile = () => tabNav?.navigate('ProfileTab');
  const handleAdPress = (ad: Ad) => {
    const redirectUrl = (ad.redirectUrl || ad.targetUrl)?.trim();
    if (redirectUrl) {
      const fullUrl =
        redirectUrl.startsWith('http://') || redirectUrl.startsWith('https://')
          ? redirectUrl
          : `https://${redirectUrl}`;
      Linking.openURL(fullUrl).catch((err) => {
        console.error('Failed to open ad URL:', err);
        Alert.alert(t('common.error', 'Error'), 'Unable to open link');
      });
      return;
    }

    const targetType = ad.targetType || 'user';
    const targetId = (ad.targetId || '').trim();
    const normalize = (v?: string) => String(v || '').trim().toLowerCase();

    if (targetType === 'event') {
      const eventId = targetId || events.find((e) => normalize(e.title) === normalize(ad.businessName) || normalize(e.title) === normalize(ad.title))?.id || '';
      if (!eventId) return;
      navigation.navigate('EventDetail', { eventId });
      return;
    }

    const userId = (targetId || ad.userId || '').trim()
      || users.find((u) => normalize(u.businessName) === normalize(ad.businessName) || normalize(u.name) === normalize(ad.businessName))?.uid
      || '';
    if (!userId) return;

    // Prefer tab parent if available; fallback to a root dispatch.
    try {
      (tabNav as any)?.navigate?.('NetworkTab', { screen: 'BusinessProfile', params: { userId } });
      return;
    } catch {
      // ignore
    }

    navigation.dispatch(
      CommonActions.navigate({
        name: 'MainTabs',
        params: {
          screen: 'NetworkTab',
          params: { screen: 'BusinessProfile', params: { userId } },
        },
      } as never),
    );
  };
  const handleGiveReferral = (ask: any) =>
    navigation.navigate('ScheduleMeeting', {
      askId: ask.id,
      askService: ask.service,
      askCategory: ask.category,
      askDescription: ask.description,
    });
  const handleScheduleOneOnOne = (_ask?: any) => navigation.navigate('ScheduleMeeting', {});
  const handleSearchSubmit = () => {
    const trimmed = query.trim();
    if (!trimmed) return;
    navigation.navigate('SearchResults', { query: trimmed });
  };

  if (!currentUser) {
    return (
      <ScreenWrapper>
        <EmptyState
          icon="person-outline"
          title={t('profile.noProfileData', 'No profile data found')}
          message={t('dashboard.refreshToSync', 'Please re-login to sync your account data.')}
        />
      </ScreenWrapper>
    );
  }

  return (
    <ScreenWrapper refreshing={refreshing} onRefresh={onRefresh} padded={false} contentStyle={styles.screenContent}>
      <View style={[styles.heroCard, isMobile && styles.mobileCard]}>
        <View style={styles.greetingRow}>
          <View style={styles.greetingText}>
            <Text style={styles.greeting}>{getGreeting()}</Text>
            <Text style={styles.userName}>{currentUser.name}</Text>
          </View>
          <TouchableOpacity onPress={handleGoToProfile} hitSlop={8}>
            <Avatar uri={currentUser.photoURL} name={currentUser.name} size="md" />
          </TouchableOpacity>
        </View>

        <SearchBar
          value={query}
          onChangeText={setQuery}
          placeholder={t('dashboard.searchPlaceholder')}
          onSubmit={handleSearchSubmit}
        />
      </View>

      <FullScreenAd
        ad={fullScreenAd}
        onPress={(ad) => {
          closeFullScreenAd();
          handleAdPress(ad);
        }}
        onClose={closeFullScreenAd}
      />

      {liveAds.length > 0 ? (
        <AdCarousel ads={liveAds} onAdPress={handleAdPress} />
      ) : null}

      {/* BBCN Game Tournament Banner (Items 35, 40) */}
      <TouchableOpacity
        style={styles.tournamentBanner}
        onPress={() => navigation.navigate('GameScreen')}
        activeOpacity={0.9}
      >
        <View style={styles.tournamentBannerLeft}>
          <View style={styles.tournamentTrophyCircle}>
            <Ionicons name="trophy" size={20} color="#D97706" />
          </View>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={styles.tournamentBannerTitle}>BBCN Premier League</Text>
              <View style={styles.tournamentLiveBadge}>
                <Text style={styles.tournamentLiveText}>LIVE</Text>
              </View>
            </View>
            <Text style={styles.tournamentBannerSubtitle}>Weekly elimination, twists & points leaderboard</Text>
          </View>
        </View>
        <Ionicons name="chevron-forward" size={18} color="#D97706" />
      </TouchableOpacity>

      <Section title={t('dashboard.myStats')} style={isMobile ? styles.mobileCardSection : undefined}>
        <StatsRow stats={stats} />
      </Section>

      <Section title={t('dashboard.quickActions')} style={isMobile ? styles.mobileCardSection : undefined}>
        <QuickActions
          onScheduleMeeting={() => navigation.navigate('ScheduleMeeting', {})}
          onInteractions={() => navigation.navigate('Interactions')}
          onReferralStatus={() => navigation.navigate('ReferralStatus')}
          onMyEvents={() => navigation.navigate('Events')}
          interactionCount={interactionsCount}
          myEventsCount={unseenEventsCount}
          referralCount={referralCount}
        />
      </Section>

      <View style={styles.askBoardSection}>
        <AskBoard
          onGiveReferral={handleGiveReferral}
          onSchedule={handleScheduleOneOnOne}
        />
      </View>

      <Section
        title={t('dashboard.upcomingEvents')}
        actionLabel={t('common.viewAll')}
        onAction={() => navigation.navigate('Events')}
        style={isMobile ? styles.mobileCardSection : undefined}
      >
        {upcomingEvents.length > 0 ? (
          upcomingEvents.map((event) => (
            <EventCard
              key={event.id}
              event={event}
              onPress={() => navigation.navigate('EventDetail', { eventId: event.id })}
            />
          ))
        ) : (
          <View style={styles.emptyEvents}>
            <Text style={styles.emptyEventsText}>{t('events.noEventsMessage')}</Text>
          </View>
        )}
      </Section>
    </ScreenWrapper>
  );
};

export default DashboardScreen;

const styles = StyleSheet.create({
  screenContent: {
    width: '100%',
    alignSelf: 'center',
  },
  heroCard: {
    marginHorizontal: spacing.xl,
    marginTop: spacing.lg,
    marginBottom: spacing.xl,
  },
  mobileCard: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.borderLight,
    padding: spacing.lg,
  },
  greetingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.lg,
  },
  greetingText: {
    flex: 1,
    marginRight: spacing.md,
  },
  greeting: {
    ...typography.bodySmall,
    color: colors.textSecondary,
  },
  userName: {
    ...typography.h3,
    color: colors.text,
    marginTop: spacing.xs,
  },
  mobileCardSection: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.borderLight,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    marginBottom: spacing.lg,
  },
  askBoardSection: {
    paddingHorizontal: spacing.xl,
    marginBottom: spacing.xl,
  },
  emptyEvents: {
    paddingVertical: spacing.xl,
  },
  emptyEventsText: {
    ...typography.bodySmall,
    color: colors.textTertiary,
  },
  tournamentBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFBEB',
    borderWidth: 1.5,
    borderColor: '#FDE68A',
    borderRadius: borderRadius.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    marginHorizontal: spacing.xl,
    marginBottom: spacing.lg,
    ...shadows.sm,
  },
  tournamentBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    flex: 1,
  },
  tournamentTrophyCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#FEF3C7',
    borderWidth: 1,
    borderColor: '#FDE68A',
    justifyContent: 'center',
    alignItems: 'center',
  },
  tournamentBannerTitle: {
    ...typography.bodySmallMedium,
    color: '#92400E',
    fontWeight: '800',
  },
  tournamentLiveBadge: {
    backgroundColor: '#EF4444',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: borderRadius.xs,
  },
  tournamentLiveText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  tournamentBannerSubtitle: {
    ...typography.captionSmall,
    color: colors.textSecondary,
    marginTop: 2,
  },
});
