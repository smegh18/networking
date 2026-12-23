import React, { useState } from 'react';
import { NavigationContainer, DefaultTheme, CommonActions, createNavigationContainerRef } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import * as Linking from 'expo-linking';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { RootStackParamList } from '../types';
import { AuthStack } from './AuthStack';
import { MainDrawer } from './MainDrawer';
import { AdminNavigator } from '../admin/navigation/AdminNavigator';
import { EventInvitationPopup } from '../components/events/EventInvitationPopup';
import { ApprovalPendingModal } from '../components/auth/ApprovalPendingModal';
import { CompleteProfileModal } from '../components/auth/CompleteProfileModal';
import { useAuthStore } from '../stores/authStore';
import { WalletLockedScreen } from '../screens/wallet/WalletLockedScreen';
import { useWallet } from '../hooks/useWallet';
import { usePendingRegistrationCleanup } from '../hooks/usePendingRegistrationCleanup';
import { useCurrentUserRealtime } from '../hooks/useRealtimeData';
import { useNotificationNavigation } from '../hooks/useNotificationNavigation';
import { retryProfileLoad } from '../hooks/useAuthInit';
import { signOut } from '../services/firebase/auth';
import { DEFAULT_CHAPTER_ID } from '../utils/chapter';
import { Button } from '../components/ui/Button';
import { colors, spacing, typography } from '../theme';

const Stack = createStackNavigator<RootStackParamList>();
export const navRef = createNavigationContainerRef<RootStackParamList>();

const navTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: '#F8FAFC',
  },
};

const linking = {
  prefixes: [
    Linking.createURL('/'),
    'netconnect://',
    'bbcn://',
    'https://bbcn-networking.web.app',
    'https://bbcn-networking.firebaseapp.com',
  ],
  config: {
    screens: {
      Auth: { path: 'auth' },
      Main: {
        path: '',
        screens: {
          MainTabs: {
            path: '',
            screens: {
              // Every screen needs an address here, or a page refresh can't find it and falls back to Dashboard.
              DashboardTab: {
                path: '',
                screens: {
                  Dashboard: '',
                  Events: 'events',
                  EventDetail: 'event/:eventId',
                  InviteVisitor: 'invite',
                  Interactions: 'interactions',
                  SearchResults: 'search',
                  EventAttendanceScanner: 'scan/:eventId',
                  ScheduleMeeting: 'schedule-meeting',
                  ReferralStatus: 'referrals',
                  AskDetail: 'ask/:askId',
                  BusinessGiven: 'business',
                  AddBusiness: 'add-business',
                  GiveDirectReferral: 'give-referral',
                  GameScreen: 'game',
                },
              },
              NetworkTab: {
                path: 'network',
                screens: {
                  Network: '',
                  BusinessProfile: 'member/:userId',
                  Filter: 'filter',
                  Request: 'request/:userId',
                },
              },
              ProfileTab: {
                path: 'profile',
                screens: {
                  Profile: '',
                  EditProfile: 'edit',
                  BusinessPhotos: 'photos',
                  Settings: 'settings',
                  LanguageSettings: 'language',
                },
              },
              MoreTab: {
                path: 'more',
                screens: {
                  More: '',
                  Notifications: 'notifications',
                  NotificationDetail: 'notification/:notificationId',
                  InviteVisitor: 'invite',
                  Events: 'events',
                  EventDetail: 'event/:eventId',
                  EventAttendanceScanner: 'scan/:eventId',
                  ReferralStatus: 'referrals',
                  GiveDirectReferral: 'give-referral',
                  Settings: 'settings',
                  Wallet: 'wallet',
                  GameScreen: 'game',
                },
              },
            },
          },
        },
      },
      Admin: {
        path: 'admin',
        screens: {
          AdminDashboard: { path: '' },
          AdminUsers: { path: 'users' },
          AdminUserDetails: { path: 'user/:userId' },
          AdminRoles: { path: 'roles' },
          AdminUserForm: { path: 'user-form' },
          AdminChapters: { path: 'chapters' },
          AdminEvents: { path: 'events' },
          AdminEventAttendanceList: { path: 'event-attendance-list/:eventId' },
          AdminEventForm: { path: 'event-form/:eventId?' },
          AdminEventAttendance: { path: 'event-attendance/:eventId/:userId' },
          AdminReferrals: { path: 'referrals' },
          AdminB2BMeetings: { path: 'b2b-meetings' },
          AdminTransactions: { path: 'transactions' },
          AdminTransactionForm: { path: 'transaction-form/:transactionId?' },
          AdminAds: { path: 'ads' },
          AdminAdForm: { path: 'ad-form/:adId?' },
          AdminAsks: { path: 'asks' },
          AdminNotifications: { path: 'notifications' },
          AdminBusinessConfig: { path: 'business-config' },
          AdminWallet: { path: 'wallets' },
        },
      },
    },
  },
};

