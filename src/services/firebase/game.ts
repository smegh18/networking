import { get, ref, push, update, remove, runTransaction } from 'firebase/database';
import { httpsCallable } from 'firebase/functions';
import { functions, rtdb } from '../../../firebase.config';
import type {
  GameTournament,
  GameTeam,
  GameTwist,
  GameTwistEntry,
  GameMiscPointsEvent,
  User,
} from '../../types';

export const JAY_THAKAR_EMAIL = 'bbcndevteam@gmail.com';
export const JAY_THAKAR_NAME = 'Jay Thakar';

/**
 * Fetch active game tournament or create a default one if none exists.
 */
export async function getActiveGameTournament(): Promise<GameTournament> {
  const defaultDeadline = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  if (!rtdb) {
    return {
      id: 'bbcn_cup_2026',
      name: 'BBCN Premier League 2026',
      status: 'active',
      weeklyEliminationDeadline: defaultDeadline,
      rules: 'Weekly elimination of lowest score team. Points earned from B2B, Referrals, Visitors, and Twists.',
      createdAt: new Date().toISOString(),
    };
  }

  const snap = await get(ref(rtdb, 'gameTournaments'));
  if (snap.exists()) {
    const val = snap.val();
    const list: GameTournament[] = Object.keys(val).map((k) => ({ ...val[k], id: k }));
    const active = list.find((t) => t.status === 'active') || list[0];
    if (active) return active;
  }

  // Create initial default tournament
  const newId = 'bbcn_cup_2026';
  const initialTournament: GameTournament = {
    id: newId,
    name: 'BBCN Premier League 2026',
    status: 'active',
    weeklyEliminationDeadline: defaultDeadline,
    rules: 'Weekly elimination of lowest scoring team. Eliminated members distributed across remaining teams.',
    createdAt: new Date().toISOString(),
  };

  await update(ref(rtdb, `gameTournaments/${newId}`), initialTournament);
  return initialTournament;
}

export async function updateGameTournament(
  tournamentId: string,
  updates: Partial<GameTournament>
): Promise<void> {
  if (!rtdb) return;
  await update(ref(rtdb, `gameTournaments/${tournamentId}`), updates);
}

/**
 * Assign a single commissioner across multiple teams (Item 35).
 */
export async function assignCommissionerToTeams(
  commissionerUid: string,
  teamIds: string[]
): Promise<void> {
  if (!rtdb) return;

  const updates: Record<string, any> = {};

  // Update user's commissionerTeamIds
  updates[`users/${commissionerUid}/gameRole`] = 'commissioner';
  updates[`users/${commissionerUid}/commissionerTeamIds`] = teamIds;

  // Update each team's commissionerUid
  for (const teamId of teamIds) {
    updates[`gameTeams/${teamId}/commissionerUid`] = commissionerUid;
  }

  await update(ref(rtdb), updates);
}

/**
 * Assign members to a tournament team.
 * Reassigns any member who was in another team and updates both team and user records.
 */
export async function assignMembersToTeam(
  teamId: string,
  memberUids: string[]
): Promise<void> {
  if (!rtdb) throw new Error('Realtime Database not initialized');

  const [teamsSnap, teamSnap, usersSnap] = await Promise.all([
    get(ref(rtdb, 'gameTeams')),
    get(ref(rtdb, `gameTeams/${teamId}`)),
    get(ref(rtdb, 'users')),
  ]);

  if (!teamSnap.exists()) throw new Error('Target team not found');

  const updates: Record<string, any> = {};
  const allTeamsVal = teamsSnap.exists() ? teamsSnap.val() : {};
  const allUsersVal = usersSnap.exists() ? usersSnap.val() : {};
  const nowIso = new Date().toISOString();

  // For every other team, if any memberUid is in their memberUids, remove it
  Object.keys(allTeamsVal).forEach((otherTeamId) => {
    if (otherTeamId === teamId) return;
    const otherTeam = allTeamsVal[otherTeamId];
    if (Array.isArray(otherTeam?.memberUids)) {
      const filtered = otherTeam.memberUids.filter((uid: string) => !memberUids.includes(uid));
      if (filtered.length !== otherTeam.memberUids.length) {
        updates[`gameTeams/${otherTeamId}/memberUids`] = filtered;
        memberUids.forEach((uid) => {
          if (otherTeam.memberUids.includes(uid)) {
            updates[`gameTeams/${otherTeamId}/memberJoinedAt/${uid}`] = null;
          }
        });
      }
    }
  });

  // Set memberUids on target team
  updates[`gameTeams/${teamId}/memberUids`] = memberUids;

  // Set gameTeamId, gameJoinedAt on each user and memberJoinedAt on target team
  for (const uid of memberUids) {
    updates[`users/${uid}/gameTeamId`] = teamId;
    updates[`gameTeams/${teamId}/memberJoinedAt/${uid}`] = nowIso;
    const targetUser = allUsersVal[uid];
    if (!targetUser?.gameJoinedAt) {
      updates[`users/${uid}/gameJoinedAt`] = nowIso;
    }
  }

  await update(ref(rtdb), updates);
}

