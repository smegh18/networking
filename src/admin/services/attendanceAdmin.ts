import { get, ref, remove, update } from 'firebase/database';
import { rtdb } from '../../../firebase.config';
import type { Event, EventCheckInRecord, EventCheckInSource, EventCheckInStatus, User, VisitorInvite } from '../../types';

const PHONE_DIGITS = /\D/g;
export type AttendanceUserIdentity = Pick<User, 'uid' | 'name' | 'phone' | 'email'>;

const LATE_THRESHOLD_MINUTES = 15;

/** Accepts "07:30", "7:30", "10:00 AM", "7:30pm". Returns null when unparseable. */
export function getEventStartMs(event: Pick<Event, 'date' | 'time'>): number | null {
  const datePart = String(event.date || '').split('T')[0];
  const m = String(event.time || '').trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]\.?m\.?)?$/i);
  if (!datePart || !m) return null;
  let hours = Number(m[1]);
  const minutes = Number(m[2]);
  const meridiem = m[3]?.[0].toLowerCase();
  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    hours = (hours % 12) + (meridiem === 'p' ? 12 : 0);
  }
  if (hours > 23 || minutes > 59) return null;
  const hh = String(hours).padStart(2, '0');
  const mm = String(minutes).padStart(2, '0');
  // shortcut: parsed in device-local time; correct while admins/members are in IST.
  const ms = new Date(`${datePart}T${hh}:${mm}:00`).getTime();
  return Number.isNaN(ms) ? null : ms;
}

export function computeStatusFromRecordedAt(event: Event, recordedAtIso: string): EventCheckInStatus {
  const startMs = getEventStartMs(event);
  const recordedMs = new Date(recordedAtIso).getTime();
  if (!startMs || Number.isNaN(recordedMs)) return 'present';
  const diff = recordedMs - startMs;
  return diff > LATE_THRESHOLD_MINUTES * 60 * 1000 ? 'late' : 'present';
}

const normalizePhone = (value: string | null | undefined): string =>
  String(value ?? '').replace(PHONE_DIGITS, '');

const normalizeEmail = (value: string | null | undefined): string =>
  String(value ?? '').trim().toLowerCase();

function getPhoneTail(value: string | null | undefined): string {
  const digits = normalizePhone(value);
  return digits.length > 10 ? digits.slice(-10) : digits;
}

function parseScannerPayload(rawValue: string): { eventId?: string; userId?: string; value: string } {
  const value = rawValue.trim();
  const attendanceMatch = value.match(/^netconnect:attendance:([^:]+):([^:]+)$/i);
  if (attendanceMatch) {
    return { eventId: attendanceMatch[1], userId: attendanceMatch[2], value };
  }

  const userMatch = value.match(/^netconnect:user:([^:]+)$/i);
  if (userMatch) {
    return { userId: userMatch[1], value };
  }

  return { value };
}

export function formatAttendanceLocalInput(value?: string): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (num: number) => String(num).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function parseAttendanceLocalInput(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function formatAttendanceDisplay(value?: string): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function resolveScannedUser(
  users: User[],
  rawValue: string,
  eventId?: string,
): User | null {
  const parsed = parseScannerPayload(rawValue);
  const normalizedValue = parsed.userId ?? parsed.value;
  const normalizedEmail = normalizeEmail(normalizedValue);
  const phoneTail = getPhoneTail(normalizedValue);

  if (parsed.eventId && eventId && parsed.eventId !== eventId) {
    return null;
  }

  return users.find((user) => {
    if (parsed.userId && user.uid === parsed.userId) return true;
    if (user.uid === normalizedValue) return true;
    if (normalizedEmail && normalizeEmail(user.email) === normalizedEmail) return true;
    if (phoneTail && getPhoneTail(user.phone) === phoneTail) return true;
    return false;
  }) ?? null;
}

export async function saveEventCheckInRecord(args: {
  eventId: string;
  user: AttendanceUserIdentity;
  status: EventCheckInStatus;
  recordedAt: string;
  source: EventCheckInSource;
  updatedBy?: string;
  hasBadge?: boolean;
  hasDressCode?: boolean;
  isSubstitute?: boolean;
  substituteName?: string;
}): Promise<EventCheckInRecord> {
  const snap = await get(ref(rtdb, `events/${args.eventId}`));
  if (!snap.exists()) {
    throw new Error('Event not found.');
  }

  const event = { id: args.eventId, ...(snap.val() as Omit<Event, 'id'>) } as Event;
  const normalizedStatus: EventCheckInStatus =
    args.status === 'absent' ? 'absent' : computeStatusFromRecordedAt(event, args.recordedAt);

  const checkedIn = new Set(event.checkedInUsers || []);
  if (normalizedStatus === 'present' || normalizedStatus === 'late') {
    checkedIn.add(args.user.uid);
  } else {
    checkedIn.delete(args.user.uid);
  }

  const now = new Date().toISOString();
  const nextRecord: EventCheckInRecord = {
    ...(event.attendanceRecords?.[args.user.uid] || {}),
    status: normalizedStatus,
    recordedAt: args.recordedAt,
    updatedAt: now,
    source: args.source,
    updatedBy: args.updatedBy,
    userName: args.user.name,
    userPhone: args.user.phone,
    userEmail: args.user.email,
    ...(typeof args.hasBadge === 'boolean' ? { hasBadge: args.hasBadge } : {}),
    ...(typeof args.hasDressCode === 'boolean' ? { hasDressCode: args.hasDressCode } : {}),
    ...(typeof args.isSubstitute === 'boolean' ? { isSubstitute: args.isSubstitute } : {}),
    ...(args.substituteName ? { substituteName: args.substituteName } : {}),
  };

  await update(ref(rtdb, `events/${args.eventId}`), {
    attendanceRecords: {
      ...(event.attendanceRecords || {}),
      [args.user.uid]: nextRecord,
    },
    checkedInUsers: Array.from(checkedIn),
    updatedAt: now,
  });

  return nextRecord;
}

/** Admin marks an invited visitor as attended (only 'attended' visitors earn tournament points). */
export async function setVisitorAttended(inviteId: string, attended: boolean, adminUid?: string): Promise<void> {
  if (!rtdb) throw new Error('Realtime Database not initialized');
  await update(ref(rtdb, `visitorInvites/${inviteId}`), {
    status: attended ? 'attended' : 'accepted',
    attendedMarkedBy: attended ? adminUid || null : null,
    updatedAt: new Date().toISOString(),
  });
}

/** Admin correction of a visitor's details. */
export async function updateVisitorInvite(
  inviteId: string,
  data: Pick<VisitorInvite, 'name' | 'businessName' | 'contactNumber' | 'email'>,
): Promise<void> {
  if (!rtdb) throw new Error('Realtime Database not initialized');
  await update(ref(rtdb, `visitorInvites/${inviteId}`), { ...data, updatedAt: new Date().toISOString() });
}

export async function deleteVisitorInvite(inviteId: string): Promise<void> {
  if (!rtdb) throw new Error('Realtime Database not initialized');
  await remove(ref(rtdb, `visitorInvites/${inviteId}`));
}
