// Runs scripts/database-rules.test.js (the emulator rules suite) against this server.
// Run: node server/test/rules.test.js
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const repo = path.join(__dirname, '..', '..');
const suite = path.join(repo, 'scripts', 'database-rules.test.js');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-rules-'));
const secret = 'test-secret-'.padEnd(40, 'x');
const adminKey = 'test-admin-'.padEnd(40, 'y');
const port = 18000 + Math.floor(Math.random() * 1000);

// Tokens are only honoured for existing accounts, so create one per uid the suite uses.
const uids = new Set([...fs.readFileSync(suite, 'utf8').matchAll(/, '(\w+)'\), (?:true|false)\)/g)].map((m) => m[1]));
const accounts = Object.fromEntries([...uids].map((uid) => [uid, { uid, createdAt: Date.now() }]));
fs.writeFileSync(path.join(dir, 'accounts.json'), JSON.stringify(accounts));

const env = { ...process.env, PORT: String(port), DATA_DIR: dir, JWT_SECRET: secret, ADMIN_KEY: adminKey, NO_FUNCTIONS: '1' };
const server = spawn(process.execPath, [path.join(__dirname, '..', 'index.js')], { env, stdio: ['ignore', 'pipe', 'inherit'] });
server.stdout.once('data', () => {
  const r = spawnSync(process.execPath, [suite], {
    stdio: 'inherit',
    env: { ...process.env, RULES_BASE: `http://127.0.0.1:${port}`, RULES_JWT_SECRET: secret, RULES_OWNER_KEY: adminKey },
  });
  server.kill();
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(r.status);
});
