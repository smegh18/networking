// Emulator test for database.rules.json via the RTDB REST API (no extra dependencies).
// Rebuild rules first: npm run build:rules
// Run: npx firebase emulators:exec --only database --project demo-test "node scripts/database-rules.test.js"
// The emulator accepts unsigned JWTs, so we mint fake ID tokens per uid.
const assert = require('assert');
const NS = 'demo-test-default-rtdb';
// RULES_BASE / RULES_JWT_SECRET / RULES_OWNER_KEY point this at the self-hosted server (server/test).
const BASE = process.env.RULES_BASE || `http://127.0.0.1:9000`;

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const hs256 = (uid) => {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ uid, sub: uid, iat: now, exp: now + 3600 })}`;
  return `${body}.${require('crypto').createHmac('sha256', process.env.RULES_JWT_SECRET).update(body).digest('base64url')}`;
};
const token = (uid) => process.env.RULES_JWT_SECRET ? hs256(uid) :
  `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
    sub: uid, user_id: uid, aud: 'demo-test', iss: 'https://securetoken.google.com/demo-test',
    iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600,
    auth_time: Math.floor(Date.now() / 1000), firebase: { sign_in_provider: 'custom' },
  })}.`;

async function req(method, path, body, uid) {
  const auth = uid === 'owner' ? '' : uid ? `&auth=${token(uid)}` : '';
  const headers = uid === 'owner' ? { Authorization: `Bearer ${process.env.RULES_OWNER_KEY || 'owner'}` } : {};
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
      pres: { role: 'admin', leadershipRole: 'president', isActive: true },
      alice: { role: 'member', leadershipRole: 'member', isActive: true, name: 'Alice' },
      pending: { role: 'member', leadershipRole: 'member', isActive: false, name: 'Pending' },
      u_123: { role: 'member', isActive: true, name: 'Legacy key user' },
      u_legacy: { role: 'member', isActive: true, name: 'Linked legacy user' },
      giver: { role: 'member', isActive: true },
      recv: { role: 'member', isActive: true },
      other: { role: 'member', isActive: true },
      abandon: { role: 'member', isActive: false, profileComplete: false },
      // stub written by onAuthUserCreated before the member fills in the register form
      newbie: { uid: 'newbie', phone: '9000000000', profileComplete: false, isActive: false, chapterId: '' },
      newbie2: { uid: 'newbie2', profileComplete: false, isActive: false },
    },
    gameTournaments: { t1: { status: 'active', titleSponsorUid: 'admin1', eliminationLock: null } },
    chapters: { c1: { name: 'C1' } },
    events: { e1: { title: 'Meet', checkinTokens: { current: 'tokNow', previous: 'tokOld' } },
      paid: { title: 'Dinner', feeAmount: 500, feeMandatory: true, checkinTokens: { current: 'tokNow' } } },
    wallets: { giver: { balance: 100, transactions: { fee_paid: { amount: -500 } } }, u_legacy: { balance: 5 } },
    gameTeams: { team1: { name: 'A', points: 10, memberUids: ['alice'] } },
    gameTwistEntries: { tw1: { memberUid: 'alice', status: 'pending' } },
    authLinks: { linkedAuth: 'u_legacy' },
    business: {
      b1: { givenById: 'giver', givenToId: 'recv', status: 'pending', amount: 1000, type: 'one_on_one' },
      bRef: { givenById: '', referredById: 'giver', givenToId: 'recv', status: 'pending', amount: 500, type: 'referral' },
    },
    meetings: { m1: { requesterId: 'giver', requesteeId: 'recv', status: 'pending' } },
    referrals: { r1: { giverId: 'giver', receiverId: 'recv', status: 'pending' } },
    visitorInvites: { v1: { inviterUid: 'giver', status: 'pending', name: 'V' } },
    asks: { a1: { askerUid: 'giver', status: 'approved', service: 'Plumbing' } },
    categoryRequests: { c1: { requestedById: 'giver', status: 'pending', category: 'X' } },
    notifications: { n1: { userId: 'recv', type: 'referral', read: false } },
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
  const registration = { uid: 'newbie', name: 'New', role: 'member', leadershipRole: 'member', isActive: false, profileComplete: true };
  await ok('new user completes server stub', req('PUT', 'users/newbie', registration, 'newbie'), true);
  await ok('registration over stub as admin', req('PUT', 'users/newbie2', { ...registration, role: 'admin' }, 'newbie2'), false);
  await ok('registration over stub as active', req('PUT', 'users/newbie2', { ...registration, isActive: true }, 'newbie2'), false);
  await ok('registration over someone else stub', req('PUT', 'users/newbie2', registration, 'alice'), false);
  await ok('complete member re-registers', req('PUT', 'users/alice', registration, 'alice'), false);
  await ok('member sets own role via child path', req('PUT', 'users/alice/role', 'superadmin', 'alice'), false);
  await ok('member sets own gameRole title_sponsor', req('PATCH', 'users/alice', { gameRole: 'title_sponsor' }, 'alice'), false);
  await ok('pending user self-activates', req('PATCH', 'users/pending', { isActive: true }, 'pending'), false);
  await ok('pending user deletes isActive', req('DELETE', 'users/pending/isActive', undefined, 'pending'), false);
  await ok('member deletes another user', req('DELETE', 'users/pending', undefined, 'alice'), false);
  await ok('member writes pinHash', req('PATCH', 'users/alice', { pinHash: 'x' }, 'alice'), false);
  await ok('stranger edits another profile', req('PATCH', 'users/u_123', { name: 'L2' }, 'someAuthUid'), false);
  await ok('linked account edits its legacy profile', req('PATCH', 'users/u_legacy', { name: 'L2' }, 'linkedAuth'), true);
  await ok('member writes authLinks', req('PUT', 'authLinks/other', 'u_legacy', 'other'), false);
  await ok('abandon own pending registration', req('DELETE', 'users/abandon', undefined, 'abandon'), true);
  await ok('active member deletes own record', req('DELETE', 'users/other', undefined, 'other'), false);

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
  await ok('signed-out proposes pending event', req('PUT', 'events/e4', { title: 'Anon', status: 'pending' }), false);
  await ok('member creates published event',req('PUT', 'events/e3', { title: 'Mine', status: 'published' }, 'pending'), false);
  await ok('check-in with live token', req('PATCH', 'events/e1', { 'attendanceRecords/alice': { status: 'present', checkinToken: 'tokNow' }, checkedInUsers: ['alice'] }, 'pending'), true);
  await ok('check-in with previous token', req('PUT', 'events/e1/attendanceRecords/bob', { status: 'present', checkinToken: 'tokOld' }, 'pending'), true);
  await ok('check-in without token', req('PUT', 'events/e1/attendanceRecords/carl', { status: 'present' }, 'pending'), false);
  await ok('check-in with stale token', req('PUT', 'events/e1/attendanceRecords/carl', { status: 'present', checkinToken: 'guess' }, 'pending'), false);
  await ok('member rotates QR token', req('PATCH', 'events/e1/checkinTokens', { current: 'mine' }, 'pending'), false);
  await ok('admin edits attendance', req('PUT', 'events/e1/attendanceRecords/carl', { status: 'late' }, 'admin1'), true);
  await ok('member submits twist entry', req('PUT', 'gameTwistEntries/tw2', { memberUid: 'alice', status: 'pending', proofText: 'p' }, 'pending'), true);
  await ok('member self-approves twist', req('PATCH', 'gameTwistEntries/tw1', { status: 'approved' }, 'pending'), false);
  await ok('member submits pre-approved twist', req('PUT', 'gameTwistEntries/tw3', { memberUid: 'alice', status: 'pending', pointsAwarded: 9999 }, 'pending'), false);
  await ok('admin archives a ledger record', req('PATCH', '', { 'gameLedgerArchive/a1': { deletePath: 'gameTwistEntries/tw1', data: { status: 'pending' } }, 'gameTwistEntries/tw1': null }, 'admin1'), true);
  await ok('admin restores a ledger record', req('PATCH', '', { 'gameTwistEntries/tw1': { memberUid: 'alice', status: 'pending' }, 'gameLedgerArchive/a1': null }, 'admin1'), true);
  await ok('member writes ledger archive', req('PUT', 'gameLedgerArchive/a2', { deletePath: 'x' }, 'pending'), false);
  await ok('admin approves twist',req('PATCH', 'gameTwistEntries/tw1', { status: 'approved', pointsAwarded: 50 }, 'admin1'), true);
  await ok('member writes notification', req('POST', 'notifications', { userId: 'alice', type: 'referral' }, 'pending'), true);
  await ok('member writes team points', req('PATCH', 'gameTeams/team1', { points: 99999 }, 'pending'), false);
  await ok('member edits team roster', req('PUT', 'gameTeams/team1/memberUids', ['pending'], 'pending'), false);
  await ok('admin edits team roster', req('PUT', 'gameTeams/team1/memberUids', ['alice', 'pending'], 'admin1'), true);

  // Phase 3: business, meetings, referrals, visitors belong to the people involved
  await ok('receiver records pending deal', req('PUT', 'business/b2', { givenById: 'giver', givenToId: 'recv', status: 'pending', amount: 10 }, 'recv'), true);
  await ok('receiver self-approves on create', req('PUT', 'business/b3', { givenById: 'giver', givenToId: 'recv', status: 'approved', amount: 10 }, 'recv'), false);
  await ok('outside-giver deal auto-approved', req('PUT', 'business/b4', { givenById: '', givenToId: 'recv', status: 'approved', amount: 10 }, 'recv'), true);
  await ok('record deal for another receiver', req('PUT', 'business/b5', { givenById: 'giver', givenToId: 'other', status: 'pending', amount: 10 }, 'recv'), false);
  await ok('receiver approves own deal', req('PATCH', 'business/b1', { status: 'approved' }, 'recv'), false);
  await ok('stranger approves deal', req('PATCH', 'business/b1', { status: 'approved' }, 'other'), false);
  await ok('giver inflates amount while approving', req('PATCH', 'business/b1', { status: 'approved', amount: 9999999 }, 'giver'), false);
  await ok('giver approves deal', req('PATCH', 'business/b1', { status: 'approved' }, 'giver'), true);
  await ok('approved deal edited by receiver', req('PATCH', 'business/b1', { amount: 5 }, 'recv'), false);
  await ok('referrer approves referral deal', req('PATCH', 'business/bRef', { status: 'approved' }, 'giver'), true);
  await ok('requester creates meeting', req('PUT', 'meetings/m2', { requesterId: 'giver', requesteeId: 'recv', status: 'pending' }, 'giver'), true);
  await ok('create meeting as another requester', req('PUT', 'meetings/m3', { requesterId: 'recv', requesteeId: 'other', status: 'pending' }, 'giver'), false);
  await ok('create pre-accepted meeting', req('PUT', 'meetings/m4', { requesterId: 'giver', requesteeId: 'recv', status: 'accepted' }, 'giver'), false);
  await ok('requester accepts own request', req('PATCH', 'meetings/m1', { status: 'accepted' }, 'giver'), false);
  await ok('stranger accepts meeting', req('PATCH', 'meetings/m1', { status: 'accepted' }, 'other'), false);
  await ok('requestee accepts meeting', req('PATCH', 'meetings/m1', { status: 'accepted' }, 'recv'), true);
  await ok('requester marks meeting viewed', req('PATCH', 'meetings/m1', { viewedBy: ['giver'] }, 'giver'), true);
  await ok('giver creates referral', req('PUT', 'referrals/r2', { giverId: 'giver', receiverId: 'recv', status: 'pending' }, 'giver'), true);
  await ok('referral as another giver', req('PUT', 'referrals/r3', { giverId: 'recv', receiverId: 'other', status: 'pending' }, 'giver'), false);
  await ok('receiver updates referral status', req('PATCH', 'referrals/r1', { status: 'contacted' }, 'recv'), true);
  await ok('stranger completes referral', req('PATCH', 'referrals/r1', { status: 'completed' }, 'other'), false);
  await ok('ask closer marks referral lost', req('PUT', 'referrals/r1/status', 'lost', 'other'), true);
  await ok('inviter creates invite', req('PUT', 'visitorInvites/v2', { inviterUid: 'giver', status: 'pending' }, 'giver'), true);
  await ok('inviter marks own visitor attended', req('PATCH', 'visitorInvites/v1', { status: 'attended' }, 'giver'), false);
  await ok('invite created as attended', req('PUT', 'visitorInvites/v3', { inviterUid: 'giver', status: 'attended' }, 'giver'), false);
  await ok('admin marks visitor attended', req('PATCH', 'visitorInvites/v1', { status: 'attended' }, 'admin1'), true);

  // Phase 4: asks, category requests, notifications
  await ok('asker posts pending ask', req('PUT', 'asks/a2', { askerUid: 'giver', status: 'pending' }, 'giver'), true);
  await ok('ask posted pre-approved', req('PUT', 'asks/a3', { askerUid: 'giver', status: 'approved' }, 'giver'), false);
  await ok('ask posted as someone else', req('PUT', 'asks/a4', { askerUid: 'recv', status: 'pending' }, 'giver'), false);
  await ok('stranger edits ask', req('PATCH', 'asks/a1', { service: 'hack' }, 'other'), false);
  await ok('asker edits own ask text', req('PATCH', 'asks/a1', { service: 'Plumbing & tiling' }, 'giver'), true);
  await ok('asker self-approves pending ask', req('PATCH', 'asks/a2', { status: 'approved' }, 'giver'), false);
  await ok('deal approver closes ask', req('PUT', 'asks/a1/status', 'closed', 'recv'), true);
  await ok('member requests category', req('PUT', 'categoryRequests/c2', { requestedById: 'giver', status: 'pending' }, 'giver'), true);
  await ok('member approves own category', req('PATCH', 'categoryRequests/c1', { status: 'approved' }, 'giver'), false);
  await ok('recipient marks notification read', req('PATCH', 'notifications/n1', { read: true }, 'recv'), true);
  await ok('stranger marks notification read', req('PATCH', 'notifications/n1', { read: true }, 'other'), false);
  await ok('stranger deletes notification', req('DELETE', 'notifications/n1', undefined, 'other'), false);
  await ok('recipient deletes notification', req('DELETE', 'notifications/n1', undefined, 'recv'), true);

  // reports and blocking
  await ok('member reports an ask', req('PUT', 'reports/p1', { reporterUid: 'giver', targetUid: 'recv', status: 'open' }, 'giver'), true);
  await ok('report as someone else', req('PUT', 'reports/p2', { reporterUid: 'recv', targetUid: 'other', status: 'open' }, 'giver'), false);
  await ok('reported member deletes report', req('DELETE', 'reports/p1', undefined, 'recv'), false);
  await ok('admin resolves report', req('PATCH', 'reports/p1', { status: 'resolved' }, 'admin1'), true);
  await ok('member blocks another member', req('PUT', 'users/alice/blockedUids/recv', 'Recv', 'alice'), true);
  await ok('member edits someone else block list', req('PUT', 'users/alice/blockedUids/other', 'X', 'recv'), false);

  // server-maintained read models: members read them but cannot write them
  await ok('member overwrites directory card', req('PUT', 'directory/giver', { name: 'x' }, 'giver'), false);
  await ok('member overwrites totals', req('PUT', 'stats/business', { bbcTotal: 1 }, 'giver'), false);
  await ok('member bumps directory version', req('PUT', 'meta/versions/directory', 1, 'giver'), false);
  await ok('member reads directory', req('GET', 'directory', undefined, 'giver'), true);
  await ok('member still writes an unlisted node', req('PUT', 'someOtherNode/x', 1, 'giver'), true);

  // wallets: private, and only the server writes them
  await ok('member reads own wallet', req('GET', 'wallets/giver', undefined, 'giver'), true);
  await ok('linked member reads own wallet', req('GET', 'wallets/u_legacy', undefined, 'linkedAuth'), true);
  await ok('member reads another wallet', req('GET', 'wallets/giver', undefined, 'recv'), false);
  await ok('member lists wallets', req('GET', 'wallets', undefined, 'giver'), false);
  await ok('member reads the whole database', req('GET', '', undefined, 'giver'), false);
  await ok('main admin lists wallets', req('GET', 'wallets', undefined, 'admin1'), true);
  await ok('chapter president lists wallets', req('GET', 'wallets', undefined, 'pres'), false);
  await ok('member sets own balance', req('PUT', 'wallets/giver/balance', 9999, 'giver'), false);
  await ok('member unlocks own wallet', req('PUT', 'wallets/giver/locked', false, 'giver'), false);
  await ok('admin sets a balance directly', req('PUT', 'wallets/giver/balance', 9999, 'admin1'), false);
  await ok('member still reads events', req('GET', 'events', undefined, 'giver'), true);
  await ok('member still reads an unlisted node', req('GET', 'someOtherNode', undefined, 'giver'), true);
  await ok('signed-out reads events', req('GET', 'events'), false);

  await ok('main admin writes a wallet note', req('PUT', 'walletNotes/giver/member', 'Paid late', 'admin1'), true);
  await ok('main admin reads wallet notes', req('GET', 'walletNotes', undefined, 'admin1'), true);
  await ok('main admin clears a wallet note', req('DELETE', 'walletNotes/giver/member', undefined, 'admin1'), true);
  await ok('wallet note that is not text', req('PUT', 'walletNotes/giver/member', { a: 1 }, 'admin1'), false);
  await ok('member reads notes about them', req('GET', 'walletNotes/giver', undefined, 'giver'), false);
  await ok('president writes a wallet note', req('PUT', 'walletNotes/giver/member', 'x', 'pres'), false);

  // financial ledger: main admins only, well-formed entries only
  const entry = { type: 'income', category: 'advertisement', method: 'upi', amount: 500, date: '2026-12-21', remarks: '' };
  const bad = (what, change) => ok(`ledger entry with ${what}`, req('PUT', 'financialLedger/l2', { ...entry, ...change }, 'admin1'), false);
  await ok('main admin adds a ledger entry', req('PUT', 'financialLedger/l1', entry, 'admin1'), true);
  await ok('main admin turns it into sponsorship', req('PATCH', 'financialLedger/l1', { category: 'sponsorship', proofUrl: 'https://x.test/p.jpg' }, 'admin1'), true);
  await ok('main admin adds an expense', req('PUT', 'financialLedger/l4', { type: 'expense', category: 'webinar', method: 'cash', amount: 20.5, date: '2026-12-21', remarks: 'Hall' }, 'admin1'), true);
  await ok('main admin reads the ledger', req('GET', 'financialLedger', undefined, 'admin1'), true);
  await bad('a negative amount', { amount: -5 });
  await bad('a text amount', { amount: '500' });
  await bad('a bad date', { date: 'today' });
  await bad('an unknown type', { type: 'gift' });
  await bad('an expense category on income', { category: 'webinar' });
  await bad('no category', { category: null });
  await bad('member balance (server only)', { category: 'member_balance', memberIds: { giver: true } });
  await bad('member expense (server only)', { type: 'expense', category: 'member_expense', memberIds: { giver: true } });
  await ok('main admin adds an expense under others', req('PUT', 'financialLedger/l5', { ...entry, type: 'expense', category: 'others' }, 'admin1'), true);
  await ok('main admin turns it into a member expense', req('PATCH', 'financialLedger/l5', { category: 'member_expense', memberIds: { giver: true } }, 'admin1'), false);
  await req('PUT', 'financialLedger/credited', { ...entry, category: 'member_balance', memberIds: { giver: true }, credited: true }, 'owner');
  await ok('main admin edits date and remarks of credited income', req('PATCH', 'financialLedger/credited', { date: '2026-12-20', remarks: 'x', proofUrl: null, updatedAt: 'T', updatedBy: 'admin1' }, 'admin1'), true);
  await ok('main admin changes the amount of credited income', req('PATCH', 'financialLedger/credited', { amount: 1 }, 'admin1'), false);
  await ok('main admin changes the members of credited income', req('PATCH', 'financialLedger/credited', { 'memberIds/recv': true }, 'admin1'), false);
  await ok('main admin clears the credited mark', req('DELETE', 'financialLedger/credited/credited', undefined, 'admin1'), false);
  await ok('main admin archives credited income', req('PATCH', 'financialLedger/credited', { deletedAt: 'T', deletedBy: 'admin1' }, 'admin1'), true);
  await ok('president archives an entry', req('PATCH', 'financialLedger/l4', { deletedAt: 'T', deletedBy: 'pres' }, 'pres'), false);
  await ok('main admin removes credited income for good', req('DELETE', 'financialLedger/credited', undefined, 'admin1'), false);
  await ok('main admin writes a bad date to credited income', req('PATCH', 'financialLedger/credited', { date: 'today' }, 'admin1'), false);
  await ok('president edits credited income', req('PATCH', 'financialLedger/credited', { remarks: 'y' }, 'pres'), false);
  await bad('an unknown mode', { method: 'barter' });
  await bad('a proof that is not a link', { proofUrl: 'javascript:alert(1)' });
  await ok('member reads the ledger', req('GET', 'financialLedger', undefined, 'giver'), false);
  await ok('member writes to the ledger', req('PUT', 'financialLedger/l3', entry, 'giver'), false);
  await ok('president reads the ledger', req('GET', 'financialLedger', undefined, 'pres'), false);
  await ok('main admin archives a ledger entry', req('PATCH', 'financialLedger/l1', { deletedAt: 'T', deletedBy: 'admin1' }, 'admin1'), true);
  await ok('main admin removes a ledger entry for good', req('DELETE', 'financialLedger/l1', undefined, 'admin1'), false);
  await ok('main admin archives an entry that does not exist', req('PATCH', 'financialLedger/none', { deletedAt: 'T', deletedBy: 'admin1' }, 'admin1'), false);

  // mandatory-fee events cannot be answered or checked in to without paying
  await ok('member skips the fee via attendees', req('PUT', 'events/paid/attendees', ['recv'], 'recv'), false);
  await ok('member skips the fee via details', req('PUT', 'events/paid/attendanceDetails/recv', { status: 'attending' }, 'recv'), false);
  await ok('member makes the fee optional', req('PUT', 'events/paid/feeMandatory', false, 'recv'), false);
  await ok('unpaid member checks in', req('PUT', 'events/paid/attendanceRecords/recv', { status: 'present', checkinToken: 'tokNow' }, 'recv'), false);
  await ok('paid member checks in', req('PUT', 'events/paid/attendanceRecords/giver', { status: 'present', checkinToken: 'tokNow' }, 'giver'), true);
  await ok('admin marks attendance on a paid event', req('PUT', 'events/paid/attendanceRecords/recv', { status: 'present' }, 'admin1'), true);

  console.log('\nALL RULE CHECKS PASSED');
})().catch((e) => { console.error('FAIL:', e.message); process.exit(1); });
