const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Test builds against the self-hosted backend: EXPO_PUBLIC_BACKEND_URL swaps the Firebase SDKs
// for src/vps/* (web and the VPS test APK; builds without it are untouched).
if (process.env.EXPO_PUBLIC_BACKEND_URL) {
  const vps = (f) => path.join(__dirname, 'src', 'vps', f);
  const swap = {
    'firebase/app': vps('app.ts'),
    'firebase/firestore': vps('app.ts'),
    'firebase/auth': vps('auth.ts'),
    'firebase/database': vps('database.ts'),
    'firebase/functions': vps('functions.ts'),
    'firebase/storage': vps('storage.ts'),
    '@react-native-firebase/auth': vps('rnfb-auth.ts'),
  };
  config.resolver.resolveRequest = (context, moduleName, platform) => {
    if (swap[moduleName]) return { type: 'sourceFile', filePath: swap[moduleName] };
    return context.resolveRequest(context, moduleName, platform);
  };
}

module.exports = config;
