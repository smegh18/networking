import { Linking } from 'react-native';
import Constants from 'expo-constants';

// Hosted from public/ (copied into dist by `expo export`), so the text can change without an app release.
const SITE = 'https://bbcn-networking.web.app';
const SUPPORT_EMAIL = 'bbcndevteam@gmail.com';
export const APP_VERSION = Constants.expoConfig?.version ?? '';

const open = (url: string) => {
  Linking.openURL(url).catch((err) => console.warn('open link failed', err));
};

export const openPrivacyPolicy = () => open(`${SITE}/privacy.html`);
export const openTerms = () => open(`${SITE}/terms.html`);
export const openSupport = () => open(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('Brahmin Connect support')}`);
