const { initializeApp } = require('firebase/app');
const { getDatabase, ref, get, update } = require('firebase/database');

const app = initializeApp({ databaseURL: 'https://bbcn-networking-default-rtdb.firebaseio.com' });
const rtdb = getDatabase(app);

async function testElim() {
  const tournamentId = 'bbcn_cup_2026';
  const tourneySnap = await get(ref(rtdb, 'gameTournaments/' + tournamentId));
  const tourney = tourneySnap.val();
  console.log('Deadline:', tourney.weeklyEliminationDeadline);
  console.log('Now:     ', new Date().toISOString());

  const deadlineMs = new Date(tourney.weeklyEliminationDeadline).getTime();
  const nowMs = Date.now();
  console.log('Has deadline passed?', nowMs >= deadlineMs);

  const teamsSnap = await get(ref(rtdb, 'gameTeams'));
  const teams = teamsSnap.val();
  const activeTeams = Object.keys(teams).map(k => ({ ...teams[k], id: k })).filter(t => !t.isEliminated);
  activeTeams.sort((a, b) => (a.points || 0) - (b.points || 0));
  console.log('\nActive teams (sorted by points):');
  activeTeams.forEach(t => console.log('  -', t.name, '(', t.points || 0, 'pts)'));

  if (activeTeams.length <= 1) {
    console.log('Not enough active teams to eliminate.');
    process.exit(0);
  }

  const eliminated = activeTeams[0];
  const surviving = activeTeams.slice(1);
  console.log('\nEliminating lowest scoring team:', eliminated.name);
  console.log('Surviving teams:', surviving.map(s => s.name).join(', '));

  const now = new Date().toISOString();
  const updates = {};
  updates['gameTeams/' + eliminated.id + '/isEliminated'] = true;
  updates['gameTeams/' + eliminated.id + '/eliminatedAt'] = now;
  updates['gameTeams/' + eliminated.id + '/memberUids'] = [];

  const pointsToDivide = Math.max(0, eliminated.points || 0);
  const pointsPerTeam = Math.floor(pointsToDivide / surviving.length);
  const membersToReassign = [...(eliminated.memberUids || [])];

  surviving.forEach((team, index) => {
    const updatedTeamPoints = (team.points || 0) + pointsPerTeam;
    updates['gameTeams/' + team.id + '/points'] = updatedTeamPoints;
    const currentRoster = [...(team.memberUids || [])];
    membersToReassign.forEach((mUid, mIdx) => {
      if (mIdx % surviving.length === index) {
        currentRoster.push(mUid);
        updates['users/' + mUid + '/gameTeamId'] = team.id;
      }
    });
    updates['gameTeams/' + team.id + '/memberUids'] = currentRoster;
  });

  const newDeadline = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  updates['gameTournaments/' + tournamentId + '/weeklyEliminationDeadline'] = newDeadline;
  updates['gameTournaments/' + tournamentId + '/lastEliminatedTeamName'] = eliminated.name;
  updates['gameTournaments/' + tournamentId + '/lastEliminatedAt'] = now;

  await update(ref(rtdb), updates);
  console.log('\nSUCCESS! Team "' + eliminated.name + '" has been eliminated.');
  console.log('Next deadline advanced to:', newDeadline);
  process.exit(0);
}

testElim().catch(e => { console.error(e); process.exit(1); });