/**
 * Remove a member from a tournament team.
 */
export async function removeMemberFromTeam(
  teamId: string,
  memberUid: string
): Promise<void> {
  if (!rtdb) throw new Error('Realtime Database not initialized');

  const teamSnap = await get(ref(rtdb, `gameTeams/${teamId}`));
  if (!teamSnap.exists()) return;

  const currentMembers: string[] = Array.isArray(teamSnap.val()?.memberUids) ? teamSnap.val().memberUids : [];
  const updated = currentMembers.filter((id) => id !== memberUid);

  const updates: Record<string, any> = {};
  updates[`gameTeams/${teamId}/memberUids`] = updated;
  updates[`gameTeams/${teamId}/memberJoinedAt/${memberUid}`] = null;
  updates[`users/${memberUid}/gameTeamId`] = null;
  updates[`users/${memberUid}/gameJoinedAt`] = null;

  await update(ref(rtdb), updates);
}

/**
 * Grant miscellaneous points event by Jay Thakar (Item 38).
 * Reflects in both tournament game points and regular member point structures (Item 39).
 */
export async function grantJayThakarMiscPoints(params: {
  memberUid?: string;
  memberName?: string;
  teamId?: string;
  points: number;
  reason: string;
}): Promise<GameMiscPointsEvent> {
  if (!rtdb) throw new Error('Realtime Database not initialized');

  const miscKey = push(ref(rtdb, 'gameMiscPoints')).key || `misc_${Date.now()}`;
  const record: GameMiscPointsEvent = {
    id: miscKey,
    memberUid: params.memberUid || '',
    memberName: params.memberName || (params.teamId ? 'Team Award' : 'Member'),
    teamId: params.teamId || '',
    points: params.points,
    reason: params.reason,
    grantedBy: JAY_THAKAR_NAME,
    grantedByEmail: JAY_THAKAR_EMAIL,
    createdAt: new Date().toISOString(),
  };

  const updates: Record<string, any> = {};
  updates[`gameMiscPoints/${miscKey}`] = record;

  // Credit user's gamePoints in RTDB if memberUid is provided
  if (params.memberUid) {
    const userSnap = await get(ref(rtdb, `users/${params.memberUid}`));
    const currentPoints = userSnap.exists() ? Number(userSnap.val().gamePoints || 0) : 0;
    updates[`users/${params.memberUid}/gamePoints`] = currentPoints + params.points;
  }

  // If assigned to a team, credit team points as well
  if (params.teamId) {
    const teamSnap = await get(ref(rtdb, `gameTeams/${params.teamId}`));
    if (teamSnap.exists()) {
      const currentTeamPoints = Number(teamSnap.val().points || 0);
      updates[`gameTeams/${params.teamId}/points`] = currentTeamPoints + params.points;
    }
  }

  await update(ref(rtdb), updates);
  return record;
}

/**
 * Review twist entries (Approve or Reject) (Item 46).
 * When approved, awards twist points to member and their team.
 */
