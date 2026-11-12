import type { Location } from '../types';
import { format, isToday, isTomorrow, parseISO, differenceInDays } from 'date-fns';
import { Linking, Platform, Alert } from 'react-native';

export const normalizeText = (value: unknown): string =>
  String(value ?? '').trim();

export const normalizeTextLower = (value: unknown): string =>
  normalizeText(value).toLowerCase();

export const normalizeStringArray = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => normalizeText(item))
    .filter(Boolean);
};

export const formatDate = (dateStr: string): string => {
  const date = parseISO(dateStr);
  if (isToday(date)) return 'Today';
  if (isTomorrow(date)) return 'Tomorrow';
  return format(date, 'MMM dd, yyyy');
};

export const formatTime = (timeStr: string): string => {
  return timeStr;
};

export const formatDateTime = (dateStr: string): string => {
  const date = parseISO(dateStr);
  return format(date, 'MMM dd, yyyy • hh:mm a');
};

export const getInitials = (name: string): string => {
  if (!name) return '?';
  return name
    .split(' ')
    .map((word) => word[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
};

export const daysUntilBirthday = (dobStr: string): number => {
  const dob = parseISO(dobStr);
  const today = new Date();
  const nextBirthday = new Date(today.getFullYear(), dob.getMonth(), dob.getDate());
  if (nextBirthday < today) {
    nextBirthday.setFullYear(today.getFullYear() + 1);
  }
  return differenceInDays(nextBirthday, today);
};

export const truncateText = (text: string, maxLength: number): string => {
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength).trim() + '...';
};

export const generateId = (): string => {
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
};

export const openWhatsApp = (phone: string): string => {
  let cleaned = phone.replace(/\D/g, '');
  if (cleaned.length === 10) cleaned = '91' + cleaned;
  return `https://wa.me/${cleaned}`;
};

/** WhatsApp URL with pre-filled message. Phone can be 10-digit (assumes India +91) or with country code. */
export const openWhatsAppWithMessage = (phone: string, text: string): string => {
  let cleaned = phone.replace(/\D/g, '');
  if (cleaned.length === 10) cleaned = '91' + cleaned;
  if (Platform.OS === 'web') {
    return cleaned
      ? `https://api.whatsapp.com/send?phone=${cleaned}&text=${encodeURIComponent(text)}`
      : `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
  }
  return cleaned
    ? `whatsapp://send?phone=${cleaned}&text=${encodeURIComponent(text)}`
    : `whatsapp://send?text=${encodeURIComponent(text)}`;
};

/** WhatsApp share URL without a fixed recipient, or with an optional target phone number and message. */
export const shareToWhatsApp = (first: string, second?: string): string => {
  if (second !== undefined) {
    let cleaned = first.replace(/\D/g, '');
    if (cleaned.length === 10) cleaned = '91' + cleaned;
    if (Platform.OS === 'web') {
      return cleaned
        ? `https://api.whatsapp.com/send?phone=${cleaned}&text=${encodeURIComponent(second)}`
        : `https://api.whatsapp.com/send?text=${encodeURIComponent(second)}`;
    }
    return cleaned
      ? `whatsapp://send?phone=${cleaned}&text=${encodeURIComponent(second)}`
      : `whatsapp://send?text=${encodeURIComponent(second)}`;
  }
  if (Platform.OS === 'web') {
    return `https://api.whatsapp.com/send?text=${encodeURIComponent(first)}`;
  }
  return `whatsapp://send?text=${encodeURIComponent(first)}`;
};

/**
 * Universal WhatsApp launcher that works seamlessly on Web (desktop & mobile browser) and Native (iOS & Android).
 * Can be called as openWhatsAppShare(message) or openWhatsAppShare(phone, message).
 */
export const openWhatsAppShare = async (phoneOrText: string, maybeText?: string): Promise<boolean> => {
  let phone = '';
  let text = '';
  if (maybeText !== undefined) {
    phone = phoneOrText;
    text = maybeText;
  } else {
    text = phoneOrText;
  }

  let cleaned = (phone || '').replace(/\D/g, '');
  if (cleaned.length === 10) cleaned = '91' + cleaned;

  const encoded = encodeURIComponent(text || '');
  const webUrl = cleaned
    ? `https://api.whatsapp.com/send?phone=${cleaned}&text=${encoded}`
    : `https://api.whatsapp.com/send?text=${encoded}`;
  const nativeUrl = cleaned
    ? `whatsapp://send?phone=${cleaned}&text=${encoded}`
    : `whatsapp://send?text=${encoded}`;

  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined') {
      const opened = window.open(webUrl, '_blank', 'noopener,noreferrer');
      if (!opened) {
        window.location.href = webUrl;
      }
      return true;
    }
  }

  try {
    const supported = await Linking.canOpenURL(nativeUrl);
    if (supported) {
      await Linking.openURL(nativeUrl);
      return true;
    }
  } catch {
    // ignore and fallback
  }

  try {
    await Linking.openURL(webUrl);
    return true;
  } catch (err) {
    console.error('Failed to open WhatsApp share:', err);
    Alert.alert('Error', 'Unable to open WhatsApp on this device.');
    return false;
  }
};

/** Deep link to open an event in the app (scheme from app.json). */
export const getEventDeepLink = (eventId: string): string => {
  return `netconnect://event/${eventId}`;
};

/** Public link to open the event page on web (and deep-link into the app when supported). */
export const getEventShareLink = (eventId: string): string => {
  // Hosted web app base. This must match your Firebase Hosting site.
  return `https://bbcn-networking.web.app/event/${eventId}`;
};

export const openInstagram = (username: string): string => {
  return `https://instagram.com/${username}`;
};

export const openFacebook = (url: string): string => {
  return url.startsWith('http') ? url : `https://facebook.com/${url}`;
};

export const openLinkedIn = (url: string): string => {
  return url.startsWith('http') ? url : `https://linkedin.com/in/${url}`;
};

export const openGoogle = (url: string): string => {
  return url.startsWith('http') ? url : `https://${url}`;
};

export const openGoogleMaps = (address: string): string => {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
};

export const formatBusinessMapAddress = (
  businessAddress?: string,
  businessArea?: string,
  location?: Partial<Location>,
): string => {
  return [
    businessAddress,
    businessArea || location?.area,
    location?.city,
    location?.state,
    location?.pinCode,
  ]
    .map((part) => String(part ?? '').trim())
    .filter(Boolean)
    .filter((part, index, parts) => parts.findIndex((candidate) => candidate.toLowerCase() === part.toLowerCase()) === index)
    .join(', ');
};
