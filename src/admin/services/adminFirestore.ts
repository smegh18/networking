import {
  ref,
  get,
  set,
  update,
  remove,
  push,
  onValue,
  query,
  orderByChild,
  equalTo,
  DataSnapshot,
} from 'firebase/database';
import { rtdb, functions } from '../../../firebase.config';
import { httpsCallable } from 'firebase/functions';
import { closeAskAndReferrals } from '../../services/firebase/realtimeDb';
import { useAuthStore } from '../../stores/authStore';
import type {
  User,
  Chapter,
  Event,
  Meeting,
  Referral,
  Ad,
  Ask,
  AppNotification,
  BusinessConfig,
  Business,
  VisitorInvite,
  GameTeam,
  CategoryRequest,
} from '../../types';
import type { AdminDashboardStats } from '../types/admin';
import { APP_CONFIG_PATH, EMPTY_BUSINESS_CONFIG, normalizeBusinessConfig } from '../../services/firebase/realtimeDb';
import { DEFAULT_CHAPTER_ID, getUserChapterId } from '../../utils/chapter';
import { byMemberName } from '../hooks/useAdminUsers';
import {
  filterUsersByAdminScope,
  filterEventsByAdminScope,
  filterMeetingsByAdminScope,
  filterReferralsByAdminScope,
  filterAdsByAdminScope,
  filterAsksByAdminScope,
  filterBusinessByAdminScope,
  filterVisitorInvitesByAdminScope,
  filterCategoryRequestsByAdminScope,
} from '../utils/adminRBAC';

// ── Helpers ───────────────────────────────────────────────────────────────────

function toISO(): string {
  return new Date().toISOString();
}

/** Convert an RTDB snapshot of a hash-map into an array, injecting the key as `id` (or `uid` for users). */
function snapToArray<T>(snap: DataSnapshot, idKey: string = 'id'): T[] {
  const val = snap.val();
  if (!val) return [];
  return Object.entries(val).map(([key, data]) => ({
    ...(data as any),
    [idKey]: key,
  })) as T[];
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    promise,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]);
}

function normalizeUserChapter<T extends Partial<User>>(user: T): T {
  return { ...user, chapterId: getUserChapterId(user.chapterId) };
}

async function backfillMissingUserChapters(users: User[]): Promise<void> {
  const updates = users.reduce<Record<string, string>>((acc, user) => {
    if (!String(user.chapterId ?? '').trim()) {
      acc[`users/${user.uid}/chapterId`] = DEFAULT_CHAPTER_ID;
    }
    return acc;
  }, {});
  if (Object.keys(updates).length > 0) {
    await update(ref(rtdb), updates);
  }
}

// ── Dashboard Stats ───────────────────────────────────────────────────────────

