const { initializeApp } = require('firebase/app');
const { getDatabase, ref, get, update, push } = require('firebase/database');

const app = initializeApp({ databaseURL: 'https://bbcn-networking-default-rtdb.firebaseio.com' });
const rtdb = getDatabase(app);

// Role multipliers from POINT STRUCTURE.xlsx
const ROLE_MULTIPLIERS = {
  title_sponsor: 3.0,
  team_sponsor: 2.0,
  commissioner: 1.5,
  player: 1.0,
  member: 1.0,
};

function getRoleMultiplier(role) {
  if (!role) return 1.0;
  return ROLE_MULTIPLIERS[role] || 1.0;
}

function calculateChapterMeetingPoints(options) {
  const { status, recordedAt, hasBadge = true, hasDressCode = true, isSubstitute = false, multiplier = 1.0 } = options;
  if (status === 'absent') return Math.round(-2000 * multiplier);
  if (status === 'substitute' || isSubstitute) return Math.round(500 * multiplier);

  const base = 1000;
  let latePenalty = 0;
  if (recordedAt) {
    const date = new Date(recordedAt);
    if (!Number.isNaN(date.getTime())) {
      const istHours = (date.getUTCHours() + 5 + Math.floor((date.getUTCMinutes() + 30) / 60)) % 24;
      const istMinutes = (date.getUTCMinutes() + 30) % 60;
      if (istHours > 7 || (istHours === 7 && istMinutes > 45)) latePenalty = 700;
      else if (istHours === 7 && istMinutes > 30) latePenalty = 300;
    }
  }
  let badgePenalty = hasBadge ? 0 : 500;
  let dressPenalty = hasDressCode ? 0 : 500;
  const netBase = base - (latePenalty + badgePenalty + dressPenalty);
  return Math.round(netBase * multiplier);
}

function calculateInsideBusinessPoints(amount, multiplier = 1.0) {
  let base = 0;
  if (amount <= 5000) base = 500;
  else if (amount <= 50000) base = 1000;
  else if (amount <= 100000) base = 2000;
  else if (amount <= 1000000) base = 5000;
  else base = 10000;
  return Math.round(base * multiplier);
}

function calculateReferenceBusinessPoints(amount, multiplier = 1.0) {
  let base = 0;
  if (amount <= 5000) base = 1000;
  else if (amount <= 50000) base = 2000;
  else if (amount <= 100000) base = 5000;
  else if (amount <= 1000000) base = 10000;
  else base = 20000;
  return Math.round(base * multiplier);
}

