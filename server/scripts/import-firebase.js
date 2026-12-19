// Load a Firebase export into a server data directory. Run with the server stopped.
//   node server/scripts/import-firebase.js <rtdb.json> <auth-export.json> <dataDir>
// rtdb.json:        firebase database:get / --project bbcn-networking --output rtdb.json
// auth-export.json: firebase auth:export auth-export.json --format=json --project bbcn-networking
// Existing accounts in <dataDir> are replaced; db.json and journal are replaced.
const fs = require('fs');
const path = require('path');

const [rtdbFile, authFile, dataDir] = process.argv.slice(2);
if (!rtdbFile || !authFile || !dataDir) {
  console.error('usage: import-firebase.js <rtdb.json> <auth-export.json> <dataDir>');
  process.exit(1);
}
fs.mkdirSync(dataDir, { recursive: true });

const db = JSON.parse(fs.readFileSync(rtdbFile, 'utf8').replace(/^﻿/, ''));
if (!db || typeof db !== 'object' || !db.users) throw new Error(`${rtdbFile} does not look like the database export (no users node)`);
fs.writeFileSync(path.join(dataDir, 'db.json'), JSON.stringify(db));
fs.writeFileSync(path.join(dataDir, 'journal.jsonl'), '');

const { users = [] } = JSON.parse(fs.readFileSync(authFile, 'utf8').replace(/^﻿/, ''));
const accounts = {};
for (const u of users) {
  accounts[u.localId] = {
    uid: u.localId,
    phoneNumber: u.phoneNumber || null,
    email: u.email ? u.email.toLowerCase() : null,
    displayName: u.displayName || null,
    disabled: !!u.disabled,
    createdAt: Number(u.createdAt) || Date.now(),
    lastSignInAt: Number(u.lastSignedInAt) || null,
    passwordHash: u.passwordHash && u.salt ? `fbscrypt$${u.salt}$${u.passwordHash}` : null,
  };
}
fs.writeFileSync(path.join(dataDir, 'accounts.json'), JSON.stringify(accounts, null, 1));

console.log(`imported ${Object.keys(db).length} top-level nodes, ${users.length} accounts ` +
  `(${users.filter((u) => u.phoneNumber).length} phone, ${users.filter((u) => u.passwordHash).length} with password)`);