export async function getAdminDashboardStats(
  currentUser?: User,
  isGlobalAdmin: boolean = true,
  targetChapterId?: string,
): Promise<AdminDashboardStats> {
  const TIMEOUT = 8000;

  const [
    usersSnap,
    chaptersSnap,
    eventsSnap,
    meetingsSnap,
    referralsSnap,
    adsSnap,
    asksSnap,
    businessSnap,
    visitorInvitesSnap,
    visitorInvitesLegacySnap,
  ] = await Promise.all([
    withTimeout(get(ref(rtdb, 'users')), TIMEOUT),
    withTimeout(get(ref(rtdb, 'chapters')), TIMEOUT),
    withTimeout(get(ref(rtdb, 'events')), TIMEOUT),
    withTimeout(get(ref(rtdb, 'meetings')), TIMEOUT),
    withTimeout(get(ref(rtdb, 'referrals')), TIMEOUT),
    withTimeout(get(ref(rtdb, 'ads')), TIMEOUT),
    withTimeout(get(ref(rtdb, 'asks')), TIMEOUT),
    withTimeout(get(ref(rtdb, 'business')), TIMEOUT),
    withTimeout(get(ref(rtdb, 'visitorInvites')), TIMEOUT),
    withTimeout(get(ref(rtdb, 'visitor_invites')), TIMEOUT),
  ]);

  const rawUsers = usersSnap ? snapToArray<User>(usersSnap, 'uid') : [];
  const rawChapters = chaptersSnap ? snapToArray<Chapter>(chaptersSnap) : [];
  const rawEvents = eventsSnap ? snapToArray<Event>(eventsSnap) : [];
  const rawMeetings = meetingsSnap ? snapToArray<Meeting>(meetingsSnap) : [];
  const rawReferrals = referralsSnap ? snapToArray<Referral>(referralsSnap) : [];
  const rawAds = adsSnap ? snapToArray<Ad>(adsSnap) : [];
  const rawAsks = asksSnap ? snapToArray<Ask>(asksSnap) : [];
  const rawBusiness = businessSnap ? snapToArray<Business>(businessSnap) : [];
  const rawVisitorInvites = [
    ...(visitorInvitesSnap ? snapToArray<VisitorInvite>(visitorInvitesSnap) : []),
    ...(visitorInvitesLegacySnap ? snapToArray<VisitorInvite>(visitorInvitesLegacySnap) : []),
  ];

  const today = new Date().toISOString().split('T')[0];

  const isChapterScope = Boolean(targetChapterId || (!isGlobalAdmin && currentUser?.chapterId));
  const effectiveChapterId = targetChapterId || (!isGlobalAdmin ? currentUser?.chapterId : undefined);

  if (isChapterScope && effectiveChapterId) {
    const targetChapter = rawChapters.find((c) => c.id === effectiveChapterId);
    const chapterUsers = rawUsers.filter((u) => u.chapterId === effectiveChapterId);
    const chapterUserIds = new Set(chapterUsers.map((u) => u.uid));

    const chapterEvents = rawEvents.filter(
      (e) => e.chapterId === effectiveChapterId || (e.chapterIds && e.chapterIds.includes(effectiveChapterId)),
    );
    const chapterEventIds = new Set(chapterEvents.map((e) => e.id));

    // Chapter Referrals
    const chapterReferrals = rawReferrals.filter(
      (r) => chapterUserIds.has(r.giverId) || chapterUserIds.has(r.receiverId),
    );

    // Chapter Business
    const chapterBusinessEntries = rawBusiness.filter((b) => {
      if (b.status && b.status !== 'approved') return false;
      return (
        b.chapterId === effectiveChapterId ||
        chapterUserIds.has(b.givenById) ||
        chapterUserIds.has(b.givenToId)
      );
    });
    const chapterBusinessAmount = chapterBusinessEntries.reduce(
      (sum, b) => sum + (Number(b.amount) || 0),
      0,
    );

    // Chapter B-2-B
    const chapterMeetings = rawMeetings.filter(
      (m) =>
        m.status !== 'rejected' &&
        (chapterUserIds.has(m.requesterId) || chapterUserIds.has(m.requesteeId)),
    );

    // City Business
    const chapterCity = targetChapter?.location?.city?.trim().toLowerCase();
    let cityBusiness = 0;
    if (chapterCity) {
      const cityChapters = rawChapters.filter(
        (c) => c.location?.city?.trim().toLowerCase() === chapterCity,
      );
      const cityChapterIds = new Set(cityChapters.map((c) => c.id));
      const cityUserIds = new Set(
        rawUsers
          .filter(
            (u) =>
              cityChapterIds.has(u.chapterId) ||
              u.location?.city?.trim().toLowerCase() === chapterCity,
          )
          .map((u) => u.uid),
      );
      const cityBusinessEntries = rawBusiness.filter((b) => {
        if (b.status && b.status !== 'approved') return false;
        return (
          cityChapterIds.has(b.chapterId) ||
          cityUserIds.has(b.givenById) ||
          cityUserIds.has(b.givenToId)
        );
      });
      cityBusiness = cityBusinessEntries.reduce((sum, b) => sum + (Number(b.amount) || 0), 0);
    }

    // Chapter Visitors
    const chapterVisitors = rawVisitorInvites.filter(
      (v) => chapterUserIds.has(v.inviterUid) || (v.eventId && chapterEventIds.has(v.eventId)),
    );

    // Chapter Referrals Business
    const chapterReferralBusiness = chapterBusinessEntries
      .filter((b) => b.type === 'referral' || Boolean(b.referredById))
      .reduce((sum, b) => sum + (Number(b.amount) || 0), 0);

    const activeChapterMembers = chapterUsers.filter((u) => u.isActive !== false).length;

    return {
      totalUsers: chapterUsers.length,
      totalChapters: 1,
      totalEvents: chapterEvents.length,
      totalMeetings: chapterMeetings.length,
      totalReferrals: chapterReferrals.length,
      totalAds: rawAds.filter((a) => {
        if (a.targetAudience === 'all' || a.chapterId === 'all' || a.chapterIds?.includes('all')) return true;
        if (a.chapterIds?.includes(effectiveChapterId) || a.chapterId === effectiveChapterId) return true;
        const owner = rawUsers.find((u) => u.uid === a.userId);
        return owner && owner.chapterId === effectiveChapterId;
      }).length,
      totalAsks: rawAsks.filter((a) => {
        const asker = rawUsers.find((u) => u.uid === a.askerUid);
        return asker && asker.chapterId === effectiveChapterId;
      }).length,
      activeUsers: activeChapterMembers,
      pendingReferrals: chapterReferrals.filter((r) => r.status === 'pending').length,
      completedReferrals: chapterReferrals.filter((r) => r.status === 'completed').length,
      upcomingEvents: chapterEvents.filter((e) => e.date >= today).length,
      referralTotalAmount: chapterReferralBusiness,

      totalCities: chapterCity ? 1 : 0,
      totalMembers: activeChapterMembers,
      totalBusiness: chapterBusinessAmount,
      totalB2B: chapterMeetings.length,
      totalVisitors: chapterVisitors.length,
      referralsBusiness: chapterReferralBusiness,
      cityBusiness: cityBusiness,
    };
  }

  // Global Scope Calculation - count distinct cities where chapters are active
  const uniqueCities = new Set<string>();
  rawChapters.forEach((c) => {
    let city = '';
    if (c.location) {
      if (typeof c.location === 'object' && c.location.city) {
        city = String(c.location.city).trim();
      } else if (typeof c.location === 'string') {
        const parts = (c.location as string).split(',');
        city = parts[0].trim();
      }
    }
    if (city) {
      uniqueCities.add(city.toLowerCase());
    }
  });

  const activeMembers = rawUsers.filter((u) => u.isActive !== false).length;

  const approvedBusiness = rawBusiness.filter((b) => !b.status || b.status === 'approved');
  const totalBusiness = approvedBusiness.reduce((sum, b) => sum + (Number(b.amount) || 0), 0);

  const totalB2B = rawMeetings.filter((m) => m.status !== 'rejected').length;

  const totalVisitors = rawVisitorInvites.length;

  const referralsBusiness = approvedBusiness
    .filter((b) => b.type === 'referral' || Boolean(b.referredById))
    .reduce((sum, b) => sum + (Number(b.amount) || 0), 0);

  return {
    totalUsers: rawUsers.length,
    // Active chapters only; isActive missing means active.
    totalChapters: rawChapters.filter((c) => (c as Chapter).isActive !== false).length,
    totalEvents: rawEvents.length,
    totalMeetings: rawMeetings.length,
    totalReferrals: rawReferrals.length,
    totalAds: rawAds.length,
    totalAsks: rawAsks.length,
    activeUsers: activeMembers,
    pendingReferrals: rawReferrals.filter((r) => r.status === 'pending').length,
    completedReferrals: rawReferrals.filter((r) => r.status === 'completed').length,
    upcomingEvents: rawEvents.filter((e) => e.date >= today).length,
    referralTotalAmount: referralsBusiness,

    totalCities: uniqueCities.size,
    totalMembers: activeMembers,
    totalBusiness: totalBusiness,
    totalB2B: totalB2B,
    totalVisitors: totalVisitors,
    referralsBusiness: referralsBusiness,
  };
}