export async function reviewGameTwistEntry(params: {
  entryId: string;
  status: 'approved' | 'rejected';
  reviewerName: string;
  reviewNotes?: string;
}): Promise<void> {
  if (!rtdb) return;

  const entrySnap = await get(ref(rtdb, `gameTwistEntries/${params.entryId}`));
  if (!entrySnap.exists()) throw new Error('Twist entry not found');

  const entry: GameTwistEntry = entrySnap.val();
  const updates: Record<string, any> = {};

  const now = new Date().toISOString();
  updates[`gameTwistEntries/${params.entryId}/status`] = params.status;
  updates[`gameTwistEntries/${params.entryId}/reviewedBy`] = params.reviewerName;
  updates[`gameTwistEntries/${params.entryId}/reviewedAt`] = now;
  if (params.reviewNotes) {
    updates[`gameTwistEntries/${params.entryId}/reviewNotes`] = params.reviewNotes;
  }

  // If approved and not previously approved, award points
  if (params.status === 'approved' && entry.status !== 'approved') {
    const points = Number(entry.pointsAwarded || 50);

    // Member points
    const userSnap = await get(ref(rtdb, `users/${entry.memberUid}`));
    const currentMemberPoints = userSnap.exists() ? Number(userSnap.val().gamePoints || 0) : 0;
    updates[`users/${entry.memberUid}/gamePoints`] = currentMemberPoints + points;

    // Team points
    if (entry.teamId) {
      const teamSnap = await get(ref(rtdb, `gameTeams/${entry.teamId}`));
      if (teamSnap.exists()) {
        const currentTeamPoints = Number(teamSnap.val().points || 0);
        updates[`gameTeams/${entry.teamId}/points`] = currentTeamPoints + points;
      }
    }
  }

  await update(ref(rtdb), updates);
}

// Elimination and team deletion run in Cloud Functions (tournamentCycle every 5 min, plus these
// admin-only callables). Clients can no longer write team rosters or points directly.
const recalculateScoresCallable = httpsCallable<void, { eliminated: string[]; changed: number }>(
  functions,
  'recalculateScores',
);
const deleteTeamCallable = httpsCallable<
  { teamId: string; redistribute?: boolean },
  {
    deletedTeam: { id: string; name: string };
    survivingTeams: Array<{ id: string; name: string }>;
    distributedMembers: Array<{ memberUid: string; targetTeamId: string; targetTeamName: string }>;
    pointsPerTeam: number;
  }
>(functions, 'deleteTeamAndRedistribute');

/**
 * Admin only: deletes a team on the server. redistribute=true spreads its members and points across the
 * tournament's active teams; false leaves its members unassigned and drops its points.
 */
export async function deleteAndRedistributeTeam(teamId: string, redistribute = true) {
  const { data } = await deleteTeamCallable({ teamId, redistribute });
  return data;
}

/**
 * Admin only: removes teams outright (e.g. when their tournament is deleted). Members whose current
 * team is one of these become unassigned; no points are redistributed.
 */
export async function removeTeamsAndUnassignMembers(teamsToRemove: GameTeam[]): Promise<void> {
  if (!rtdb || teamsToRemove.length === 0) return;
  const ids = new Set(teamsToRemove.map((t) => t.id));
  const usersSnap = await get(ref(rtdb, 'users'));
  const users = (usersSnap.val() || {}) as Record<string, { gameTeamId?: string }>;
  const updates: Record<string, null> = {};
  teamsToRemove.forEach((t) => { updates[`gameTeams/${t.id}`] = null; });
  Object.entries(users).forEach(([uid, u]) => {
    if (u?.gameTeamId && ids.has(u.gameTeamId)) {
      updates[`users/${uid}/gameTeamId`] = null;
      updates[`users/${uid}/gameJoinedAt`] = null;
    }
  });
  await update(ref(rtdb), updates);
}

/** Admin only: asks the server to run a due elimination and rewrite scores now. */
export async function checkAndProcessEliminationIfDue(): Promise<{
  processed: boolean;
  eliminatedTeamName?: string;
  reason?: string;
}> {
  try {
    const { data } = await recalculateScoresCallable();
    return data.eliminated.length
      ? { processed: true, eliminatedTeamName: data.eliminated.join(', ') }
      : { processed: false, reason: 'No elimination due' };
  } catch (err: any) {
    return { processed: false, reason: err?.message || 'Failed to sync with server' };
  }
}

