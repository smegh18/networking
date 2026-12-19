import { Platform } from 'react-native';
import {
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
  onAuthStateChanged as firebaseOnAuthStateChanged,
  User as FirebaseUser,
  NextOrObserver,
} from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { auth, functions } from '../../../firebase.config';
import AsyncStorage from '@react-native-async-storage/async-storage';

const EMAIL_STORAGE_KEY = 'netconnect_signin_email';

const sendEmailOtpCallable = httpsCallable<{ email: string }, { success: boolean }>(functions, 'sendEmailOtp');
const verifyEmailOtpAndAttachCallable = httpsCallable<{ email: string; code: string; idToken?: string }, { email: string }>(
  functions,
  'verifyEmailOtpAndAttach',
);
const checkIdentifiersCallable = httpsCallable<
  { email?: string; phone?: string; excludeUid?: string },
  { emailInUse: boolean; phoneInUse: boolean; emailUid?: string; phoneUid?: string; hasPinSetup?: boolean }
>(functions, 'checkIdentifiers');
const syncMyAccountCallable = httpsCallable<void, { ok: boolean; createdProfile?: boolean; updatedAuth?: boolean }>(
  functions,
  'syncMyAccount',
);
const deleteIncompleteRegistrationCallable = httpsCallable<void, { success: boolean }>(
  functions,
  'deleteIncompleteRegistration'
);
const deleteMyAccountCallable = httpsCallable<void, { success: boolean }>(functions, 'deleteMyAccount', { timeout: 300000 });
const getJsAuthTokenCallable = httpsCallable<{ idToken: string }, { token: string }>(functions, 'getJsAuthToken');

let jsAuthSync: Promise<void> = Promise.resolve();

/**
 * Native only: sign the JS SDK (used for the database and Cloud Functions) in as the user signed
 * in through React Native Firebase. Without this, DB rules (auth != null) deny every read.
 * `force` re-signs in with a fresh token even when the uids already match (repairs a bad saved session).
 */
export function syncJsAuthWithNative(options?: { force?: boolean }): Promise<void> {
  const force = options?.force === true;
  if (Platform.OS === 'web') return Promise.resolve();
  // Chained, so each call compares against the native user after any earlier sync has finished.
  jsAuthSync = jsAuthSync.catch(() => {}).then(async () => {
    const nativeUser = require('./authNative').getCurrentUserNative();
    // With persistence the JS user is restored asynchronously; compare only after it is.
    await auth.authStateReady();
    if (!nativeUser) {
      if (auth.currentUser) await firebaseSignOut(auth);
      return;
    }
    if (!force && auth.currentUser?.uid === nativeUser.uid) return;
    const idToken: string = await nativeUser.getIdToken();
    const { data } = await getJsAuthTokenCallable({ idToken });
    await signInWithCustomToken(auth, data.token);
  });
  return jsAuthSync;
}

/**
 * Send a 6-digit OTP to the user's email (via Cloud Function).
 */
export async function sendOTPEmail(email: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  try {
    await sendEmailOtpCallable({ email: normalized });
  } catch (err: unknown) {
    const code = err && typeof (err as { code?: string }).code === 'string' ? (err as { code: string }).code : '';
    const msg = err && typeof (err as { message?: string }).message === 'string' ? (err as { message: string }).message : 'Request failed';
    throw new Error(code === 'unavailable' ? 'Network error. Check your connection and that the app is using the correct Firebase project.' : msg);
  }
  await AsyncStorage.setItem(EMAIL_STORAGE_KEY, normalized);
}

/**
 * Verify an email OTP and attach the verified email to the current phone-auth user.
 */
export async function verifyEmailOtpAndAttach(email: string, code: string): Promise<string> {
  const normalized = email.trim().toLowerCase();
  const codeDigits = code.replace(/\D/g, '');
  let idToken = '';
  if (Platform.OS !== 'web') {
    const authNative = require('@react-native-firebase/auth').default;
    idToken = await authNative().currentUser?.getIdToken() ?? '';
  } else {
    idToken = await auth.currentUser?.getIdToken() ?? '';
  }

  try {
    await verifyEmailOtpAndAttachCallable({ email: normalized, code: codeDigits, idToken });
    return normalized;
  } catch (err: unknown) {
    const rawCode = err && typeof (err as { code?: string }).code === 'string' ? (err as { code: string }).code : '';
    const message = err && typeof (err as { message?: string }).message === 'string'
      ? (err as { message: string }).message
      : 'Email verification failed. Please try again.';

    if (rawCode === 'functions/not-found' || rawCode === 'not-found' || message === 'not-found') {
      throw new Error('Email verification backend is not deployed yet. Deploy Cloud Functions and try again.');
    }
    if (rawCode === 'functions/unauthenticated' || rawCode === 'unauthenticated') {
      throw new Error('Your phone login session expired. Please restart registration and verify your phone again.');
    }
    throw err;
  }
}

