/**
 * Comprehensive Test Suite for BBL Tournament Point Engine
 * Based on POINT STRUCTURE.xlsx
 */

// 1. Role Multipliers
const ROLE_MULTIPLIERS = {
  title_sponsor: 3.0,
  team_sponsor: 2.0,
  commissioner: 1.5,
  player: 1.0,
  member: 1.0,
};

function getMultiplier(role) {
  return ROLE_MULTIPLIERS[role] || 1.0;
}

// 2. B2B Points
function calculateB2BPoints({ isIntercity, isCrossChapter, isCrossTeam, multiplier = 1.0 }) {
  let base = 100;
  if (isIntercity) base = 1000;
  else if (isCrossChapter) base = 500;
  else if (isCrossTeam) base = 200;
  return Math.round(base * multiplier);
}

// 3. Visitor Points
function calculateVisitorPoints({ hasInducted, inductedWithin72h, multiplier = 1.0 }) {
  let base = 2000;
  if (hasInducted) {
    base = inductedWithin72h ? 10000 : 5000;
  }
  return Math.round(base * multiplier);
}

// 4. Inside Business Points
function calculateInsideBusinessPoints(amount, multiplier = 1.0) {
  let base = 0;
  if (amount <= 5000) base = 500;
  else if (amount <= 50000) base = 1000;
  else if (amount <= 100000) base = 2000;
  else if (amount <= 1000000) base = 5000;
  else base = 10000;
  return Math.round(base * multiplier);
}

// 5. Referral Points
function calculateReferralPoints({ dealDone, multiplier = 1.0 }) {
  const base = dealDone ? 1000 : 100;
  return Math.round(base * multiplier);
}

// 6. Referral Business Points
function calculateReferralBusinessPoints(amount, multiplier = 1.0) {
  let base = 0;
  if (amount <= 5000) base = 1000;
  else if (amount <= 50000) base = 2000;
  else if (amount <= 100000) base = 5000;
  else if (amount <= 1000000) base = 10000;
  else base = 20000;
  return Math.round(base * multiplier);
}

// 7. Chapter Meeting Points
function calculateChapterMeetingPoints({ status, timeStr, hasBadge = true, hasDressCode = true, isSubstitute = false, multiplier = 1.0 }) {
  if (status === 'absent') {
    return Math.round(-2000 * multiplier);
  }
  if (status === 'substitute' || isSubstitute) {
    return Math.round(500 * multiplier);
  }
  const base = 1000;
  let latePenalty = 0;
  if (timeStr) {
    const [h, m] = timeStr.split(':').map(Number);
    if (h > 7 || (h === 7 && m > 45)) latePenalty = 700;
    else if (h === 7 && m > 30) latePenalty = 300;
  }
  let badgePenalty = hasBadge ? 0 : 500;
  let dressPenalty = hasDressCode ? 0 : 500;
  const netBase = base - (latePenalty + badgePenalty + dressPenalty);
  return Math.round(netBase * multiplier);
}

// 8. Cross Team Meeting Bonus
function calculateCrossTeamBonus(attendancePct) {
  if (attendancePct >= 100) return 6000;
  if (attendancePct >= 70) return 3000;
  if (attendancePct >= 50) return 1500;
  return -3000;
}

// 9. Misc Activity Points
const MISC_POINTS = {
  picnic_presence: 5000,
  social_event: 2500,
  sports_event: 2000,
  know_my_business: 1000,
  foodie_friday: 500,
  chai_pe_charcha: 500,
  face_of_the_day: 250,
};

function calculateMiscPoints(activity, multiplier = 1.0) {
  const base = MISC_POINTS[activity] || 500;
  return Math.round(base * multiplier);
}

// TEST RUNNER
let passed = 0;
let total = 0;

function assertEqual(testName, actual, expected) {
  total++;
  if (actual === expected) {
    passed++;
    console.log(`  [PASS] ${testName}: ${actual} pts (Expected: ${expected})`);
  } else {
    console.error(`  [FAIL] ${testName}: Got ${actual}, Expected ${expected}`);
  }
}

console.log('====================================================');
console.log('  OFFICIAL BBL POINT STRUCTURE ENGINE TEST SUITE');
console.log('====================================================\n');

// 1. Role Multipliers
console.log('--- 1. Role Multiplier Tests ---');
assertEqual('Title Sponsor Multiplier', getMultiplier('title_sponsor'), 3.0);
assertEqual('Team Sponsor Multiplier', getMultiplier('team_sponsor'), 2.0);
assertEqual('Commissioner Multiplier', getMultiplier('commissioner'), 1.5);
assertEqual('Player Multiplier', getMultiplier('player'), 1.0);
assertEqual('Member Multiplier', getMultiplier('member'), 1.0);

