import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithPhoneNumber,
  RecaptchaVerifier,
  ConfirmationResult,
} from 'firebase/auth';
import { firebaseConfig } from '../../../firebase.config';

const SECONDARY_APP_NAME = 'NetConnectAdminSecondary';

export function getSecondaryAuth() {
  const apps = getApps();
  let secondaryApp = apps.find(app => app.name === SECONDARY_APP_NAME);
  
  if (!secondaryApp) {
    secondaryApp = initializeApp(firebaseConfig, SECONDARY_APP_NAME);
  }
  
  return getAuth(secondaryApp);
}

export function createAdminRecaptchaVerifier(containerId: string): RecaptchaVerifier {
  const auth = getSecondaryAuth();
  return new RecaptchaVerifier(auth, containerId, {
    size: 'invisible',
  });
}

export async function sendAdminPhoneOtp(
  phoneE164: string,
  verifier: RecaptchaVerifier
): Promise<ConfirmationResult> {
  const auth = getSecondaryAuth();
  return await signInWithPhoneNumber(auth, phoneE164, verifier);
}

export async function confirmAdminPhoneOtpAndCleanup(
  confirmationResult: ConfirmationResult,
  otpCode: string
): Promise<void> {
  // Confirm the OTP
  const cred = await confirmationResult.confirm(otpCode);
  
  // The temporary user is now signed in to the secondary Auth instance.
  // We immediately delete this temporary user so the phone number becomes
  // available to be attached to the actual user profile.
  if (cred.user) {
    await cred.user.delete();
  }
}
