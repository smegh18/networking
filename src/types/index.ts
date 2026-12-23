import type { NavigatorScreenParams } from '@react-navigation/native';

export type AccessRole = 'member' | 'admin' | 'superadmin';
export type LeadershipRole =
  | 'member'
  | 'president'
  | 'vice_president'
  | 'secretary_treasurer'
  | 'lead_visitor_host'
  | 'coordinator'
  | 'mentor_coordinator'
  | 'central_sop_head'
  | 'regional_chairman'
  | 'chapter_launch_director'
  | 'founder'
  | 'support_director'
  | 'title_sponsor'
  | 'team_sponsor'
  | 'commissioner';

export interface BioSheetGains {
  goals?: string;
  accomplishments?: string;
  interests?: string;
  networks?: string;
  skills?: string;
}

export interface BioSheetTops {
  idealReferral?: string;
  topProduct?: string;
  goldenGoose?: string;
}

export interface BioSheet {
  aboutMe?: string;
  yearsInBusiness?: string;
  previousJobs?: string;
  spouseName?: string;
  children?: string;
  pets?: string;
  hobbies?: string;
  cityOfResidence?: string;
  yearsInCity?: string;
  burningDesire?: string;
  secretToSuccess?: string;
  unknownFact?: string;
  gains?: BioSheetGains;
  tops?: BioSheetTops;
  updatedAt?: string;
}

export interface User {
  uid: string;
  email: string;
  firstName?: string;
  lastName?: string;
  name: string;
  phone: string;
  photoURL: string;
  businessName: string;
  businessDescription: string;
  companyType?: string;
  businessCategory: string;
  category?: string;
  businessTags: string[];
  businessPhotos: string[];
  gstCertificates?: string[];
  services?: string[];
  businessAddress?: string;
  businessArea?: string;
  isWhatsAppSame?: boolean;
  socialLinks: SocialLinks;
  chapterId: string;
  chapterName?: string;
  city?: string;
  location: Location;
  dateOfBirth: string;
  language: Language;
  biometricEnabled: boolean;
  hasPinSetup?: boolean;
  pinHash?: string;
  role?: AccessRole;
  leadershipRole?: LeadershipRole;
  leadershipRolePoints?: number;
  leadershipRoleCity?: string;
  leadershipRoleChapterIds?: string[];
  sponsoredBy?: string;
  sponsoredByName?: string;
  sponsoredByUid?: string;
  bioSheet?: BioSheet;
  gameRole?: 'title_sponsor' | 'team_sponsor' | 'commissioner' | 'player';
  commissionerTeamIds?: string[];
  gameTeamId?: string;
  gameJoinedAt?: string;
  gamePoints?: number;
  isDummy?: boolean;
  isActive?: boolean;
  /** Set true once the user finishes registration. */
  profileComplete?: boolean;
  pushToken?: string;
  /** Push notifications switched off in Settings. */
  pushOptOut?: boolean;
  /** Members this member blocked: uid -> name (listed in Settings to unblock). */
  blockedUids?: Record<string, string>;
  /** Build last seen running for this member: app version, OTA update id, platform. */
  client?: { v?: string; u?: string; p?: string };
  createdAt: string;
  updatedAt: string;
}

export interface SocialLinks {
  instagram: string;
  facebook: string;
  whatsapp: string;
  linkedin: string;
  google?: string;
}

export interface Location {
  city: string;
  state: string;
  area?: string;
  pinCode?: string;
  placeId?: string;
  latitude?: number;
  longitude?: number;
}

export interface Chapter {
  id: string;
  name: string;
  location: Location;
  memberCount: number;
  dateOfLaunch?: string;
  /** false = inactive: hidden from new-member registration only; existing members and stats unchanged. Missing = active. */
  isActive?: boolean;
  createdAt: string;
}

export type EventAttendanceStatus = 'attending' | 'not_attending' | 'substituted';
export type EventCheckInStatus = 'present' | 'late' | 'absent';
export type EventCheckInSource = 'scanner' | 'manual' | 'self';

export interface EventAttendanceDetail {
  status: EventAttendanceStatus;
  substituteName?: string;
  substitutePhone?: string;
  substitutionCount?: number;
  updatedAt: string;
}

