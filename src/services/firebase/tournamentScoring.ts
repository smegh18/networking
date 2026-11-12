import { get, ref, update } from 'firebase/database';
import { rtdb } from '../../../firebase.config';
import type {
  GameTournament,
  GameTeam,
  GameTwist,
  GameTwistEntry,
  GameMiscPointsEvent,
  Business,
  Meeting,
  Referral,
  VisitorInvite,
  Event,
  User,
} from '../../types';

/**
 * Official Role Multipliers from POINT STRUCTURE.xlsx
 * Title Sponsor: 3X
 * Team Sponsor: 2X
 * Commissioner: 1.5X
 * Player / Member: 1X
 */
export const ROLE_MULTIPLIERS = {
  title_sponsor: 3.0,
  team_sponsor: 2.0,
  commissioner: 1.5,
  player: 1.0,
  member: 1.0,
} as const;

export type TournamentRole = keyof typeof ROLE_MULTIPLIERS;

export function getRoleMultiplier(role?: string | null): number {
  if (!role) return 1.0;
  return ROLE_MULTIPLIERS[role as TournamentRole] || 1.0;
}

/**
 * Resolve effective tournament role for a user
 */
export function resolveTournamentRole(
  user: User,
  team?: GameTeam | null,
  tournament?: GameTournament | null
): TournamentRole {
  // The tournament's titleSponsorUid is the single source of truth: stale gameRole /
  // leadershipRole 'title_sponsor' on other users must not also earn 3X.
  const titleUid = tournament?.titleSponsorUid;
  const flaggedTitle = user.gameRole === 'title_sponsor' || user.leadershipRole === 'title_sponsor';
  if (titleUid ? titleUid === user.uid : flaggedTitle) {
    return 'title_sponsor';
  }
  if (user.gameRole && user.gameRole !== 'title_sponsor' && ROLE_MULTIPLIERS[user.gameRole as TournamentRole]) {
    return user.gameRole as TournamentRole;
  }
  if (user.leadershipRole === 'team_sponsor' || team?.sponsorUid === user.uid) {
    return 'team_sponsor';
  }
  if (
    user.leadershipRole === 'commissioner' ||
    team?.commissionerUid === user.uid ||
    (tournament?.commissionerUids && tournament.commissionerUids.includes(user.uid))
  ) {
    return 'commissioner';
  }
  return 'player';
}

/**
 * B-2-B (1-on-1 Meeting) Points
 * Base Values from POINT STRUCTURE.xlsx:
 * Standard B-2-B: 100 pts
 * Cross Team B-2-B: 200 pts
 * Cross Chapter B-2-B: 500 pts
 * Intercities Members B-2-B: 1,000 pts
 * "0" B-2-B in a week penalty: -200 pts
 */
export const B2B_STANDARD_POINTS = 100;
export const B2B_CROSS_TEAM_POINTS = 200;
export const B2B_CROSS_CHAPTER_POINTS = 500;
export const B2B_INTERCITIES_POINTS = 1000;
export const B2B_ZERO_WEEKLY_PENALTY = -200;

export function calculateR2RPoints(options: {
  isIntercity?: boolean;
  isCrossChapter?: boolean;
  isCrossTeam?: boolean;
  multiplier?: number;
}): number {
  const { isIntercity, isCrossChapter, isCrossTeam, multiplier = 1.0 } = options;
  let base = B2B_STANDARD_POINTS;
  if (isIntercity) base = B2B_INTERCITIES_POINTS;
  else if (isCrossChapter) base = B2B_CROSS_CHAPTER_POINTS;
  else if (isCrossTeam) base = B2B_CROSS_TEAM_POINTS;
  return Math.round(base * multiplier);
}

/**
 * Visitors & Inductions Points
 * Base Values from POINT STRUCTURE.xlsx:
 * Visitors: 2,000 pts
 * Visitors with Induction after 72 hours: 5,000 pts
 * Induction in 72 hours from the day of meeting: 10,000 pts
 * Induction without visiting meeting: 4,000 pts
 */
export const VISITOR_POINTS = 2000;
export const VISITOR_WITH_INDUCTION_AFTER_72H = 5000;
export const INDUCTION_WITHIN_72H = 10000;
export const INDUCTION_WITHOUT_MEETING_POINTS = 4000;

export function calculateVisitorPoints(options: {
  hasInducted?: boolean;
  inductedWithin72h?: boolean;
  multiplier?: number;
}): number {
  const { hasInducted, inductedWithin72h, multiplier = 1.0 } = options;
  let base = VISITOR_POINTS;
  if (hasInducted) {
    base = inductedWithin72h ? INDUCTION_WITHIN_72H : VISITOR_WITH_INDUCTION_AFTER_72H;
  }
  return Math.round(base * multiplier);
}

/**
 * Inside Business Points (Direct Business Given)
 * Slabs from POINT STRUCTURE.xlsx:
 * Up-to ₹5,000           -> 500 pts
 * ₹5,001 to ₹50,000      -> 1,000 pts
 * ₹50,001 to ₹1,00,000   -> 2,000 pts
 * ₹1,00,001 to ₹10,00,000 -> 5,000 pts
 * Above ₹10,00,001       -> 10,000 pts
 */
export function calculateInsideBusinessPoints(amount: number, multiplier = 1.0): number {
  let base = 0;
  if (amount <= 5000) base = 500;
  else if (amount <= 50000) base = 1000;
  else if (amount <= 100000) base = 2000;
  else if (amount <= 1000000) base = 5000;
  else base = 10000;
  return Math.round(base * multiplier);
}

/**
 * Referrals Given Points
 * Base Values from POINT STRUCTURE.xlsx / BBL images:
 * Referral Given: 100 pts
 * Referral with Deal Done: 1,000 pts
 * No Referral Given in a week penalty: -500 pts
 *
 * In BBL rules: Referral Given (100), Referral with Deal Done (1,000),
 * and Referral Business Points based on amount (e.g. 1,000 for <= 5,000)
 * are all ADDED together into Referrals ("added and not categorized").
 */
export const REFERRAL_GIVEN_POINTS = 100;
export const REFERRAL_DEAL_DONE_POINTS = 1000;
export const REFERRAL_ZERO_WEEKLY_PENALTY = -500;

export function calculateReferralPoints(options: {
  dealDone?: boolean;
  multiplier?: number;
}): number {
  const { dealDone, multiplier = 1.0 } = options;
  const base = REFERRAL_GIVEN_POINTS + (dealDone ? REFERRAL_DEAL_DONE_POINTS : 0);
  return Math.round(base * multiplier);
}

/**
 * Reference Business Points (Business Converted from Referral)
 * Slabs from POINT STRUCTURE.xlsx:
 * Up-to ₹5,000           -> 1,000 pts
 * ₹5,001 to ₹50,000      -> 2,000 pts
 * ₹50,001 to ₹1,00,000   -> 5,000 pts
 * ₹1,00,001 to ₹10,00,000 -> 10,000 pts
 * Above ₹10,00,001       -> 20,000 pts
 */
export function calculateReferenceBusinessPoints(amount: number, multiplier = 1.0): number {
  let base = 0;
  if (amount <= 5000) base = 1000;
  else if (amount <= 50000) base = 2000;
  else if (amount <= 100000) base = 5000;
  else if (amount <= 1000000) base = 10000;
  else base = 20000;
  return Math.round(base * multiplier);
}

/**
 * Chapter Meeting Attendance Points & Penalties from POINT STRUCTURE.xlsx
 * Meeting Attendance: +1,000 pts
 * Substitute: +500 pts
 * Attending meeting without badge: -500 pts
 * Attending meeting without dress code: -500 pts
 * Attending meeting without badge & dress code: -1,000 pts
 * Attending meeting after 7:30 AM: -300 pts
 * Attending meeting after 7:45 AM: -700 pts
 * Meeting Absent: -2,000 pts
 */
export const MEETING_ATTENDANCE_POINTS = 1000;
export const MEETING_SUBSTITUTE_POINTS = 500;
export const MEETING_WITHOUT_BADGE_PENALTY = -500;
export const MEETING_WITHOUT_DRESS_PENALTY = -500;
export const MEETING_WITHOUT_BOTH_PENALTY = -1000;
export const MEETING_AFTER_730_PENALTY = -300;
export const MEETING_AFTER_745_PENALTY = -700;
export const MEETING_ABSENT_PENALTY = -2000;

export function calculateChapterMeetingPoints(options: {
  status: 'present' | 'late' | 'absent' | 'substitute';
  recordedAt?: string;
  hasBadge?: boolean;
  hasDressCode?: boolean;
  isSubstitute?: boolean;
  multiplier?: number;
}): {
  netPoints: number;
  basePoints: number;
  penalties: number;
  badgePenalty: number;
  dressPenalty: number;
  latePenalty: number;
} {
  const {
    status,
    recordedAt,
    hasBadge = true,
    hasDressCode = true,
    isSubstitute = false,
    multiplier = 1.0,
  } = options;

  if (status === 'absent') {
    return {
      netPoints: Math.round(MEETING_ABSENT_PENALTY * multiplier),
      basePoints: MEETING_ABSENT_PENALTY,
      penalties: 0,
      badgePenalty: 0,
      dressPenalty: 0,
      latePenalty: 0,
    };
  }

  if (status === 'substitute' || isSubstitute) {
    return {
      netPoints: Math.round(MEETING_SUBSTITUTE_POINTS * multiplier),
      basePoints: MEETING_SUBSTITUTE_POINTS,
      penalties: 0,
      badgePenalty: 0,
      dressPenalty: 0,
      latePenalty: 0,
    };
  }

  // Present or Late
  const base = MEETING_ATTENDANCE_POINTS;
  let latePenalty = 0;

  if (recordedAt) {
    const date = new Date(recordedAt);
    if (!Number.isNaN(date.getTime())) {
      // Convert to IST (UTC+5:30)
      const istHours = (date.getUTCHours() + 5 + Math.floor((date.getUTCMinutes() + 30) / 60)) % 24;
      const istMinutes = (date.getUTCMinutes() + 30) % 60;
      if (istHours > 7 || (istHours === 7 && istMinutes > 45)) {
        latePenalty = 700;
      } else if (istHours === 7 && istMinutes > 30) {
        latePenalty = 300;
      } else if (status === 'late') {
        latePenalty = 300;
      }
    } else if (status === 'late') {
      latePenalty = 300;
    }
  } else if (status === 'late') {
    latePenalty = 300;
  }

  let badgePenalty = 0;
  let dressPenalty = 0;
  if (!hasBadge && !hasDressCode) {
    badgePenalty = 500;
    dressPenalty = 500;
  } else if (!hasBadge) {
    badgePenalty = 500;
  } else if (!hasDressCode) {
    dressPenalty = 500;
  }

  const penalties = latePenalty + badgePenalty + dressPenalty;
  const netBase = base - penalties;
  const netPoints = Math.round(netBase * multiplier);

  return {
    netPoints,
    basePoints: base,
    penalties,
    badgePenalty,
    dressPenalty,
    latePenalty,
  };
}