// ── User Management ───────────────────────────────────────────────────────────

export async function getAllUsersAdmin(): Promise<User[]> {
  const snap = await get(ref(rtdb, 'users'));
  const users = snapToArray<User>(snap, 'uid');
  await backfillMissingUserChapters(users);
  return users.map(normalizeUserChapter).sort(byMemberName);
}

export async function getUserAdmin(uid: string): Promise<User | null> {
  const snap = await get(ref(rtdb, `users/${uid}`));
  if (!snap.exists()) return null;
  const user = normalizeUserChapter({ uid, ...snap.val() } as User);
  if (!String((snap.val() as Partial<User>).chapterId ?? '').trim()) {
    await update(ref(rtdb, `users/${uid}`), { chapterId: DEFAULT_CHAPTER_ID, updatedAt: toISO() });
  }
  return user;
}

export async function createUserAdmin(
  user: Omit<User, 'createdAt' | 'updatedAt'>,
): Promise<void> {
  const now = toISO();
  await set(ref(rtdb, `users/${user.uid}`), {
    ...dropUndefined(user),
    createdAt: now,
    updatedAt: now,
  });
}

export async function updateUserAdmin(
  uid: string,
  data: Partial<User>,
): Promise<void> {
  await update(ref(rtdb, `users/${uid}`), { ...dropUndefined(data), updatedAt: toISO() });
}

/** RTDB rejects undefined values; omitted keys leave existing data unchanged. */
function dropUndefined<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>;
}

export async function updateUserRole(
  uid: string,
  role: 'member' | 'admin' | 'superadmin',
): Promise<void> {
  await update(ref(rtdb, `users/${uid}`), { role, updatedAt: toISO() });
}

export async function deactivateUser(uid: string): Promise<void> {
  await update(ref(rtdb, `users/${uid}`), { isActive: false, updatedAt: toISO() });
}

export async function activateUser(uid: string): Promise<void> {
  await update(ref(rtdb, `users/${uid}`), { isActive: true, updatedAt: toISO() });
}

