// Emulator test for database.rules.json via the RTDB REST API (no extra dependencies).
// Run: npx firebase emulators:exec --only database --project demo-test "node scripts/database-rules.test.js"
// The emulator accepts unsigned JWTs, so we mint fake ID tokens per uid.
const assert = require('assert');
const NS = 'demo-test-default-rtdb';
const BASE = `http://127.0.0.1:9000`;

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (uid) =>
  `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
    sub: uid, user_id: uid, aud: 'demo-test', iss: 'https://securetoken.google.com/demo-test',
    iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600,
    auth_time: Math.floor(Date.now() / 1000), firebase: { sign_in_provider: 'custom' },
  })}.`;

async function req(method, path, body, uid) {
  const auth = uid === 'owner' ? '' : uid ? `&auth=${token(uid)}` : '';
  const headers = uid === 'owner' ? { Authorization: 'Bearer owner' } : {};
  const r = await fetch(`${BASE}/${path}.json?ns=${NS}${auth}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
  return r.status;
}
const ok = async (name, p, expect) => {
  const status = await p;
  const pass = expect ? status === 200 : status === 401 || status === 403;
  assert.ok(pass, `${name}: expected ${expect ? 'allow' : 'deny'}, got HTTP ${status}`);
  console.log(`ok  ${expect ? 'allow' : 'deny '}  ${name}`);
};

(async () => {
  // Seed as owner (bypasses rules)
  await req('PUT', '', {
    users: {
      admin1: { role: 'admin', name: 'Admin' },
      alice: { role: 'member', leadershipRole: 'member', isActive: true, name: 'Alice' },
      pending: { role: 'member', leadershipRole: 'member', isActive: false, name: 'Pending' },
      u_123: { role: 'member', isActive: true, name: 'Legacy key user' },
    },
    gameTournaments: { t1: { status: 'active', titleSponsorUid: 'admin1', eliminationLock: null } },
    chapters: { c1: { name: 'C1' } },
    events: { e1: { title: 'Meet', checkinTokens: { current: 'tokNow', previous: 'tokOld' } } },
    gameTeams: { team1: { name: 'A', points: 10, memberUids: ['alice'] } },
    gameTwistEntries: { tw1: { memberUid: 'alice', status: 'pending' } },
  }, 'owner');

  // Unauthenticated
  await ok('anon read users', req('GET', 'users'), false);
  await ok('anon write event', req('PATCH', 'events/e1', { title: 'x' }), false);

  // Members: ordinary fields, other users' scoring fields (client recalc), but no privilege fields
  await ok('member reads users', req('GET', 'users', undefined, 'alice'), true);
  await ok('member edits own name', req('PATCH', 'users/alice', { name: 'A2' }, 'alice'), true);
  await ok('member writes others gamePoints', req('PATCH', 'users/pending', { gamePoints: 50 }, 'alice'), false);
  await ok('member writes own gamePoints', req('PATCH', 'users/alice', { gamePoints: 99999 }, 'alice'), false);
  await ok('member moves self to another team', req('PATCH', 'users/alice', { gameTeamId: 'team2' }, 'alice'), false);
  await ok('member makes self admin', req('PATCH', 'users/alice', { role: 'admin' }, 'alice'), false);
  await ok('member sets own role via child path', req('PUT', 'users/alice/role', 'superadmin', 'alice'), false);
  await ok('member sets own gameRole title_sponsor', req('PATCH', 'users/alice', { gameRole: 'title_sponsor' }, 'alice'), false);
  await ok('pending user self-activates', req('PATCH', 'users/pending', { isActive: true }, 'pending'), false);
  await ok('pending user deletes isActive', req('DELETE', 'users/pending/isActive', undefined, 'pending'), false);
  await ok('member deletes another user', req('DELETE', 'users/pending', undefined, 'alice'), false);
  await ok('member writes pinHash', req('PATCH', 'users/alice', { pinHash: 'x' }, 'alice'), false);
  await ok('legacy-key profile edit', req('PATCH', 'users/u_123', { name: 'L2' }, 'someAuthUid'), true);

  // Registration
  await ok('register as pending member', req('PUT', 'users/newbie', { role: 'member', leadershipRole: 'member', isActive: false, name: 'N' }, 'newbie'), true);
  await ok('register already active', req('PUT', 'users/newbie2', { role: 'member', isActive: true }, 'newbie2'), false);
  await ok('register as admin', req('PUT', 'users/newbie3', { role: 'admin', isActive: false }, 'newbie3'), false);
  await ok('create record for someone else', req('PUT', 'users/victim', { role: 'member', isActive: false }, 'alice'), false);

  // Admin
  await ok('admin activates user', req('PATCH', 'users/pending', { isActive: true }, 'admin1'), true);
  await ok('admin sets role', req('PATCH', 'users/alice', { role: 'admin' }, 'admin1'), true);
  await ok('admin deletes user', req('DELETE', 'users/u_123', undefined, 'admin1'), true);
  await ok('admin writes chapter', req('PATCH', 'chapters/c1', { name: 'C1b' }, 'admin1'), true);

  // Admin-only collections
  await ok('member grants self misc points', req('POST', 'gameMiscPoints', { memberUid: 'pending', points: 9999 }, 'pending'), false);
  await ok('member edits chapter', req('PATCH', 'chapters/c1', { name: 'hack' }, 'pending'), false);
  await ok('member creates ad', req('POST', 'ads', { title: 'spam' }, 'pending'), false);

  // Tournament: clients run elimination lock/deadline, but can't change sponsor/status
  await ok('member takes elimination lock', req('PUT', 'gameTournaments/t1/eliminationLock', true, 'pending'), false);
  await ok('member changes title sponsor', req('PATCH', 'gameTournaments/t1', { titleSponsorUid: 'pending' }, 'pending'), false);
  await ok('member ends tournament', req('PATCH', 'gameTournaments/t1', { status: 'completed' }, 'pending'), false);

  // General collections stay member-writable (RSVP, attendance, notifications, scoring)
  await ok('member writes event RSVP', req('PATCH', 'events/e1', { attendees: ['pending'], updatedAt: 'x' }, 'pending'), true);
  await ok('member renames event', req('PATCH', 'events/e1', { title: 'hacked' }, 'pending'), false);
  await ok('member proposes pending event', req('PUT', 'events/e2', { title: 'Mine', status: 'pending' }, 'pending'), true);
  await ok('member creates published event', req('PUT', 'events/e3', { title: 'Mine', status: 'published' }, 'pending'), false);
  await ok('check-in with live token', req('PATCH', 'events/e1', { 'attendanceRecords/alice': { status: 'present', checkinToken: 'tokNow' }, checkedInUsers: ['alice'] }, 'pending'), true);
  await ok('check-in with previous token', req('PUT', 'events/e1/attendanceRecords/bob', { status: 'present', checkinToken: 'tokOld' }, 'pending'), true);
  await ok('check-in without token', req('PUT', 'events/e1/attendanceRecords/carl', { status: 'present' }, 'pending'), false);
  await ok('check-in with stale token', req('PUT', 'events/e1/attendanceRecords/carl', { status: 'present', checkinToken: 'guess' }, 'pending'), false);
  await ok('member rotates QR token', req('PATCH', 'events/e1/checkinTokens', { current: 'mine' }, 'pending'), false);
  await ok('admin edits attendance', req('PUT', 'events/e1/attendanceRecords/carl', { status: 'late' }, 'admin1'), true);
  await ok('member submits twist entry', req('PUT', 'gameTwistEntries/tw2', { memberUid: 'alice', status: 'pending', proofText: 'p' }, 'pending'), true);
  await ok('member self-approves twist', req('PATCH', 'gameTwistEntries/tw1', { status: 'approved' }, 'pending'), false);
  await ok('member submits pre-approved twist', req('PUT', 'gameTwistEntries/tw3', { memberUid: 'alice', status: 'pending', pointsAwarded: 9999 }, 'pending'), false);
  await ok('admin approves twist', req('PATCH', 'gameTwistEntries/tw1', { status: 'approved', pointsAwarded: 50 }, 'admin1'), true);
  await ok('member writes notification', req('POST', 'notifications', { userId: 'alice' }, 'pending'), true);
  await ok('member writes team points', req('PATCH', 'gameTeams/team1', { points: 99999 }, 'pending'), false);
  await ok('member edits team roster', req('PUT', 'gameTeams/team1/memberUids', ['pending'], 'pending'), false);
  await ok('admin edits team roster', req('PUT', 'gameTeams/team1/memberUids', ['alice', 'pending'], 'admin1'), true);

  console.log('\nALL RULE CHECKS PASSED');
})().catch((e) => { console.error('FAIL:', e.message); process.exit(1); });
