// Stand-in for 'firebase/auth' backed by the self-hosted server (phone OTP via Fast2SMS).
import { api, getToken, loadToken, setToken } from './client';

type Profile = { uid: string; phoneNumber?: string; email?: string; displayName?: string };
type Listener = (user: VpsUser | null) => void;

class VpsUser {
  uid: string;
  phoneNumber: string | null;
  email: string | null;
  displayName: string | null;
  providerData: { providerId: string }[];
  constructor(p: Profile) {
    this.uid = p.uid;
    this.phoneNumber = p.phoneNumber || null;
    this.email = p.email || null;
    this.displayName = p.displayName || null;
    this.providerData = [
      ...(this.phoneNumber ? [{ providerId: 'phone' }] : []),
      ...(this.email ? [{ providerId: 'password' }] : []),
    ];
  }
  async getIdToken() { return getToken() || ''; }
  async getIdTokenResult() { return { token: getToken() || '', claims: {} }; }
  async reload() { await refreshProfile(); }
  toJSON() { return { uid: this.uid, phoneNumber: this.phoneNumber, email: this.email }; }
}

const listeners = new Set<Listener>();
const authObj: any = {
  currentUser: null as VpsUser | null,
  authStateReady: () => ready,
  onAuthStateChanged: (cb: Listener) => onAuthStateChanged(authObj, cb),
  signOut: () => signOut(authObj),
};

function setUser(u: VpsUser | null) {
  authObj.currentUser = u;
  listeners.forEach((l) => l(u));
  authListeners.forEach((l) => l());
}
/** Lets the database stand-in reopen live listeners with the new token. */
export const authListeners = new Set<() => void>();

async function refreshProfile() {
  const { json } = await api('/auth/me');
  authObj.currentUser = new VpsUser(json);
}

const ready: Promise<void> = (async () => {
  if (!(await loadToken())) return;
  try {
    const { json } = await api('/auth/me');
    authObj.currentUser = new VpsUser(json);
  } catch (e: any) {
    if (e.status === 401) await setToken(null);
  }
})();

async function finishSignIn(json: { token: string }) {
  await setToken(json.token);
  const { json: me } = await api('/auth/me');
  const user = new VpsUser(me);
  setUser(user);
  return { user, providerId: null, operationType: 'signIn' };
}

export const getAuth = () => authObj;
export const initializeAuth = () => authObj;
export const inMemoryPersistence = { type: 'NONE' };
export const browserLocalPersistence = { type: 'LOCAL' };

export function onAuthStateChanged(_auth: unknown, cb: Listener | { next: Listener }) {
  const fn: Listener = typeof cb === 'function' ? cb : (u) => cb.next(u);
  listeners.add(fn);
  ready.then(() => listeners.has(fn) && fn(authObj.currentUser));
  return () => { listeners.delete(fn); };
}

/** No captcha: the server rate-limits OTP sends per number instead. */
export class RecaptchaVerifier {
  type = 'recaptcha';
  constructor(..._args: unknown[]) {}
  render() { return Promise.resolve(0); }
  verify() { return Promise.resolve(''); }
  clear() {}
}

export const PhoneAuthProvider = {
  PROVIDER_ID: 'phone',
  credential: (verificationId: string, verificationCode: string) =>
    ({ providerId: 'phone', verificationId, verificationCode }),
};

export async function signInWithPhoneNumber(_auth: unknown, phoneNumber: string, _verifier?: unknown) {
  const { json } = await api('/auth/otp/send', { method: 'POST', body: { phone: phoneNumber } }, 'auth/');
  const phone = json.phone as string;
  return {
    verificationId: phone,
    confirm: async (code: string) => {
      const { json: r } = await api('/auth/otp/verify', { method: 'POST', body: { phone, code } }, 'auth/');
      return finishSignIn(r);
    },
  };
}

async function linkPhone(cred: { verificationId: string; verificationCode: string }) {
  const { json } = await api('/auth/otp/verify',
    { method: 'POST', body: { phone: cred.verificationId, code: cred.verificationCode, link: true } }, 'auth/');
  return finishSignIn(json);
}
export const linkWithCredential = (_user: unknown, cred: any) => linkPhone(cred);
export const updatePhoneNumber = async (_user: unknown, cred: any) => { await linkPhone(cred); };
export const signInWithCredential = (_auth: unknown, cred: any) =>
  api('/auth/otp/verify', { method: 'POST', body: { phone: cred.verificationId, code: cred.verificationCode } }, 'auth/')
    .then(({ json }) => finishSignIn(json));

export async function signInWithCustomToken(_auth: unknown, token: string) {
  const { json } = await api('/auth/custom', { method: 'POST', body: { token } }, 'auth/');
  return finishSignIn(json);
}

export async function signInWithEmailAndPassword(_auth: unknown, email: string, password: string) {
  const { json } = await api('/auth/password', { method: 'POST', body: { email, password } }, 'auth/');
  return finishSignIn(json);
}

export async function signOut(_auth?: unknown) {
  await setToken(null);
  setUser(null);
}
