// Checks the directory card and dashboard totals builders. Run: node scripts/derived.test.js
// Optional: node scripts/derived.test.js <db-snapshot.json> also compares the totals with a literal
// port of DashboardScreen's own calculation for every member in a real snapshot.
const assert = require('assert');
const { buildCard, buildDirectory, buildBusinessStats, cityKey } = require('../functions/lib/derived');

// --- card
const card = buildCard({ name: 'A', phone: '9', email: 'a@b.c', pushToken: 't', isActive: false, location: { city: 'Pune' }, businessTags: null });
assert.deepStrictEqual(card, { name: 'A', location: { city: 'Pune' }, isActive: false }); // private fields and nulls dropped
assert.deepStrictEqual(buildCard(null), {});
assert.deepStrictEqual(Object.keys(buildDirectory({ u1: { name: 'A' }, u2: 'junk' })), ['u1', 'u2']);
assert.strictEqual(cityKey('St. Louis/X'), 'St%2E%20Louis%2FX');

// --- totals
const users = {
  a: { location: { city: 'Pune' } }, b: { location: { city: 'Mumbai' } }, c: { location: { city: 'Pune' } },
  off: { isActive: false, location: { city: 'Pune' } }, stub: { profileComplete: false }, nocity: {},
};
const chapters = { ch1: { name: 'One' }, ch2: { name: 'Two' }, blank: { name: ' ' } };
const deal = (o) => ({ chapterId: 'ch1', givenById: 'a', givenToId: 'b', amount: 100, status: 'approved', ...o });
const stats = buildBusinessStats(users, {
  ok: deal(),                                   // Pune + Mumbai
  sameCity: deal({ givenToId: 'c', amount: 10 }), // Pune once, not twice
  ref: deal({ chapterId: 'ch2', givenToId: 'nocity', referredById: 'b', amount: 1 }), // Pune + Mumbai
  noStatus: deal({ status: undefined, amount: 1000 }), // legacy record without status counts
  rejected: deal({ status: 'rejected' }), pending: deal({ status: 'pending' }),
  inactive: deal({ givenToId: 'off' }), stubParty: deal({ givenById: 'stub' }), gone: deal({ givenToId: 'deleted' }),
  badRef: deal({ referredById: 'deleted' }), blankChapter: deal({ chapterId: 'blank' }), noChapter: deal({ chapterId: '' }),
  zero: deal({ amount: 0 }), text: deal({ amount: '100' }), junk: 'x',
}, chapters);
assert.deepStrictEqual(stats, {
  bbcTotal: 1111,
  byChapter: { ch1: 1110, ch2: 1 },
  byCity: { Pune: 1111, Mumbai: 1101 },
});
assert.deepStrictEqual(buildBusinessStats(null, null, null), { bbcTotal: 0, byChapter: {}, byCity: {} });
console.log('derived: card and totals checks pass');

// --- parity with the app's own calculation on a real snapshot
if (process.argv[2]) {
  const db = JSON.parse(require('fs').readFileSync(process.argv[2], 'utf8'));
  const toArr = (v, idKey) => Object.entries(v || {}).map(([k, item]) => ({ ...(item && typeof item === 'object' ? item : {}), [idKey]: k }));
  const allUsers = toArr(db.users, 'uid');
  const chaptersArr = toArr(db.chapters, 'id');
  const businessEntries = toArr(db.business, 'id');
  // Literal port of DashboardScreen.tsx `stats` (bbcTotal, chapterBusiness, cityBusiness).
  const dashboard = (currentUser) => {
    const safeUsers = allUsers.filter((u) => u.isActive !== false && u.profileComplete !== false && !!u.uid);
    const safeUserIds = new Set(safeUsers.map((u) => u.uid));
    const safeChapterIds = new Set(chaptersArr.filter((c) => !!c.id && !!String(c.name || '').trim()).map((c) => c.id));
    const approved = businessEntries.filter((b) => {
      if (b.status && b.status !== 'approved') return false;
      if (!b.chapterId || !b.givenById || !b.givenToId) return false;
      if (!safeChapterIds.has(b.chapterId)) return false;
      if (!safeUserIds.has(b.givenById) || !safeUserIds.has(b.givenToId)) return false;
      if (b.referredById && !safeUserIds.has(b.referredById)) return false;
      return typeof b.amount === 'number' && Number.isFinite(b.amount) && b.amount > 0;
    });
    const sum = (list) => list.reduce((s, b) => s + (b.amount || 0), 0);
    const city = currentUser.location && currentUser.location.city;
    const inCity = city ? new Set(safeUsers.filter((u) => ((u.location && u.location.city) || '') === city).map((u) => u.uid)) : new Set();
    return {
      bbcTotal: sum(approved),
      chapterBusiness: currentUser.chapterId ? sum(approved.filter((b) => b.chapterId === currentUser.chapterId)) : 0,
      cityBusiness: city ? sum(approved.filter((b) => inCity.has(b.givenById) || inCity.has(b.givenToId) || (b.referredById && inCity.has(b.referredById)))) : 0,
    };
  };
  const fromUsers = buildBusinessStats(db.users, db.business, db.chapters);
  const fromDirectory = buildBusinessStats(buildDirectory(db.users), db.business, db.chapters);
  assert.deepStrictEqual(fromDirectory, fromUsers); // the directory carries everything the totals need
  for (const u of allUsers) {
    const want = dashboard(u);
    const city = u.location && u.location.city;
    assert.deepStrictEqual(
      { bbcTotal: fromUsers.bbcTotal, chapterBusiness: (u.chapterId && fromUsers.byChapter[u.chapterId]) || 0, cityBusiness: (city && fromUsers.byCity[cityKey(city)]) || 0 },
      want,
    );
  }
  console.log(`derived: totals match the dashboard calculation for all ${allUsers.length} members`,
    `(chapters ${Object.keys(fromUsers.byChapter).length}, cities ${Object.keys(fromUsers.byCity).length}, directory ${(Buffer.byteLength(JSON.stringify(buildDirectory(db.users))) / 1024).toFixed(0)} KB)`);
}
