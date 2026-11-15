const { initializeApp } = require('firebase/app');
const { getDatabase, ref, get, update } = require('firebase/database');

const app = initializeApp({ databaseURL: 'https://bbcn-networking-default-rtdb.firebaseio.com' });
const rtdb = getDatabase(app);

const OFFICIAL_BBL_TEAMS = [
  {
    teamNumber: 1,
    name: 'AVENGERS',
    captainName: 'AMRISH SONI',
    captainMobile: '8530788282',
    color: '#1E3A8A',
    members: [
      { srNo: 1, name: 'AMRISH SONI', mobile: '8530788282', role: 'captain', chapter: 'RC-12' },
      { srNo: 2, name: 'HETAAL SHAH', mobile: '9426863374', chapter: 'RC-12' },
      { srNo: 3, name: 'BEENA DHAKANI', mobile: '8690775839', chapter: 'RC-12' },
      { srNo: 4, name: 'DARSHAN PANDYA', mobile: '7984864778', chapter: 'RC-12' },
      { srNo: 5, name: 'CHAHIL SAPKAL', mobile: '7984595405', chapter: 'RC-12' },
      { srNo: 6, name: 'JAY RAVAL', mobile: '8128993307', chapter: 'RC-12' },
      { srNo: 7, name: 'JIGNESH THAKKAR', mobile: '9830324101', chapter: 'RC-12' },
      { srNo: 8, name: 'ROOPESH AMIN', mobile: '9638394664', chapter: 'RC-12' },
      { srNo: 9, name: 'KEYUR TALATI', mobile: '9909987623', chapter: 'RC-12' },
      { srNo: 10, name: 'NIRAV PATEL', mobile: '8401350796', chapter: 'RC-12' },
      { srNo: 11, name: 'CHINTAN PRAJAPATI', mobile: '9724787993', chapter: 'RC-13' },
      { srNo: 12, name: 'SAUMIL PRAJAPATI', mobile: '9978021587', chapter: 'RC-12' },
    ],
  },
  {
    teamNumber: 2,
    name: 'LEGENDS',
    captainName: 'RAVISHA VADODARIA',
    captainMobile: '9898358994',
    color: '#D97706',
    members: [
      { srNo: 1, name: 'RAVISHA VADODARIA', mobile: '9898358994', role: 'captain', chapter: 'RC-12' },
      { srNo: 2, name: 'SANTOSHI PAIL', mobile: '8849013838', chapter: 'RC-12' },
      { srNo: 3, name: 'ROHIT PAREKH', mobile: '9824675874', chapter: 'RC-12' },
      { srNo: 4, name: 'DR. JIGAR TANNA', mobile: '9725632320', chapter: 'RC-12' },
      { srNo: 5, name: 'SONU PORWAL', mobile: '9413722726', chapter: 'RC-12' },
      { srNo: 6, name: 'KAUSHIK JOSHI', mobile: '9825416057', chapter: 'RC-12' },
      { srNo: 7, name: 'NISHIT BHATI', mobile: '9974023624', chapter: 'RC-12' },
      { srNo: 8, name: 'AKSHAY TRIVEDI', mobile: '9924007520', chapter: 'RC-12' },
      { srNo: 9, name: 'KIRIT PRAJAPATI', mobile: '7990435058', chapter: 'RC-12' },
      { srNo: 10, name: 'ASHOK PARMAR', mobile: '9824231548', chapter: 'RC-13' },
      { srNo: 11, name: 'VALAY BUCH', mobile: '9824004275', chapter: 'RC-13' },
    ],
  },
  {
    teamNumber: 3,
    name: 'WARRIERS',
    captainName: 'AAKASH MEHTA',
    captainMobile: '8824188626',
    color: '#B91C1C',
    members: [
      { srNo: 1, name: 'AAKASH MEHTA', mobile: '8824188626', role: 'captain', chapter: 'RC-13' },
      { srNo: 2, name: 'SHIVANGINI BHATT', mobile: '9879894689', chapter: 'RC-12' },
      { srNo: 3, name: 'VAISHALI MISTRY', mobile: '9374022262', chapter: 'RC-12' },
      { srNo: 4, name: 'PRATIK SHUKLA', mobile: '9925024457', chapter: 'RC-12' },
      { srNo: 5, name: 'RAHUL PAREKH', mobile: '9327001006', chapter: 'RC-12' },
      { srNo: 6, name: 'JAY PATEL', mobile: '9825733477', chapter: 'RC-12' },
      { srNo: 7, name: 'YOGESH SAMDANI', mobile: '9825418597', chapter: 'RC-12' },
      { srNo: 8, name: 'TAPESH DESAI', mobile: '9898201209', chapter: 'RC-12' },
      { srNo: 9, name: 'NARESH MAKWANA', mobile: '9998106161', chapter: 'RC-12' },
      { srNo: 10, name: 'PRANAV RAVAL', mobile: '9601111440', chapter: 'RC-12' },
      { srNo: 11, name: 'ABHISHEK PATEL', mobile: '7874561923', chapter: 'RC-13' },
    ],
  },
];

