// Checks which profiles repairDuplicateProfiles treats as empty duplicates. Run: node scripts/repair-duplicates.test.js
const assert = require('assert');
const { findDuplicateStubs } = require('../functions/lib/duplicateStubs');

const stub = (phone, extra = {}) => ({ phone, profileComplete: false, _authSync: { source: 'auth.onCreate' }, ...extra });
const real = (phone, extra = {}) => ({ phone, name: 'Real', profileComplete: true, isActive: true, ...extra });

const users = {
  authA: stub('+91 98765 43210'), u_100: real('9876543210'), // match: phone formats differ
  authB: stub('9000000001', { businessName: 'Filled in' }), u_101: real('9000000001'), // has data: keep
  authC: stub('9000000002'), u_102: real('9000000002'), u_103: real('9000000002'), // ambiguous: keep
  authD: stub('9000000003'), u_104: real('9000000003', { profileComplete: false, isActive: false }), // real is not live
  authE: stub('9000000004'), // no other profile
  authF: { phone: '9000000005', profileComplete: false }, u_105: real('9000000005'), // not server-created
  authG: stub('9000000006', { _authSync: { source: 'syncMyAccount' } }), u_106: real('9000000006', { profileComplete: false }), // active only
};

const found = findDuplicateStubs(users).map((m) => `${m.stubKey}->${m.realKey}`).sort();
assert.deepStrictEqual(found, ['authA->u_100', 'authG->u_106']);
assert.deepStrictEqual(findDuplicateStubs({}), []);
console.log('repair duplicates: 2 checks pass (7 cases)');

// Reversed ask-board referrals
const { findReversedAskReferrals } = require('../functions/lib/duplicateStubs');
const asks = { ask1: { askerUid: 'asker', askerName: 'Asha' } };
const fixes = findReversedAskReferrals({
  old: { askId: 'ask1', giverId: 'g', giverName: 'Gita', receiverId: 'contactUid', receiverName: 'Ravi Plumber', contactName: 'Gita' },
  fixed: { askId: 'ask1', giverId: 'g', giverName: 'Gita', receiverId: 'asker', receiverName: 'Asha', contactName: 'Ravi Plumber' },
  direct: { giverId: 'g', giverName: 'Gita', receiverId: 'x', contactName: 'Gita' },
  gone: { askId: 'deleted', giverName: 'Gita', contactName: 'Gita' },
}, asks);
assert.deepStrictEqual(fixes, [{ id: 'old', update: { receiverId: 'asker', receiverName: 'Asha', contactName: 'Ravi Plumber' } }]);
console.log('reversed ask referrals: 1 check pass (4 cases)');

const { isAbandonedRegistration } = require('../functions/lib/duplicateStubs');
const old = '2026-01-01T00:00:00.000Z';
const cutoff = Date.parse('2026-06-01');
assert.strictEqual(isAbandonedRegistration({ profileComplete: false, createdAt: old }, cutoff), true);
assert.strictEqual(isAbandonedRegistration({ createdAt: old }, cutoff), false); // legacy member, no flag
assert.strictEqual(isAbandonedRegistration({ profileComplete: true, createdAt: old }, cutoff), false);
assert.strictEqual(isAbandonedRegistration({ profileComplete: false, createdAt: old, businessName: 'X' }, cutoff), false);
assert.strictEqual(isAbandonedRegistration({ profileComplete: false, createdAt: old, role: 'admin' }, cutoff), false);
assert.strictEqual(isAbandonedRegistration({ profileComplete: false, createdAt: '2026-06-02' }, cutoff), false); // too recent
assert.strictEqual(isAbandonedRegistration({ profileComplete: false }, cutoff), false); // no date
assert.strictEqual(isAbandonedRegistration(null, cutoff), false);
console.log('abandoned registration: 8 checks pass');
