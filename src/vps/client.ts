// Shared plumbing for the self-hosted backend stand-ins (src/vps/*). Only bundled into builds
// made with EXPO_PUBLIC_BACKEND_URL set (see metro.config.js); production keeps the Firebase SDK.
import AsyncStorage from '@react-native-async-storage/async-storage';

export const BASE = String(process.env.EXPO_PUBLIC_BACKEND_URL || '').replace(/\/$/, '');
const TOKEN_KEY = 'netconnect_vps_token';

let token: string | null = null;
export const getToken = () => token;
export async function loadToken() {
  token = await AsyncStorage.getItem(TOKEN_KEY);
  return token;
}
export async function setToken(t: string | null) {
  token = t;
  if (t) await AsyncStorage.setItem(TOKEN_KEY, t);
  else await AsyncStorage.removeItem(TOKEN_KEY);
}

export class BackendError extends Error {
  code: string;
  status: number;
  details?: unknown;
  constructor(code: string, message: string, status: number, details?: unknown) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

/** JSON request to the backend. `prefix` turns server error codes into Firebase-style ones. */
export async function api(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}, prefix = '') {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: init.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch (e) {
    throw new BackendError(`${prefix}unavailable`, 'Network error. Check your connection.', 0);
  }
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = json?.error;
    const code = typeof err === 'object' ? err.code || err.status : res.status === 401 ? 'permission-denied' : 'internal';
    const message = typeof err === 'object' ? err.message : String(err || res.statusText);
    throw new BackendError(`${prefix}${code}`, message, res.status, typeof err === 'object' ? err.details : undefined);
  }
  return { json, res };
}
