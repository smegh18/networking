import { get, ref, push, update, runTransaction } from 'firebase/database';
import { rtdb } from '../../firebase.config';
import type { Event, User } from '../types';

export interface ReminderWindow {
  key: '24h' | '12h' | '6h' | '3h' | '1h' | '30m' | '15m';
  label: string;
  durationMs: number;
  toleranceMs: number; // Max lookback window so we don't spam if a reminder interval was skipped
}

export const REMINDER_WINDOWS: ReminderWindow[] = [
  { key: '24h', label: 'in 24 Hours', durationMs: 24 * 60 * 60 * 1000, toleranceMs: 35 * 60 * 1000 },
  { key: '12h', label: 'in 12 Hours', durationMs: 12 * 60 * 60 * 1000, toleranceMs: 30 * 60 * 1000 },
  { key: '6h', label: 'in 6 Hours', durationMs: 6 * 60 * 60 * 1000, toleranceMs: 25 * 60 * 1000 },
  { key: '3h', label: 'in 3 Hours', durationMs: 3 * 60 * 60 * 1000, toleranceMs: 20 * 60 * 1000 },
  { key: '1h', label: 'in 1 Hour', durationMs: 1 * 60 * 60 * 1000, toleranceMs: 15 * 60 * 1000 },
  { key: '30m', label: 'in 30 Minutes', durationMs: 30 * 60 * 1000, toleranceMs: 10 * 60 * 1000 },
  { key: '15m', label: 'in 15 Minutes', durationMs: 15 * 60 * 1000, toleranceMs: 10 * 60 * 1000 },
];

/**
 * Parses event date (YYYY-MM-DD) and time (e.g. "10:30 AM" or "18:00") into a Date timestamp.
 */
export function getEventStartTime(event: Event): number | null {
  if (!event.date) return null;
  const dateStr = event.date.includes('T') ? event.date.split('T')[0] : event.date;
  const parts = dateStr.split('-');
  if (parts.length !== 3) return null;

  const [y, m, d] = parts.map(Number);
  const dateObj = new Date(y, m - 1, d);

  if (event.time) {
    const match = event.time.match(/(\d+):(\d+)\s*(AM|PM)?/i);
    if (match) {
      let hours = parseInt(match[1], 10);
      const mins = parseInt(match[2], 10);
      const ampm = match[3] ? match[3].toUpperCase() : null;
      if (ampm === 'PM' && hours < 12) hours += 12;
      if (ampm === 'AM' && hours === 12) hours = 0;
      dateObj.setHours(hours, mins, 0, 0);
    } else {
      dateObj.setHours(9, 0, 0, 0); // Default morning event
    }
  } else {
    dateObj.setHours(9, 0, 0, 0);
  }

  return dateObj.getTime();
}

/**
 * Evaluates upcoming events and triggers notifications at:
 * 24h, 12h, 6h, 3h, 1h, 30m, 15m
 */
export async function checkAndDispatchEventReminders(): Promise<number> {
  if (!rtdb) return 0;

  try {
    const [eventsSnap, usersSnap] = await Promise.all([
      get(ref(rtdb, 'events')),
      get(ref(rtdb, 'users')),
    ]);

    if (!eventsSnap.exists() || !usersSnap.exists()) return 0;

    const eventsVal = eventsSnap.val() || {};
    const usersVal = usersSnap.val() || {};
    const now = Date.now();
    let sentCount = 0;

    const allUsers: User[] = Object.keys(usersVal).map((k) => ({ ...usersVal[k], uid: k }));

    for (const eventId of Object.keys(eventsVal)) {
      const event: Event = { ...eventsVal[eventId], id: eventId };

      // Only published/approved events get reminders
      if (event.status === 'pending' || event.status === 'cancelled') continue;

      const startTime = getEventStartTime(event);
      if (!startTime) continue;

      const timeUntil = startTime - now;

      // Event already passed
      if (timeUntil < 0) continue;

      const remindersSent = event.remindersSent || {};

      for (const window of REMINDER_WINDOWS) {
        // Check if within window
        const inWindow = timeUntil <= window.durationMs && timeUntil > window.durationMs - window.toleranceMs;
        if (inWindow && !remindersSent[window.key]) {
          // Claim atomically: every member's app (and the server) runs this check.
          const claim = await runTransaction(
            ref(rtdb, `events/${event.id}/remindersSent/${window.key}`),
            (current) => (current ? undefined : true),
          );
          if (!claim.committed) continue;
          // Identify recipient users
          const targetChapterIds = event.chapterIds && event.chapterIds.length > 0
            ? event.chapterIds
            : event.chapterId
            ? [event.chapterId]
            : ['all'];

          const isUniversal = targetChapterIds.includes('all');
          const recipients = allUsers.filter((u) => {
            if (!u.isActive && u.isActive !== undefined) return false;
            if (isUniversal) return true;
            return u.chapterId && targetChapterIds.includes(u.chapterId);
          });

          // Dispatch notifications
          const updates: Record<string, any> = {};
          const notificationTime = new Date().toISOString();

          for (const recipient of recipients) {
            const notifKey = push(ref(rtdb, 'notifications')).key;
            if (notifKey) {
              updates[`notifications/${notifKey}`] = {
                id: notifKey,
                userId: recipient.uid,
                type: 'event',
                title: `Reminder: ${event.title} ${window.label}!`,
                body: `${event.title} starts ${window.label.toLowerCase()} at ${event.location || 'BBCN'}. Please be prepared!`,
                data: { eventId: event.id, screen: 'EventDetail' },
                read: false,
                createdAt: notificationTime,
              };
            }
          }

          await update(ref(rtdb), updates);
          sentCount++;
        }
      }
    }

    return sentCount;
  } catch (err) {
    console.warn('[checkAndDispatchEventReminders] Error checking event reminders:', err);
    return 0;
  }
}