/**
 * Cross Team Meeting (Fortnightly) Attendance Points
 * 100% Attendance -> 6,000 pts
 * 70% to 99% Attendance -> 3,000 pts
 * 50% to 70% Attendance -> 1,500 pts
 * Less than 50% Attendance -> -3,000 pts
 */
export function calculateCrossTeamMeetingBonus(attendancePct: number): number {
  if (attendancePct >= 100) return 6000;
  if (attendancePct >= 70) return 3000;
  if (attendancePct >= 50) return 1500;
  return -3000;
}

/**
 * Miscellaneous Event Points from POINT STRUCTURE.xlsx:
 * Picnic Presence: 5,000 pts
 * Social Event: 2,500 pts
 * Sports Event: 2,000 pts
 * Know My Business: 1,000 pts
 * Foodie Friday: 500 pts
 * Chai Pe Charcha: 500 pts
 */
export const MISC_ACTIVITY_POINTS: Record<string, number> = {
  picnic_presence: 5000,
  social_event: 2500,
  sports_event: 2000,
  know_my_business: 1000,
  foodie_friday: 500,
  chai_pe_charcha: 500,
  face_of_the_day: 250,
};

export function calculateMiscActivityPoints(activity: string, multiplier = 1.0): number {
  const normalized = activity.toLowerCase().replace(/[^a-z0-9]/g, '_');
  const base = MISC_ACTIVITY_POINTS[normalized] || 500;
  return Math.round(base * multiplier);
}

/**
 * Official BBL Teams & Rosters from Sheet 2 & Sheet 3 of POINT.xlsx
 */
export interface OfficialRosterMember {
  srNo: number;
  name: string;
  mobile: string;
  role?: string;
  chapter: string;
}

export interface OfficialTeamData {
  teamNumber: number;
  name: string;
  captainName: string;
  captainMobile: string;
  color: string;
  members: OfficialRosterMember[];
}

export const OFFICIAL_BBL_TEAMS: OfficialTeamData[] = [
  {
    teamNumber: 1,
    name: 'AVENGERS',
    captainName: 'AMRISH SONI',
    captainMobile: '8530788282',
    color: '#1E3A8A', // Deep Navy Blue
    members: [
      { srNo: 1, name: 'AMRISH SONI', mobile: '8530788282', role: 'captain', chapter: 'RC-12' },
      { srNo: 2, name: 'HETAAL SHAH', mobile: '9426863374', chapter: 'RC-12' },
      { srNo: 3, name: 'BEENA DHAKANI', mobile: '8690775839', chapter: 'RC-12' },
      { srNo: 4, name: 'DARSHAN PANDYA', mobile: '7984864778', chapter: 'RC-12' },
      { srNo: 5, name: 'CHAHIL SAPKAL', mobile: '7984595405', chapter: 'RC-12' },
      { srNo: 6, name: 'JAY RAVAL', mobile: '8128993307', chapter: 'RC-12' },
      { srNo: 7, name: 'JIGNESH THAKKAR', mobile: '9830324101', chapter: 'RC-12' },
      { srNo: 8, name: 'ROOPESH AMIN', mobile: '9638394664', chapter: 'RC-12' },
      { srNo: 9, name: 'KEYUR TALATI', mobile: '9909987623', chapter: 'RC-12' },
      { srNo: 10, name: 'NIRAV PATEL', mobile: '8401350796', chapter: 'RC-12' },
      { srNo: 11, name: 'CHINTAN PRAJAPATI', mobile: '9724787993', chapter: 'RC-13' },
      { srNo: 12, name: 'SAUMIL PRAJAPATI', mobile: '9978021587', chapter: 'RC-12' },
    ],
  },
  {
    teamNumber: 2,
    name: 'LEGENDS',
    captainName: 'RAVISHA VADODARIA',
    captainMobile: '9898358994',
    color: '#D97706', // Royal Gold/Amber
    members: [
      { srNo: 1, name: 'RAVISHA VADODARIA', mobile: '9898358994', role: 'captain', chapter: 'RC-12' },
      { srNo: 2, name: 'SANTOSHI PAIL', mobile: '8849013838', chapter: 'RC-12' },
      { srNo: 3, name: 'ROHIT PAREKH', mobile: '9824675874', chapter: 'RC-12' },
      { srNo: 4, name: 'DR. JIGAR TANNA', mobile: '9725632320', chapter: 'RC-12' },
      { srNo: 5, name: 'SONU PORWAL', mobile: '9413722726', chapter: 'RC-12' },
      { srNo: 6, name: 'KAUSHIK JOSHI', mobile: '9825416057', chapter: 'RC-12' },
      { srNo: 7, name: 'NISHIT BHATI', mobile: '9974023624', chapter: 'RC-12' },
      { srNo: 8, name: 'AKSHAY TRIVEDI', mobile: '9924007520', chapter: 'RC-12' },
      { srNo: 9, name: 'KIRIT PRAJAPATI', mobile: '7990435058', chapter: 'RC-12' },
      { srNo: 10, name: 'ASHOK PARMAR', mobile: '9824231548', chapter: 'RC-13' },
      { srNo: 11, name: 'VALAY BUCH', mobile: '9824004275', chapter: 'RC-13' },
    ],
  },
  {
    teamNumber: 3,
    name: 'WARRIERS',
    captainName: 'AAKASH MEHTA',
    captainMobile: '8824188626',
    color: '#B91C1C', // Fierce Crimson Red
    members: [
      { srNo: 1, name: 'AAKASH MEHTA', mobile: '8824188626', role: 'captain', chapter: 'RC-13' },
      { srNo: 2, name: 'SHIVANGINI BHATT', mobile: '9879894689', chapter: 'RC-12' },
      { srNo: 3, name: 'VAISHALI MISTRY', mobile: '9374022262', chapter: 'RC-12' },
      { srNo: 4, name: 'PRATIK SHUKLA', mobile: '9925024457', chapter: 'RC-12' },
      { srNo: 5, name: 'RAHUL PAREKH', mobile: '9327001006', chapter: 'RC-12' },
      { srNo: 6, name: 'JAY PATEL', mobile: '9825733477', chapter: 'RC-12' },
      { srNo: 7, name: 'YOGESH SAMDANI', mobile: '9825418597', chapter: 'RC-12' },
      { srNo: 8, name: 'TAPESH DESAI', mobile: '9898201209', chapter: 'RC-12' },
      { srNo: 9, name: 'NARESH MAKWANA', mobile: '9998106161', chapter: 'RC-12' },
      { srNo: 10, name: 'PRANAV RAVAL', mobile: '9601111440', chapter: 'RC-12' },
      { srNo: 11, name: 'ABHISHEK PATEL', mobile: '7874561923', chapter: 'RC-13' },
    ],
  },
];

/**
 * Individual point-earning activity entry awarded to a team member
 */
export interface AwardedPointEntry {
  id: string;
  type: 'meeting' | 'business' | 'referral' | 'visitor' | 'induction' | 'attendance' | 'twist' | 'misc';
  typeLabel: string;
  memberUid: string;
  memberName: string;
  teamId: string;
  teamName: string;
  description: string;
  rawAmount?: number;
  basePoints: number;
  multiplier: number;
  awardedPoints: number;
  date: string;
  timestamp: number;
  canDelete: boolean;
  deletePath: string;
}

/**
 * Helper to extract numeric timestamp from any activity object
 */