export async function deleteUserDoc(uid: string): Promise<void> {
  // Also drop the user from tournament rosters, or they keep counting in team size and splits.
  const teamsSnap = await get(ref(rtdb, 'gameTeams'));
  const updates: Record<string, unknown> = { [`users/${uid}`]: null };
  Object.entries((teamsSnap.val() || {}) as Record<string, GameTeam>).forEach(([teamId, team]) => {
    if (Array.isArray(team.memberUids) && team.memberUids.includes(uid)) {
      updates[`gameTeams/${teamId}/memberUids`] = team.memberUids.filter((m) => m !== uid);
      updates[`gameTeams/${teamId}/memberJoinedAt/${uid}`] = null;
    }
  });
  await update(ref(rtdb), updates);
}

/** Admin: link members stuck on an empty duplicate profile to their real one (dryRun only lists). */
export async function repairDuplicateProfiles(dryRun: boolean): Promise<{
  dryRun: boolean;
  matches: Array<{ stubKey: string; realKey: string; name: string; phone: string }>;
  /** Old ask-board referrals with giver/receiver stored backwards (fixed on the real run). */
  referralFixes: number;
}> {
  const callable = httpsCallable<
    { dryRun: boolean },
    { dryRun: boolean; matches: Array<{ stubKey: string; realKey: string; name: string; phone: string }>; referralFixes: number }
  >(functions, 'repairDuplicateProfiles');
  const { data } = await callable({ dryRun });
  return data;
}

export async function setPresidentCredentials(targetUid: string, password: string): Promise<void> {
  const setPresidentCredentialsCallable = httpsCallable<{ targetUid: string, password: string }, { success: boolean }>(functions, 'setPresidentCredentials');
  await setPresidentCredentialsCallable({ targetUid, password });
}

// ── Chapter CRUD ──────────────────────────────────────────────────────────────

export async function getAllChapters(): Promise<Chapter[]> {
  const [chaptersSnap, usersSnap] = await Promise.all([
    get(ref(rtdb, 'chapters')),
    get(ref(rtdb, 'users')),
  ]);

  const chapters = snapToArray<Chapter>(chaptersSnap);
  const users = snapToArray<User>(usersSnap, 'uid');

  const memberCounts: Record<string, number> = {};
  users.forEach((user) => {
    const chapterId = getUserChapterId(user.chapterId);
    if (chapterId) {
      memberCounts[chapterId] = (memberCounts[chapterId] || 0) + 1;
    }
  });

  return chapters.map((chapter) => ({
    ...chapter,
    memberCount: memberCounts[chapter.id] || 0,
  }));
}
export async function createChapter(
  chapter: Omit<Chapter, 'id' | 'createdAt'>,
): Promise<string> {
  const newRef = push(ref(rtdb, 'chapters'));
  const chapterId = newRef.key!;
  await set(newRef, { ...dropUndefined(chapter), createdAt: toISO() });

  // Req 24: Make dummy profile by default in each chapter while creating a chapter
  try {
    const dummyUid = `dummy_${chapterId}`;
    await set(ref(rtdb, `users/${dummyUid}`), {
      uid: dummyUid,
      name: `${chapter.name} Dummy Member`,
      businessName: `${chapter.name} Services`,
      businessDescription: `Default dummy member profile for ${chapter.name}`,
      businessCategory: 'Services',
      businessTags: ['Dummy Profile'],
      businessPhotos: [],
      chapterId: chapterId,
      email: `dummy.${chapterId.toLowerCase()}@bbcn.in`,
      phone: '9999999999',
      socialLinks: { instagram: '', facebook: '', whatsapp: '9999999999', linkedin: '' },
      location: chapter.location || { city: '', state: '' },
      dateOfBirth: '1990-01-01',
      language: 'en',
      biometricEnabled: false,
      role: 'member',
      leadershipRole: 'member',
      leadershipRolePoints: 0,
      isDummy: true,
      isActive: true,
      profileComplete: true,
      createdAt: toISO(),
      updatedAt: toISO(),
    });
  } catch (err) {
    console.error('Failed to create default dummy profile for chapter:', err);
  }

  return chapterId;
}

export async function updateChapter(id: string, data: Partial<Chapter>): Promise<void> {
  await update(ref(rtdb, `chapters/${id}`), dropUndefined(data));
}

export async function deleteChapter(id: string): Promise<void> {
  await remove(ref(rtdb, `chapters/${id}`));
  await syncEventsAfterChapterDelete(id);
}