// 2. B2B Tests
console.log('\n--- 2. B-2-B Meeting Tests ---');
assertEqual('Standard B2B (Member)', calculateB2BPoints({ multiplier: 1.0 }), 100);
assertEqual('Standard B2B (Team Sponsor 2X)', calculateB2BPoints({ multiplier: 2.0 }), 200);
assertEqual('Standard B2B (Title Sponsor 3X)', calculateB2BPoints({ multiplier: 3.0 }), 300);
assertEqual('Cross Team B2B (Member)', calculateB2BPoints({ isCrossTeam: true, multiplier: 1.0 }), 200);
assertEqual('Cross Team B2B (Team Sponsor 2X)', calculateB2BPoints({ isCrossTeam: true, multiplier: 2.0 }), 400);
assertEqual('Cross Chapter B2B (Member)', calculateB2BPoints({ isCrossChapter: true, multiplier: 1.0 }), 500);
assertEqual('Cross Chapter B2B (Commissioner 1.5X)', calculateB2BPoints({ isCrossChapter: true, multiplier: 1.5 }), 750);
assertEqual('Intercity B2B (Member)', calculateB2BPoints({ isIntercity: true, multiplier: 1.0 }), 1000);
assertEqual('Intercity B2B (Title Sponsor 3X)', calculateB2BPoints({ isIntercity: true, multiplier: 3.0 }), 3000);

// 3. Visitor & Induction Tests
console.log('\n--- 3. Visitor & Induction Tests ---');
assertEqual('Visitor (Member)', calculateVisitorPoints({ multiplier: 1.0 }), 2000);
assertEqual('Visitor (Team Sponsor 2X)', calculateVisitorPoints({ multiplier: 2.0 }), 4000);
assertEqual('Visitor Induction >72h (Member)', calculateVisitorPoints({ hasInducted: true, inductedWithin72h: false, multiplier: 1.0 }), 5000);
assertEqual('Visitor Induction >72h (Team Sponsor 2X)', calculateVisitorPoints({ hasInducted: true, inductedWithin72h: false, multiplier: 2.0 }), 10000);
assertEqual('Visitor Induction <=72h (Member)', calculateVisitorPoints({ hasInducted: true, inductedWithin72h: true, multiplier: 1.0 }), 10000);
assertEqual('Visitor Induction <=72h (Title Sponsor 3X)', calculateVisitorPoints({ hasInducted: true, inductedWithin72h: true, multiplier: 3.0 }), 30000);

// 4. Inside Business Deals Slabs
console.log('\n--- 4. Inside Business Deals (B2B, Ask, Lead) ---');
assertEqual('Business <= 5K (Member)', calculateInsideBusinessPoints(4500, 1.0), 500);
assertEqual('Business <= 5K (Team Sponsor 2X)', calculateInsideBusinessPoints(5000, 2.0), 1000);
assertEqual('Business 5K-50K (Member)', calculateInsideBusinessPoints(25000, 1.0), 1000);
assertEqual('Business 5K-50K (Title Sponsor 3X)', calculateInsideBusinessPoints(50000, 3.0), 3000);
assertEqual('Business 50K-1L (Member)', calculateInsideBusinessPoints(75000, 1.0), 2000);
assertEqual('Business 1L-10L (Member)', calculateInsideBusinessPoints(500000, 1.0), 5000);
assertEqual('Business > 10L (Member)', calculateInsideBusinessPoints(1200000, 1.0), 10000);
assertEqual('Business > 10L (Team Sponsor 2X)', calculateInsideBusinessPoints(1500000, 2.0), 20000);

// 5. Referrals Given
console.log('\n--- 5. Referral Given Tests ---');
assertEqual('Referral Given (Member)', calculateReferralPoints({ dealDone: false, multiplier: 1.0 }), 100);
assertEqual('Referral Given (Team Sponsor 2X)', calculateReferralPoints({ dealDone: false, multiplier: 2.0 }), 200);
assertEqual('Referral Deal Done (Member)', calculateReferralPoints({ dealDone: true, multiplier: 1.0 }), 1000);
assertEqual('Referral Deal Done (Title Sponsor 3X)', calculateReferralPoints({ dealDone: true, multiplier: 3.0 }), 3000);

// 6. Referral Business Points
console.log('\n--- 6. Referral Business Points ---');
assertEqual('Ref Business <= 5K (Member)', calculateReferralBusinessPoints(4000, 1.0), 1000);
assertEqual('Ref Business <= 5K (Team Sponsor 2X)', calculateReferralBusinessPoints(5000, 2.0), 2000);
assertEqual('Ref Business 5K-50K (Member)', calculateReferralBusinessPoints(35000, 1.0), 2000);
assertEqual('Ref Business 50K-1L (Member)', calculateReferralBusinessPoints(80000, 1.0), 5000);
assertEqual('Ref Business 1L-10L (Member)', calculateReferralBusinessPoints(250000, 1.0), 10000);
assertEqual('Ref Business > 10L (Member)', calculateReferralBusinessPoints(1500000, 1.0), 20000);
assertEqual('Ref Business > 10L (Title Sponsor 3X)', calculateReferralBusinessPoints(2000000, 3.0), 60000);