async function seed() {
  console.log('Seeding official BBL teams...');
  const [usersSnap, teamsSnap] = await Promise.all([
    get(ref(rtdb, 'users')),
    get(ref(rtdb, 'gameTeams')),
  ]);

  const rawUsers = usersSnap.val() || {};
  const allUsers = Object.keys(rawUsers).map((uid) => ({ ...rawUsers[uid], uid }));
  const rawTeams = teamsSnap.val() || {};

  const getPhoneTail = (phone) => (phone ? phone.replace(/\D/g, '').slice(-10) : '');

  const updates = {};
  let matchedCount = 0;
  const unmatchedNames = [];

  for (const officialTeam of OFFICIAL_BBL_TEAMS) {
    let teamId = Object.keys(rawTeams).find(
      (k) => rawTeams[k].name?.trim().toUpperCase() === officialTeam.name.toUpperCase()
    );
    if (!teamId) {
      teamId = `team_${officialTeam.name.toLowerCase()}`;
    }

    const teamMemberUids = [];
    let captainUid = undefined;

    for (const member of officialTeam.members) {
      const targetPhone = getPhoneTail(member.mobile);
      const matchedUser = allUsers.find((u) => {
        const uPhone = getPhoneTail(u.phone || u.phoneNumber || u.mobile);
        return uPhone && uPhone === targetPhone;
      });

      if (matchedUser) {
        matchedCount++;
        teamMemberUids.push(matchedUser.uid);

        const isCaptain = member.role === 'captain' || member.mobile === officialTeam.captainMobile;
        if (isCaptain) {
          captainUid = matchedUser.uid;
        }

        updates[`users/${matchedUser.uid}/gameTeamId`] = teamId;
        updates[`users/${matchedUser.uid}/gameRole`] = isCaptain ? 'captain' : 'player';
        updates[`users/${matchedUser.uid}/chapterName`] = member.chapter;
        console.log(`  Matched [${officialTeam.name}] ${member.name} -> UID: ${matchedUser.uid}`);
      } else {
        unmatchedNames.push(`${member.name} (${member.mobile}) [${officialTeam.name}]`);
      }
    }

    updates[`gameTeams/${teamId}`] = {
      id: teamId,
      name: officialTeam.name,
      color: officialTeam.color,
      captainUid: captainUid || null,
      captainName: officialTeam.captainName,
      members: teamMemberUids.reduce((acc, uid) => ({ ...acc, [uid]: true }), {}),
      updatedAt: new Date().toISOString(),
    };
  }

  if (Object.keys(updates).length > 0) {
    await update(ref(rtdb), updates);
    console.log(`\nSuccessfully aligned ${matchedCount} members across ${OFFICIAL_BBL_TEAMS.length} official teams!`);
  }
  if (unmatchedNames.length > 0) {
    console.log(`\nUnmatched members (${unmatchedNames.length}):`, unmatchedNames);
  }
  process.exit(0);
}

seed().catch((err) => {
  console.error(err);
  process.exit(1);
});
