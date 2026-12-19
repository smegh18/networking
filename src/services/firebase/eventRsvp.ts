import { ref, runTransaction, update } from 'firebase/database';
import { rtdb } from '../../../firebase.config';
import type { EventAttendanceDetail } from '../../types';

/**
 * Saves one member's RSVP. Writes only that member's own entry: rewriting the whole
 * attendanceDetails map from a local copy erased other members' answers (substitutions vanished).
 * The attendees array is changed in a transaction for the same reason.
 */
export async function saveMyEventResponse(
  eventId: string,
  uid: string,
  detail: EventAttendanceDetail,
): Promise<void> {
  const attending = detail.status === 'attending';
  await runTransaction(ref(rtdb, `events/${eventId}/attendees`), (current) => {
    const list: string[] = Array.isArray(current)
      ? current.filter(Boolean)
      : current && typeof current === 'object'
        ? (Object.values(current) as string[]).filter(Boolean)
        : [];
    const has = list.includes(uid);
    if (attending && !has) return [...list, uid];
    if (!attending && has) return list.filter((id) => id !== uid);
    return undefined; // already right: no write
  });
  await update(ref(rtdb, `events/${eventId}`), {
    [`attendanceDetails/${uid}`]: detail,
    updatedAt: new Date().toISOString(),
  });
}