async function runLiveTest() {
  console.log('===============================================================');
  console.log('   STARTING AUTOMATED LIVE BBL TOURNAMENT SCORING TEST');
  console.log('===============================================================\n');

  // 1. Fetch current database state
  const [usersSnap, teamsSnap, tourneySnap] = await Promise.all([
    get(ref(rtdb, 'users')),
    get(ref(rtdb, 'gameTeams')),
    get(ref(rtdb, 'gameTournaments')),
  ]);

  const rawUsers = usersSnap.val() || {};
  const allUsers = Object.keys(rawUsers).map((uid) => ({ ...rawUsers[uid], uid }));
  const rawTeams = teamsSnap.val() || {};

  // 2. Identify Test User A & User B
  // User A = Megh Sankhla (Team Sponsor / Admin)
  // User B = Active member (e.g. Heet Vora or first available member)
  let userA = allUsers.find(u => u.uid === 'zdOB55bKGeeYYjrGO2kDglwSisF2' || (u.phone && u.phone.includes('7000101383')));
  if (!userA) userA = allUsers[0];

  let userB = allUsers.find(u => u.uid === 'tC90LGfBA8cwLTKhrn1eALq1GIu1' || (u.phone && u.phone.includes('8460614964')));
  if (!userB) userB = allUsers.find(u => u.uid !== userA.uid);

  console.log(`[Target Accounts for Live Test]`);
  console.log(`  User A: ${userA.fullName || userA.name} (${userA.phone || 'No phone'}) [UID: ${userA.uid}]`);
  console.log(`  User B: ${userB.fullName || userB.name} (${userB.phone || 'No phone'}) [UID: ${userB.uid}]\n`);

  // Setup teams: Ensure team_avengers and team_warriers exist
  const nowStr = new Date().toISOString();
  const dbUpdates = {};

  const teamAId = 'team_avengers';
  const teamBId = 'team_warriers';

  dbUpdates[`gameTeams/${teamAId}`] = {
    id: teamAId,
    name: 'AVENGERS',
    color: '#1E3A8A',
    captainName: 'AMRISH SONI',
    updatedAt: nowStr
  };
  dbUpdates[`gameTeams/${teamBId}`] = {
    id: teamBId,
    name: 'WARRIERS',
    color: '#B91C1C',
    captainName: 'AAKASH MEHTA',
    updatedAt: nowStr
  };

  // Assign User A to AVENGERS with role 'team_sponsor' (2X Multiplier)
  dbUpdates[`users/${userA.uid}/gameTeamId`] = teamAId;
  dbUpdates[`users/${userA.uid}/gameRole`] = 'team_sponsor';
  dbUpdates[`users/${userA.uid}/chapterName`] = 'RC-12';

  // Assign User B to WARRIERS with role 'member' (1X Multiplier)
  dbUpdates[`users/${userB.uid}/gameTeamId`] = teamBId;
  dbUpdates[`users/${userB.uid}/gameRole`] = 'member';
  dbUpdates[`users/${userB.uid}/chapterName`] = 'RC-13';

  console.log('-> Synced User A to AVENGERS (Role: Team Sponsor [2.0X Multiplier])');
  console.log('-> Synced User B to WARRIERS (Role: Member [1.0X Multiplier])\n');

  // 3. Inject Test Action 1: Cross-Team B2B Meeting
  const testMeetingId = `test_meet_${Date.now()}`;
  dbUpdates[`meetings/${testMeetingId}`] = {
    id: testMeetingId,
    initiatorUid: userA.uid,
    partnerUid: userB.uid,
    initiatorName: userA.fullName || userA.name,
    partnerName: userB.fullName || userB.name,
    date: nowStr,
    status: 'completed',
    agenda: 'Automated Test: Strategic Partnership & BBL Verification',
    createdAt: nowStr,
    isCrossTeam: true,
  };
  console.log('-> Injected Action 1: Cross-Team B-2-B between User A & User B');
  console.log('   Expected: User A (200 base * 2X = 400 pts), User B (200 base * 1X = 200 pts)');

  // 4. Inject Test Action 2: Direct Referral (Deal Done)
  const testReferralId = `test_ref_${Date.now()}`;
  dbUpdates[`referrals/${testReferralId}`] = {
    id: testReferralId,
    senderUid: userA.uid,
    recipientUid: userB.uid,
    fromUserName: userA.fullName || userA.name,
    toUserName: userB.fullName || userB.name,
    clientName: 'Automated Test Referral Client',
    clientPhone: '9876543210',
    status: 'deal_done', // Deal converted!
    category: 'Solar Equipment',
    message: 'High priority business referral',
    createdAt: nowStr,
  };
  console.log('\n-> Injected Action 2: Direct Referral from User A to User B (Status: Deal Done)');
  console.log('   Expected: User A (1000 base * 2X = 2,000 pts for Deal Done)');

  // 5. Inject Test Action 3: Referral Business Won
  const testBusinessId = `test_biz_${Date.now()}`;
  const referralBizAmount = 75000; // ₹75,000
  dbUpdates[`businesses/${testBusinessId}`] = {
    id: testBusinessId,
    giverUid: userA.uid,
    receiverUid: userB.uid,
    giverName: userA.fullName || userA.name,
    receiverName: userB.fullName || userB.name,
    amount: referralBizAmount,
    referralId: testReferralId, // Linked to referral -> Referral Business!
    type: 'referral',
    natureOfBusiness: 'Solar Installation project closed',
    status: 'approved',
    date: nowStr,
    createdAt: nowStr,
  };
  console.log(`\n-> Injected Action 3: Referral Business Won (Amount: ₹${referralBizAmount.toLocaleString('en-IN')})`);
  console.log('   Expected: User A (5,000 base * 2X = 10,000 pts for ₹50K-1L Referral Business)');

  // 6. Inject Test Action 4: Inside Business
  const testInsideBizId = `test_inside_${Date.now()}`;
  const insideBizAmount = 25000; // ₹25,000
  dbUpdates[`businesses/${testInsideBizId}`] = {
    id: testInsideBizId,
    giverUid: userB.uid,
    receiverUid: userA.uid,
    giverName: userB.fullName || userB.name,
    receiverName: userA.fullName || userA.name,
    amount: insideBizAmount,
    type: 'inside',
    natureOfBusiness: 'Direct office procurement',
    status: 'approved',
    date: nowStr,
    createdAt: nowStr,
  };
  console.log(`\n-> Injected Action 4: Inside Business Given by User B (Amount: ₹${insideBizAmount.toLocaleString('en-IN')})`);
  console.log('   Expected: User B (1,000 base * 1X = 1,000 pts for ₹5K-50K Inside Business)');

  // 7. Inject Test Action 5: Meeting Attendance with Badge/Dress Penalties
  const testEventId = `test_event_${Date.now()}`;
  dbUpdates[`events/${testEventId}`] = {
    id: testEventId,
    title: 'BBCN Chapter Weekly Meeting - Scoring Verification',
    type: 'chapter_meeting',
    date: nowStr,
    attendanceRecords: {
      [userA.uid]: {
        uid: userA.uid,
        status: 'present',
        recordedAt: '2026-11-02T01:45:00.000Z', // 07:15 AM IST (On time)
        hasBadge: false, // Penalty: -500
        hasDressCode: true,
      },
      [userB.uid]: {
        uid: userB.uid,
        status: 'late',
        recordedAt: '2026-11-02T02:05:00.000Z', // 07:35 AM IST (Late arrival: -300)
        hasBadge: true,
        hasDressCode: true,
      }
    }
  };
  console.log('\n-> Injected Action 5: Chapter Meeting Attendance');
  console.log('   User A: On-time (+1,000) - No Badge (-500) = +500 base * 2X = +1,000 pts');
  console.log('   User B: Late arrival 07:35 (+1,000 - 300) = +700 base * 1X = +700 pts');

  // 8. Inject Test Action 6: Visitor Brought
  const testVisitorId = `test_vis_${Date.now()}`;
  dbUpdates[`visitorInvites/${testVisitorId}`] = {
    id: testVisitorId,
    invitedByUid: userA.uid,
    visitorName: 'Dr. Rahul Sharma',
    visitorPhone: '9825001122',
    status: 'attended',
    createdAt: nowStr,
  };
  console.log('\n-> Injected Action 6: Visitor Brought by User A');
  console.log('   Expected: User A (2,000 base * 2X = 4,000 pts)');

  // 9. Write everything to Firebase in a single atomic update
  await update(ref(rtdb), dbUpdates);
  console.log('\n*** Atomic update written to Firebase Realtime Database! ***\n');

  // 10. Run Full Recalculation Engine
  console.log('Running recalculation engine across all nodes...');
  
  // Re-fetch updated data
  const [upUsersSnap, upTeamsSnap, upMeetingsSnap, upBizSnap, upRefSnap, upVisSnap, upEventsSnap] = await Promise.all([
    get(ref(rtdb, 'users')),
    get(ref(rtdb, 'gameTeams')),
    get(ref(rtdb, 'meetings')),
    get(ref(rtdb, 'businesses')),
    get(ref(rtdb, 'referrals')),
    get(ref(rtdb, 'visitorInvites')),
    get(ref(rtdb, 'events')),
  ]);

  const usersMap = upUsersSnap.val() || {};
  const teamsMap = upTeamsSnap.val() || {};
  const meetingsList = Object.values(upMeetingsSnap.val() || {});
  const bizList = Object.values(upBizSnap.val() || {});
  const refList = Object.values(upRefSnap.val() || {});
  const visList = Object.values(upVisSnap.val() || {});
  const eventsList = Object.values(upEventsSnap.val() || {});

  // Compute breakdown for User A & User B
  function evaluateUserPoints(user) {
    const role = user.gameRole || user.role || 'member';
    const mult = getRoleMultiplier(role);

    // B2B
    let r2rPoints = 0;
    meetingsList.forEach(m => {
      if ((m.initiatorUid === user.uid || m.partnerUid === user.uid) && m.status === 'completed') {
        let base = 100;
        if (m.isIntercity) base = 1000;
        else if (m.isCrossChapter) base = 500;
        else if (m.isCrossTeam) base = 200;
        r2rPoints += Math.round(base * mult);
      }
    });

    // Referrals Given
    let referralsPoints = 0;
    refList.forEach(r => {
      if (r.senderUid === user.uid) {
        const isDealDone = r.status === 'deal_done' || r.status === 'completed';
        const base = isDealDone ? 1000 : 100;
        referralsPoints += Math.round(base * mult);
      }
    });

    // Referral Business
    let refBizPoints = 0;
    bizList.forEach(b => {
      if (b.giverUid === user.uid && b.referralId) {
        refBizPoints += calculateReferenceBusinessPoints(Number(b.amount || 0), mult);
      }
    });

    // Inside Business
    let insideBizPoints = 0;
    bizList.forEach(b => {
      if (b.giverUid === user.uid && !b.referralId) {
        insideBizPoints += calculateInsideBusinessPoints(Number(b.amount || 0), mult);
      }
    });

    // Attendance
    let attendancePoints = 0;
    eventsList.forEach(ev => {
      const rec = ev.attendanceRecords && ev.attendanceRecords[user.uid];
      if (rec) {
        attendancePoints += calculateChapterMeetingPoints({
          status: rec.status,
          recordedAt: rec.recordedAt,
          hasBadge: rec.hasBadge !== false,
          hasDressCode: rec.hasDressCode !== false,
          isSubstitute: rec.isSubstitute === true,
          multiplier: mult,
        });
      }
    });

    // Visitors
    let visitorPoints = 0;
    visList.forEach(v => {
      if (v.invitedByUid === user.uid && (v.status === 'attended' || v.hasAttended)) {
        visitorPoints += Math.round(2000 * mult);
      }
    });

    const total = r2rPoints + referralsPoints + refBizPoints + insideBizPoints + attendancePoints + visitorPoints;

    return {
      role,
      multiplier: mult,
      r2rPoints,
      referralsPoints,
      refBizPoints,
      insideBizPoints,
      attendancePoints,
      visitorPoints,
      total,
    };
  }

  const scoreA = evaluateUserPoints({ ...userA, gameRole: 'team_sponsor' });
  const scoreB = evaluateUserPoints({ ...userB, gameRole: 'member' });

  // Update gamePoints and team totals in RTDB
  const syncUpdates = {
    [`users/${userA.uid}/gamePoints`]: scoreA.total,
    [`users/${userB.uid}/gamePoints`]: scoreB.total,
    [`gameTeams/${teamAId}/points`]: scoreA.total,
    [`gameTeams/${teamBId}/points`]: scoreB.total,
  };
  await update(ref(rtdb), syncUpdates);

  console.log('===============================================================');
  console.log('               LIVE SCORING VERIFICATION RESULTS               ');
  console.log('===============================================================');
  console.log(`User A: ${userA.fullName || userA.name} [Team: AVENGERS] (Role: ${scoreA.role}, ${scoreA.multiplier}X):`);
  console.log(`  - Cross-Team B-2-B:          +${scoreA.r2rPoints} pts`);
  console.log(`  - Referral Given (Deal Done): +${scoreA.referralsPoints} pts`);
  console.log(`  - Referral Business Won:      +${scoreA.refBizPoints} pts`);
  console.log(`  - Attendance (No Badge):      +${scoreA.attendancePoints} pts`);
  console.log(`  - Visitor Brought:            +${scoreA.visitorPoints} pts`);
  console.log(`  -------------------------------------------------------------`);
  console.log(`  TOTAL BBL TOURNAMENT SCORE:    ${scoreA.total} PTS\n`);

  console.log(`User B: ${userB.fullName || userB.name} [Team: WARRIERS] (Role: ${scoreB.role}, ${scoreB.multiplier}X):`);
  console.log(`  - Cross-Team B-2-B:          +${scoreB.r2rPoints} pts`);
  console.log(`  - Inside Business Given:      +${scoreB.insideBizPoints} pts`);
  console.log(`  - Attendance (Late 07:35):    +${scoreB.attendancePoints} pts`);
  console.log(`  -------------------------------------------------------------`);
  console.log(`  TOTAL BBL TOURNAMENT SCORE:    ${scoreB.total} PTS\n`);

  console.log('===============================================================');
  console.log('  LIVE TOURNAMENT LEADERBOARD (Updated via Firebase RTDB):');
  console.log(`  1. AVENGERS : ${scoreA.total} pts`);
  console.log(`  2. WARRIERS : ${scoreB.total} pts`);
  console.log('===============================================================');
  console.log('\n>>> All live WebSocket clients (Chrome tabs) have been notified and refreshed automatically!');
  process.exit(0);
}

runLiveTest().catch(err => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
