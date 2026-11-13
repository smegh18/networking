import { push, ref, set } from 'firebase/database';
import { rtdb } from '../../firebase.config';
import type { AppNotification } from '../types';

interface CreateNotificationInput {
  userId: string;
  type: AppNotification['type'];
  title: string;
  body: string;
  data?: Record<string, string>;
  createdAt?: string;
}

export async function createAppNotification({
  userId,
  type,
  title,
  body,
  data,
  createdAt,
}: CreateNotificationInput): Promise<string> {
  // Never throws: callers notify after saving the real record, and a failed notification
  // used to surface as "save failed", so users resubmitted and duplicates scored twice.
  try {
    const notifRef = push(ref(rtdb, 'notifications'));
    await set(notifRef, {
      userId,
      type,
      title,
      body,
      data: data || {},
      read: false,
      createdAt: createdAt || new Date().toISOString(),
    });
    return notifRef.key || '';
  } catch (err) {
    console.warn('createAppNotification failed', err);
    return '';
  }
}
