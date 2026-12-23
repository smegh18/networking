// Pure helper for deleteMyAccount (functions/index.js); tested by scripts/account-deletion.test.js.
const DELETED_NAME = 'Deleted member';

// Shared records stay for the other member (deal totals, points), with this member's name removed.
// path -> [uid field, fields to replace with DELETED_NAME when present]
const SHARED = {
  business: [['givenById', 'givenByName'], ['givenToId', 'givenToName'], ['referredById', 'referredByName']],
  businesses: [['giverUid', 'giverName'], ['receiverUid', 'receiverName']],
  referrals: [['giverId', 'giverName'], ['receiverId', 'receiverName']],
  meetings: [
    ['requesterId', 'requesterName'], ['requesteeId', 'requesteeName'],
    ['initiatorUid', 'initiatorName'], ['partnerUid', 'partnerName'],
  ],
  visitorInvites: [['inviterUid', 'inviterName']],
  categoryRequests: [['requestedById', 'requestedByName', 'requestedByBusinessName']],
  gameTeams: [['sponsorUid', 'sponsorName'], ['titleSponsorUid', 'titleSponsorName'], ['commissionerUid', 'commissionerName']],
  gameTournaments: [['titleSponsorUid', 'titleSponsorName']],
  gameTwistEntries: [['memberUid', 'memberName']],
  gameMiscPoints: [['memberUid', 'memberName']],
  events: [['submittedByUid', 'submittedByName']],
  users: [['sponsoredByUid', 'sponsoredByName', 'sponsoredBy']],
  reports: [['targetUid', 'targetName']],
};

// Records that are only this member's: removed.
const OWNED = { asks: 'askerUid', notifications: 'userId', reports: 'reporterUid' };

/** Other members' notifications quote this member ("X joined"): by uid or email in data, or full name in the text. */
function mentions(n, mine, profile) {
  const values = Object.values(n.data || {});
  if (values.some((v) => mine.has(v) || (profile.email && v === profile.email))) return true;
  const name = String(profile.name || '').trim();
  // A single word ("Raj") would also match other members, so only a full name counts.
  return name.includes(' ') && `${n.title || ''} ${n.body || ''}`.includes(name);
}

/** `db` holds the nodes above (missing ones are fine); `uids` are the profile key and linked Auth uids. */
function buildAccountDeletion(db, uids, profile = {}) {
  const mine = new Set(uids.filter(Boolean));
  const updates = {};
  const entries = (path) => Object.entries((db && db[path]) || {}).filter(([, r]) => r && typeof r === 'object');

  for (const uid of mine) {
    updates[`users/${uid}`] = null;
    updates[`authLinks/${uid}`] = null;
    if (db && db.walletNotes && db.walletNotes[uid]) updates[`walletNotes/${uid}`] = null;
  }
  for (const [path, field] of Object.entries(OWNED)) {
    for (const [id, r] of entries(path)) if (mine.has(r[field])) updates[`${path}/${id}`] = null;
  }
  for (const [id, n] of entries('notifications')) {
    if (mentions(n, mine, profile)) updates[`notifications/${id}`] = null;
  }
  for (const [path, parties] of Object.entries(SHARED)) {
    for (const [id, r] of entries(path)) {
      // Writing inside a record that is being removed would make RTDB reject the whole update.
      if (updates[`${path}/${id}`] === null) continue;
      for (const [uidField, ...names] of parties) {
        if (!mine.has(r[uidField])) continue;
        for (const name of names) if (r[name]) updates[`${path}/${id}/${name}`] = DELETED_NAME;
      }
    }
  }
  // The ledger stays for the accounts (it holds no name); the payment proof is personal.
  for (const [uid, wallet] of entries('wallets')) {
    if (!mine.has(uid)) continue;
    for (const [id, t] of Object.entries(wallet.topUps || {})) if (t.proofUrl) updates[`wallets/${uid}/topUps/${id}/proofUrl`] = null;
  }
  for (const [id, r] of entries('gameTwistEntries')) {
    if (!mine.has(r.memberUid)) continue;
    for (const f of ['proofText', 'proofImageUrl']) if (r[f]) updates[`gameTwistEntries/${id}/${f}`] = null;
  }
  for (const [id, team] of entries('gameTeams')) {
    const roster = Array.isArray(team.memberUids) ? team.memberUids : Object.values(team.memberUids || {});
    if (!roster.some((m) => mine.has(m))) continue;
    updates[`gameTeams/${id}/memberUids`] = roster.filter((m) => !mine.has(m));
    for (const uid of mine) updates[`gameTeams/${id}/memberJoinedAt/${uid}`] = null;
  }
  for (const [id, event] of entries('events')) {
    for (const uid of mine) {
      for (const f of ['attendanceDetails', 'attendanceRecords']) {
        if (event[f] && event[f][uid]) updates[`events/${id}/${f}/${uid}`] = null;
      }
    }
    for (const f of ['attendees', 'checkedInUsers', 'viewedBy']) {
      if (Array.isArray(event[f]) && event[f].some((m) => mine.has(m))) {
        updates[`events/${id}/${f}`] = event[f].filter((m) => !mine.has(m));
      }
    }
  }
  return updates;
}

module.exports = { DELETED_NAME, SHARED, OWNED, buildAccountDeletion };
