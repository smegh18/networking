import { get, ref, push, update, remove, runTransaction } from 'firebase/database';
import { rtdb } from '../../../firebase.config';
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
  memberUid: string;
  memberName: string;
  teamId?: string;
  points: number;
  reason: string;
}): Promise<GameMiscPointsEvent> {
  if (!rtdb) throw new Error('Realtime Database not initialized');

  const miscKey = push(ref(rtdb, 'gameMiscPoints')).key || `misc_${Date.now()}`;
  const record: GameMiscPointsEvent = {
    id: miscKey,
    memberUid: params.memberUid,
    memberName: params.memberName,
    teamId: params.teamId || '',
    points: params.points,
    reason: params.reason,
    grantedBy: JAY_THAKAR_NAME,
    grantedByEmail: JAY_THAKAR_EMAIL,
    createdAt: new Date().toISOString(),
  };

  const updates: Record<string, any> = {};
  updates[`gameMiscPoints/${miscKey}`] = record;

  // Credit user's gamePoints in RTDB
  const userSnap = await get(ref(rtdb, `users/${params.memberUid}`));
  const currentPoints = userSnap.exists() ? Number(userSnap.val().gamePoints || 0) : 0;
  updates[`users/${params.memberUid}/gamePoints`] = currentPoints + params.points;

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

/**
 * Weekly Elimination Engine (Item 40):
 * - Identifies active team with lowest points
 * - Marks eliminated
 * - Distributes its members across surviving teams
 * - Divides eliminated team's points evenly among surviving teams
 */
export async function processWeeklyElimination(tournamentId: string): Promise<{
  eliminatedTeam: GameTeam;
  survivingTeams: GameTeam[];
  distributedMembers: Array<{ memberUid: string; targetTeamId: string; targetTeamName: string }>;
  pointsPerTeam: number;
}> {
  if (!rtdb) throw new Error('Realtime Database not initialized');

  const teamsSnap = await get(ref(rtdb, 'gameTeams'));
  if (!teamsSnap.exists()) throw new Error('No teams found');

  const val = teamsSnap.val();
  const allTeams: GameTeam[] = Object.keys(val).map((k) => ({ ...val[k], id: k }));

  const activeTeams = allTeams.filter((t) => !t.isEliminated);
  if (activeTeams.length <= 1) {
    throw new Error('At least 2 active teams are required to perform an elimination.');
  }

  // Sort ascending by points to find lowest
  activeTeams.sort((a, b) => (a.points || 0) - (b.points || 0));
  const eliminatedTeam = activeTeams[0];
  const survivingTeams = activeTeams.slice(1);

  const pointsToDivide = Math.max(0, eliminatedTeam.points || 0);
  const pointsPerTeam = Math.floor(pointsToDivide / survivingTeams.length);

  const distributedMembers: Array<{ memberUid: string; targetTeamId: string; targetTeamName: string }> = [];
  const membersToReassign = [...(eliminatedTeam.memberUids || [])];

  const updates: Record<string, any> = {};
  const now = new Date().toISOString();

  // Mark eliminated
  updates[`gameTeams/${eliminatedTeam.id}/isEliminated`] = true;
  updates[`gameTeams/${eliminatedTeam.id}/eliminatedAt`] = now;
  updates[`gameTeams/${eliminatedTeam.id}/memberUids`] = [];

  // Spin the wheel / Round-robin distribution
  survivingTeams.forEach((team, index) => {
    const updatedTeamPoints = (team.points || 0) + pointsPerTeam;
    updates[`gameTeams/${team.id}/points`] = updatedTeamPoints;
    updates[`gameTeams/${team.id}/eliminationBonus`] = (team.eliminationBonus || 0) + pointsPerTeam;

    const currentRoster = [...(team.memberUids || [])];
    const assignedThisTeam: string[] = [];

    membersToReassign.forEach((mUid, mIdx) => {
      if (mIdx % survivingTeams.length === index) {
        currentRoster.push(mUid);
        assignedThisTeam.push(mUid);
        distributedMembers.push({
          memberUid: mUid,
          targetTeamId: team.id,
          targetTeamName: team.name,
        });
        updates[`users/${mUid}/gameTeamId`] = team.id;
        // Fresh join date: the old team's points were split evenly, members must not carry them too.
        updates[`users/${mUid}/gameJoinedAt`] = now;
        updates[`gameTeams/${team.id}/memberJoinedAt/${mUid}`] = now;
      }
    });

    updates[`gameTeams/${team.id}/memberUids`] = currentRoster;
  });

  // Advance tournament elimination deadline by 7 days
  const newDeadline = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  updates[`gameTournaments/${tournamentId}/weeklyEliminationDeadline`] = newDeadline;

  await update(ref(rtdb), updates);

  return {
    eliminatedTeam,
    survivingTeams,
    distributedMembers,
    pointsPerTeam,
  };
}

/**
 * Deletes a tournament team and redistributes its members and points across surviving active teams,
 * matching the spin-the-wheel / round-robin mechanism used during team elimination.
 */
export async function deleteAndRedistributeTeam(teamId: string): Promise<{
  deletedTeam: GameTeam;
  survivingTeams: GameTeam[];
  distributedMembers: Array<{ memberUid: string; targetTeamId: string; targetTeamName: string }>;
  pointsPerTeam: number;
}> {
  if (!rtdb) throw new Error('Realtime Database not initialized');

  const teamsSnap = await get(ref(rtdb, 'gameTeams'));
  if (!teamsSnap.exists()) throw new Error('No teams found');

  const val = teamsSnap.val();
  const allTeams: GameTeam[] = Object.keys(val).map((k) => ({ ...val[k], id: k }));
  const teamToDelete = allTeams.find((t) => t.id === teamId);
  if (!teamToDelete) throw new Error('Team not found');

  // Other active teams
  const survivingTeams = allTeams.filter((t) => t.id !== teamId && !t.isEliminated);

  const pointsToDivide = Math.max(0, teamToDelete.points || 0);
  const pointsPerTeam = survivingTeams.length > 0 ? Math.floor(pointsToDivide / survivingTeams.length) : 0;

  const distributedMembers: Array<{ memberUid: string; targetTeamId: string; targetTeamName: string }> = [];
  const membersToReassign = Array.from(new Set([...(teamToDelete.memberUids || [])]));

  const updates: Record<string, any> = {};
  const now = new Date().toISOString();

  if (survivingTeams.length > 0) {
    survivingTeams.forEach((team, index) => {
      const updatedTeamPoints = (team.points || 0) + pointsPerTeam;
      updates[`gameTeams/${team.id}/points`] = updatedTeamPoints;
      updates[`gameTeams/${team.id}/eliminationBonus`] = (team.eliminationBonus || 0) + pointsPerTeam;

      const currentRoster = [...(team.memberUids || [])];
      membersToReassign.forEach((mUid, mIdx) => {
        if (mIdx % survivingTeams.length === index) {
          if (!currentRoster.includes(mUid)) {
            currentRoster.push(mUid);
          }
          distributedMembers.push({
            memberUid: mUid,
            targetTeamId: team.id,
            targetTeamName: team.name,
          });
          updates[`users/${mUid}/gameTeamId`] = team.id;
          updates[`users/${mUid}/gameJoinedAt`] = now;
          updates[`gameTeams/${team.id}/memberJoinedAt/${mUid}`] = now;
        }
      });

      updates[`gameTeams/${team.id}/memberUids`] = currentRoster;
    });

    if (teamToDelete.sponsorUid && !membersToReassign.includes(teamToDelete.sponsorUid)) {
      updates[`users/${teamToDelete.sponsorUid}/gameTeamId`] = null;
    }
  } else {
    // No other teams to reassign to, unassign members
    membersToReassign.forEach((mUid) => {
      updates[`users/${mUid}/gameTeamId`] = null;
    });
    if (teamToDelete.sponsorUid) {
      updates[`users/${teamToDelete.sponsorUid}/gameTeamId`] = null;
    }
  }

  // Delete team record completely from RTDB
  updates[`gameTeams/${teamToDelete.id}`] = null;

  await update(ref(rtdb), updates);

  return {
    deletedTeam: teamToDelete,
    survivingTeams,
    distributedMembers,
    pointsPerTeam,
  };
}

/**
 * Automatically checks if weeklyEliminationDeadline has passed, and executes processWeeklyElimination.
 * Uses atomic lock to ensure single execution across all connected clients.
 */
export async function checkAndProcessEliminationIfDue(tournamentId: string = 'bbcn_cup_2026'): Promise<{
  processed: boolean;
  eliminatedTeamName?: string;
  reason?: string;
}> {
  if (!rtdb) return { processed: false, reason: 'RTDB not ready' };

  const tourneySnap = await get(ref(rtdb, `gameTournaments/${tournamentId}`));
  if (!tourneySnap.exists()) return { processed: false, reason: 'Tournament not found' };

  const tourney = tourneySnap.val();
  if (!tourney.weeklyEliminationDeadline) {
    return { processed: false, reason: 'No deadline configured' };
  }

  const deadlineMs = new Date(tourney.weeklyEliminationDeadline).getTime();
  if (Number.isNaN(deadlineMs)) {
    return { processed: false, reason: 'Invalid deadline format' };
  }

  const nowMs = Date.now();
  if (nowMs < deadlineMs) {
    return { processed: false, reason: 'Deadline has not passed yet' };
  }

  // Atomic lock: a read-then-write let two clients both pass and eliminate two teams.
  const lock = await runTransaction(
    ref(rtdb, `gameTournaments/${tournamentId}/eliminationLock`),
    (current) => (current ? undefined : true)
  );
  if (!lock.committed) {
    return { processed: false, reason: 'Elimination already in progress' };
  }

  // Re-check after acquiring: another client may have just finished and moved the deadline.
  const fresh = (await get(ref(rtdb, `gameTournaments/${tournamentId}/weeklyEliminationDeadline`))).val();
  if (Date.now() < new Date(fresh).getTime()) {
    await update(ref(rtdb), { [`gameTournaments/${tournamentId}/eliminationLock`]: null });
    return { processed: false, reason: 'Deadline has not passed yet' };
  }

  try {
    const result = await processWeeklyElimination(tournamentId);
    await update(ref(rtdb), {
      [`gameTournaments/${tournamentId}/eliminationLock`]: null,
      [`gameTournaments/${tournamentId}/lastEliminatedTeamName`]: result.eliminatedTeam.name,
      [`gameTournaments/${tournamentId}/lastEliminatedAt`]: new Date().toISOString(),
    });

    return {
      processed: true,
      eliminatedTeamName: result.eliminatedTeam.name,
    };
  } catch (err: any) {
    await update(ref(rtdb), {
      [`gameTournaments/${tournamentId}/eliminationLock`]: null,
    });
    return {
      processed: false,
      reason: err?.message || 'Failed to process elimination',
    };
  }
}