export interface EventCheckInRecord {
  status: EventCheckInStatus;
  recordedAt: string;
  updatedAt: string;
  source: EventCheckInSource;
  updatedBy?: string;
  userName?: string;
  userPhone?: string;
  userEmail?: string;
  hasBadge?: boolean;
  hasDressCode?: boolean;
  isSubstitute?: boolean;
  substituteName?: string;
  lateArrivalMinutes?: number;
  calculatedPoints?: number;
}

export interface Event {
  id: string;
  title: string;
  description: string;
  date: string;
  time: string;
  location: string;
  organizer: string;
  organizerName: string;
  chapterId: string;
  chapterIds?: string[];
  type: 'meeting' | 'event' | 'webinar' | 'training';
  status?: 'approved' | 'pending' | 'rejected' | 'published' | 'cancelled';
  submittedByUid?: string;
  submittedByName?: string;
  remindersSent?: Record<string, boolean>;
  attendees: string[];
  /** Per-user attendance state (uid -> detail). Persisted in RTDB. */
  attendanceDetails?: Record<string, EventAttendanceDetail>;
  /** Per-user attendance records captured by admin scanning/manual entry. */
  attendanceRecords?: Record<string, EventCheckInRecord>;
  /** UIDs that have been marked present at the event. */
  checkedInUsers?: string[];
  /** Rotating check-in tokens written by the admin's live QR screen. */
  checkinTokens?: { current?: string; previous?: string | null };
  /** UIDs that have viewed this event. */
  viewedBy?: string[];
  imageURL: string;
  /** Attendance fee in rupees. Deducted from the wallet on accept only when feeMandatory is true. */
  feeAmount?: number;
  feeMandatory?: boolean;
  createdAt: string;
  updatedAt?: string;
}

export type TopUpMethod = 'upi' | 'netbanking' | 'cheque' | 'cash';

