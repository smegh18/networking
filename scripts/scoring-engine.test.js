// Checks the compiled scoring engine that Cloud Functions use. Run: npm run build:engine && node scripts/scoring-engine.test.js
const assert = require('assert');
const { computeTournamentScores } = require('../functions/engine/scoringEngine');

const now = Date.parse('2026-11-13T12:00:00Z');
const joined = '2026-10-30T00:00:00Z'; // two full weeks before `now`
const user = (name) => ({ name, gameJoinedAt: joined, chapterId: 'c1', city: 'X' });

const raw = {
  teams: {
    t1: { name: 'A', memberUids: ['u1', 'u2'], createdAt: joined, points: 0 },
    t2: { name: 'B', memberUids: ['u3'], createdAt: joined, points: 0, eliminationBonus: 500 },
  },
  users: { u1: user('Ann'), u2: user('Bo'), u3: user('Cy') },
  meetings: {
    m1: { requesterId: 'u1', requesteeId: 'u2', status: 'accepted', createdAt: '2026-10-31T00:00:00Z' },
    m2: { requesterId: 'u1', requesteeId: 'u3', status: 'pending', createdAt: '2026-10-31T00:00:00Z' },
  },
  business1: {}, business2: {}, referrals: {},
  visitors: {
    v1: { inviterUid: 'u3', status: 'attended', createdAt: '2026-11-01T00:00:00Z' },
    v2: { inviterUid: 'u3', status: 'pending', createdAt: '2026-11-01T00:00:00Z' },
  },
  events: {}, twists: {}, misc: {},
  tourney: { t: { status: 'active', titleSponsorUid: 'u3' } },
};

const result = computeTournamentScores(raw, now);
const m = Object.fromEntries(result.members.map((x) => [x.uid, x]));

assert.strictEqual(m.u1.r2rCount, 1, 'pending meeting must not score');
assert.strictEqual(m.u1.r2rPoints, 100);
assert.strictEqual(m.u2.r2rCount, 1);
assert.strictEqual(m.u2.r2rPoints, 100);
const t1 = result.teams.find((t) => t.teamId === 't1');
assert.strictEqual(t1.r2rCount, 1, 'intra-team B2B counts once for the team');
assert.strictEqual(m.u1.r2rPoints + m.u2.r2rPoints, 200, 'both participants still earn B2B points');
assert.strictEqual(t1.r2rPoints, -200, 'team r2rPoints sums both members B2B points minus zeroB2B penalties');
assert.strictEqual(result.overallStats.totalR2R, 1, 'tournament total B2B counts unique meetings');
assert.strictEqual(m.u3.role, 'title_sponsor', 'tournament titleSponsorUid decides 3X');
assert.strictEqual(m.u3.visitorsPoints, 6000, 'only attended visitors, 2000 x 3X');
assert.strictEqual(m.u1.zeroB2BPenaltyWeeks, 1, 'active in week 1 only, penalised for week 2');
const t2 = result.teams.find((t) => t.teamId === 't2');
assert.strictEqual(t2.totalPoints, m.u3.totalPoints + 500, 'elimination bonus is kept');
assert.strictEqual(result.updates['gameTeams/t2/points'], t2.totalPoints);

// Cross-team B2B: counts 1 for each team, but still 1 unique meeting in overallStats
const crossRaw = {
  ...raw,
  meetings: {
    m_cross: { requesterId: 'u1', requesteeId: 'u3', status: 'completed', createdAt: '2026-10-31T00:00:00Z' },
  },
};
const crossResult = computeTournamentScores(crossRaw, now);
assert.strictEqual(crossResult.teams.find((t) => t.teamId === 't1').r2rCount, 1, 'cross-team B2B counts for team 1');
assert.strictEqual(crossResult.teams.find((t) => t.teamId === 't2').r2rCount, 1, 'cross-team B2B counts for team 2');
assert.strictEqual(crossResult.overallStats.totalR2R, 1, 'cross-team B2B counts once in tournament total');
console.log('scoring engine: 15 checks pass');

