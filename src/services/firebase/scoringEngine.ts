/**
 * Pure tournament scoring engine: no Firebase or React Native imports.
 * Shared by the app (read-only display) and Cloud Functions (the only writer of points).
 * Functions use a compiled copy: run `npm run build:engine` after editing this file.
 */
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
  // Team's titleSponsorUid or tournament's titleSponsorUid decides 3X:
  const titleUid = team?.titleSponsorUid || tournament?.titleSponsorUid;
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

const INDUCTION_WINDOW_MS = 72 * 60 * 60 * 1000;

const lastTenDigits = (s?: string) => (s || '').replace(/\D/g, '').slice(-10);

/**
 * Base induction points for a new member, from whether (and when) they visited a meeting first.
 * A visit is an 'attended' visitor invite whose phone (last 10 digits) or email matches the member.
 *   joined within 72h of that meeting -> 10,000; joined later -> 5,000; never visited -> 4,000.
 */
export function getInductionBase(
  member: { phone?: string; email?: string; createdAt?: string },
  visitors: { status?: string; contactNumber?: string; email?: string; eventId?: string; createdAt?: string }[],
  eventDates: Record<string, string | undefined>,
): { base: number; label: string } {
  const phone = lastTenDigits(member.phone);
  const email = (member.email || '').trim().toLowerCase();
  const meetingTimes = visitors
    .filter((v) => v.status === 'attended' && (
      (phone.length === 10 && lastTenDigits(v.contactNumber) === phone) ||
      (!!email && (v.email || '').trim().toLowerCase() === email)
    ))
    .map((v) => Date.parse((v.eventId && eventDates[v.eventId]) || v.createdAt || ''))
    .filter((t) => !Number.isNaN(t));
  if (meetingTimes.length === 0) {
    return { base: INDUCTION_WITHOUT_MEETING_POINTS, label: 'no meeting visit' };
  }
  const joinedAt = Date.parse(member.createdAt || '');
  // Latest visit before joining counts; an unknown join date gets the benefit of the doubt.
  const visitsBefore = meetingTimes.filter((t) => Number.isNaN(joinedAt) || t <= joinedAt);
  const meeting = visitsBefore.length ? Math.max(...visitsBefore) : Math.min(...meetingTimes);
  const within = Number.isNaN(joinedAt) || joinedAt - meeting <= INDUCTION_WINDOW_MS;
  return within
    ? { base: INDUCTION_WITHIN_72H, label: 'within 72h of meeting' }
    : { base: VISITOR_WITH_INDUCTION_AFTER_72H, label: 'after 72h of meeting' };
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
/** Invited members who never respond are charged MEETING_ABSENT_PENALTY for events starting from here (Dec 3, 2026 IST). */
export const NO_RESPONSE_PENALTY_FROM_MS = Date.parse('2026-12-03T00:00:00+05:30');

/** Chapters an event is for; [] means every chapter (same rule as utils/eventAudience). */
function eventAudienceChapterIds(ev: { chapterId?: string; chapterIds?: string[] }): string[] {
  const explicit = Array.isArray(ev.chapterIds) ? ev.chapterIds.map((id) => String(id || '').trim()).filter(Boolean) : [];
  if (explicit.length > 0) return Array.from(new Set(explicit));
  const legacy = String(ev.chapterId || '').trim();
  return !legacy || legacy === 'all' ? [] : [legacy];
}

export function parseEventStartTimeMs(eventStartTime?: string | number | null): number | null {
  if (!eventStartTime) return null;
  if (typeof eventStartTime === 'number') return Number.isNaN(eventStartTime) ? null : eventStartTime;
  const direct = new Date(eventStartTime).getTime();
  if (!Number.isNaN(direct)) return direct;
  const match = String(eventStartTime).trim().match(/^(\d{4}-\d{2}-\d{2})[T\s]+(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]\.?m\.?)?$/i);
  if (match) {
    const [, datePart, hStr, mStr, meridiem] = match;
    let hours = Number(hStr);
    const minutes = Number(mStr);
    const meri = meridiem?.[0].toLowerCase();
    if (meri) {
      if (hours < 1 || hours > 12) return null;
      hours = (hours % 12) + (meri === 'p' ? 12 : 0);
    }
    const hh = String(hours).padStart(2, '0');
    const mm = String(minutes).padStart(2, '0');
    const ms = new Date(`${datePart}T${hh}:${mm}:00`).getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  return null;
}

export function calculateChapterMeetingPoints(options: {
  status: 'present' | 'late' | 'absent' | 'substitute';
  recordedAt?: string;
  hasBadge?: boolean;
  hasDressCode?: boolean;
  isSubstitute?: boolean;
  multiplier?: number;
  eventStartTime?: string | number | null;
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
    eventStartTime,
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
      let isLate = status === 'late';
      let isSevereLate = false;

      const startMs = parseEventStartTimeMs(eventStartTime);
      if (startMs) {
        const recordedMs = date.getTime();
        const diffMinutes = (recordedMs - startMs) / (60 * 1000);
        if (status === 'present') {
          isLate = diffMinutes > 15;
        } else if (status === 'late') {
          isLate = true;
        }
        if (diffMinutes > 45) {
          isSevereLate = true;
        }
      } else {
        // Fallback: Convert to IST (UTC+5:30)
        const istHours = (date.getUTCHours() + 5 + Math.floor((date.getUTCMinutes() + 30) / 60)) % 24;
        const istMinutes = (date.getUTCMinutes() + 30) % 60;
        if (istHours > 7 || (istHours === 7 && istMinutes > 45)) {
          isLate = true;
          isSevereLate = true;
        } else if (istHours === 7 && istMinutes > 30) {
          isLate = true;
        } else if (status === 'late') {
          isLate = true;
        } else {
          isLate = false;
        }
      }

      if (isLate) {
        latePenalty = isSevereLate ? 700 : 300;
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
  type: 'meeting' | 'business' | 'referral' | 'visitor' | 'induction' | 'attendance' | 'twist' | 'misc' | 'penalty';
  typeLabel: string;
  memberUid: string;
  memberName: string;
  teamId: string;
  teamName: string;
  description: string;
  /** Visitor entries only: contact details for admin screens (kept out of `description`, which members see). */
  visitorPhone?: string;
  visitorEmail?: string;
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

/** Tournament that owns teams created before teams carried a tournamentId. */
export const LEGACY_TOURNAMENT_ID = 'bbcn_cup_2026';

/** Whether a team belongs to a tournament (teams without tournamentId belong to the legacy one). */
export function isTeamInTournament(team: Pick<GameTeam, 'tournamentId'>, tournamentId: string): boolean {
  return team.tournamentId ? team.tournamentId === tournamentId : tournamentId === LEGACY_TOURNAMENT_ID;
}

/** Canonical key per meeting record so requester/requestee entries for one B2B count once at team/tournament level. */
export function getMeetingEntryKey(entry: Pick<AwardedPointEntry, 'id' | 'deletePath'>): string {
  return entry.deletePath || entry.id.replace(/_(req|rec)$/, '');
}

export interface RawTournamentData {
  teams: Record<string, GameTeam>;
  users: Record<string, User>;
  meetings: Record<string, Meeting>;
  business1: Record<string, Business>;
  business2: Record<string, Business>;
  referrals: Record<string, Referral>;
  visitors: Record<string, VisitorInvite>;
  events: Record<string, Event>;
  twists: Record<string, GameTwistEntry>;
  misc: Record<string, GameMiscPointsEvent>;
  tourney: Record<string, GameTournament>;
}

export interface TournamentScoreResult {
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
  /** Multi-path RTDB update for changed team/user point totals (empty when nothing changed). */
  updates: Record<string, number>;
}

/** Computes every member's and team's score from raw database snapshots. Never writes. */
export function computeTournamentScores(raw: RawTournamentData, now: number = Date.now()): TournamentScoreResult {
  const rawTeams = raw.teams || {};
  const rawUsers = raw.users || {};
  const rawMeetings = raw.meetings || {};
  const rawBusiness1 = raw.business1 || {};
  const rawBusiness2 = raw.business2 || {};
  const rawReferrals = raw.referrals || {};
  const rawVisitors = raw.visitors || {};
  const rawEvents = raw.events || {};
  const rawTwists = raw.twists || {};
  const rawMisc = raw.misc || {};
  const rawTourney = raw.tourney || {};
  const businessSourceMap: Record<string, 'business' | 'businesses'> = {};
  Object.keys(rawBusiness1).forEach((id) => { businessSourceMap[id] = 'business'; });
  Object.keys(rawBusiness2).forEach((id) => { businessSourceMap[id] = 'businesses'; });
  const rawBusiness: Record<string, Business> = { ...rawBusiness1, ...rawBusiness2 };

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

  // A completed tournament's scores freeze at its end date: nothing after it counts for its teams' members.
  const frozenAt: Record<string, number> = {};
  allTeams.forEach((team) => {
    const t = rawTourney[team.tournamentId || LEGACY_TOURNAMENT_ID];
    const end = t?.status === 'completed' && t.endDate ? new Date(t.endDate).getTime() : NaN;
    if (Number.isNaN(end)) return;
    Object.keys(userTeamMap).forEach((uid) => {
      if (userTeamMap[uid] === team) frozenAt[uid] = end;
    });
  });
  const counts = (m: { uid: string; joinedAtTimestamp: number }, t: number) =>
    t >= m.joinedAtTimestamp && t <= (frozenAt[m.uid] ?? Infinity);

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

    // Rated by the teams the two were on when they met, so points already granted do not change
    // when an elimination later moves one of them.
    // shortcut: only eliminations keep history (movedMembers); a deleted team's past B2Bs are re-rated by current teams.
    const teamIdThen = (uid: string, current: string) =>
      allTeams
        .filter(
          (t) =>
            t.eliminatedAt &&
            new Date(t.eliminatedAt).getTime() > actTime &&
            (t.movedMembers || []).some((x) => x.memberUid === uid),
        )
        .sort((a, b) => a.eliminatedAt!.localeCompare(b.eliminatedAt!))[0]?.id || current;
    const isCrossTeam =
      !isIntercity &&
      !isCrossChapter &&
      !!(
        req &&
        rec &&
        req.teamId &&
        rec.teamId &&
        teamIdThen(req.uid, req.teamId) !== teamIdThen(rec.uid, rec.teamId)
      );

    let meetingLabel = 'Standard B-2-B';
    let basePts = B2B_STANDARD_POINTS;
    if (isIntercity) {
      meetingLabel = 'Intercity B-2-B';
      basePts = B2B_INTERCITIES_POINTS;
    } else if (isCrossChapter) {
      meetingLabel = 'Cross Chapter B-2-B';
      basePts = B2B_CROSS_CHAPTER_POINTS;
    } else if (isCrossTeam) {
      meetingLabel = 'Cross Team B-2-B';
      basePts = B2B_CROSS_TEAM_POINTS;
    }

    if (req && req.teamId && counts(req, actTime)) {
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

    if (rec && rec.teamId && counts(rec, actTime)) {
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
      if (giver && giver.teamId && counts(giver, actTime)) {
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
      if (refGiver && refGiver.teamId && counts(refGiver, actTime)) {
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
    if (giver && giver.teamId && counts(giver, actTime)) {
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
    if (inviter && inviter.teamId && counts(inviter, actTime)) {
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
        visitorPhone: v.contactNumber || '',
        visitorEmail: v.email || '',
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

  // 5. Process Inductions (Sponsored Members - 10,000 / 5,000 / 4,000 base * multiplier)
  const eventDates: Record<string, string | undefined> = {};
  allEvents.forEach((ev) => { eventDates[ev.id] = ev.date; });
  allUsers.forEach((u) => {
    if (u.sponsoredByUid && memberBreakdowns[u.sponsoredByUid]) {
      const sponsor = memberBreakdowns[u.sponsoredByUid];
      const actTime = getActivityTimestamp(u);
      const dateStr = u.createdAt || 'N/A';
      if (sponsor.teamId && counts(sponsor, actTime)) {
        const induction = getInductionBase(u, allVisitors, eventDates);
        const pts = Math.round(induction.base * sponsor.multiplier);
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
          description: `Sponsored new member ${u.name}${u.businessName ? ` (${u.businessName})` : ''} - ${induction.label}`,
          basePoints: induction.base,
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
        if (counts(member, actTime)) {
          const scoring = calculateChapterMeetingPoints({
            status: record.status,
            recordedAt: record.recordedAt,
            hasBadge: record.hasBadge !== false,
            hasDressCode: record.hasDressCode !== false,
            isSubstitute: record.isSubstitute === true,
            multiplier: member.multiplier,
            eventStartTime: ev.date && ev.time ? `${String(ev.date).split('T')[0]}T${ev.time}` : ev.date,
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

  // 6b. Invited but never responded: same deduction as absent, for events from
  // NO_RESPONSE_PENALTY_FROM_MS onward (earlier events were left as scored). Giving the member an
  // attendance record (e.g. marking them present or excused) replaces this deduction.
  const usersById = new Map(allUsers.map((u) => [u.uid, u]));
  allEvents.forEach((ev) => {
    if (!ev || ev.status === 'cancelled' || ev.status === 'pending' || !ev.date) return;
    const startMs = parseEventStartTimeMs(ev.time ? `${String(ev.date).split('T')[0]}T${ev.time}` : ev.date);
    if (startMs === null || startMs < NO_RESPONSE_PENALTY_FROM_MS || startMs > now) return;
    const audience = eventAudienceChapterIds(ev);
    Object.values(memberBreakdowns).forEach((member) => {
      if (!member.teamId || !counts(member, startMs)) return;
      const user = usersById.get(member.uid);
      if (!user || user.isActive === false) return;
      if (audience.length > 0 && !audience.includes(String(user.chapterId || ''))) return;
      if (ev.attendanceRecords?.[member.uid] || ev.attendanceDetails?.[member.uid]?.status) return;
      if ((ev.attendees || []).includes(member.uid)) return;
      const pts = Math.round(MEETING_ABSENT_PENALTY * member.multiplier);
      member.attendancePoints += pts;
      member.awardedEntries.push({
        id: `noresp_${ev.id}_${member.uid}`,
        type: 'attendance',
        typeLabel: 'Meeting Attendance (NO RESPONSE)',
        memberUid: member.uid,
        memberName: member.name,
        teamId: member.teamId,
        teamName: member.teamName,
        description: `${ev.title || 'Chapter Meeting'} - invited, no response`,
        basePoints: MEETING_ABSENT_PENALTY,
        multiplier: member.multiplier,
        awardedPoints: pts,
        date: String(ev.date).split('T')[0],
        timestamp: startMs,
        canDelete: false,
        deletePath: '',
      });
    });
  });

  // 7. Process Approved Twists
  allTwistEntries.forEach((te) => {
    if (te.status === 'approved' && memberBreakdowns[te.memberUid]) {
      const member = memberBreakdowns[te.memberUid];
      const actTime = getActivityTimestamp(te);
      const dateStr = te.reviewedAt || te.submittedAt || 'N/A';
      if (member.teamId && counts(member, actTime)) {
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

  // 8. Process Miscellaneous Points (Granted by Jay Thakar / BBC Admin)
  allMiscEvents.forEach((mp) => {
    if (memberBreakdowns[mp.memberUid]) {
      const member = memberBreakdowns[mp.memberUid];
      const actTime = getActivityTimestamp(mp);
      const dateStr = mp.createdAt || 'N/A';
      if (member.teamId && counts(member, actTime)) {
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
  Object.values(memberBreakdowns).forEach((m) => {
    const until = Math.min(now, frozenAt[m.uid] ?? Infinity);
    if (m.teamId && m.joinedAtTimestamp && m.joinedAtTimestamp < until) {
      const WEEK = 7 * 24 * 60 * 60 * 1000;
      const elapsedWeeks = Math.max(0, Math.floor((until - m.joinedAtTimestamp) / WEEK));
      if (elapsedWeeks > 0) {
        // Penalise each completed week with zero activity, not total count vs weeks
        // (5 B2Bs in week 1 must not cover weeks 2-5).
        const activeWeeks = (match: (e: typeof m.awardedEntries[number]) => boolean) =>
          new Set(
            m.awardedEntries
              .filter(match)
              .map((e) => Math.floor((e.timestamp - m.joinedAtTimestamp) / WEEK))
              .filter((w) => w >= 0 && w < elapsedWeeks)
          );
        const b2bWeeks = activeWeeks((e) => e.type === 'meeting');
        const refWeeks = activeWeeks((e) => e.id.startsWith('ref_') && e.id.endsWith('_given'));
        const zeroWeeks = elapsedWeeks - b2bWeeks.size;
        const noRefWeeks = elapsedWeeks - refWeeks.size;
        if (zeroWeeks > 0) {
          m.zeroB2BPenaltyWeeks = zeroWeeks;
          m.zeroB2BPenaltyPoints = Math.round(zeroWeeks * B2B_ZERO_WEEKLY_PENALTY * m.multiplier);
        }
        if (noRefWeeks > 0) {
          m.noReferralPenaltyWeeks = noRefWeeks;
          m.noReferralPenaltyPoints = Math.round(noRefWeeks * REFERRAL_ZERO_WEEKLY_PENALTY * m.multiplier);
        }
        // One ledger row per penalised week, so deductions show in the points ledger.
        // They are computed (no record behind them), so they cannot be deleted or edited.
        const fmt = (ms: number) => new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
        const penaltyRows: Array<[Set<number>, string, string, number]> = [
          [b2bWeeks, 'b2b', 'No B-2-B meeting', B2B_ZERO_WEEKLY_PENALTY],
          [refWeeks, 'referral', 'No referral given', REFERRAL_ZERO_WEEKLY_PENALTY],
        ];
        const penaltyEntries: typeof m.awardedEntries = [];
        for (const [activeSet, key, label, base] of penaltyRows) {
          for (let w = 0; w < elapsedWeeks; w++) {
            if (activeSet.has(w)) continue;
            const start = m.joinedAtTimestamp + w * WEEK;
            penaltyEntries.push({
              id: `penalty_${key}_${m.uid}_w${w}`,
              type: 'penalty',
              typeLabel: `Weekly Penalty (${label})`,
              memberUid: m.uid,
              memberName: m.name,
              teamId: m.teamId,
              teamName: m.teamName,
              description: `${label} in week ${w + 1} (${fmt(start)} – ${fmt(start + WEEK - 1)})`,
              basePoints: base,
              multiplier: m.multiplier,
              awardedPoints: Math.round(base * m.multiplier),
              date: new Date(start + WEEK - 1).toISOString().slice(0, 10),
              timestamp: start + WEEK - 1,
              canDelete: false,
              deletePath: '',
            });
          }
        }
        m.awardedEntries.push(...penaltyEntries);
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

    // Count unique B2B meetings involving this team (intra-team meetings count once, not twice)
    const teamMeetingKeys = new Set<string>();
    members.forEach((m) => {
      m.awardedEntries.forEach((e) => {
        if (e.type === 'meeting') teamMeetingKeys.add(getMeetingEntryKey(e));
      });
    });
    const r2rCount = teamMeetingKeys.size;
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

    // Direct team-level misc points (granted directly to team rather than to an individual member)
    const directTeamMiscEvents = allMiscEvents.filter(
      (mp) => mp.teamId === team.id && (!mp.memberUid || !memberBreakdowns[mp.memberUid])
    );
    const directTeamMiscPoints = directTeamMiscEvents.reduce((s, mp) => s + Number(mp.points || 0), 0);
    const bonusPoints = members.reduce((s, m) => s + m.twistsPoints + m.miscPoints, 0) + directTeamMiscPoints;

    const totalPoints =
      r2rPoints +
      businessGivenPoints +
      referralsPoints +
      attendancePoints +
      visitorsPoints +
      inductionsPoints +
      bonusPoints +
      (team.eliminationBonus || 0);

    const directTeamAwardedEntries: AwardedPointEntry[] = directTeamMiscEvents.map((mp) => ({
      id: `misc_${mp.id}`,
      type: 'misc',
      typeLabel: `Misc Points (${mp.grantedBy || 'Jay Thakar'})`,
      memberUid: '',
      memberName: `${team.name} (Team Award)`,
      teamId: team.id,
      teamName: team.name,
      description: mp.reason || 'Granted to team by Jay Thakar',
      basePoints: Number(mp.points || 0),
      multiplier: 1.0,
      awardedPoints: Number(mp.points || 0),
      date: mp.createdAt || 'N/A',
      timestamp: getActivityTimestamp(mp),
      canDelete: true,
      deletePath: `gameMiscPoints/${mp.id}`,
    }));

    const teamAwardedEntries = [
      ...members.flatMap((m) => m.awardedEntries),
      ...directTeamAwardedEntries,
    ].sort((a, b) => b.timestamp - a.timestamp);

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

  // Calculate Overall Statistics (count unique B2B meetings across all teams so cross-team meetings count once)
  const overallMeetingKeys = new Set<string>();
  teamBreakdowns.forEach((t) => {
    t.awardedEntries.forEach((e) => {
      if (e.type === 'meeting') overallMeetingKeys.add(getMeetingEntryKey(e));
    });
  });

  const overallStats = {
    totalR2R: overallMeetingKeys.size,
    totalBusinessDealsAmount: teamBreakdowns.reduce((s, t) => s + t.businessGivenAmount, 0),
    totalReferrals: teamBreakdowns.reduce((s, t) => s + t.referralsCount, 0),
    totalRefBusinessAmount: teamBreakdowns.reduce((s, t) => s + t.refBusinessAmount, 0),
    totalVisitors: teamBreakdowns.reduce((s, t) => s + t.visitorsCount, 0),
    totalInductions: teamBreakdowns.reduce((s, t) => s + t.inductionsCount, 0),
  };

  // Sync back to Realtime Database only if points have changed
  const updates: Record<string, number> = {};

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


  const tournamentMembers = Object.values(memberBreakdowns).filter(
    (m) => !!m.teamId && m.teamName && m.teamName.trim().toLowerCase() !== 'unassigned'
  );

  return {
    teams: teamBreakdowns,
    members: tournamentMembers,
    overallStats,
    updates,
  };}
