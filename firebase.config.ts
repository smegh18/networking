import { Platform } from 'react-native';
import { initializeApp, getApps } from 'firebase/app';
import * as firebaseAuth from 'firebase/auth';
import { getAuth, initializeAuth, inMemoryPersistence, type Persistence } from 'firebase/auth';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { getDatabase } from 'firebase/database';
import { getFunctions, connectFunctionsEmulator } from 'firebase/functions';

// Replace with your Firebase project config
export const firebaseConfig = {
  apiKey: "AIzaSyAdd1tEKiTvwH96a5gfdmOsfW5bltVSnps",
  authDomain: "bbcn-networking.firebaseapp.com",
  databaseURL: "https://bbcn-networking-default-rtdb.firebaseio.com",
  projectId: "bbcn-networking",
  storageBucket: "bbcn-networking.firebasestorage.app",
  messagingSenderId: "327954628816",
  appId: "1:327954628816:web:bbdb11ca8cfe0372a29ed5",
  measurementId: "G-9F0VCYJTCX"
};

const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];

// shortcut: the SDK's public typings omit getReactNativePersistence (only the react-native build
// of @firebase/auth exports it), so it is read off the module; drop this once the typings include it.
const { getReactNativePersistence } = firebaseAuth as unknown as {
  getReactNativePersistence?: (storage: typeof AsyncStorage) => Persistence;
};

if (Platform.OS !== 'web' && !getReactNativePersistence) console.warn('firebase auth: getReactNativePersistence unavailable, using in-memory persistence');

// Initialize auth with the correct persistence behavior for the current platform.
// Native: persisted, so the database connection is signed in at start without getJsAuthToken.
const auth = Platform.OS === 'web'
  ? getAuth(app)
  : initializeAuth(app, {
      persistence: getReactNativePersistence ? getReactNativePersistence(AsyncStorage) : inMemoryPersistence,
    });

const db = getFirestore(app);
const storage = getStorage(app, `gs://${firebaseConfig.storageBucket}`);
const rtdb = getDatabase(app);
const functions = getFunctions(app, 'us-central1');

/*
if (__DEV__) {
  // Use 192.168.1.55 for testing on your physical Android device.
  const emulatorHost = Platform.OS === 'android' ? '192.168.1.55' : 'localhost';
  connectFunctionsEmulator(functions, emulatorHost, 5001);
}
*/

export { app, auth, db, storage, rtdb, functions };
