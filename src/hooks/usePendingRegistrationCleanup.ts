import { useEffect, useRef } from 'react';
import { ref, remove } from 'firebase/database';
import { rtdb } from '../../firebase.config';
import { useAuthStore } from '../stores/authStore';
import { clearPendingRegistration, getPendingRegistration } from '../services/onboarding/pendingRegistration';
import { deleteCurrentUser, getCurrentUser, signOut } from '../services/firebase/auth';
import { resolveUserProfileForFirebaseUser } from '../services/firebase/userProfile';

/**
 * If the app was closed mid-registration (before reaching the dashboard),
 * discard the partially created RTDB profile and Auth user on next launch.
 */
export function usePendingRegistrationCleanup() {
  const isLoading = useAuthStore((s) => s.isLoading);
  const clearAuth = useAuthStore((s) => s.clearAuth);
  const hasRun = useRef(false);

  useEffect(() => {
    if (isLoading || hasRun.current) return;
    hasRun.current = true;

    let didCancel = false;
    const run = async () => {
      const pending = await getPendingRegistration();
      if (!pending) return;

      const authUser = getCurrentUser();
      if (!authUser || authUser.uid !== pending.uid) {
        await clearPendingRegistration();
        return;
      }

      // Never discard an existing member: the flag can outlive a finished registration, or be set
      // for a member sent to Register after a failed profile read. Only an unfinished or missing
      // profile is discarded (legacy records without profileComplete count as finished).
      let profile;
      try {
        profile = await resolveUserProfileForFirebaseUser(authUser);
      } catch {
        return; // can't read the profile: keep the flag, decide on a later launch
      }
      if (profile && profile.profileComplete !== false) {
        await clearPendingRegistration();
        return;
      }

      try {
        await remove(ref(rtdb, `users/${pending.uid}`));
      } catch {
        // ignore
      }

      try {
        // Best-effort immediate deletion (Cloud Function also deletes on RTDB remove).
        await deleteCurrentUser();
      } catch {
        // ignore
      }

      try {
        await signOut();
      } catch {
        // ignore
      }

      if (!didCancel) {
        clearAuth();
      }
      await clearPendingRegistration();
    };

    void run();
    return () => {
      didCancel = true;
    };
  }, [clearAuth, isLoading]);
}