async function syncEventsAfterChapterDelete(deletedChapterId: string): Promise<void> {
  const eventsSnap = await get(ref(rtdb, 'events'));
  if (!eventsSnap.exists()) return;

  const updates: Record<string, unknown> = {};
  const events = snapToArray<Event>(eventsSnap);

  events.forEach((event) => {
    const nextChapterIds = Array.from(
      new Set((event.chapterIds || []).map((chapterId) => String(chapterId || '').trim()).filter(Boolean)),
    ).filter((chapterId) => chapterId !== deletedChapterId);

    const currentChapterId = String(event.chapterId || '').trim();
    if (currentChapterId !== deletedChapterId && nextChapterIds.length === (event.chapterIds || []).length) {
      return;
    }

    updates[`events/${event.id}/chapterIds`] = nextChapterIds;
    if (nextChapterIds.length > 0) {
      updates[`events/${event.id}/chapterId`] = nextChapterIds[0];
    } else {
      // Its only audience is gone: cancel rather than widen it to every chapter (and remind everyone).
      updates[`events/${event.id}/status`] = 'cancelled';
    }
    updates[`events/${event.id}/updatedAt`] = toISO();
  });

  if (Object.keys(updates).length > 0) {
    await update(ref(rtdb), updates);
  }
}

// ── Event Management ──────────────────────────────────────────────────────────

export async function getAllEventsAdmin(): Promise<Event[]> {
  const snap = await get(ref(rtdb, 'events'));
  const items = snapToArray<Event>(snap);
  const user = useAuthStore.getState().user;
  const isChapterAdmin = user?.leadershipRole === 'president';
  const isGlobalAdmin = user?.role === 'superadmin' || (user?.role === 'admin' && !isChapterAdmin);
  const filtered = filterEventsByAdminScope(items, user, isGlobalAdmin);
  return filtered.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
}

export async function createEventAdmin(
  event: Omit<Event, 'id' | 'createdAt' | 'attendees'>,
): Promise<string> {
  const newRef = push(ref(rtdb, 'events'));
  await set(newRef, {
    ...event,
    attendees: [],
    attendanceRecords: {},
    checkedInUsers: [],
    createdAt: toISO(),
    updatedAt: toISO(),
  });
  return newRef.key!;
}

export async function updateEventAdmin(
  eventId: string,
  data: Partial<Event>,
): Promise<void> {
  const updates: Record<string, unknown> = { ...dropUndefined(data), updatedAt: toISO() };
  if (data.date !== undefined || data.time !== undefined) {
    const current = (await get(ref(rtdb, `events/${eventId}`))).val() as Event | null;
    // Rescheduled: clear sent reminders so members are reminded about the new time.
    if (current && ((data.date !== undefined && data.date !== current.date) || (data.time !== undefined && data.time !== current.time))) {
      updates.remindersSent = null;
    }
  }
  await update(ref(rtdb, `events/${eventId}`), updates);
}

export async function deleteEvent(eventId: string): Promise<void> {
  await remove(ref(rtdb, `events/${eventId}`));
}

// ── Referral Management ───────────────────────────────────────────────────────

