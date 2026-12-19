/**
 * One elimination round for a tournament's teams: the lowest-scoring active team of every chapter
 * that still has more than one. A chapter that is ahead on eliminations (it lost a team under the
 * old one-team-per-tournament rule) sits the round out until the other chapters catch up.
 * Teams without a chapterId form one group, so chapter-less tournaments keep losing one team a round.
 */
function pickEliminations(teams) {
  const chapters = {};
  teams.forEach((t) => {
    const c = (chapters[t.chapterId || ''] ||= { active: [], gone: 0 });
    if (t.isEliminated) c.gone += 1;
    else c.active.push(t);
  });
  const able = Object.values(chapters).filter((c) => c.active.length > 1);
  const fewest = Math.min(...able.map((c) => c.gone));
  return able.filter((c) => c.gone === fewest).map((c) => {
    const [eliminated, ...survivors] = [...c.active].sort((a, b) => (a.points || 0) - (b.points || 0));
    return { eliminated, survivors };
  });
}

module.exports = { pickEliminations };
