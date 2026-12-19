import { createCollectionItem, updateRecord } from './firebase/realtimeDb';
import { createAppNotification } from '../utils/notifications';
import { useAuthStore } from '../stores/authStore';
import type { ContentReport, User } from '../types';

/** Saves the report and tells every admin. `members` is the directory (it carries each member's role). */
export async function submitReport(
  report: Pick<ContentReport, 'targetType' | 'targetId' | 'targetUid' | 'targetName' | 'reason'>,
  members: User[],
): Promise<void> {
  const me = useAuthStore.getState().user;
  if (!me?.uid) throw new Error('Sign in required.');
  await createCollectionItem('reports', {
    ...report,
    reporterUid: me.uid,
    status: 'open',
    createdAt: new Date().toISOString(),
  });
  await Promise.all(
    members
      .filter((m) => m.role === 'admin' || m.role === 'superadmin')
      .map((m) => createAppNotification({
        userId: m.uid,
        type: 'system',
        title: 'New content report',
        body: `${report.targetName}: ${report.reason}. Review it in Admin > Reports.`,
      })),
  );
}

/** Blocking hides the member's asks and listing for me only. `name` null unblocks. */
export async function setMemberBlocked(uid: string, name: string | null): Promise<void> {
  const me = useAuthStore.getState().user;
  if (!me?.uid) throw new Error('Sign in required.');
  await updateRecord(`users/${me.uid}/blockedUids`, { [uid]: name });
  const { user, setUser } = useAuthStore.getState();
  if (user?.uid !== me.uid) return; // signed out or switched while saving
  const blockedUids = { ...user.blockedUids };
  if (name === null) delete blockedUids[uid];
  else blockedUids[uid] = name;
  setUser({ ...user, blockedUids });
}
