// Stand-in for '@react-native-firebase/auth' in VPS test builds: the same accounts as the
// 'firebase/auth' stand-in, so the app's native sign-in path works unchanged.
import * as A from './auth';
import { httpsCallable } from './functions';

const jsAuth = A.getAuth();

function nativeUser(u: any) {
  if (!u) return null;
  return Object.assign(u, {
    linkWithCredential: (cred: any) => A.linkWithCredential(u, cred),
    updatePhoneNumber: (cred: any) => A.updatePhoneNumber(u, cred),
    // shortcut: only abandoned registrations are deleted from the app, which this callable covers.
    delete: async () => { await httpsCallable(null, 'deleteIncompleteRegistration')(); await A.signOut(); },
  });
}

const PhoneAuthState = { CODE_SENT: 'sent', AUTO_VERIFY_TIMEOUT: 'timeout', AUTO_VERIFIED: 'verified', ERROR: 'error' };

const instance = {
  get currentUser() { return nativeUser(jsAuth.currentUser); },
  onAuthStateChanged: (cb: (u: any) => void) => A.onAuthStateChanged(jsAuth, (u) => cb(nativeUser(u))),
  signOut: () => A.signOut(),
  signInWithEmailAndPassword: (email: string, password: string) =>
    A.signInWithEmailAndPassword(jsAuth, email, password).then((r) => ({ ...r, user: nativeUser(r.user) })),
  async signInWithPhoneNumber(phone: string) {
    const c = await A.signInWithPhoneNumber(jsAuth, phone);
    return { verificationId: c.verificationId, confirm: (code: string) => c.confirm(code).then((r) => ({ ...r, user: nativeUser(r.user) })) };
  },
  verifyPhoneNumber(phone: string) {
    const sent = A.signInWithPhoneNumber(jsAuth, phone); // sends the code; linking happens on confirm
    return {
      on(_event: string, next: (s: any) => void, error?: (e: unknown) => void) {
        sent.then((c) => next({ state: PhoneAuthState.CODE_SENT, verificationId: c.verificationId }),
          (e) => (error ? error(e) : next({ state: PhoneAuthState.ERROR, error: e })));
        return this;
      },
    };
  },
};

function auth() { return instance; }
auth.PhoneAuthState = PhoneAuthState;
auth.PhoneAuthProvider = A.PhoneAuthProvider;

export default auth;
export const PhoneAuthProvider = A.PhoneAuthProvider;
export const getAuth = () => instance;
