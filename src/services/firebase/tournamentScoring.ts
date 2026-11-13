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
import { computeTournamentScores, OFFICIAL_BBL_TEAMS } from './scoringEngine';
import type { MemberScoreBreakdown, TeamScoreBreakdown } from './scoringEngine';

export * from './scoringEngine';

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

  // Read-only: scores are written by the recalculateScores Cloud Function, not by clients.
  const { updates: _serverOnly, ...result } = computeTournamentScores({
    teams: teamsSnap.exists() ? teamsSnap.val() : {},
    users: usersSnap.exists() ? usersSnap.val() : {},
    meetings: meetingsSnap.exists() ? meetingsSnap.val() : {},
    business1: businessSnap1.exists() ? businessSnap1.val() : {},
    business2: businessSnap2.exists() ? businessSnap2.val() : {},
    referrals: referralsSnap.exists() ? referralsSnap.val() : {},
    visitors: visitorsSnap.exists() ? visitorsSnap.val() : {},
    events: eventsSnap.exists() ? eventsSnap.val() : {},
    twists: twistEntriesSnap.exists() ? twistEntriesSnap.val() : {},
    misc: miscSnap.exists() ? miscSnap.val() : {},
    tourney: tourneySnap.exists() ? tourneySnap.val() : {},
  });
  return result;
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
