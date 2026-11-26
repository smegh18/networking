import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, type AppStateStatus } from 'react-native';
import type { User } from '../../types';
import { needsDirectoryFetch } from '../../utils/memberData';
import { fetchRecord, mapSnapshotToArray, subscribeToCollection } from './realtimeDb';

const DIRECTORY_PATH = 'directory';
const DIRECTORY_VERSION_PATH = 'meta/versions/directory';
const CACHE_KEY = 'netconnect_directory_v1';

type DirectoryMap = Record<string, object>;
interface CachedDirectory {
  version: number;
  data: DirectoryMap;
}

const subscribers = new Set<(users: User[]) => void>();
let current: User[] | null = null;
let cachedVersion: number | null = null;
let appStateSub: { remove: () => void } | null = null;
let fallbackUnsub: (() => void) | null = null;
let inFlight: Promise<void> | null = null;
let warned = false;
let errorWarned = false;
let usingFallback = false;

function emit(users: User[]) {
  current = users;
  subscribers.forEach((cb) => cb(users));
}

async function readCache(): Promise<CachedDirectory | null> {
  try {
    const raw = await AsyncStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.version !== 'number' || !parsed.data || typeof parsed.data !== 'object') return null;
    return parsed as CachedDirectory;
  } catch {
    return null;
  }
}

function startFallback() {
  if (fallbackUnsub || subscribers.size === 0) return;
  usingFallback = true;
  if (!warned) {
    warned = true;
    console.warn('directory unavailable, falling back to users');
  }
  fallbackUnsub = subscribeToCollection<User>('users', emit, 'uid');
}

async function check(): Promise<void> {
  try {
    if (current === null) {
      const cache = await readCache();
      if (cache) {
        cachedVersion = cache.version;
        emit(mapSnapshotToArray<User>(cache.data, 'uid'));
      }
    }
    const serverVersion = await fetchRecord<number>(DIRECTORY_VERSION_PATH);
    if (!needsDirectoryFetch(cachedVersion, serverVersion)) return;
    const data = await fetchRecord<DirectoryMap>(DIRECTORY_PATH);
    if (!data || Object.keys(data).length === 0) {
      if (current === null || usingFallback) startFallback();
      return;
    }
    fallbackUnsub?.();
    fallbackUnsub = null;
    usingFallback = false;
    emit(mapSnapshotToArray<User>(data, 'uid'));
    if (typeof serverVersion === 'number') {
      cachedVersion = serverVersion;
      AsyncStorage.setItem(CACHE_KEY, JSON.stringify({ version: serverVersion, data })).catch(() => {});
    }
  } catch (error) {
    if (!errorWarned) {
      errorWarned = true;
      console.warn('directory check failed', error);
    }
    if (current === null || usingFallback) startFallback();
  }
}

// Concurrent callers share one in-flight check.
export function refreshDirectory(): Promise<void> {
  if (!inFlight) {
    inFlight = check().finally(() => {
      inFlight = null;
    });
  }
  return inFlight;
}

export function subscribeDirectory(onData: (users: User[]) => void): () => void {
  subscribers.add(onData);
  if (current !== null) onData(current);
  if (subscribers.size === 1) {
    appStateSub = AppState.addEventListener('change', (s: AppStateStatus) => {
      if (s === 'active') refreshDirectory();
    });
  }
  refreshDirectory();

  return () => {
    subscribers.delete(onData);
    if (subscribers.size > 0) return;
    appStateSub?.remove();
    appStateSub = null;
    fallbackUnsub?.();
    fallbackUnsub = null;
  };
}