export async function checkIdentifiersAvailability(args: {
  email?: string;
  phone?: string;
  excludeUid?: string;
}): Promise<{ emailInUse: boolean; phoneInUse: boolean; emailUid?: string; phoneUid?: string; hasPinSetup?: boolean }> {
  try {
    const { data } = await checkIdentifiersCallable(args);
    return data as { emailInUse: boolean; phoneInUse: boolean; emailUid?: string; phoneUid?: string; hasPinSetup?: boolean };
  } catch (err: unknown) {
    const code = err && typeof (err as { code?: string }).code === 'string' ? (err as { code: string }).code : '';
    const msg = err && typeof (err as { message?: string }).message === 'string' ? (err as { message: string }).message : 'Request failed';
    throw new Error(code === 'unavailable' ? 'Network error. Please try again.' : msg);
  }
}

/** Resolves true when the callable succeeded, false when it failed (never throws). */
export async function syncMyAccount(): Promise<boolean> {
  try {
    await syncMyAccountCallable();
    return true;
  } catch {
    return false;
  }
}

/**
 * Restart registration: Deletes incomplete user record from RTDB/Auth and signs out.
 */
export async function restartRegistration(): Promise<void> {
  try {
    await deleteIncompleteRegistrationCallable();
    await signOut();
  } catch (err: unknown) {
    const msg = err && typeof (err as { message?: string }).message === 'string' 
      ? (err as { message: string }).message 
      : 'Failed to restart registration';
    throw new Error(msg);
  }
}


/** Permanently deletes the signed-in member's account and data, then signs out. */
export async function deleteMyAccount(): Promise<void> {
  await deleteMyAccountCallable();
  await AsyncStorage.removeItem(EMAIL_STORAGE_KEY).catch(() => {});
  // The account is already gone, so a failed sign-out must not look like a failed deletion.
  await signOut().catch((err) => console.warn('[auth] sign-out after deletion failed:', err));
}

/**
 * Retrieve the email that was stored when sendOTPEmail was called.
 */
export async function getStoredSignInEmail(): Promise<string | null> {
  return AsyncStorage.getItem(EMAIL_STORAGE_KEY);
}

/**
 * Sign in with email and password (development / demo fallback).
 * This is useful during development when email link sign-in
 * cannot be tested easily (e.g. Expo Go, simulators).
 * On native: uses React Native Firebase.
 */
export async function signInWithEmailPassword(
  email: string,
  password: string,
): Promise<FirebaseUser> {
  if (Platform.OS !== 'web') {
    const authNative = require('@react-native-firebase/auth').default;
    const userCred = await authNative().signInWithEmailAndPassword(email, password);
    return userCred.user as unknown as FirebaseUser;
  }
  const credential = await signInWithEmailAndPassword(auth, email, password);
  return credential.user;
}

/**
 * Sign the current user out of Firebase.
 * On native: uses React Native Firebase.
 */
export async function signOut(): Promise<void> {
  if (Platform.OS !== 'web') {
    const { signOutNative } = require('./authNative');
    await signOutNative();
    await firebaseSignOut(auth);
    return;
  }
  await firebaseSignOut(auth);
}

/**
 * Get the currently authenticated Firebase user, or null.
 * On native: uses React Native Firebase (for phone auth compatibility).
 */
export function getCurrentUser(): FirebaseUser | null {
  if (Platform.OS !== 'web') {
    const { getCurrentUserNative } = require('./authNative');
    const nativeUser = getCurrentUserNative();
    if (!nativeUser) return null;
    return nativeUser as unknown as FirebaseUser;
  }
  return auth.currentUser;
}

/**
 * Subscribe to auth state changes.
 * On native: uses React Native Firebase.
 *
 * @param callback  Called with the Firebase user (or null) whenever
 *                  the auth state changes.
 * @returns         An unsubscribe function.
 */
export function onAuthStateChanged(
  callback: NextOrObserver<FirebaseUser | null>,
): () => void {
  if (Platform.OS !== 'web') {
    const { onAuthStateChangedNative } = require('./authNative');
    return onAuthStateChangedNative(async (user: unknown) => {
      // Sign the JS SDK in first so listeners can read the database.
      await syncJsAuthWithNative().catch((err) => console.warn('[auth] JS auth sync failed:', err));
      const fn = typeof callback === 'function' ? callback : callback.next;
      if (fn) fn(user as unknown as FirebaseUser | null);
    });
  }
  return firebaseOnAuthStateChanged(auth, callback);
}

/**
 * Delete the currently authenticated Firebase user (best-effort).
 * On native: uses React Native Firebase.
 */
export async function deleteCurrentUser(): Promise<void> {
  if (Platform.OS !== 'web') {
    const authNative = require('@react-native-firebase/auth').default as () => { currentUser: { delete: () => Promise<void> } | null };
    const user = authNative().currentUser;
    if (user) await user.delete();
    return;
  }
  const user = auth.currentUser;
  if (user) await user.delete();
}