// 7. Chapter Meeting Attendance & Penalties
console.log('\n--- 7. Chapter Meeting Attendance & Penalties ---');
assertEqual('Present On-Time before 7:30 (Member)', calculateChapterMeetingPoints({ status: 'present', timeStr: '07:20', multiplier: 1.0 }), 1000);
assertEqual('Present On-Time before 7:30 (Team Sponsor 2X)', calculateChapterMeetingPoints({ status: 'present', timeStr: '07:25', multiplier: 2.0 }), 2000);
assertEqual('Present Late 7:31-7:45 (Member: 1000 - 300)', calculateChapterMeetingPoints({ status: 'present', timeStr: '07:35', multiplier: 1.0 }), 700);
assertEqual('Present Late after 7:45 (Member: 1000 - 700)', calculateChapterMeetingPoints({ status: 'present', timeStr: '07:50', multiplier: 1.0 }), 300);
assertEqual('Present Without Badge (Member: 1000 - 500)', calculateChapterMeetingPoints({ status: 'present', timeStr: '07:15', hasBadge: false, multiplier: 1.0 }), 500);
assertEqual('Present Without Dress Code (Member: 1000 - 500)', calculateChapterMeetingPoints({ status: 'present', timeStr: '07:15', hasDressCode: false, multiplier: 1.0 }), 500);
assertEqual('Present Without Badge & Dress (Member: 1000 - 1000)', calculateChapterMeetingPoints({ status: 'present', timeStr: '07:15', hasBadge: false, hasDressCode: false, multiplier: 1.0 }), 0);
assertEqual('Late 7:35 + No Badge (Member: 1000 - 300 - 500)', calculateChapterMeetingPoints({ status: 'present', timeStr: '07:35', hasBadge: false, multiplier: 1.0 }), 200);
assertEqual('Late 7:35 + No Badge (Team Sponsor 2X: 200 * 2)', calculateChapterMeetingPoints({ status: 'present', timeStr: '07:35', hasBadge: false, multiplier: 2.0 }), 400);
assertEqual('Substitute Sent (Member)', calculateChapterMeetingPoints({ isSubstitute: true, multiplier: 1.0 }), 500);
assertEqual('Substitute Sent (Commissioner 1.5X)', calculateChapterMeetingPoints({ isSubstitute: true, multiplier: 1.5 }), 750);
assertEqual('Meeting Absent (Member: -2000)', calculateChapterMeetingPoints({ status: 'absent', multiplier: 1.0 }), -2000);
assertEqual('Meeting Absent (Title Sponsor 3X: -6000)', calculateChapterMeetingPoints({ status: 'absent', multiplier: 3.0 }), -6000);

// 8. Cross Team Meeting Bonus
console.log('\n--- 8. Cross Team Meeting Attendance Bonus ---');
assertEqual('Cross Team 100% Attendance', calculateCrossTeamBonus(100), 6000);
assertEqual('Cross Team 85% Attendance', calculateCrossTeamBonus(85), 3000);
assertEqual('Cross Team 60% Attendance', calculateCrossTeamBonus(60), 1500);
assertEqual('Cross Team 40% Attendance', calculateCrossTeamBonus(40), -3000);

// 9. Misc Activities
console.log('\n--- 9. Misc Activities ---');
assertEqual('Picnic Presence (Member)', calculateMiscPoints('picnic_presence', 1.0), 5000);
assertEqual('Picnic Presence (Title Sponsor 3X)', calculateMiscPoints('picnic_presence', 3.0), 15000);
assertEqual('Social Event (Member)', calculateMiscPoints('social_event', 1.0), 2500);
assertEqual('Sports Event (Member)', calculateMiscPoints('sports_event', 1.0), 2000);
assertEqual('Know My Business (Member)', calculateMiscPoints('know_my_business', 1.0), 1000);
assertEqual('Foodie Friday (Member)', calculateMiscPoints('foodie_friday', 1.0), 500);
assertEqual('Chai Pe Charcha (Member)', calculateMiscPoints('chai_pe_charcha', 1.0), 500);
assertEqual('Face of the Day (Member)', calculateMiscPoints('face_of_the_day', 1.0), 250);

console.log('\n====================================================');
console.log(`  SUMMARY: ${passed} / ${total} Tests Passed (${Math.round((passed / total) * 100)}%)`);
console.log('====================================================');
