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
