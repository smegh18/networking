import { useEffect } from 'react';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import type { User as FirebaseUser } from 'firebase/auth';
import { getCurrentUser, onAuthStateChanged, syncJsAuthWithNative, syncMyAccount } from '../services/firebase/auth';
import { resolveUserProfileForFirebaseUser } from '../services/firebase/userProfile';
import { updateRecord } from '../services/firebase/realtimeDb';
import { getAppUpdateInfo } from '../services/updates';
import { useAuthStore } from '../stores/authStore';
import { configureNotifications, registerForPushNotifications, savePushToken } from '../services/firebase/messaging';
import type { User } from '../types';

// Configure foreground notifications globally
if (Platform.OS !== 'web') {
  configureNotifications();
}

/**
 * The load in flight or already succeeded. The native listener fires twice at start, so a
 * second callback for the same uid is ignored; sign-out, another uid or a failure resets it.
 */
let activeLoad: { uid: string } | null = null;

/**
 * True until the session restored at app start reaches a final outcome (signed out, loaded, or
 * confirmed missing). A failed load leaves it true, so the duplicate start callback and Retry still
 * get the Retry screen. Later callbacks (interactive sign-ins) fail the old way: clearAuth().
 */
let startupPending = true;

/** Writes users/{uid}/client only when the running build differs from what the profile holds. */
function reportClientBuild(user: User): void {
  try {
    const client = {
      v: Constants.expoConfig?.version ?? '',
      u: getAppUpdateInfo().updateId ?? '',
      p: Platform.OS,
    };
    const prev = user.client;
    if (prev?.v === client.v && prev?.u === client.u && prev?.p === client.p) return;
    updateRecord(`users/${user.uid}`, { client }).catch((err) => console.warn('[auth] client report failed:', err));
  } catch (err) {
    console.warn('[auth] client report failed:', err);
  }
}

async function loadProfile(firebaseUser: FirebaseUser, fromRetry = false): Promise<void> {
  if (activeLoad?.uid === firebaseUser.uid) return;
  const load = { uid: firebaseUser.uid };
  activeLoad = load;
  const showRetryOnFail = fromRetry || startupPending;
  // A newer callback, a sign-out or a log-out during the load makes this result stale.
  const isStale = () => activeLoad !== load || getCurrentUser()?.uid !== firebaseUser.uid;
  const { setUser, clearAuth, setProfileLoadFailed } = useAuthStore.getState();

  try {
    let user = await resolveUserProfileForFirebaseUser(firebaseUser);
    if (!user) {
      if (!(await syncMyAccount())) throw new Error('syncMyAccount failed');
      user = await resolveUserProfileForFirebaseUser(firebaseUser);
    }
    if (isStale()) return;
    if (!user) {
      // Confirmed missing after a successful sync.
      activeLoad = null;
      startupPending = false;
      clearAuth();
      return;
    }
    startupPending = false;
    setUser(user);
    reportClientBuild(user);

    if (Platform.OS !== 'web' && !user.pushOptOut) {
      const profile = user;
      registerForPushNotifications()
        .then((token) => {
          if (token && token !== profile.pushToken) {
            savePushToken(profile.uid, token).catch(console.error);
          }
        })
        .catch(console.error);
    }
  } catch (err) {
    if (isStale()) return;
    console.warn('[auth] profile load failed:', err);
    activeLoad = null;
    // Interactive sign-in: leave the login / registration screens mounted to drive their own flow.
    if (showRetryOnFail) setProfileLoadFailed(true);
    else clearAuth();
  }
}

/** Re-runs the profile load for the signed-in Firebase user (Retry on the load-failed screen). */
export async function retryProfileLoad(): Promise<void> {
  const firebaseUser = getCurrentUser();
  if (!firebaseUser) {
    activeLoad = null;
    useAuthStore.getState().clearAuth();
    return;
  }
  if (Platform.OS !== 'web') {
    await syncJsAuthWithNative({ force: true }).catch((err) => console.warn('[auth] JS auth sync failed:', err));
  }
  await loadProfile(firebaseUser, true);
}

/**
 * Syncs auth store with Firebase auth state on app load.
 * When Firebase has a user, fetches user from RTDB and sets store.
 * When Firebase has no user, clears store.
 */
export function useAuthInit() {
  const setLoading = useAuthStore((s) => s.setLoading);
  const clearAuth = useAuthStore((s) => s.clearAuth);

  useEffect(() => {
    setLoading(true);
    const unsubscribe = onAuthStateChanged(async (firebaseUser) => {
      if (!firebaseUser) {
        activeLoad = null;
        startupPending = false;
        clearAuth();
        return;
      }
      await loadProfile(firebaseUser);
    });
    return unsubscribe;
  }, [setLoading, clearAuth]);
}
