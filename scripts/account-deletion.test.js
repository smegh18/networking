// Checks what deleteMyAccount removes. Run: node scripts/account-deletion.test.js
// Optional: node scripts/account-deletion.test.js <db-snapshot.json> also checks, for every member in a real
// snapshot, that no path conflicts and no field in SHARED/OWNED still holds their data.
const assert = require('assert');
const fs = require('fs');
const { DELETED_NAME, SHARED, OWNED, buildAccountDeletion } = require('../functions/lib/accountDeletion');

const db = {
  users: { u_1: { name: 'Me' }, b: { sponsoredByUid: 'u_1', sponsoredByName: 'Me' } },
  asks: { a1: { askerUid: 'u_1' }, a2: { askerUid: 'b' } },
  notifications: { n1: { userId: 'auth1' }, n2: { userId: 'b', body: 'Other person joined' }, n3: { userId: 'b', data: { newMemberUid: 'u_1' } }, n4: { userId: 'b', body: 'Me Myself joined' } },
  business: { d1: { givenById: 'u_1', givenByName: 'Me', givenToId: 'b', givenToName: 'Bee', amount: 5 } },
  reports: { r1: { reporterUid: 'u_1', targetUid: 'u_1', targetName: 'Me' }, r2: { reporterUid: 'b', targetUid: 'u_1', targetName: 'Me' } },
  gameTeams: { t1: { memberUids: ['b', 'u_1'], memberJoinedAt: { u_1: 'x' } }, t2: { memberUids: ['b'] } },
  gameTwistEntries: { w1: { memberUid: 'u_1', memberName: 'Me', proofText: 'p' } },
  events: { e1: { attendees: ['u_1', 'b'], attendanceDetails: { u_1: { status: 'attending' }, b: {} } } },
  walletNotes: { u_1: { member: 'x' }, b: { member: 'y' } },
  wallets: { u_1: { balance: 5, topUps: { p1: { proofUrl: 'https://x' }, p2: { method: 'cash' } } }, b: { topUps: { p3: { proofUrl: 'https://y' } } } },
};
const u = buildAccountDeletion(db, ['auth1', 'u_1'], { name: 'Me Myself', email: 'me@x.in' });
assert.deepStrictEqual(u, {
  'users/auth1': null, 'authLinks/auth1': null, 'users/u_1': null, 'authLinks/u_1': null,
  'asks/a1': null, 'notifications/n1': null, 'notifications/n3': null, 'notifications/n4': null, 'reports/r1': null,
  'business/d1/givenByName': DELETED_NAME,
  'gameTwistEntries/w1/memberName': DELETED_NAME, 'gameTwistEntries/w1/proofText': null,
  'users/b/sponsoredByName': DELETED_NAME, 'reports/r2/targetName': DELETED_NAME,
  'gameTeams/t1/memberUids': ['b'], 'gameTeams/t1/memberJoinedAt/u_1': null, 'gameTeams/t1/memberJoinedAt/auth1': null,
  'events/e1/attendanceDetails/u_1': null, 'events/e1/attendees': ['b'],
  'wallets/u_1/topUps/p1/proofUrl': null, 'walletNotes/u_1': null,
});
assert.deepStrictEqual(Object.keys(buildAccountDeletion({}, ['x', ''])), ['users/x', 'authLinks/x']);
console.log('account-deletion: helper checks pass');

if (process.argv[2]) {
  const snap = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  for (const uid of Object.keys(snap.users)) {
    const up = buildAccountDeletion(snap, [uid], snap.users[uid]);
    const keys = new Set(Object.keys(up));
    for (const k of keys) {
      const parts = k.split('/');
      for (let i = 1; i < parts.length; i++) assert.ok(!keys.has(parts.slice(0, i).join('/')), `conflict at ${k}`);
    }
    for (const [path, field] of Object.entries(OWNED)) {
      for (const [id, r] of Object.entries(snap[path] || {})) if (r[field] === uid) assert.ok(keys.has(`${path}/${id}`));
    }
    for (const [path, parties] of Object.entries(SHARED)) {
      for (const [id, r] of Object.entries(snap[path] || {})) {
        for (const [f, ...names] of parties) {
          if (r[f] === uid && !keys.has(`${path}/${id}`)) names.forEach((n) => assert.ok(!r[n] || keys.has(`${path}/${id}/${n}`)));
        }
      }
    }
  }
  console.log(`account-deletion: snapshot checks pass for ${Object.keys(snap.users).length} members`);
}
