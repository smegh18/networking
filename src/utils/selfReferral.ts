import { Alert, Platform } from 'react-native';

const nameKey = (v?: string | null) => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const phoneKey = (v?: string | null) => String(v ?? '').replace(/\D/g, '').slice(-10);

/** True when the referral contact is the giver: both name and phone (last 10 digits) match. */
export function isSelfReferral(
  contact: { name?: string | null; phone?: string | null },
  self: { name?: string | null; phone?: string | null } | null | undefined,
): boolean {
  if (!self) return false;
  const name = nameKey(contact.name);
  const phone = phoneKey(contact.phone);
  return !!name && !!phone && name === nameKey(self.name) && phone === phoneKey(self.phone);
}

/** Shown instead of submitting; Alert.alert does nothing on web, so use window.alert there. */
export function showSelfReferralDialog(): void {
  const title = 'Not allowed';
  const message = "You can't submit yourself as referral.";
  if (Platform.OS === 'web' && typeof window !== 'undefined') window.alert(`${title}\n\n${message}`);
  else Alert.alert(title, message);
}