export interface TopUp {
  amount: number;
  method: TopUpMethod;
  proofUrl?: string;
  status: 'pending' | 'approved' | 'rejected';
  reason?: string;
  createdAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface WalletTransaction {
  type: 'topup' | 'event_fee' | 'member_expense';
  /** Positive for money in, negative for a fee. */
  amount: number;
  balanceAfter: number;
  method?: TopUpMethod;
  eventId?: string;
  eventTitle?: string;
  /** The fee was charged for declining. */
  declined?: boolean;
  at: string;
}

/** financialLedger/{id}: the admins' own income/expense record. Only member_balance and member_expense touch wallets. */
export interface LedgerEntry {
  type: 'income' | 'expense';
  /** Income: member_balance, sponsorship or advertisement. Expense: an event type, member_expense or others. */
  category: string;
  /** member_balance and member_expense only; the amount is split equally between them. */
  memberIds?: Record<string, true>;
  method: TopUpMethod;
  /** Total in rupees. */
  amount: number;
  /** YYYY-MM-DD */
  date: string;
  proofUrl?: string;
  remarks: string;
  /** Set by the server: wallets were credited or deducted, so only date, proof and remarks can change. */
  credited?: true;
  /** Deleted entries stay here as the archive and count towards nothing. */
  deletedAt?: string;
  deletedBy?: string;
  createdAt: string;
  createdBy: string;
  updatedAt?: string;
  updatedBy?: string;
}

/** wallets/{uid}: written only by Cloud Functions (functions/lib/wallet.js). */
export interface Wallet {
  /** Negative after declining a mandatory-fee event without enough balance. */
  balance?: number;
  locked?: boolean;
  transactions?: Record<string, WalletTransaction>;
  topUps?: Record<string, TopUp>;
}

export interface Meeting {
  id: string;
  requesterId: string;
  requesterName: string;
  requesteeId: string;
  requesteeName: string;
  type: 'b2b' | 'one_on_one';
  status: 'pending' | 'accepted' | 'rejected' | 'completed';
  scheduledDate: string;
  scheduledTime: string;
  notes: string;
  /** UIDs that have viewed this meeting. */
  viewedBy?: string[];
  createdAt: string;
}

export interface Referral {
  id: string;
  askId?: string;
  giverId: string;
  giverName: string;
  receiverId: string;
  receiverName: string;
  businessDescription: string;
  contactName: string;
  contactPhone: string;
  status: 'pending' | 'contacted' | 'completed' | 'lost';
  amount: number;
  /** UIDs that have viewed this referral. */
  viewedBy?: string[];
  createdAt: string;
}

export interface VisitorInvite {
  id: string;
  name: string;
  email: string;
  contactNumber: string;
  businessName: string;
  inviterUid: string;
  inviterName: string;
  eventId: string;
  eventTitle: string;
  status: 'pending' | 'accepted' | 'rejected' | 'attended';
  createdAt: string;
}

export interface Ad {
  id: string;
  userId: string;
  /** 'fullscreen' pops up on the dashboard at app launch; missing means 'banner'. */
  adType?: 'banner' | 'fullscreen';
  /** Optional navigation target for the banner. Defaults to user profile if omitted. */
  targetType?: 'user' | 'event' | 'url';
  /** UID for user target, or eventId for event target. */
  targetId?: string;
  /** Web URL for redirecting upon clicking the banner. */
  redirectUrl?: string;
  /** Alias for redirectUrl. */
  targetUrl?: string;
  /** Audience scope: 'all' for all chapters/users, 'specific_chapters' for targeted chapters. */
  targetAudience?: 'all' | 'specific_chapters';
  /** Targeted chapter IDs. */
  chapterIds?: string[];
  /** Single chapter target for backward compatibility. */
  chapterId?: string;
  placement?: 'home_carousel' | 'sponsor_banner' | 'game_screen' | 'events_screen' | 'network_screen' | 'footer';
  sponsorType?: 'title_sponsor' | 'team_sponsor' | 'general' | 'regular';
  businessName: string;
  imageURL: string;
  title: string;
  description: string;
  active: boolean;
  createdAt: string;
  expiresAt: string;
}

export interface GameTournament {
  id: string;
  name: string;
  status: 'active' | 'completed' | 'draft';
  weeklyEliminationDeadline: string; // ISO string
  titleSponsorName?: string;
  titleSponsorUid?: string;
  titleSponsorAdId?: string;
  commissionerUids?: string[];
  rules?: string;
  /** When true, members see only their own team's score in the app. */
  hideOtherTeamScores?: boolean;
  /** Set when the tournament is ended; scoring for its teams stops counting activity after it. */
  endDate?: string;
  createdAt: string;
}

export interface GameTeam {
  id: string;
  tournamentId?: string;
  name: string;
  color: string;
  chapterId?: string;
  chapterName?: string;
  titleSponsorName?: string;
  titleSponsorUid?: string;
  sponsorName?: string;
  sponsorUid?: string;
  commissionerUid?: string;
  commissionerName?: string;
  memberUids: string[];
  memberJoinedAt?: Record<string, string>;
  points: number;
  /** Points inherited from eliminated/deleted teams; recalculation adds this to the member total. */
  eliminationBonus?: number;
  isEliminated?: boolean;
  eliminatedAt?: string;
  /** Where each member went when this team was eliminated, and the points they had earned for it. */
  movedMembers?: { memberUid: string; targetTeamId: string; targetTeamName: string; points?: number }[];
  createdAt?: string;
}

export interface GameTwist {
  id: string;
  tournamentId?: string;
  title: string;
  description: string;
  points: number;
  deadline?: string;
  createdBy: string;
  status: 'draft' | 'published';
  createdAt: string;
  /** Set when the twist is first published; admin list sorts by this (newest first). */
  publishedAt?: string;
  updatedAt?: string;
}

export interface GameTwistEntry {
  id: string;
  twistId: string;
  twistTitle: string;
  teamId?: string;
  teamName?: string;
  memberUid: string;
  memberName: string;
  proofText: string;
  proofImageUrl?: string;
  status: 'draft' | 'pending' | 'approved' | 'rejected';
  submittedAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNotes?: string;
  pointsAwarded?: number;
}

export interface GameMiscPointsEvent {
  id: string;
  memberUid: string;
  memberName: string;
  teamId?: string;
  points: number;
  reason: string;
  grantedBy: string; // e.g. "Jay Thakar"
  grantedByEmail: string; // "bbcndevteam@gmail.com"
  createdAt: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  type: 'birthday' | 'event' | 'meeting' | 'referral' | 'system';
  title: string;
  body: string;
  data: Record<string, string>;
  read: boolean;
  createdAt: string;
}

export interface DashboardStats {
  bbcTotal?: number;
  chapterBusiness?: number;
  cityBusiness?: number;
  businessReceived?: number;
  businessGiven?: number;
  referralGiven?: number;
  referralReceived?: number;
  businessGivenAmount?: number;
  businessReceivedAmount?: number;
}

/** lead: business received from anyone, including people outside the app (no member giver). */
export type BusinessType = 'ask_board' | 'one_on_one' | 'referral' | 'lead';

export interface Business {
  id: string;
  date: string;
  name: string;
  chapterId: string;
  chapterName: string;
  type: BusinessType;
  status?: 'pending' | 'approved' | 'rejected';
  givenById: string;
  givenByName: string;
  givenToId: string;
  givenToName: string;
  referredById?: string;
  referredByName?: string;
  amount: number;
  askId?: string;
  referralId?: string;
  message?: string;
  createdAt: string;
}

export interface CategoryRequest {
  id: string;
  category: string;
  requestedById: string;
  requestedByName: string;
  requestedByBusinessName: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  updatedAt?: string;
  adminResponse?: string;
}

export interface SearchResult {
  id: string;
  type: 'business' | 'tag' | 'category';
  user: User;
  matchField: string;
}

export interface Ask {
  id: string;
  service: string;
  category: string;
  description: string;
  askerName: string;
  askerUid: string;
  askerBusinessName: string;
  askerPhone: string;
  askerWhatsapp: string;
  createdAt: string;
  status?: 'open' | 'closed' | 'pending' | 'approved' | 'rejected';
}

export interface ContentReport {
  id: string;
  targetType: 'ask' | 'member';
  targetId: string;
  targetUid: string;
  targetName: string;
  reason: string;
  reporterUid: string;
  status: 'open' | 'resolved';
  createdAt: string;
  resolvedAt?: string;
}

export interface BusinessConfig {
  businessCategories: string[];
  servicesByCategory: Record<string, string[]>;
  tagsByCategory: Record<string, string[]>;
  popularTags: string[];
}

export type Language = 'en' | 'hi' | 'gu';

export type RootStackParamList = {
  Auth: undefined;
  Main: undefined;
  Admin: undefined;
};

export type AuthStackParamList = {
  Welcome: undefined;
  PhoneLogin: { mode?: 'register' } | undefined;
  Register: { email?: string; phone?: string };
  LanguageSelect: undefined;
  AdminLogin: undefined;
};

export type MainTabParamList = {
  DashboardTab: NavigatorScreenParams<DashboardStackParamList> | undefined;
  NetworkTab: NavigatorScreenParams<NetworkStackParamList> | undefined;
  ProfileTab: NavigatorScreenParams<ProfileStackParamList> | undefined;
  MoreTab: NavigatorScreenParams<MoreStackParamList> | undefined;
};

export type MoreStackParamList = {
  More: undefined;
  Wallet: undefined;
  Notifications: undefined;
  NotificationDetail: { notificationId: string };
  InviteVisitor: undefined;
  Events: undefined;
  EventDetail: { eventId: string };
  EventAttendanceScanner: { eventId: string };
  ReferralStatus: undefined;
  GiveDirectReferral: undefined;
  Settings: undefined;
  LanguageSettings: undefined;
  GameScreen: undefined;
  SubmitEvent: undefined;
};

export type DashboardStackParamList = {
  Dashboard: undefined;
  SearchResults: { query: string };
  Events: undefined;
  EventDetail: { eventId: string };
  EventAttendanceScanner: { eventId: string };
  ScheduleMeeting: {
    userId?: string;
    askId?: string;
    askService?: string;
    askCategory?: string;
    askDescription?: string;
  };
  ReferralStatus: undefined;
  AskDetail: { askId: string };
  Interactions: { tab?: 'sent' | 'received' | 'completed' } | undefined;
  InviteVisitor: undefined;
  BusinessGiven: undefined;
  AddBusiness: undefined;
  GiveDirectReferral: undefined;
  GameScreen: undefined;
  SubmitEvent: undefined;
};

export type NetworkStackParamList = {
  Network: undefined;
  BusinessProfile: { userId: string };
  Filter: undefined;
  Request: { userId: string; type: 'b2b' | 'one_on_one' };
};

export type NotificationsStackParamList = {
  Notifications: undefined;
  NotificationDetail: { notificationId: string };
};

export type ProfileStackParamList = {
  Profile: undefined;
  EditProfile: undefined;
  BusinessPhotos: undefined;
  Settings: undefined;
  LanguageSettings: undefined;
};
