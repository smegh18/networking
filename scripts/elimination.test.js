// Checks which teams an elimination round removes. Run: node scripts/elimination.test.js [gameTeams.json]
const assert = require('assert');
const { pickEliminations } = require('../functions/lib/elimination');

const team = (name, chapterId, points, isEliminated = false) => ({ id: name, name, chapterId, points, isEliminated });
const out = (teams) => pickEliminations(teams).map((r) => r.eliminated.name).sort();

// One per chapter, lowest score; members stay in their chapter.
const fresh = [team('a1', 'A', 50), team('a2', 'A', 10), team('b1', 'B', 5), team('b2', 'B', 90), team('c1', 'C', 1)];
assert.deepStrictEqual(out(fresh), ['a2', 'b1']); // C has a single team: left alone
assert.deepStrictEqual(pickEliminations(fresh).find((r) => r.eliminated.name === 'a2').survivors.map((t) => t.name), ['a1']);

// A chapter that already lost a team sits out until the others catch up, then rejoins.
const ahead = [team('a0', 'A', 0, true), team('a1', 'A', 50), team('a2', 'A', 10), team('b1', 'B', 5), team('b2', 'B', 90), team('b3', 'B', 7)];
assert.deepStrictEqual(out(ahead), ['b1']);
assert.deepStrictEqual(out(ahead.map((t) => (t.name === 'b1' ? { ...t, isEliminated: true } : t))), ['a2', 'b3']);

// No chapters at all: one team a round, as before.
assert.deepStrictEqual(out([team('x', undefined, 3), team('y', undefined, 2), team('z', undefined, 9)]), ['y']);
assert.deepStrictEqual(pickEliminations([team('x', 'A', 3)]), []);
console.log('elimination: 6 checks pass');

// Dry run against a gameTeams export: prints what the next round would do, writes nothing.
if (process.argv[2]) {
  const raw = require(require('path').resolve(process.argv[2]));
  pickEliminations(Object.keys(raw).map((id) => ({ ...raw[id], id }))).forEach((r) =>
    console.log(`would eliminate ${r.eliminated.name} (${r.eliminated.points}) -> ${r.survivors.map((t) => `${t.name} (${t.points})`).join(', ')}`));
}