export async function getAllReferrals(): Promise<Referral[]> {
  const snap = await get(ref(rtdb, 'referrals'));
  const items = snapToArray<Referral>(snap);
  
  const user = useAuthStore.getState().user;
  const isChapterAdmin = user?.leadershipRole === 'president';
  const isGlobalAdmin = user?.role === 'superadmin' || (user?.role === 'admin' && !isChapterAdmin);
  if (!isGlobalAdmin && user?.leadershipRole === 'president') {
    const usersSnap = await get(ref(rtdb, 'users'));
    const users = snapToArray<User>(usersSnap, 'uid');
    const filtered = filterReferralsByAdminScope(items, users, user, isGlobalAdmin);
    return filtered.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  }
  return items.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

export async function updateReferralStatusAdmin(
  referralId: string,
  status: Referral['status'],
): Promise<void> {
  await update(ref(rtdb, `referrals/${referralId}`), { status });
}

export async function updateReferralAdmin(
  referralId: string,
  data: Partial<Referral>,
): Promise<void> {
  await update(ref(rtdb, `referrals/${referralId}`), data);
}

// ── Business Transaction Management ───────────────────────────────────────────

export async function getAllBusinessTransactions(): Promise<Business[]> {
  const snap = await get(ref(rtdb, 'business'));
  const items = snapToArray<Business>(snap);
  
  const user = useAuthStore.getState().user;
  const isChapterAdmin = user?.leadershipRole === 'president';
  const isGlobalAdmin = user?.role === 'superadmin' || (user?.role === 'admin' && !isChapterAdmin);
  if (!isGlobalAdmin && user?.leadershipRole === 'president') {
    const usersSnap = await get(ref(rtdb, 'users'));
    const users = snapToArray<User>(usersSnap, 'uid');
    const filtered = filterBusinessByAdminScope(items, users, user, isGlobalAdmin);
    return filtered.sort((a: Business, b: Business) => (b.date ?? '').localeCompare(a.date ?? ''));
  }
  return items.sort((a: Business, b: Business) => (b.date ?? '').localeCompare(a.date ?? ''));
}

export async function getBusinessAdmin(id: string): Promise<Business | null> {
  const snap = await get(ref(rtdb, `business/${id}`));
  if (!snap.exists()) return null;
  return { id, ...snap.val() } as Business;
}

export async function updateBusinessAdmin(id: string, data: Partial<Business>): Promise<void> {
  const snap = await get(ref(rtdb, `business/${id}`));
  const business = snap.val() as Business | null;
  
  await update(ref(rtdb, `business/${id}`), { ...data, updatedAt: toISO() });

  if (data.status === 'approved' && business) {
    if (business.type === 'ask_board' && business.askId) {
      await closeAskAndReferrals(business.askId);
    }
    // When referral-related business is accepted/approved, mark referral as completed
    if (business.type === 'referral' && business.referralId) {
      await update(ref(rtdb, `referrals/${business.referralId}`), {
        status: 'completed',
        amount: Number(data.amount !== undefined ? data.amount : business.amount) || 0,
      });
    }
  } else if (data.status === 'rejected' && business && business.type === 'referral' && business.referralId) {
    await update(ref(rtdb, `referrals/${business.referralId}`), {
      status: 'pending',
    });
  }
}

export async function deleteBusinessTransaction(id: string): Promise<void> {
  await remove(ref(rtdb, `business/${id}`));
}

// ── Meeting Management ────────────────────────────────────────────────────────

export async function getAllMeetingsAdmin(): Promise<Meeting[]> {
  const snap = await get(ref(rtdb, 'meetings'));
  const items = snapToArray<Meeting>(snap);
  
  const user = useAuthStore.getState().user;
  const isChapterAdmin = user?.leadershipRole === 'president';
  const isGlobalAdmin = user?.role === 'superadmin' || (user?.role === 'admin' && !isChapterAdmin);
  if (!isGlobalAdmin && user?.leadershipRole === 'president') {
    const usersSnap = await get(ref(rtdb, 'users'));
    const users = snapToArray<User>(usersSnap, 'uid');
    return filterMeetingsByAdminScope(items, users, user, isGlobalAdmin);
  }
  return items;
}

// ── Visitor Invite Management ─────────────────────────────────────────────────

export async function getAllVisitorInvitesAdmin(): Promise<VisitorInvite[]> {
  // App writes visitorInvites; visitor_invites is the legacy path.
  const [snap, legacySnap] = await Promise.all([get(ref(rtdb, 'visitorInvites')), get(ref(rtdb, 'visitor_invites'))]);
  const items = [...snapToArray<VisitorInvite>(snap), ...snapToArray<VisitorInvite>(legacySnap)];
  
  const user = useAuthStore.getState().user;
  const isChapterAdmin = user?.leadershipRole === 'president';
  const isGlobalAdmin = user?.role === 'superadmin' || (user?.role === 'admin' && !isChapterAdmin);
  if (!isGlobalAdmin && user?.leadershipRole === 'president') {
    const usersSnap = await get(ref(rtdb, 'users'));
    const users = snapToArray<User>(usersSnap, 'uid');
    return filterVisitorInvitesByAdminScope(items, users, user, isGlobalAdmin);
  }
  return items;
}

// ── Ad Management ─────────────────────────────────────────────────────────────

export async function getAllAds(): Promise<Ad[]> {
  const snap = await get(ref(rtdb, 'ads'));
  const items = snapToArray<Ad>(snap);
  
  const user = useAuthStore.getState().user;
  const isChapterAdmin = user?.leadershipRole === 'president';
  const isGlobalAdmin = user?.role === 'superadmin' || (user?.role === 'admin' && !isChapterAdmin);
  if (!isGlobalAdmin && user?.leadershipRole === 'president') {
    const usersSnap = await get(ref(rtdb, 'users'));
    const users = snapToArray<User>(usersSnap, 'uid');
    return filterAdsByAdminScope(items, users, user, isGlobalAdmin);
  }
  return items;
}

export async function createAd(ad: Omit<Ad, 'id' | 'createdAt'>): Promise<string> {
  const newRef = push(ref(rtdb, 'ads'));
  await set(newRef, { ...ad, createdAt: toISO() });
  return newRef.key!;
}

export async function updateAd(adId: string, data: Partial<Ad>): Promise<void> {
  await update(ref(rtdb, `ads/${adId}`), data);
}

export async function deleteAd(adId: string): Promise<void> {
  await remove(ref(rtdb, `ads/${adId}`));
}

export async function toggleAdActive(adId: string, active: boolean): Promise<void> {
  await update(ref(rtdb, `ads/${adId}`), { active });
}

// ── Ask Management ────────────────────────────────────────────────────────────

export async function getAllAsks(): Promise<Ask[]> {
  const snap = await get(ref(rtdb, 'asks'));
  const items = snapToArray<Ask>(snap);
  
  const user = useAuthStore.getState().user;
  const isChapterAdmin = user?.leadershipRole === 'president';
  const isGlobalAdmin = user?.role === 'superadmin' || (user?.role === 'admin' && !isChapterAdmin);
  if (!isGlobalAdmin && user?.leadershipRole === 'president') {
    const usersSnap = await get(ref(rtdb, 'users'));
    const users = snapToArray<User>(usersSnap, 'uid');
    return filterAsksByAdminScope(items, users, user, isGlobalAdmin);
  }
  return items;
}

export async function deleteAsk(askId: string): Promise<void> {
  await remove(ref(rtdb, `asks/${askId}`));
}

export async function updateAskStatus(askId: string, status: 'approved' | 'rejected' | 'closed'): Promise<void> {
  await update(ref(rtdb, `asks/${askId}`), {
    status,
    updatedAt: new Date().toISOString(),
  });
}

// ── Additional Deletion Methods for Member Activity ────────────────────────────

export async function deleteReferral(referralId: string): Promise<void> {
  await remove(ref(rtdb, `referrals/${referralId}`));
}

export async function deleteMeeting(meetingId: string): Promise<void> {
  await remove(ref(rtdb, `meetings/${meetingId}`));
}

export async function removeEventAttendance(eventId: string, userId: string): Promise<void> {
  await remove(ref(rtdb, `events/${eventId}/attendanceRecords/${userId}`));
  await remove(ref(rtdb, `events/${eventId}/attendanceDetails/${userId}`));
}

// ── Notification Management ───────────────────────────────────────────────────

export async function getAllNotificationsAdmin(): Promise<AppNotification[]> {
  const snap = await get(ref(rtdb, 'notifications'));
  const items = snapToArray<AppNotification>(snap);
  return items.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

export async function sendNotificationToUser(
  userId: string,
  notification: { type: AppNotification['type']; title: string; body: string; data?: Record<string, string> },
): Promise<string> {
  const newRef = push(ref(rtdb, 'notifications'));
  await set(newRef, {
    userId,
    ...notification,
    data: notification.data || {},
    read: false,
    createdAt: toISO(),
  });
  return newRef.key!;
}

export async function sendNotificationToChapter(
  chapterId: string,
  notification: { type: AppNotification['type']; title: string; body: string; data?: Record<string, string> },
): Promise<void> {
  const president = presidentChapterScope();
  if (president && president !== chapterId) {
    throw new Error('Presidents can only notify their own chapter.');
  }
  const usersSnap = await get(ref(rtdb, 'users'));
  const users = snapToArray<User>(usersSnap, 'uid');
  const chapterUsers = users.filter((u) => u.chapterId === chapterId);
  const now = toISO();

  const updates: Record<string, any> = {};
  chapterUsers.forEach((user) => {
    const key = push(ref(rtdb, 'notifications')).key!;
    updates[`notifications/${key}`] = {
      userId: user.uid,
      ...notification,
      data: notification.data || {},
      read: false,
      createdAt: now,
    };
  });
  if (Object.keys(updates).length > 0) {
    await update(ref(rtdb), updates);
  }
}

/** A chapter president's chapter id (they may only reach their own chapter), else null. */
function presidentChapterScope(): string | null {
  const user = useAuthStore.getState().user;
  const isGlobalAdmin = user?.role === 'superadmin' || (user?.role === 'admin' && user?.leadershipRole !== 'president');
  return !isGlobalAdmin && user?.leadershipRole === 'president' ? user.chapterId || '' : null;
}

export async function sendBroadcastNotification(
  notification: { type: AppNotification['type']; title: string; body: string; data?: Record<string, string> },
): Promise<void> {
  const usersSnap = await get(ref(rtdb, 'users'));
  // A president's "everyone" means everyone in their chapter.
  const president = presidentChapterScope();
  const users = snapToArray<User>(usersSnap, 'uid').filter((u) => president === null || u.chapterId === president);
  const now = toISO();

  const updates: Record<string, any> = {};
  users.forEach((user) => {
    const key = push(ref(rtdb, 'notifications')).key!;
    updates[`notifications/${key}`] = {
      userId: user.uid,
      ...notification,
      data: notification.data || {},
      read: false,
      createdAt: now,
    };
  });
  if (Object.keys(updates).length > 0) {
    await update(ref(rtdb), updates);
  }
}

// ── Business Config Management ────────────────────────────────────────────────

export async function getBusinessConfigAdmin(): Promise<BusinessConfig> {
  const snap = await get(ref(rtdb, APP_CONFIG_PATH));
  if (!snap.exists()) {
    const usersSnap = await get(ref(rtdb, 'users'));
    if (!usersSnap.exists()) return EMPTY_BUSINESS_CONFIG;
    const users = snapToArray<User>(usersSnap, 'uid');
    const categories = Array.from(
      new Set(users.map((u) => (u.businessCategory || '').trim()).filter(Boolean)),
    );
    const popularTags = Array.from(
      new Set(users.flatMap((u) => u.businessTags || []).map((tag) => tag.trim()).filter(Boolean)),
    );
    const servicesByCategory: Record<string, string[]> = {};
    const tagsByCategory: Record<string, string[]> = {};
    users.forEach((user) => {
      const category = (user.businessCategory || '').trim();
      if (!category) return;
      const existingServices = servicesByCategory[category] || [];
      servicesByCategory[category] = Array.from(new Set([...existingServices, ...(user.services || [])])).filter(Boolean);
      const existingTags = tagsByCategory[category] || [];
      tagsByCategory[category] = Array.from(new Set([...existingTags, ...(user.businessTags || [])])).filter(Boolean);
    });
    return {
      businessCategories: categories,
      popularTags,
      servicesByCategory,
      tagsByCategory,
    };
  }
  return normalizeBusinessConfig(snap.val());
}

export async function updateBusinessConfigAdmin(data: BusinessConfig): Promise<void> {
  const popularTags = Array.from(
    new Set(Object.values(data.tagsByCategory || {}).flat()),
  );
  await set(ref(rtdb, APP_CONFIG_PATH), {
    businessCategories: data.businessCategories,
    popularTags,
    servicesByCategory: data.servicesByCategory,
    tagsByCategory: data.tagsByCategory || {},
    updatedAt: toISO(),
  });
}

// ── Category Requests Management ───────────────────────────────────────────────

export const CATEGORY_REQUESTS_PATH = 'categoryRequests';

export async function getAllCategoryRequests(): Promise<CategoryRequest[]> {
  const snap = await get(ref(rtdb, CATEGORY_REQUESTS_PATH));
  const items = snapToArray<CategoryRequest>(snap);
  
  const user = useAuthStore.getState().user;
  const isChapterAdmin = user?.leadershipRole === 'president';
  const isGlobalAdmin = user?.role === 'superadmin' || (user?.role === 'admin' && !isChapterAdmin);
  if (!isGlobalAdmin && user?.leadershipRole === 'president') {
    const usersSnap = await get(ref(rtdb, 'users'));
    const users = snapToArray<User>(usersSnap, 'uid');
    const filtered = filterCategoryRequestsByAdminScope(items, users, user, isGlobalAdmin);
    return filtered.sort((a: CategoryRequest, b: CategoryRequest) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  }
  return items.sort((a: CategoryRequest, b: CategoryRequest) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

export async function createCategoryRequest(request: Omit<CategoryRequest, 'id' | 'createdAt' | 'updatedAt'>): Promise<string> {
  const newRef = push(ref(rtdb, CATEGORY_REQUESTS_PATH));
  const now = toISO();
  await set(newRef, {
    ...request,
    createdAt: now,
    updatedAt: now,
  });
  return newRef.key!;
}

export async function updateCategoryRequest(id: string, data: Partial<CategoryRequest>): Promise<void> {
  await update(ref(rtdb, `${CATEGORY_REQUESTS_PATH}/${id}`), {
    ...data,
    updatedAt: toISO(),
  });
}

export async function deleteCategoryRequest(id: string): Promise<void> {
  await remove(ref(rtdb, `${CATEGORY_REQUESTS_PATH}/${id}`));
}

export async function getPendingCategoryRequest(category: string): Promise<CategoryRequest | null> {
  const normalizedTarget = category.trim().toLowerCase();
  const snap = await get(ref(rtdb, CATEGORY_REQUESTS_PATH));
  const items = snapToArray<CategoryRequest>(snap);
  const pendingRequest = items.find((request) => {
    const requestCategory = String(request.category ?? '').trim().toLowerCase();
    return request.status === 'pending' && requestCategory === normalizedTarget;
  });
  return pendingRequest || null;
}

// ── Real-time Listener ────────────────────────────────────────────────────────

export function subscribeToCollection<T>(
  path: string,
  callback: (items: T[]) => void,
  idKey: string = 'id',
): () => void {
  const dbRef = ref(rtdb, path);
  return onValue(dbRef, (snapshot) => {
    const items = snapToArray<T>(snapshot, idKey);
    callback(items);
  });
}
