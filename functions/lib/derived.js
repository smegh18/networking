// Pure builders for server-maintained read models (functions/index.js writes them):
//   directory/{uid}  slim member card, so apps need not download the whole `users` node
//   stats/business   dashboard totals, so apps need not download every business record
// Tested by scripts/derived.test.js.

// Fields the member list, pickers, search and filters read. No phone/email/push token.
const CARD_FIELDS = [
  'name', 'photoURL', 'businessName', 'businessCategory', 'category', 'businessDescription',
  'businessTags', 'chapterId', 'location', 'businessArea', 'isActive', 'profileComplete', 'isDummy',
  'role', 'sponsoredByUid', 'sponsoredByName', 'sponsoredBy', 'createdAt',
];

/** Card for one user record (fixed field order, so JSON.stringify can compare two cards). */
function buildCard(user) {
  const card = {};
  if (!user || typeof user !== 'object') return card;
  for (const f of CARD_FIELDS) {
    if (user[f] !== undefined && user[f] !== null) card[f] = user[f];
  }
  return card;
}

function buildDirectory(users) {
  const dir = {};
  for (const [uid, u] of Object.entries(users || {})) dir[uid] = buildCard(u);
  return dir;
}

/** RTDB keys cannot contain . $ # [ ] / ; clients must encode the city the same way to look it up. */
function cityKey(city) {
  return encodeURIComponent(String(city || '')).replace(/\./g, '%2E');
}

/**
 * Same totals DashboardScreen computes on the phone: approved business between active, complete
 * members in a named chapter, with a positive amount. A deal counts for every party's city.
 * `users` may be the full users node or the directory (needs isActive, profileComplete, location).
 */
function buildBusinessStats(users, business, chapters) {
  const obj = (v) => (v && typeof v === 'object' ? v : {});
  const safe = new Map();
  for (const [uid, u] of Object.entries(obj(users))) {
    const user = obj(u);
    if (user.isActive !== false && user.profileComplete !== false) {
      safe.set(uid, (user.location && user.location.city) || '');
    }
  }
  const chapterIds = new Set(
    Object.entries(obj(chapters)).filter(([, c]) => String(obj(c).name || '').trim()).map(([id]) => id),
  );

  const stats = { bbcTotal: 0, byChapter: {}, byCity: {} };
  for (const raw of Object.values(obj(business))) {
    const b = obj(raw);
    if (b.status && b.status !== 'approved') continue;
    if (!b.chapterId || !b.givenById || !b.givenToId) continue;
    if (!chapterIds.has(b.chapterId)) continue;
    if (!safe.has(b.givenById) || !safe.has(b.givenToId)) continue;
    if (b.referredById && !safe.has(b.referredById)) continue;
    if (typeof b.amount !== 'number' || !Number.isFinite(b.amount) || b.amount <= 0) continue;

    stats.bbcTotal += b.amount;
    stats.byChapter[b.chapterId] = (stats.byChapter[b.chapterId] || 0) + b.amount;
    const cities = new Set([b.givenById, b.givenToId, b.referredById].filter(Boolean).map((id) => safe.get(id)));
    cities.delete('');
    for (const city of cities) {
      stats.byCity[cityKey(city)] = (stats.byCity[cityKey(city)] || 0) + b.amount;
    }
  }
  return stats;
}

module.exports = { CARD_FIELDS, buildCard, buildDirectory, buildBusinessStats, cityKey };