const { isTeamInTournament } = require('../functions/engine/scoringEngine');
assert.strictEqual(isTeamInTournament({ tournamentId: 'cup2' }, 'cup2'), true);
assert.strictEqual(isTeamInTournament({ tournamentId: 'cup2' }, 'bbcn_cup_2026'), false);
assert.strictEqual(isTeamInTournament({}, 'bbcn_cup_2026'), true, 'legacy team without tournamentId');
assert.strictEqual(isTeamInTournament({}, 'cup2'), false);
console.log('team-in-tournament: 4 checks pass');

// B2Bs keep the rating they were granted with after an elimination moves a member.
const movedRaw = {
  teams: {
    gone: { name: 'Gone', memberUids: [], createdAt: joined, isEliminated: true, eliminatedAt: '2026-11-05T00:00:00Z', movedMembers: [{ memberUid: 'u1', targetTeamId: 't1' }] },
    t1: { name: 'A', memberUids: ['u1', 'u2'], createdAt: joined },
    t2: { name: 'B', memberUids: ['u3'], createdAt: joined },
  },
  users: { u1: user('Ann'), u2: user('Bo'), u3: user('Cy') },
  meetings: {
    before: { requesterId: 'u1', requesteeId: 'u2', status: 'accepted', createdAt: '2026-11-01T00:00:00Z' }, // Gone vs A then: cross-team
    after: { requesterId: 'u1', requesteeId: 'u2', status: 'accepted', createdAt: '2026-11-06T00:00:00Z' }, // teammates now: standard
    other: { requesterId: 'u1', requesteeId: 'u3', status: 'accepted', createdAt: '2026-11-06T00:00:00Z' }, // A vs B: cross-team
  },
  business1: {}, business2: {}, referrals: {}, visitors: {}, events: {}, twists: {}, misc: {}, tourney: { t: { status: 'active' } },
};
const base = (id) => Object.values(computeTournamentScores(movedRaw, now).members).find((m) => m.uid === 'u1').awardedEntries.find((e) => e.id === id).basePoints;
assert.deepStrictEqual([base('meeting_before_req'), base('meeting_after_req'), base('meeting_other_req')], [200, 100, 200]);
console.log('moved-member B2B rating: 3 checks pass');

// A completed tournament stops counting activity and weekly penalties after its end date.
const endedRaw = (tourney) => ({
  teams: { t1: { name: 'A', tournamentId: 'cup', memberUids: ['u1', 'u2'], createdAt: joined } },
  users: { u1: user('Ann'), u2: user('Bo') },
  meetings: {
    early: { requesterId: 'u1', requesteeId: 'u2', status: 'accepted', createdAt: '2026-10-31T00:00:00Z' },
    late: { requesterId: 'u1', requesteeId: 'u2', status: 'accepted', createdAt: '2026-11-10T00:00:00Z' },
  },
  business1: {}, business2: {}, referrals: {}, visitors: {}, events: {}, twists: {}, misc: {}, tourney: { cup: tourney },
});
const ann = (tourney) => Object.values(computeTournamentScores(endedRaw(tourney), now).members).find((m) => m.uid === 'u1');
const live = ann({ status: 'active' });
const ended = ann({ status: 'completed', endDate: '2026-11-06T00:00:00Z' }); // one full week after joining
assert.deepStrictEqual([live.r2rCount, live.noReferralPenaltyWeeks], [2, 2]);
assert.deepStrictEqual([ended.r2rCount, ended.noReferralPenaltyWeeks], [1, 1]);
assert.strictEqual(ann({ status: 'active', endDate: '2026-11-06T00:00:00Z' }).r2rCount, 2, 'reopened tournament scores again');
console.log('ended-tournament freeze: 3 checks pass');