export function getActivityTimestamp(activity: any): number {
  if (!activity) return 0;
  const d =
    activity.createdAt ||
    activity.date ||
    activity.dealDate ||
    activity.meetingDate ||
    activity.scheduledDate ||
    activity.visitDate ||
    activity.recordedAt ||
    activity.submittedAt;
  if (!d) return 0;
  const parsed = new Date(d).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

export interface MemberScoreBreakdown {
  uid: string;
  name: string;
  phone?: string;
  chapterName?: string;
  teamId: string;
  teamName: string;
  role: string;
  multiplier: number;
  joinedAt?: string;
  joinedAtTimestamp: number;
  r2rCount: number;
  r2rPoints: number;
  zeroB2BPenaltyWeeks: number;
  zeroB2BPenaltyPoints: number;
  businessGivenAmount: number;
  businessGivenPoints: number;
  referralsCount: number;
  referralsPoints: number;
  noReferralPenaltyWeeks: number;
  noReferralPenaltyPoints: number;
  refBusinessAmount: number;
  refBusinessPoints: number;
  visitorsCount: number;
  visitorsPoints: number;
  inductionsCount: number;
  inductionsPoints: number;
  attendanceCount: number;
  attendancePoints: number;
  attendancePenalties: number;
  foodieFridayPoints: number;
  faceOfTheDayPoints: number;
  twistsPoints: number;
  miscPoints: number;
  totalPoints: number;
  awardedEntries: AwardedPointEntry[];
}

export interface TeamScoreBreakdown {
  teamId: string;
  teamName: string;
  color: string;
  sponsorName: string;
  commissionerName: string;
  memberCount: number;
  r2rCount: number;
  r2rPoints: number;
  businessGivenAmount: number;
  businessGivenPoints: number;
  referralsCount: number;
  referralsPoints: number;
  refBusinessAmount: number;
  refBusinessPoints: number;
  attendanceCount: number;
  attendancePoints: number;
  visitorsCount: number;
  visitorsPoints: number;
  inductionsCount: number;
  inductionsPoints: number;
  foodieFridayPoints: number;
  faceOfTheDayPoints: number;
  bonusPoints: number;
  totalPoints: number;
  members: MemberScoreBreakdown[];
  awardedEntries: AwardedPointEntry[];
}

/**
 * Seed or align the 3 Official BBL Teams (AVENGERS, LEGENDS, WARRIERS)
 * Matches members by mobile phone number (last 10 digits)
 */
export async function seedOfficialBBLTournament(): Promise<{
  matchedCount: number;
  unmatchedNames: string[];
  teamIds: string[];
}> {
  if (!rtdb) throw new Error('Realtime Database not initialized');

  const [usersSnap, teamsSnap, tourneySnap] = await Promise.all([
    get(ref(rtdb, 'users')),
    get(ref(rtdb, 'gameTeams')),
    get(ref(rtdb, 'gameTournaments')),
  ]);

  const rawUsers: Record<string, User> = usersSnap.exists() ? usersSnap.val() : {};
  const allUsers: User[] = Object.keys(rawUsers).map((uid) => ({ ...rawUsers[uid], uid }));
  const rawTeams: Record<string, GameTeam> = teamsSnap.exists() ? teamsSnap.val() : {};

  // Clean phone matching helper (last 10 digits)
  const getPhoneTail = (phone?: string) => (phone ? phone.replace(/\D/g, '').slice(-10) : '');

  const updates: Record<string, any> = {};
  let matchedCount = 0;
  const unmatchedNames: string[] = [];
  const teamIds: string[] = [];

  for (const officialTeam of OFFICIAL_BBL_TEAMS) {
    // Find existing team by name or create a new team ID
    let teamId = Object.keys(rawTeams).find(
      (k) => rawTeams[k].name?.trim().toUpperCase() === officialTeam.name.toUpperCase()
    );

    if (!teamId) {
      teamId = `team_${officialTeam.name.toLowerCase()}`;
    }
    teamIds.push(teamId);

    const teamMemberUids: string[] = [];
    const teamMemberJoinedAt: Record<string, string> = {};
    let captainUid = '';
    const nowIso = new Date().toISOString();

    for (const member of officialTeam.members) {
      const targetPhoneTail = getPhoneTail(member.mobile);
      const matchedUser = allUsers.find((u) => {
        if (!targetPhoneTail) return false;
        return getPhoneTail(u.phone) === targetPhoneTail;
      });

      if (matchedUser) {
        teamMemberUids.push(matchedUser.uid);
        teamMemberJoinedAt[matchedUser.uid] = nowIso;
        matchedCount += 1;

        if (member.role === 'captain' || targetPhoneTail === getPhoneTail(officialTeam.captainMobile)) {
          captainUid = matchedUser.uid;
        }

        updates[`users/${matchedUser.uid}/gameTeamId`] = teamId;
        updates[`users/${matchedUser.uid}/gameJoinedAt`] = nowIso;
        if (!matchedUser.gameRole || (matchedUser.gameRole as string) === 'member') {
          updates[`users/${matchedUser.uid}/gameRole`] =
            member.role === 'captain' ? 'team_sponsor' : 'player';
        }
      } else {
        unmatchedNames.push(`${member.name} (${member.mobile}) [${officialTeam.name}]`);
      }
    }

    const teamRecord: GameTeam = {
      id: teamId,
      name: officialTeam.name,
      color: officialTeam.color,
      sponsorName: officialTeam.captainName,
      sponsorUid: captainUid || undefined,
      memberUids: teamMemberUids,
      memberJoinedAt: teamMemberJoinedAt,
      points: rawTeams[teamId]?.points || 0,
      createdAt: rawTeams[teamId]?.createdAt || nowIso,
    };

    updates[`gameTeams/${teamId}`] = teamRecord;
  }

  await update(ref(rtdb), updates);

  return {
    matchedCount,
    unmatchedNames,
    teamIds,
  };
}

let activeRecalculationPromise: Promise<{
  teams: TeamScoreBreakdown[];
  members: MemberScoreBreakdown[];
  overallStats: {
    totalR2R: number;
    totalBusinessDealsAmount: number;
    totalReferrals: number;
    totalRefBusinessAmount: number;
    totalVisitors: number;
    totalInductions: number;
  };
}> | null = null;

/**
 * Comprehensive Recalculation Engine
 * Calculates points according to POINT STRUCTURE.xlsx and synchronizes all teams & users.
 * Automatically deduplicates simultaneous calls to prevent duplicate network roundtrips.
 */
export async function recalculateTournamentScores(): Promise<{
  teams: TeamScoreBreakdown[];
  members: MemberScoreBreakdown[];
  overallStats: {
    totalR2R: number;
    totalBusinessDealsAmount: number;
    totalReferrals: number;
    totalRefBusinessAmount: number;
    totalVisitors: number;
    totalInductions: number;
  };
}> {
  if (activeRecalculationPromise) {
    return activeRecalculationPromise;
  }

  activeRecalculationPromise = (async () => {
    try {
      return await executeRecalculateTournamentScores();
    } finally {
      activeRecalculationPromise = null;
    }
  })();

  return activeRecalculationPromise;
}

async function executeRecalculateTournamentScores(): Promise<{
  teams: TeamScoreBreakdown[];
  members: MemberScoreBreakdown[];
  overallStats: {
    totalR2R: number;
    totalBusinessDealsAmount: number;
    totalReferrals: number;
    totalRefBusinessAmount: number;
    totalVisitors: number;
    totalInductions: number;
  };
}> {
  if (!rtdb) throw new Error('Realtime Database not initialized');

  const [
    teamsSnap,
    usersSnap,
    meetingsSnap,
    businessSnap1,
    businessSnap2,
    referralsSnap,
    visitorsSnap,
    eventsSnap,
    twistEntriesSnap,
    miscSnap,
    tourneySnap,
  ] = await Promise.all([
    get(ref(rtdb, 'gameTeams')),
    get(ref(rtdb, 'users')),
    get(ref(rtdb, 'meetings')),
    get(ref(rtdb, 'business')),
    get(ref(rtdb, 'businesses')),
    get(ref(rtdb, 'referrals')),
    get(ref(rtdb, 'visitorInvites')),
    get(ref(rtdb, 'events')),
    get(ref(rtdb, 'gameTwistEntries')),
    get(ref(rtdb, 'gameMiscPoints')),
    get(ref(rtdb, 'gameTournaments')),
  ]);

  const rawTeams: Record<string, GameTeam> = teamsSnap.exists() ? teamsSnap.val() : {};
  const rawUsers: Record<string, User> = usersSnap.exists() ? usersSnap.val() : {};
  const rawMeetings: Record<string, Meeting> = meetingsSnap.exists() ? meetingsSnap.val() : {};
  const rawBusiness1: Record<string, Business> = businessSnap1.exists() ? businessSnap1.val() : {};
  const rawBusiness2: Record<string, Business> = businessSnap2.exists() ? businessSnap2.val() : {};
  const businessSourceMap: Record<string, 'business' | 'businesses'> = {};
  Object.keys(rawBusiness1).forEach((id) => { businessSourceMap[id] = 'business'; });
  Object.keys(rawBusiness2).forEach((id) => { businessSourceMap[id] = 'businesses'; });
  const rawBusiness: Record<string, Business> = { ...rawBusiness1, ...rawBusiness2 };
  const rawReferrals: Record<string, Referral> = referralsSnap.exists() ? referralsSnap.val() : {};
  const rawVisitors: Record<string, VisitorInvite> = visitorsSnap.exists() ? visitorsSnap.val() : {};
  const rawEvents: Record<string, Event> = eventsSnap.exists() ? eventsSnap.val() : {};
  const rawTwists: Record<string, GameTwistEntry> = twistEntriesSnap.exists() ? twistEntriesSnap.val() : {};
  const rawMisc: Record<string, GameMiscPointsEvent> = miscSnap.exists() ? miscSnap.val() : {};
  const rawTourney: Record<string, GameTournament> = tourneySnap.exists() ? tourneySnap.val() : {};

  const activeTourney = Object.values(rawTourney).find((t) => t.status === 'active') || Object.values(rawTourney)[0];

  const allTeams: GameTeam[] = Object.keys(rawTeams).map((id) => ({ ...rawTeams[id], id }));
  const allUsers: User[] = Object.keys(rawUsers).map((uid) => ({ ...rawUsers[uid], uid }));
  const allMeetings: Meeting[] = Object.keys(rawMeetings).map((id) => ({ ...rawMeetings[id], id }));
  const allBusiness: Business[] = Object.keys(rawBusiness).map((id) => ({ ...rawBusiness[id], id }));
  const allReferrals: Referral[] = Object.keys(rawReferrals).map((id) => ({ ...rawReferrals[id], id }));
  const allVisitors: VisitorInvite[] = Object.keys(rawVisitors).map((id) => ({ ...rawVisitors[id], id }));
  const allEvents: Event[] = Object.keys(rawEvents).map((id) => ({ ...rawEvents[id], id }));
  const allTwistEntries: GameTwistEntry[] = Object.keys(rawTwists).map((id) => ({ ...rawTwists[id], id }));
  const allMiscEvents: GameMiscPointsEvent[] = Object.keys(rawMisc).map((id) => ({ ...rawMisc[id], id }));

  // Map user uid to team
  const userTeamMap: Record<string, GameTeam> = {};
  allTeams.forEach((team) => {
    if (Array.isArray(team.memberUids)) {
      team.memberUids.forEach((uid) => {
        userTeamMap[uid] = team;
      });
    }
  });

  const memberBreakdowns: Record<string, MemberScoreBreakdown> = {};

  // Initialize breakdown for all active users
  allUsers.forEach((u) => {
    // A user is ONLY on a team if their UID is present in that team's official member list
    const team = userTeamMap[u.uid];
    const role = resolveTournamentRole(u, team, activeTourney);
    const multiplier = getRoleMultiplier(role);

    let joinedAtIso = '';
    let joinedAtTimestamp = Infinity;

    if (team) {
      joinedAtIso =
        u.gameJoinedAt ||
        team.memberJoinedAt?.[u.uid] ||
        team.createdAt ||
        activeTourney?.createdAt ||
        '';
      const parsed = joinedAtIso ? new Date(joinedAtIso).getTime() : 0;
      joinedAtTimestamp = Number.isNaN(parsed) || parsed === 0 ? Date.now() : parsed;
    }

    memberBreakdowns[u.uid] = {
      uid: u.uid,
      name: u.name || 'Member',
      phone: u.phone || '',
      chapterName: u.chapterName || '',
      teamId: team?.id || '',
      teamName: team?.name || 'Unassigned',
      role,
      multiplier,
      joinedAt: joinedAtIso,
      joinedAtTimestamp,
      r2rCount: 0,
      r2rPoints: 0,
      zeroB2BPenaltyWeeks: 0,
      zeroB2BPenaltyPoints: 0,
      businessGivenAmount: 0,
      businessGivenPoints: 0,
      referralsCount: 0,
      referralsPoints: 0,
      noReferralPenaltyWeeks: 0,
      noReferralPenaltyPoints: 0,
      refBusinessAmount: 0,
      refBusinessPoints: 0,
      visitorsCount: 0,
      visitorsPoints: 0,
      inductionsCount: 0,
      inductionsPoints: 0,
      attendanceCount: 0,
      attendancePoints: 0,
      attendancePenalties: 0,
      foodieFridayPoints: 0,
      faceOfTheDayPoints: 0,
      twistsPoints: 0,
      miscPoints: 0,
      totalPoints: 0,
      awardedEntries: [],
    };
  });

  // 1. Process B-2-B (1-on-1 Meetings)
  // Standard (100), Cross Team (200), Cross Chapter (500), Intercities (1000)
  allMeetings.forEach((m) => {
    // Only meetings that actually happened (accepted/completed) earn B2B points.
    if (m.status !== 'accepted' && m.status !== 'completed') return;
    const actTime = getActivityTimestamp(m);
    const dateStr = m.scheduledDate || m.createdAt || 'N/A';
    const req = memberBreakdowns[m.requesterId];
    const rec = memberBreakdowns[m.requesteeId];
    const userReq = allUsers.find((u) => u.uid === m.requesterId);
    const userRec = allUsers.find((u) => u.uid === m.requesteeId);

    const isIntercity = !!(
      userReq?.city &&
      userRec?.city &&
      userReq.city.trim().toLowerCase() !== userRec.city.trim().toLowerCase()
    );

    const isCrossChapter =
      !isIntercity &&
      !!(
        userReq?.chapterId &&
        userRec?.chapterId &&
        userReq.chapterId !== userRec.chapterId
      );

    const isCrossTeam =
      !isIntercity &&
      !isCrossChapter &&
      !!(req && rec && req.teamId && rec.teamId && req.teamId !== rec.teamId);

    let meetingLabel = 'Standard 1-on-1';
    let basePts = B2B_STANDARD_POINTS;
    if (isIntercity) {
      meetingLabel = 'Intercity 1-on-1';
      basePts = B2B_INTERCITIES_POINTS;
    } else if (isCrossChapter) {
      meetingLabel = 'Cross Chapter 1-on-1';
      basePts = B2B_CROSS_CHAPTER_POINTS;
    } else if (isCrossTeam) {
      meetingLabel = 'Cross Team 1-on-1';
      basePts = B2B_CROSS_TEAM_POINTS;
    }

    if (req && req.teamId && actTime >= req.joinedAtTimestamp) {
      const pts = Math.round(basePts * req.multiplier);
      req.r2rCount += 1;
      req.r2rPoints += pts;
      req.awardedEntries.push({
        id: `meeting_${m.id}_req`,
        type: 'meeting',
        typeLabel: 'B2B Meeting',
        memberUid: req.uid,
        memberName: req.name,
        teamId: req.teamId,
        teamName: req.teamName,
        description: `${meetingLabel} with ${rec ? rec.name : m.requesteeName || 'Member'}`,
        basePoints: basePts,
        multiplier: req.multiplier,
        awardedPoints: pts,
        date: dateStr,
        timestamp: actTime,
        canDelete: true,
        deletePath: `meetings/${m.id}`,
      });
    }

    if (rec && rec.teamId && actTime >= rec.joinedAtTimestamp) {
      const pts = Math.round(basePts * rec.multiplier);
      rec.r2rCount += 1;
      rec.r2rPoints += pts;
      rec.awardedEntries.push({
        id: `meeting_${m.id}_rec`,
        type: 'meeting',
        typeLabel: 'B2B Meeting',
        memberUid: rec.uid,
        memberName: rec.name,
        teamId: rec.teamId,
        teamName: rec.teamName,
        description: `${meetingLabel} with ${req ? req.name : m.requesterName || 'Member'}`,
        basePoints: basePts,
        multiplier: rec.multiplier,
        awardedPoints: pts,
        date: dateStr,
        timestamp: actTime,
        canDelete: true,
        deletePath: `meetings/${m.id}`,
      });
    }
  });

  // 2. Process Business Deals (Inside Business vs Referral Business Deals)
  allBusiness.forEach((b) => {
    // A business deal only earns points if it has been added AND accepted (approved)
    if (b.status === 'rejected' || b.status === 'pending') return;
    const actTime = getActivityTimestamp(b);
    const dateStr = b.date || b.createdAt || 'N/A';
    const amount = Number(b.amount) || 0;

    const isReferralBiz = b.type === 'referral' || !!b.referredById || !!b.referralId;

    if (!isReferralBiz) {
      // Inside Business Deals (By B-2-B, Leads, Ask)
      const giver = memberBreakdowns[b.givenById];
      if (giver && giver.teamId && actTime >= giver.joinedAtTimestamp) {
        const pts = calculateInsideBusinessPoints(amount, giver.multiplier);
        const basePts = calculateInsideBusinessPoints(amount, 1.0);
        giver.businessGivenAmount += amount;
        giver.businessGivenPoints += pts;
        giver.awardedEntries.push({
          id: `biz_${b.id}_given`,
          type: 'business',
          typeLabel: 'Inside Business Given',
          memberUid: giver.uid,
          memberName: giver.name,
          teamId: giver.teamId,
          teamName: giver.teamName,
          description: `Given ₹${amount.toLocaleString('en-IN')} to ${b.givenToName || 'Member'}`,
          rawAmount: amount,
          basePoints: basePts,
          multiplier: giver.multiplier,
          awardedPoints: pts,
          date: dateStr,
          timestamp: actTime,
          canDelete: true,
          deletePath: `${businessSourceMap[b.id] || 'business'}/${b.id}`,
        });
      }
    } else {
      // Referral Business Deal (Reference Business Points based on amount)
      // Awarded to the member who referred this business deal.
      // In BBL rules: Referral Given + Deal Done + Referral Business Points are added together and not categorized.
      const linkedRef = b.referralId ? rawReferrals[b.referralId] : undefined;
      const refGiverId = b.referredById || (linkedRef ? linkedRef.giverId : b.givenById);
      const refGiver = memberBreakdowns[refGiverId];
      if (refGiver && refGiver.teamId && actTime >= refGiver.joinedAtTimestamp) {
        const pts = calculateReferenceBusinessPoints(amount, refGiver.multiplier);
        const basePts = calculateReferenceBusinessPoints(amount, 1.0);
        refGiver.refBusinessAmount += amount;
        // User request: points awarded for referral given then referral with deal done then
        // the referral business points based on the amount will be added and not categorized.
        refGiver.referralsPoints += pts;
        refGiver.refBusinessPoints += pts; // keep for volume/stats tracking
        refGiver.awardedEntries.push({
          id: `biz_${b.id}_ref`,
          type: 'referral',
          typeLabel: 'Referral Business Deal',
          memberUid: refGiver.uid,
          memberName: refGiver.name,
          teamId: refGiver.teamId,
          teamName: refGiver.teamName,
          description: `Referral deal ₹${amount.toLocaleString('en-IN')} converted with ${b.givenToName || 'Member'}`,
          rawAmount: amount,
          basePoints: basePts,
          multiplier: refGiver.multiplier,
          awardedPoints: pts,
          date: dateStr,
          timestamp: actTime,
          canDelete: true,
          deletePath: `${businessSourceMap[b.id] || 'business'}/${b.id}`,
        });
      }
    }
  });

  // 3. Process Referrals Given & Deals Done
  allReferrals.forEach((r) => {
    if (!r.id) return;
    const actTime = getActivityTimestamp(r);
    const dateStr = r.createdAt || 'N/A';
    const giver = memberBreakdowns[r.giverId];
    if (giver && giver.teamId && actTime >= giver.joinedAtTimestamp) {
      giver.referralsCount += 1;

      // 1. Referral Given: +100 base points (scaled by role multiplier)
      // Awarded when a referral is given
      const givenPts = Math.round(REFERRAL_GIVEN_POINTS * giver.multiplier);
      giver.referralsPoints += givenPts;
      giver.awardedEntries.push({
        id: `ref_${r.id}_given`,
        type: 'referral',
        typeLabel: 'Referral Given',
        memberUid: giver.uid,
        memberName: giver.name,
        teamId: giver.teamId,
        teamName: giver.teamName,
        description: `Referral for ${r.contactName || 'Contact'} given to ${r.receiverName || 'Member'}`,
        basePoints: REFERRAL_GIVEN_POINTS,
        multiplier: giver.multiplier,
        awardedPoints: givenPts,
        date: dateStr,
        timestamp: actTime,
        canDelete: true,
        deletePath: `referrals/${r.id}`,
      });

      // 2. Referral with Deal Done: +1,000 base points (scaled by role multiplier)
      // Rule: "Referral deal only gets completed when the same referral related business is added and accepted not when only referral is given"
      // Therefore, dealDone is TRUE ONLY IF an accepted (approved) business deal specifically related to this referral (b.referralId === r.id) is present!
      const matchingAcceptedBiz = r.id
        ? allBusiness.find((b) => {
            const isAccepted = b.status === 'approved' || (!b.status && b.status !== 'rejected' && b.status !== 'pending');
            if (!isAccepted) return false;
            return Boolean(b.referralId && b.referralId === r.id);
          })
        : undefined;

      const dealDone = !!matchingAcceptedBiz;

      if (dealDone) {
        const dealDonePts = Math.round(REFERRAL_DEAL_DONE_POINTS * giver.multiplier);
        giver.referralsPoints += dealDonePts;
        giver.awardedEntries.push({
          id: `ref_${r.id}_deal_done`,
          type: 'referral',
          typeLabel: 'Referral Deal Done',
          memberUid: giver.uid,
          memberName: giver.name,
          teamId: giver.teamId,
          teamName: giver.teamName,
          description: `Referral deal completed (business accepted) for ${r.contactName || 'Contact'} with ${r.receiverName || 'Member'}`,
          basePoints: REFERRAL_DEAL_DONE_POINTS,
          multiplier: giver.multiplier,
          awardedPoints: dealDonePts,
          date: matchingAcceptedBiz.date || dateStr,
          timestamp: getActivityTimestamp(matchingAcceptedBiz) || actTime,
          canDelete: true,
          deletePath: `${businessSourceMap[matchingAcceptedBiz.id] || 'business'}/${matchingAcceptedBiz.id}`,
        });
      }
    }
  });

  // 4. Process Visitors
  allVisitors.forEach((v) => {
    // Only visitors who actually attended earn points; pending/rejected invites score nothing.
    if (v.status !== 'attended') return;
    const actTime = getActivityTimestamp(v);
    const dateStr = v.createdAt || 'N/A';
    const inviter = memberBreakdowns[v.inviterUid];
    if (inviter && inviter.teamId && actTime >= inviter.joinedAtTimestamp) {
      // 2,000 per attended visitor; induction points come only from the new member's
      // sponsoredByUid (step 5), so they are not awarded twice.
      const pts = calculateVisitorPoints({ multiplier: inviter.multiplier });
      const basePts = VISITOR_POINTS;
      inviter.visitorsCount += 1;
      inviter.visitorsPoints += pts;
      inviter.awardedEntries.push({
        id: `visitor_${v.id}`,
        type: 'visitor',
        typeLabel: 'Visitor (Attended)',
        memberUid: inviter.uid,
        memberName: inviter.name,
        teamId: inviter.teamId,
        teamName: inviter.teamName,
        description: `Visitor: ${v.name}${v.businessName ? ` (${v.businessName})` : ''} - ${v.eventTitle || 'Meeting'}`,
        basePoints: basePts,
        multiplier: inviter.multiplier,
        awardedPoints: pts,
        date: dateStr,
        timestamp: actTime,
        canDelete: true,
        deletePath: `visitorInvites/${v.id}`,
      });
    }
  });

  // 5. Process Inductions (Sponsored Members - 10,000 pts base * multiplier)
  allUsers.forEach((u) => {
    if (u.sponsoredByUid && memberBreakdowns[u.sponsoredByUid]) {
      const sponsor = memberBreakdowns[u.sponsoredByUid];
      const actTime = getActivityTimestamp(u);
      const dateStr = u.createdAt || 'N/A';
      if (sponsor.teamId && actTime >= sponsor.joinedAtTimestamp) {
        const pts = Math.round(INDUCTION_WITHIN_72H * sponsor.multiplier);
        sponsor.inductionsCount += 1;
        sponsor.inductionsPoints += pts;
        sponsor.awardedEntries.push({
          id: `induction_${u.uid}`,
          type: 'induction',
          typeLabel: 'New Member Induction',
          memberUid: sponsor.uid,
          memberName: sponsor.name,
          teamId: sponsor.teamId,
          teamName: sponsor.teamName,
          description: `Sponsored new member ${u.name}${u.businessName ? ` (${u.businessName})` : ''}`,
          basePoints: INDUCTION_WITHIN_72H,
          multiplier: sponsor.multiplier,
          awardedPoints: pts,
          date: dateStr,
          timestamp: actTime,
          canDelete: true,
          deletePath: `users/${u.uid}/sponsoredByUid`,
        });
      }
    }
  });

  // 6. Process Chapter Meeting Attendance & Penalties
  allEvents.forEach((ev) => {
    const attendanceMap = ev.attendanceRecords || {};
    Object.keys(attendanceMap).forEach((uid) => {
      const record = attendanceMap[uid];
      const member = memberBreakdowns[uid];
      if (member && member.teamId) {
        const actTime = getActivityTimestamp(record) || getActivityTimestamp(ev);
        const dateStr = record.recordedAt || ev.date || ev.createdAt || 'N/A';
        if (actTime >= member.joinedAtTimestamp) {
          const scoring = calculateChapterMeetingPoints({
            status: record.status,
            recordedAt: record.recordedAt,
            hasBadge: record.hasBadge !== false,
            hasDressCode: record.hasDressCode !== false,
            isSubstitute: record.isSubstitute === true,
            multiplier: member.multiplier,
          });

          if (record.status === 'present' || record.status === 'late') {
            member.attendanceCount += 1;
          }
          member.attendancePoints += scoring.netPoints;
          member.attendancePenalties += Math.round(scoring.penalties * member.multiplier);

          member.awardedEntries.push({
            id: `att_${ev.id}_${uid}`,
            type: 'attendance',
            typeLabel: `Meeting Attendance (${record.status.toUpperCase()})`,
            memberUid: member.uid,
            memberName: member.name,
            teamId: member.teamId,
            teamName: member.teamName,
            description: `${ev.title || 'Chapter Meeting'} - Status: ${record.status}${scoring.penalties > 0 ? ` (Deductions: -${scoring.penalties})` : ''}`,
            basePoints: scoring.basePoints - scoring.penalties,
            multiplier: member.multiplier,
            awardedPoints: scoring.netPoints,
            date: dateStr,
            timestamp: actTime,
            canDelete: true,
            deletePath: `events/${ev.id}/attendanceRecords/${uid}`,
          });
        }
      }
    });
  });

  // 7. Process Approved Twists
  allTwistEntries.forEach((te) => {
    if (te.status === 'approved' && memberBreakdowns[te.memberUid]) {
      const member = memberBreakdowns[te.memberUid];
      const actTime = getActivityTimestamp(te);
      const dateStr = te.reviewedAt || te.submittedAt || 'N/A';
      if (member.teamId && actTime >= member.joinedAtTimestamp) {
        const pts = Number(te.pointsAwarded || 50);
        member.twistsPoints += pts;
        member.awardedEntries.push({
          id: `twist_${te.id}`,
          type: 'twist',
          typeLabel: 'Twist Challenge',
          memberUid: member.uid,
          memberName: member.name,
          teamId: member.teamId,
          teamName: member.teamName,
          description: `${te.twistTitle || 'Twist'} - ${te.proofText || 'Approved submission'}`,
          basePoints: pts,
          multiplier: 1.0,
          awardedPoints: pts,
          date: dateStr,
          timestamp: actTime,
          canDelete: true,
          deletePath: `gameTwistEntries/${te.id}`,
        });
      }
    }
  });

  // 8. Process Miscellaneous Points (Granted by Jay Thakar / BBCN Admin)
  allMiscEvents.forEach((mp) => {
    if (memberBreakdowns[mp.memberUid]) {
      const member = memberBreakdowns[mp.memberUid];
      const actTime = getActivityTimestamp(mp);
      const dateStr = mp.createdAt || 'N/A';
      if (member.teamId && actTime >= member.joinedAtTimestamp) {
        const pts = Number(mp.points || 0);
        member.miscPoints += pts;

        const reasonLower = (mp.reason || '').toLowerCase();
        if (reasonLower.includes('foodie')) {
          member.foodieFridayPoints += pts;
        } else if (reasonLower.includes('face of the day')) {
          member.faceOfTheDayPoints += pts;
        }

        member.awardedEntries.push({
          id: `misc_${mp.id}`,
          type: 'misc',
          typeLabel: `Misc Points (${mp.grantedBy || 'Jay Thakar'})`,
          memberUid: member.uid,
          memberName: member.name,
          teamId: member.teamId,
          teamName: member.teamName,
          description: mp.reason || 'Granted by Jay Thakar',
          basePoints: pts,
          multiplier: 1.0,
          awardedPoints: pts,
          date: dateStr,
          timestamp: actTime,
          canDelete: true,
          deletePath: `gameMiscPoints/${mp.id}`,
        });
      }
    }
  });

  // 9. Calculate Weekly Inactivity Penalties (0 B2B and No Referral Given)
  // Only calculated for weeks elapsed since the member joined
  const now = Date.now();
  Object.values(memberBreakdowns).forEach((m) => {
    if (m.teamId && m.joinedAtTimestamp && m.joinedAtTimestamp < now) {
      const WEEK = 7 * 24 * 60 * 60 * 1000;
      const elapsedWeeks = Math.max(0, Math.floor((now - m.joinedAtTimestamp) / WEEK));
      if (elapsedWeeks > 0) {
        // Penalise each completed week with zero activity, not total count vs weeks
        // (5 B2Bs in week 1 must not cover weeks 2-5).
        const activeWeeks = (match: (e: typeof m.awardedEntries[number]) => boolean) =>
          new Set(
            m.awardedEntries
              .filter(match)
              .map((e) => Math.floor((e.timestamp - m.joinedAtTimestamp) / WEEK))
              .filter((w) => w >= 0 && w < elapsedWeeks)
          ).size;
        const zeroWeeks = elapsedWeeks - activeWeeks((e) => e.type === 'meeting');
        const noRefWeeks = elapsedWeeks - activeWeeks((e) => e.id.startsWith('ref_') && e.id.endsWith('_given'));
        if (zeroWeeks > 0) {
          m.zeroB2BPenaltyWeeks = zeroWeeks;
          m.zeroB2BPenaltyPoints = Math.round(zeroWeeks * B2B_ZERO_WEEKLY_PENALTY * m.multiplier);
        }
        if (noRefWeeks > 0) {
          m.noReferralPenaltyWeeks = noRefWeeks;
          m.noReferralPenaltyPoints = Math.round(noRefWeeks * REFERRAL_ZERO_WEEKLY_PENALTY * m.multiplier);
        }
      }
    }
  });

  // Calculate Total Points per Member & Sort Awarded Entries
  Object.values(memberBreakdowns).forEach((m) => {
    // Note: m.referralsPoints already includes:
    // 1. Referral Given (100)
    // 2. Referral Deal Done (1,000)
    // 3. Referral Business Deal Amount (1,000 / 2,000 / etc.)
    // In accordance with BBL rules ("added and not categorized"),
    // all three are rolled into referralsPoints.
    // Therefore, do NOT add m.refBusinessPoints separately to prevent double counting.
    m.totalPoints =
      m.r2rPoints +
      m.businessGivenPoints +
      m.referralsPoints +
      m.visitorsPoints +
      m.inductionsPoints +
      m.attendancePoints +
      m.twistsPoints +
      m.miscPoints +
      m.zeroB2BPenaltyPoints +
      m.noReferralPenaltyPoints;

    m.awardedEntries.sort((a, b) => b.timestamp - a.timestamp);
  });

  // Aggregate into Team Breakdowns
  const teamBreakdowns: TeamScoreBreakdown[] = allTeams.map((team) => {
    const members = Object.values(memberBreakdowns).filter((m) => m.teamId === team.id);
    const commissionerUser = allUsers.find((u) => u.uid === team.commissionerUid);

    const r2rCount = members.reduce((s, m) => s + m.r2rCount, 0);
    const r2rPoints = members.reduce((s, m) => s + m.r2rPoints + m.zeroB2BPenaltyPoints, 0);
    const businessGivenAmount = members.reduce((s, m) => s + m.businessGivenAmount, 0);
    const businessGivenPoints = members.reduce((s, m) => s + m.businessGivenPoints, 0);
    const referralsCount = members.reduce((s, m) => s + m.referralsCount, 0);
    const referralsPoints = members.reduce((s, m) => s + m.referralsPoints + m.noReferralPenaltyPoints, 0);
    const refBusinessAmount = members.reduce((s, m) => s + m.refBusinessAmount, 0);
    const refBusinessPoints = 0; // Rolled into referralsPoints ("added and not categorized")
    const attendanceCount = members.reduce((s, m) => s + m.attendanceCount, 0);
    const attendancePoints = members.reduce((s, m) => s + m.attendancePoints, 0);
    const visitorsCount = members.reduce((s, m) => s + m.visitorsCount, 0);
    const visitorsPoints = members.reduce((s, m) => s + m.visitorsPoints, 0);
    const inductionsCount = members.reduce((s, m) => s + m.inductionsCount, 0);
    const inductionsPoints = members.reduce((s, m) => s + m.inductionsPoints, 0);
    const foodieFridayPoints = members.reduce((s, m) => s + m.foodieFridayPoints, 0);
    const faceOfTheDayPoints = members.reduce((s, m) => s + m.faceOfTheDayPoints, 0);
    const bonusPoints = members.reduce((s, m) => s + m.twistsPoints + m.miscPoints, 0);

    const totalPoints =
      r2rPoints +
      businessGivenPoints +
      referralsPoints +
      attendancePoints +
      visitorsPoints +
      inductionsPoints +
      bonusPoints +
      (team.eliminationBonus || 0);

    const teamAwardedEntries = members
      .flatMap((m) => m.awardedEntries)
      .sort((a, b) => b.timestamp - a.timestamp);

    return {
      teamId: team.id,
      teamName: team.name,
      color: team.color || '#B91C1C',
      sponsorName: team.sponsorName || 'N/A',
      commissionerName: commissionerUser?.name || 'N/A',
      memberCount: members.length,
      r2rCount,
      r2rPoints,
      businessGivenAmount,
      businessGivenPoints,
      referralsCount,
      referralsPoints,
      refBusinessAmount,
      refBusinessPoints,
      attendanceCount,
      attendancePoints,
      visitorsCount,
      visitorsPoints,
      inductionsCount,
      inductionsPoints,
      foodieFridayPoints,
      faceOfTheDayPoints,
      bonusPoints,
      totalPoints,
      members,
      awardedEntries: teamAwardedEntries,
    };
  });

  // Calculate Overall Statistics
  const overallStats = {
    totalR2R: teamBreakdowns.reduce((s, t) => s + t.r2rCount, 0),
    totalBusinessDealsAmount: teamBreakdowns.reduce((s, t) => s + t.businessGivenAmount, 0),
    totalReferrals: teamBreakdowns.reduce((s, t) => s + t.referralsCount, 0),
    totalRefBusinessAmount: teamBreakdowns.reduce((s, t) => s + t.refBusinessAmount, 0),
    totalVisitors: teamBreakdowns.reduce((s, t) => s + t.visitorsCount, 0),
    totalInductions: teamBreakdowns.reduce((s, t) => s + t.inductionsCount, 0),
  };

  // Sync back to Realtime Database only if points have changed
  const updates: Record<string, any> = {};

  teamBreakdowns.forEach((t) => {
    const existingTeam = allTeams.find((team) => team.id === t.teamId);
    if (!existingTeam || Number(existingTeam.points || 0) !== t.totalPoints) {
      updates[`gameTeams/${t.teamId}/points`] = t.totalPoints;
    }
  });

  Object.values(memberBreakdowns).forEach((m) => {
    const existingUser = allUsers.find((u) => u.uid === m.uid);
    if (!existingUser || Number(existingUser.gamePoints || 0) !== m.totalPoints) {
      updates[`users/${m.uid}/gamePoints`] = m.totalPoints;
    }
  });

  if (Object.keys(updates).length > 0) {
    await update(ref(rtdb), updates);
  }

  const tournamentMembers = Object.values(memberBreakdowns).filter(
    (m) => !!m.teamId && m.teamName && m.teamName.trim().toLowerCase() !== 'unassigned'
  );

  return {
    teams: teamBreakdowns,
    members: tournamentMembers,
    overallStats,
  };
}

/**
 * Generate Multi-Sheet Excel XML (SpreadsheetML) matching ALL IN ONE RECORDS_final round.xlsx & POINT STRUCTURE.xlsx
 */
export function generateTournamentWorkbookXml(params: {
  tournamentName: string;
  teams: TeamScoreBreakdown[];
  members: MemberScoreBreakdown[];
  overallStats: {
    totalR2R: number;
    totalBusinessDealsAmount: number;
    totalReferrals: number;
    totalRefBusinessAmount: number;
    totalVisitors: number;
    totalInductions: number;
  };
}): string {
  const { tournamentName, teams, members, overallStats } = params;

  let xml = `<?xml version="1.0"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:html="http://www.w3.org/TR/REC-html40">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal">
   <Alignment ss:Vertical="Bottom"/>
   <Borders/>
   <Font ss:FontName="Calibri" x:Family="Swiss" ss:Size="11" ss:Color="#000000"/>
  </Style>
  <Style ss:ID="TitleStyle">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" x:Family="Swiss" ss:Size="14" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#8B0000" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="HeaderStyle">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/>
   <Borders>
    <Border ss:Position="Bottom" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#444444"/>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="1" ss:Color="#CCCCCC"/>
   </Borders>
   <Font ss:FontName="Calibri" x:Family="Swiss" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#C8102E" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="TotalStyle">
   <Alignment ss:Vertical="Center"/>
   <Borders>
    <Border ss:Position="Top" ss:LineStyle="Continuous" ss:Weight="2" ss:Color="#000000"/>
    <Border ss:Position="Bottom" ss:LineStyle="Double" ss:Weight="3" ss:Color="#000000"/>
   </Borders>
   <Font ss:FontName="Calibri" x:Family="Swiss" ss:Size="11" ss:Bold="1" ss:Color="#000000"/>
   <Interior ss:Color="#F4E8D7" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="SectionHeader">
   <Alignment ss:Horizontal="Left" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" x:Family="Swiss" ss:Size="12" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#1E293B" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="SubHeader">
   <Alignment ss:Horizontal="Center" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" x:Family="Swiss" ss:Size="10" ss:Bold="1" ss:Color="#333333"/>
   <Interior ss:Color="#E2E8F0" ss:Pattern="Solid"/>
  </Style>
  <Style ss:ID="NumberCell">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
  </Style>
  <Style ss:ID="FormulaCell">
   <Alignment ss:Horizontal="Right" ss:Vertical="Center"/>
   <Font ss:FontName="Calibri" x:Family="Swiss" ss:Size="11" ss:Bold="1" ss:Color="#B91C1C"/>
   <Interior ss:Color="#FEF2F2" ss:Pattern="Solid"/>
  </Style>
 </Styles>
`;

  // ==========================================
  // SHEET 1: TEAM SCOREBOARD
  // ==========================================
  xml += ` <Worksheet ss:Name="TEAM SCOREBOARD">
  <Table ss:DefaultColumnWidth="110" ss:DefaultRowHeight="20">
   <Row ss:Height="28">
    <Cell ss:MergeAcross="3" ss:StyleID="TitleStyle"><Data ss:Type="String">${escapeXml(tournamentName)} - TEAM SCOREBOARD</Data></Cell>
    <Cell ss:MergeAcross="2" ss:StyleID="SectionHeader"><Data ss:Type="String">OVERALL STATISTICS</Data></Cell>
   </Row>
   <Row ss:Height="22">
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Team Name</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Team Sponsor</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Members</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Total Points</Data></Cell>
    <Cell ss:StyleID="SubHeader"><Data ss:Type="String">Metric</Data></Cell>
    <Cell ss:StyleID="SubHeader"><Data ss:Type="String">Value</Data></Cell>
   </Row>
`;

  teams.forEach((t, idx) => {
    let statMetric = '';
    let statVal: number | string = '';

    if (idx === 0) {
      statMetric = 'Total R-2-R';
      statVal = overallStats.totalR2R;
    } else if (idx === 1) {
      statMetric = 'Total Inside Business (₹)';
      statVal = overallStats.totalBusinessDealsAmount;
    } else if (idx === 2) {
      statMetric = 'Total Referrals';
      statVal = overallStats.totalReferrals;
    } else if (idx === 3) {
      statMetric = 'Total Referral Business (₹)';
      statVal = overallStats.totalRefBusinessAmount;
    } else if (idx === 4) {
      statMetric = 'Total Visitors';
      statVal = overallStats.totalVisitors;
    } else if (idx === 5) {
      statMetric = 'Total Inductions';
      statVal = overallStats.totalInductions;
    }

    xml += `   <Row>
    <Cell><Data ss:Type="String">${escapeXml(t.teamName)}</Data></Cell>
    <Cell><Data ss:Type="String">${escapeXml(t.sponsorName)}</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">${t.memberCount}</Data></Cell>
    <Cell ss:StyleID="FormulaCell"><Data ss:Type="Number">${t.totalPoints}</Data></Cell>
    <Cell><Data ss:Type="String">${escapeXml(statMetric)}</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="${typeof statVal === 'number' ? 'Number' : 'String'}">${statVal}</Data></Cell>
   </Row>
`;
  });

  // Summary Row with =SUM formula
  const teamStartRow = 3;
  const teamEndRow = 2 + teams.length;
  xml += `   <Row ss:Height="24">
    <Cell ss:StyleID="TotalStyle"><Data ss:Type="String">TOTAL</Data></Cell>
    <Cell ss:StyleID="TotalStyle"><Data ss:Type="String">-</Data></Cell>
    <Cell ss:StyleID="TotalStyle" ss:Formula="=SUM(C${teamStartRow}:C${teamEndRow})"><Data ss:Type="Number">0</Data></Cell>
    <Cell ss:StyleID="TotalStyle" ss:Formula="=SUM(D${teamStartRow}:D${teamEndRow})"><Data ss:Type="Number">0</Data></Cell>
    <Cell ss:StyleID="TotalStyle"><Data ss:Type="String">-</Data></Cell>
    <Cell ss:StyleID="TotalStyle"><Data ss:Type="String">-</Data></Cell>
   </Row>
  </Table>
 </Worksheet>
`;

  // ==========================================
  // SHEET 2: INDIVIDUAL SCOREBOARD
  // ==========================================
  xml += ` <Worksheet ss:Name="INDIVIDUAL SCOREBOARD">
  <Table ss:DefaultColumnWidth="95" ss:DefaultRowHeight="19">
   <Row ss:Height="26">
    <Cell ss:MergeAcross="20" ss:StyleID="TitleStyle"><Data ss:Type="String">INDIVIDUAL SCOREBOARD - ALL IN ONE RECORDS</Data></Cell>
   </Row>
   <Row ss:Height="20">
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Sr.</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Member Name</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Team</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Role</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">R2R Qty</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">R2R Pts</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">0 R2R Pen.</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Business (₹)</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Business Pts</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Ref Pts</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">0 Ref Pen.</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Ref Biz (₹)</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Visitors</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Visitor Pts</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Inductions</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Ind. Pts</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Attendance</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Att. Pts</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Twist Pts</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Misc Pts</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Total Points</Data></Cell>
   </Row>
`;

  // Filter out any members who are not assigned to a team
  const tournamentMembers = members.filter(
    (m) => !!m.teamId && m.teamName && m.teamName.trim().toLowerCase() !== 'unassigned'
  );

  if (tournamentMembers.length === 0) {
    xml += `   <Row ss:Height="24">
    <Cell ss:MergeAcross="20" ss:StyleID="Default"><Data ss:Type="String">No members assigned to tournament teams yet.</Data></Cell>
   </Row>
`;
  } else {
    tournamentMembers.forEach((m, idx) => {
    const rowNum = 3 + idx;
    // Formula adding all point columns matching official sheet:
    // Columns: F (R2R Pts) + G (0 R2R) + I (Biz Pts) + J (Ref Pts with Biz Deals added) + K (0 Ref) + N (Visitor Pts) + P (Ind Pts) + R (Att Pts) + S (Twist Pts) + T (Misc Pts)
    const totalPointsFormula = `=F${rowNum}+G${rowNum}+I${rowNum}+J${rowNum}+K${rowNum}+N${rowNum}+P${rowNum}+R${rowNum}+S${rowNum}+T${rowNum}`;

    xml += `   <Row>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">${idx + 1}</Data></Cell>
    <Cell><Data ss:Type="String">${escapeXml(m.name)}</Data></Cell>
    <Cell><Data ss:Type="String">${escapeXml(m.teamName)}</Data></Cell>
    <Cell><Data ss:Type="String">${escapeXml(m.role.toUpperCase())} (${m.multiplier}X)</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">${m.r2rCount}</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">${m.r2rPoints}</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">${m.zeroB2BPenaltyPoints}</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">${m.businessGivenAmount}</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">${m.businessGivenPoints}</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">${m.referralsPoints}</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">${m.noReferralPenaltyPoints}</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">${m.refBusinessAmount}</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">${m.visitorsCount}</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">${m.visitorsPoints}</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">${m.inductionsCount}</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">${m.inductionsPoints}</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">${m.attendanceCount}</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">${m.attendancePoints}</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">${m.twistsPoints}</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">${m.miscPoints}</Data></Cell>
    <Cell ss:StyleID="FormulaCell" ss:Formula="${totalPointsFormula}"><Data ss:Type="Number">${m.totalPoints}</Data></Cell>
   </Row>
`;
  });

  // Summary Row for Individual Scoreboard
  const indStartRow = 3;
  const indEndRow = 2 + tournamentMembers.length;
  xml += `   <Row ss:Height="24">
    <Cell ss:StyleID="TotalStyle"><Data ss:Type="String">TOTAL</Data></Cell>
    <Cell ss:StyleID="TotalStyle"><Data ss:Type="String">-</Data></Cell>
    <Cell ss:StyleID="TotalStyle"><Data ss:Type="String">-</Data></Cell>
    <Cell ss:StyleID="TotalStyle"><Data ss:Type="String">-</Data></Cell>
    <Cell ss:StyleID="TotalStyle" ss:Formula="=SUM(E${indStartRow}:E${indEndRow})"><Data ss:Type="Number">0</Data></Cell>
    <Cell ss:StyleID="TotalStyle" ss:Formula="=SUM(F${indStartRow}:F${indEndRow})"><Data ss:Type="Number">0</Data></Cell>
    <Cell ss:StyleID="TotalStyle" ss:Formula="=SUM(G${indStartRow}:G${indEndRow})"><Data ss:Type="Number">0</Data></Cell>
    <Cell ss:StyleID="TotalStyle" ss:Formula="=SUM(H${indStartRow}:H${indEndRow})"><Data ss:Type="Number">0</Data></Cell>
    <Cell ss:StyleID="TotalStyle" ss:Formula="=SUM(I${indStartRow}:I${indEndRow})"><Data ss:Type="Number">0</Data></Cell>
    <Cell ss:StyleID="TotalStyle" ss:Formula="=SUM(J${indStartRow}:J${indEndRow})"><Data ss:Type="Number">0</Data></Cell>
    <Cell ss:StyleID="TotalStyle" ss:Formula="=SUM(K${indStartRow}:K${indEndRow})"><Data ss:Type="Number">0</Data></Cell>
    <Cell ss:StyleID="TotalStyle" ss:Formula="=SUM(L${indStartRow}:L${indEndRow})"><Data ss:Type="Number">0</Data></Cell>
    <Cell ss:StyleID="TotalStyle" ss:Formula="=SUM(M${indStartRow}:M${indEndRow})"><Data ss:Type="Number">0</Data></Cell>
    <Cell ss:StyleID="TotalStyle" ss:Formula="=SUM(N${indStartRow}:N${indEndRow})"><Data ss:Type="Number">0</Data></Cell>
    <Cell ss:StyleID="TotalStyle" ss:Formula="=SUM(O${indStartRow}:O${indEndRow})"><Data ss:Type="Number">0</Data></Cell>
    <Cell ss:StyleID="TotalStyle" ss:Formula="=SUM(P${indStartRow}:P${indEndRow})"><Data ss:Type="Number">0</Data></Cell>
    <Cell ss:StyleID="TotalStyle" ss:Formula="=SUM(Q${indStartRow}:Q${indEndRow})"><Data ss:Type="Number">0</Data></Cell>
    <Cell ss:StyleID="TotalStyle" ss:Formula="=SUM(R${indStartRow}:R${indEndRow})"><Data ss:Type="Number">0</Data></Cell>
    <Cell ss:StyleID="TotalStyle" ss:Formula="=SUM(S${indStartRow}:S${indEndRow})"><Data ss:Type="Number">0</Data></Cell>
    <Cell ss:StyleID="TotalStyle" ss:Formula="=SUM(T${indStartRow}:T${indEndRow})"><Data ss:Type="Number">0</Data></Cell>
    <Cell ss:StyleID="TotalStyle" ss:Formula="=SUM(U${indStartRow}:U${indEndRow})"><Data ss:Type="Number">0</Data></Cell>
   </Row>
`;
  }

  xml += `  </Table>
 </Worksheet>
`;

  // ==========================================
  // SHEET 3: POINT STRUCTURE (Matching POINT.xlsx)
  // ==========================================
  xml += ` <Worksheet ss:Name="POINT STRUCTURE">
  <Table ss:DefaultColumnWidth="140" ss:DefaultRowHeight="20">
   <Row ss:Height="26">
    <Cell ss:MergeAcross="4" ss:StyleID="TitleStyle"><Data ss:Type="String">BBL POINT STRUCTURE &amp; MULTIPLIERS</Data></Cell>
   </Row>
   <Row ss:Height="22">
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">ACTIVITIES</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">POINTS (1X)</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">TITLE SPONSOR (3X)</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">TEAM SPONSOR (2X)</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">COMMISSIONER (1.5X)</Data></Cell>
   </Row>

   <!-- B-2-B Section -->
   <Row><Cell ss:StyleID="SectionHeader"><Data ss:Type="String">B-2-B</Data></Cell></Row>
   <Row>
    <Cell><Data ss:Type="String">B-2-B (Standard)</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">100</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">300</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">200</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">150</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">CROSS TEAM B-2-B</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">200</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">600</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">400</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">300</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">CROSS CHAPTER B-2-B</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">500</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1500</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">750</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">B-2-B INTERCITIES MEMBERS</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">3000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">2000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1500</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">"0" B-2-B IN A WEEK</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-200</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-600</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-400</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-300</Data></Cell>
   </Row>

   <!-- VISITORS & INDUCTIONS Section -->
   <Row><Cell ss:StyleID="SectionHeader"><Data ss:Type="String">VISITORS &amp; INDUCTIONS</Data></Cell></Row>
   <Row>
    <Cell><Data ss:Type="String">VISITORS</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">2000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">6000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">4000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">3000</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">VISITORS WITH INDUCTION AFTER 72 HOURS</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">5000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">15000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">10000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">7500</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">INDUCTION IN 72 HOURS FROM THE DAY OF MEETING</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">10000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">30000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">20000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">15000</Data></Cell>
   </Row>

   <!-- BUSINESS DEALS Section -->
   <Row><Cell ss:StyleID="SectionHeader"><Data ss:Type="String">BUSINESS DEALS (BY B-2-B, LEADS, ASK)</Data></Cell></Row>
   <Row>
    <Cell><Data ss:Type="String">UP-TO ₹ 5,000/-</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">500</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1500</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">750</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">₹ 5,001/- to ₹ 50,000/-</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">3000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">2000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1500</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">₹ 50,001/- to ₹ 100000/-</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">2000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">6000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">4000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">3000</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">₹ 1,00,001/- to ₹ 10,00,000/-</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">5000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">15000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">10000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">7500</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">ABOVE ₹ 10,00,001/-</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">10000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">30000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">20000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">15000</Data></Cell>
   </Row>

   <!-- REFERRALS Section -->
   <Row><Cell ss:StyleID="SectionHeader"><Data ss:Type="String">REFERRALS</Data></Cell></Row>
   <Row>
    <Cell><Data ss:Type="String">REFERRALS</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">100</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">300</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">200</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">150</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">REFERRAL WITH DEAL DONE</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">3000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">2000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1500</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">NO REFERRAL GIVEN (IN A WEEK)</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-500</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-1500</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-1000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-750</Data></Cell>
   </Row>

   <!-- REFERRAL BUSINESS POINTS Section -->
   <Row><Cell ss:StyleID="SectionHeader"><Data ss:Type="String">REFERRAL BUSINESS POINTS</Data></Cell></Row>
   <Row>
    <Cell><Data ss:Type="String">UP-TO ₹ 5,000/-</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">3000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">2000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1500</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">₹ 5,001/- to ₹ 50,000/-</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">2000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">6000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">4000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">3000</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">₹ 50,001/- to ₹ 100000/-</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">5000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">15000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">10000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">7500</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">₹ 1,00,001/- to ₹ 10,00,000/-</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">10000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">30000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">20000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">15000</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">ABOVE ₹ 10,00,001/-</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">20000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">60000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">40000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">30000</Data></Cell>
   </Row>

   <!-- CHAPTER MEETING Section -->
   <Row><Cell ss:StyleID="SectionHeader"><Data ss:Type="String">CHAPTER MEETING</Data></Cell></Row>
   <Row>
    <Cell><Data ss:Type="String">MEETING ATTENDENCE</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">3000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">2000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1500</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">SUBSTITUTE</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">500</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1500</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">750</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">ATTENDING MEETING WITHOUT BADGE</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-500</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-1500</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-1000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-750</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">ATTENDING MEETING WITHOUT DRESS CODE</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-500</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-1500</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-1000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-750</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">ATTENDING MEETING WITHOUT BADGE &amp; DRESS CODE</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-1000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-3000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-2000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-1500</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">ATTENDING MEETING AFTER 7:30 AM</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-300</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-900</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-600</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-450</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">ATTENDING MEETING AFTER 7:45 AM</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-700</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-2100</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-1400</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-1050</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">MEETING ABSENT</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-2000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-6000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-4000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-3000</Data></Cell>
   </Row>

   <!-- CROSS TEAM MEETING Section -->
   <Row><Cell ss:StyleID="SectionHeader"><Data ss:Type="String">CROSS TEAM MEETING (ONCE IN A FORTNIGHT)</Data></Cell></Row>
   <Row>
    <Cell><Data ss:Type="String">100% ATTENDENCE</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">6000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">6000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">6000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">6000</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">70% - 99% ATTENDENCE</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">3000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">3000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">3000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">3000</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">50% - 70% ATTENDENCE</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1500</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1500</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1500</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1500</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">LESS THAN 50% ATTENDENCE</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-3000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-3000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-3000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">-3000</Data></Cell>
   </Row>

   <!-- MISC. Section -->
   <Row><Cell ss:StyleID="SectionHeader"><Data ss:Type="String">MISC. ACTIVITIES</Data></Cell></Row>
   <Row>
    <Cell><Data ss:Type="String">PICNIC PRESENCE</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">5000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">15000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">10000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">7500</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">SOCIAL EVENT</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">2500</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">7500</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">5000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">3750</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">SPORTS EVENT</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">2000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">6000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">4000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">3000</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">KNOW MY BUSINESS</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">3000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">2000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1500</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">FOODIE FRIDAY</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">500</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1500</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">750</Data></Cell>
   </Row>
   <Row>
    <Cell><Data ss:Type="String">CHAI PE CHARCHA</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">500</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1500</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">1000</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">750</Data></Cell>
   </Row>
  </Table>
 </Worksheet>

 <!-- ========================================== -->
 <!-- SHEET 4: AWARDED POINT ENTRIES (Dynamic Audit Log) -->
 <!-- ========================================== -->
 <Worksheet ss:Name="AWARDED POINT ENTRIES">
  <Table ss:DefaultColumnWidth="110" ss:DefaultRowHeight="20">
   <Row ss:Height="26">
    <Cell ss:MergeAcross="9" ss:StyleID="TitleStyle"><Data ss:Type="String">AWARDED POINT ENTRIES - DYNAMIC AUDIT LOG</Data></Cell>
   </Row>
   <Row ss:Height="22">
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Sr.</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Date</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Team Name</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Member Name</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Activity Type</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Description</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Raw Amount (₹)</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Base Points</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Multiplier</Data></Cell>
    <Cell ss:StyleID="HeaderStyle"><Data ss:Type="String">Awarded Points</Data></Cell>
   </Row>
`;

  const allAwardedEntries = tournamentMembers
    .flatMap((m) => m.awardedEntries || [])
    .sort((a, b) => b.timestamp - a.timestamp);

  if (allAwardedEntries.length === 0) {
    xml += `   <Row ss:Height="24">
    <Cell ss:MergeAcross="9" ss:StyleID="Default"><Data ss:Type="String">No awarded point entries recorded yet.</Data></Cell>
   </Row>
`;
  } else {
    allAwardedEntries.forEach((entry, idx) => {
    xml += `   <Row>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">${idx + 1}</Data></Cell>
    <Cell><Data ss:Type="String">${escapeXml(entry.date)}</Data></Cell>
    <Cell><Data ss:Type="String">${escapeXml(entry.teamName)}</Data></Cell>
    <Cell><Data ss:Type="String">${escapeXml(entry.memberName)}</Data></Cell>
    <Cell><Data ss:Type="String">${escapeXml(entry.typeLabel)}</Data></Cell>
    <Cell><Data ss:Type="String">${escapeXml(entry.description)}</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">${entry.rawAmount || 0}</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="Number">${entry.basePoints}</Data></Cell>
    <Cell ss:StyleID="NumberCell"><Data ss:Type="String">${entry.multiplier}X</Data></Cell>
    <Cell ss:StyleID="FormulaCell"><Data ss:Type="Number">${entry.awardedPoints}</Data></Cell>
   </Row>
`;
    });
  }

  const entryStartRow = 3;
  const entryEndRow = 2 + allAwardedEntries.length;
  if (allAwardedEntries.length > 0) {
    xml += `   <Row ss:Height="24">
    <Cell ss:StyleID="TotalStyle"><Data ss:Type="String">TOTAL</Data></Cell>
    <Cell ss:StyleID="TotalStyle"><Data ss:Type="String">-</Data></Cell>
    <Cell ss:StyleID="TotalStyle"><Data ss:Type="String">-</Data></Cell>
    <Cell ss:StyleID="TotalStyle"><Data ss:Type="String">-</Data></Cell>
    <Cell ss:StyleID="TotalStyle"><Data ss:Type="String">-</Data></Cell>
    <Cell ss:StyleID="TotalStyle"><Data ss:Type="String">-</Data></Cell>
    <Cell ss:StyleID="TotalStyle" ss:Formula="=SUM(G${entryStartRow}:G${entryEndRow})"><Data ss:Type="Number">0</Data></Cell>
    <Cell ss:StyleID="TotalStyle" ss:Formula="=SUM(H${entryStartRow}:H${entryEndRow})"><Data ss:Type="Number">0</Data></Cell>
    <Cell ss:StyleID="TotalStyle"><Data ss:Type="String">-</Data></Cell>
    <Cell ss:StyleID="TotalStyle" ss:Formula="=SUM(J${entryStartRow}:J${entryEndRow})"><Data ss:Type="Number">0</Data></Cell>
   </Row>
`;
  }

  xml += `  </Table>
 </Worksheet>
</Workbook>`;

  return xml;
}

function escapeXml(unsafe: string): string {
  return (unsafe ?? '')
    .toString()
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
