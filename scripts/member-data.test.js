// Checks the pure per-member query helpers. Run: node scripts/member-data.test.js
// Optional: node scripts/member-data.test.js <db-snapshot.json> also proves, for every member in a real
// snapshot, that the owner-field queries return every record the screens' whole-node filters would.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const ts = require('typescript');

const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'utils', 'memberData.ts'), 'utf8');
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const mod = { exports: {} };
new Function('module', 'exports', js)(mod, mod.exports);
const m = mod.exports;

assert.deepStrictEqual(m.mergeById([[{ id: 'a', v: 1 }, { id: 'b' }], [{ id: 'a', v: 2 }], []]), [{ id: 'a', v: 1 }, { id: 'b' }]);
assert.deepStrictEqual(m.mergeById([[{ id: 'b' }], [{ id: 'a' }, { id: 'c' }]]), [{ id: 'a' }, { id: 'b' }, { id: 'c' }]);
assert.strictEqual(m.cityKey('St. Louis/X'), require('../functions/lib/derived').cityKey('St. Louis/X'));
assert.deepStrictEqual(m.pickBusinessTotals(null, 'c1', 'Pune'), { bbcTotal: 0, chapterBusiness: 0, cityBusiness: 0 });
assert.deepStrictEqual(m.pickBusinessTotals({ bbcTotal: 9, byChapter: { c1: 4 } }, 'c1', 'Pune'), { bbcTotal: 9, chapterBusiness: 4, cityBusiness: 0 });
assert.deepStrictEqual(m.pickBusinessTotals({ bbcTotal: 9, byCity: { [m.cityKey('Pune')]: 7 } }, undefined, 'Pune'), { bbcTotal: 9, chapterBusiness: 0, cityBusiness: 7 });
assert.strictEqual(m.needsDirectoryFetch(null, 5), true);
assert.strictEqual(m.needsDirectoryFetch(5, 5), false);
assert.strictEqual(m.needsDirectoryFetch(5, 6), true);
assert.strictEqual(m.needsDirectoryFetch(5, null), true);
console.log('member-data: helper checks pass');

if (process.argv[2]) {
  const db = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const toArr = (v) => Object.entries(v || {}).map(([id, r]) => ({ ...(r && typeof r === 'object' ? r : {}), id }));
  const screenFilter = {
    meetings: (r, u) => r.requesterId === u || r.requesteeId === u,
    referrals: (r, u) => r.giverId === u || r.receiverId === u,
    business: (r, u) => r.givenById === u || r.givenToId === u || (r.type === 'referral' && r.referredById === u),
    visitorInvites: (r, u) => r.inviterUid === u,
    gameTwistEntries: (r, u) => r.memberUid === u,
    gameMiscPoints: (r, u) => r.memberUid === u,
  };
  const nodes = {};
  for (const p of Object.keys(m.OWNER_FIELDS)) nodes[p] = toArr(db[p]);
  const uids = Object.keys(db.users || {});
  for (const uid of uids) {
    for (const p of Object.keys(m.OWNER_FIELDS)) {
      const fields = m.OWNER_FIELDS[p];
      const mine = m.mergeById(fields.map((f) => nodes[p].filter((r) => r[f] === uid)));
      const ids = new Set(mine.map((r) => r.id));
      for (const r of nodes[p]) {
        if (screenFilter[p](r, uid)) assert.ok(ids.has(r.id), `${p}/${r.id} missing for a member`);
      }
      for (const r of mine) assert.ok(fields.some((f) => r[f] === uid), `${p}/${r.id} is not owned by the member`);
    }
  }
  console.log(`member-data: per-member queries cover every screen filter for all ${uids.length} members`);

  // Dashboard parity: the four given/received numbers from the member's own business records must equal
  // those from the whole node. Port of the approvedBusiness filter and expressions in DashboardScreen.tsx.
  const safeUserIds = new Set(
    Object.entries(db.users || {})
      .filter(([, u]) => u && u.isActive !== false && u.profileComplete !== false)
      .map(([uid]) => uid),
  );
  const safeChapterIds = new Set(
    toArr(db.chapters).filter((c) => !!c.id && !!String(c.name || '').trim()).map((c) => c.id),
  );
  const dashboardNumbers = (entries, uid) => {
    const approved = entries.filter((b) => {
      if (b.status && b.status !== 'approved') return false;
      if (!b.chapterId || !b.givenById || !b.givenToId) return false;
      if (!safeChapterIds.has(b.chapterId)) return false;
      if (!safeUserIds.has(b.givenById) || !safeUserIds.has(b.givenToId)) return false;
      if (b.referredById && !safeUserIds.has(b.referredById)) return false;
      return typeof b.amount === 'number' && Number.isFinite(b.amount) && b.amount > 0;
    });
    const given = approved.filter((b) => b.givenById === uid || (b.type === 'referral' && b.referredById === uid));
    const received = approved.filter((b) => b.givenToId === uid);
    const sum = (list) => list.reduce((t, b) => t + (b.amount || 0), 0);
    return [given.length, received.length, sum(given), sum(received)];
  };
  let nonZero = 0;
  for (const uid of uids) {
    const mine = m.mergeById(m.OWNER_FIELDS.business.map((f) => nodes.business.filter((r) => r[f] === uid)));
    const whole = dashboardNumbers(nodes.business, uid);
    assert.deepStrictEqual(dashboardNumbers(mine, uid), whole, `dashboard numbers differ for a member`);
    if (whole.some((n) => n > 0)) nonZero++;
  }
  console.log(`member-data: dashboard given/received numbers match for all ${uids.length} members (${nonZero} with business)`);
}
