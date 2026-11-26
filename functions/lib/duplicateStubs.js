// Pure helper for repairDuplicateProfiles (functions/index.js); tested by scripts/repair-duplicates.test.js.
function getPhoneTail(value) {
  const digits = String(value || '').replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

/**
 * Pure: finds empty sign-in stubs that duplicate an existing profile with the same phone.
 * A stub qualifies only if the server created it on sign-in, it was never completed and has no
 * business name, and its phone matches exactly one other profile that is complete or active.
 */
function findDuplicateStubs(users) {
  const byPhone = {};
  for (const [key, u] of Object.entries(users || {})) {
    const tail = getPhoneTail(u && u.phone);
    if (tail) (byPhone[tail] = byPhone[tail] || []).push(key);
  }
  const results = [];
  for (const [key, u] of Object.entries(users || {})) {
    const source = u && u._authSync && u._authSync.source;
    const isStub = (source === 'auth.onCreate' || source === 'syncMyAccount')
      && u.profileComplete !== true && !u.businessName;
    const tail = getPhoneTail(u && u.phone);
    if (!isStub || !tail) continue;
    const real = (byPhone[tail] || []).filter((k) => k !== key
      && (users[k].profileComplete === true || users[k].isActive === true));
    if (real.length === 1) {
      results.push({ stubKey: key, realKey: real[0], name: users[real[0]].name || '', phone: tail });
    }
  }
  return results;
}

module.exports = { findDuplicateStubs };

/**
 * Pure: ask-board referrals saved before the fix stored the contact as receiver and the giver as
 * contact. Returns the corrected fields for each: receiver = the ask's poster, contact = old receiver.
 */
function findReversedAskReferrals(referrals, asks) {
  const fixes = [];
  for (const [id, r] of Object.entries(referrals || {})) {
    const ask = r && r.askId ? (asks || {})[r.askId] : null;
    if (!ask || !ask.askerUid) continue;
    const reversed = r.contactName && r.contactName === r.giverName && r.receiverId !== ask.askerUid;
    if (!reversed) continue;
    fixes.push({
      id,
      update: { receiverId: ask.askerUid, receiverName: ask.askerName || 'Member', contactName: r.receiverName || '' },
    });
  }
  return fixes;
}

module.exports.findReversedAskReferrals = findReversedAskReferrals;

/**
 * Pure: should cleanupIncompleteRegistrations delete this profile? Only an explicit unfinished
 * sign-up: old records without `profileComplete` are real members and must never match.
 */
function isAbandonedRegistration(user, cutoffMs) {
  if (!user || user.profileComplete !== false || user.businessName) return false;
  if (user.role === 'admin' || user.role === 'superadmin') return false;
  const createdMs = new Date(user.createdAt).getTime();
  return !isNaN(createdMs) && createdMs <= cutoffMs;
}

module.exports.isAbandonedRegistration = isAbandonedRegistration;