const AuthStackWrapper = () => {
  const user = useAuthStore((s) => s.user);
  const needsProfileCompletion = !!user && user.profileComplete === false;

  let initialRoute: any = 'Welcome';
  if (needsProfileCompletion) {
    initialRoute = 'Register';
  } else if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location.hostname.startsWith('admin')) {
    initialRoute = 'AdminLogin';
  }

  return <AuthStack initialRouteName={initialRoute} />;
};

async function logOut() {
  try {
    await signOut();
  } finally {
    useAuthStore.getState().clearAuth();
  }
}

/** Shown instead of the login screen when a signed-in member's profile could not be loaded. */
const ProfileLoadFailedScreen: React.FC = () => {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const busyRef = React.useRef(false);

  const onRetry = async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await retryProfileLoad();
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    <View style={retryStyles.wrap}>
      <Text style={retryStyles.title}>{t('auth.profileLoadFailedTitle', 'Could not load your profile')}</Text>
      <Text style={retryStyles.body}>
        {t('auth.profileLoadFailedBody', 'Check your internet connection and try again.')}
      </Text>
      <Button title={t('common.retry', 'Retry')} onPress={onRetry} loading={busy} fullWidth style={retryStyles.button} />
      <Button title={t('common.logout', 'Log out')} onPress={() => void logOut()} variant="ghost" fullWidth />
    </View>
  );
};

const LockedMain = () => <WalletLockedScreen onLogout={() => void logOut()} />;

const DEV_AUTH_ENABLED = __DEV__ && process.env.EXPO_PUBLIC_ENABLE_DEV_AUTH === 'true';

const DevModeSwitcher: React.FC = () => {
  const [open, setOpen] = useState(false);
  const setUser = useAuthStore((s) => s.setUser);
  const clearAuth = useAuthStore((s) => s.clearAuth);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const createMockUser = (role: 'member' | 'admin') => {
    const now = new Date().toISOString();
    setUser({
      uid: `dev-${role}`,
      email: role === 'admin' ? 'dev-admin@local.test' : 'dev-member@local.test',
      name: role === 'admin' ? 'Dev Admin' : 'Dev Member',
      phone: '',
      photoURL: '',
      businessName: role === 'admin' ? 'Dev Admin Console' : 'Dev Member Business',
      businessDescription: '',
      businessCategory: '',
      businessTags: [],
      businessPhotos: [],
      socialLinks: { instagram: '', facebook: '', whatsapp: '', linkedin: '' },
      chapterId: DEFAULT_CHAPTER_ID,
      location: { city: '', state: '' },
      dateOfBirth: '',
      language: 'en',
      biometricEnabled: false,
      role,
      leadershipRole: 'member',
      leadershipRolePoints: 0,
      leadershipRoleCity: '',
      isActive: true,
      profileComplete: true,
      createdAt: now,
      updatedAt: now,
    });
    setOpen(false);
  };

  const goto = (route: keyof RootStackParamList) => {
    if (!navRef.isReady()) return;
    navRef.navigate(route);
    setOpen(false);
  };

  return (
    <View pointerEvents="box-none" style={devStyles.wrap}>
      {open ? (
        <View style={devStyles.panel}>
          <Text style={devStyles.title}>Dev Mode</Text>
          <Text style={devStyles.subTitle}>Only active when EXPO_PUBLIC_ENABLE_DEV_AUTH=true</Text>
          <Pressable style={devStyles.item} onPress={() => createMockUser('member')}>
            <Text style={devStyles.itemText}>Mock Member Session</Text>
          </Pressable>
          <Pressable style={devStyles.item} onPress={() => createMockUser('admin')}>
            <Text style={devStyles.itemText}>Mock Admin Session</Text>
          </Pressable>
          <Pressable style={devStyles.item} onPress={() => goto('Auth')}>
            <Text style={devStyles.itemText}>Go Auth Stack</Text>
          </Pressable>
          <Pressable style={devStyles.item} onPress={() => goto('Main')}>
            <Text style={devStyles.itemText}>Go Main Stack</Text>
          </Pressable>
          <Pressable style={devStyles.item} onPress={() => goto('Admin')}>
            <Text style={devStyles.itemText}>Go Admin Stack</Text>
          </Pressable>
          <Pressable
            style={[devStyles.item, isAuthenticated ? devStyles.warnItem : null]}
            onPress={() => {
              clearAuth();
              setOpen(false);
            }}
          >
            <Text style={devStyles.itemText}>Clear Session</Text>
          </Pressable>
        </View>
      ) : null}
      <Pressable style={devStyles.fab} onPress={() => setOpen((prev) => !prev)}>
        <Text style={devStyles.fabText}>{open ? 'x' : 'DEV'}</Text>
      </Pressable>
    </View>
  );
};

