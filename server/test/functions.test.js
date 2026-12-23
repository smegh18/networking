// Runs deleteMyAccount from functions/index.js on this server: profile, login and files must go,
// other members must stay. Run: node server/test/functions.test.js
const { spawn } = require('child_process');
const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-fn-'));
const secret = 's'.repeat(40);
const adminKey = 'k'.repeat(40);
const port = 19000 + Math.floor(Math.random() * 1000);
const user = (uid) => ({ uid, name: uid, role: 'member', isActive: true, profileComplete: true, phone: '' });
fs.writeFileSync(path.join(dir, 'db.json'), JSON.stringify({ users: { alice: user('alice'), bob: user('bob') } }));
fs.writeFileSync(path.join(dir, 'accounts.json'), JSON.stringify({ alice: { uid: 'alice', createdAt: 1 }, bob: { uid: 'bob', createdAt: 1 } }));
for (const u of ['alice', 'bob']) {
  fs.mkdirSync(path.join(dir, 'files', 'profiles', u), { recursive: true });
  fs.writeFileSync(path.join(dir, 'files', 'profiles', u, 'a.jpg'), 'x');
}
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ uid: 'alice', exp: Math.floor(Date.now() / 1000) + 600, iat: Math.floor(Date.now() / 1000), auth_time: Math.floor(Date.now() / 1000) })}`;
const token = `${body}.${crypto.createHmac('sha256', secret).update(body).digest('base64url')}`;

const env = { ...process.env, PORT: port, DATA_DIR: dir, JWT_SECRET: secret, ADMIN_KEY: adminKey, NO_SCHEDULES: '1', DISABLED_FUNCTIONS: 'sendPushNotification' };
const server = spawn(process.execPath, [path.join(__dirname, '..', 'index.js')], { env, stdio: ['ignore', 'pipe', 'inherit'] });
let out = '';
server.stdout.on('data', async (d) => {
  const was = out; out += d;
  if (was.includes('server on') || !out.includes('server on')) return;
  let code = 0;
  try {
    const r = await fetch(`http://127.0.0.1:${port}/fn/deleteMyAccount`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: '{"data":{}}' });
    assert.strictEqual(r.status, 200, await r.text());
    await new Promise((f) => setTimeout(f, 300));
    const users = await (await fetch(`http://127.0.0.1:${port}/users.json`, { headers: { Authorization: `Bearer ${adminKey}` } })).json();
    const accounts = JSON.parse(fs.readFileSync(path.join(dir, 'accounts.json'), 'utf8'));
    assert.ok(!users.alice && users.bob, 'only alice is removed from users');
    assert.ok(!accounts.alice && accounts.bob, 'only alice loses her login');
    assert.ok(!fs.existsSync(path.join(dir, 'files/profiles/alice')) && fs.existsSync(path.join(dir, 'files/profiles/bob/a.jpg')), 'only alice loses files');
    console.log('FUNCTIONS CHECK PASSED');
  } catch (e) { console.error('FAIL:', e.message); code = 1; }
  server.on('exit', () => { fs.rmSync(dir, { recursive: true, force: true }); process.exit(code); });
  server.kill();
});