export const AppNavigator: React.FC = () => {
  usePendingRegistrationCleanup();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const user = useAuthStore((s) => s.user);
  const adminSession = useAuthStore((s) => s.adminSession);
  const profileLoadFailed = useAuthStore((s) => s.profileLoadFailed);
  const isChapterAdmin = user?.leadershipRole === 'president';
  const isGlobalAdmin = user?.role === 'superadmin' || (user?.role === 'admin' && !isChapterAdmin);
  /** Presidents only enter admin when they explicitly used the Admin Login screen. */
  const isAdmin = isGlobalAdmin || (isChapterAdmin && adminSession);
  const isApproved = user?.isActive !== false;
  const isLocked = !!useWallet()?.locked;
  const [hasPromptedProfile, setHasPromptedProfile] = useState(false);
  useCurrentUserRealtime();
  useNotificationNavigation();

  return (
    <NavigationContainer ref={navRef} linking={linking} theme={navTheme}>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        {isAuthenticated ? (
          isAdmin ? (
            <Stack.Screen name="Admin" component={AdminNavigator} />
          ) : (
            // A locked member keeps the route name, so deep links stay valid but open the recharge screen.
            <Stack.Screen name="Main" component={isLocked ? LockedMain : MainDrawer} />
          )
        ) : profileLoadFailed ? (
          // Same route name as the login stack so the navigator and deep-link config stay valid.
          <Stack.Screen name="Auth" component={ProfileLoadFailedScreen} />
        ) : (
          <Stack.Screen name="Auth" component={AuthStackWrapper} />
        )}
      </Stack.Navigator>
      {isAuthenticated && user && !isAdmin && isApproved && !isLocked ? (
        <EventInvitationPopup
          onRecharge={() => navRef.dispatch(
            CommonActions.navigate({
              name: 'Main',
              params: { screen: 'MainTabs', params: { screen: 'MoreTab', params: { screen: 'Wallet', initial: false } } },
            }),
          )}
        />
      ) : null}
      <ApprovalPendingModal
        visible={!!(isAuthenticated && user && !isAdmin && user.profileComplete !== false && user.isActive === false)}
        onLogout={logOut}
      />
      <CompleteProfileModal
        visible={!!(isAuthenticated && user && !isAdmin && isApproved && !isLocked && !user.businessCategory && !hasPromptedProfile)}
        onContinue={() => {
          setHasPromptedProfile(true);
          // Navigate through the full nested route: Main → MainTabs → ProfileTab → EditProfile
          setTimeout(() => {
            navRef.dispatch(
              CommonActions.navigate({
                name: 'Main',
                params: {
                  screen: 'MainTabs',
                  params: {
                    screen: 'ProfileTab',
                    params: { screen: 'EditProfile' },
                  },
                },
              }),
            );
          }, 100);
        }}
      />
      {DEV_AUTH_ENABLED && Platform.OS === 'web' ? <DevModeSwitcher /> : null}
    </NavigationContainer>
  );
};

const devStyles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    right: 16,
    bottom: 16,
    zIndex: 9999,
    alignItems: 'flex-end',
  },
  panel: {
    width: 260,
    borderRadius: 10,
    backgroundColor: '#0F172A',
    padding: 10,
    marginBottom: 8,
  },
  title: {
    color: '#F8FAFC',
    fontWeight: '700',
    fontSize: 13,
    marginBottom: 4,
  },
  subTitle: {
    color: '#94A3B8',
    fontSize: 11,
    marginBottom: 8,
  },
  item: {
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 6,
  },
  itemText: {
    color: '#E2E8F0',
    fontSize: 12,
  },
  warnItem: {
    backgroundColor: '#7F1D1D',
  },
  fab: {
    width: 54,
    height: 54,
    borderRadius: 27,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#2563EB',
  },
  fabText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 12,
  },
});

const retryStyles = StyleSheet.create({
  wrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    backgroundColor: colors.background,
  },
  title: {
    ...typography.h3,
    color: colors.text,
    textAlign: 'center',
  },
  body: {
    ...typography.body,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.md,
    marginBottom: spacing.xl,
  },
  button: {
    marginBottom: spacing.sm,
  },
});
