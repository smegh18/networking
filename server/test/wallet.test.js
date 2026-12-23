// End-to-end wallet flow: real functions/index.js and database rules on this server, over HTTP.
// Run: node server/test/wallet.test.js
const assert = require('assert');
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nc-wallet-'));
const secret = 'test-secret-'.padEnd(40, 'x');
const adminKey = 'test-admin-'.padEnd(40, 'y');
const port = 19000 + Math.floor(Math.random() * 1000);
const base = `http://127.0.0.1:${port}`;
const accounts = ['admin1', 'pres', 'linkedAuth', 'mem', 'inactive'];
fs.writeFileSync(path.join(dir, 'accounts.json'), JSON.stringify(Object.fromEntries(accounts.map((uid) => [uid, { uid, createdAt: Date.now() }]))));

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (uid) => {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ uid, sub: uid, iat: now, exp: now + 3600 })}`;
  return `${body}.${crypto.createHmac('sha256', secret).update(body).digest('base64url')}`;
};
const call = async (uid, name, data) => {
  const r = await fetch(`${base}/fn/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(uid ? { Authorization: `Bearer ${token(uid)}` } : {}) },
    body: JSON.stringify({ data }),
    signal: AbortSignal.timeout(10000),
  });
  const json = await r.json();
  return json.error ? { error: json.error.status } : json.result;
};
const db = async (method, p, body) => (await fetch(`${base}/${p}.json?ns=t`, {
  method, signal: AbortSignal.timeout(10000), headers: { Authorization: `Bearer ${adminKey}` }, body: body === undefined ? undefined : JSON.stringify(body),
})).json();

const env = { ...process.env, PORT: String(port), DATA_DIR: dir, JWT_SECRET: secret, ADMIN_KEY: adminKey, NO_SCHEDULES: '1', DISABLED_FUNCTIONS: 'sendPushNotification' };
const server = spawn(process.execPath, [path.join(__dirname, '..', 'index.js')], { env, stdio: ['ignore', 'ignore', 'inherit'] });
const ready = new Promise((resolve, reject) => {
  server.on('exit', () => reject(new Error('server stopped')));
  const t = setInterval(() => fetch(`${base}/health`).then(() => { clearInterval(t); resolve(); }, () => {}), 100);
  server.on('exit', () => clearInterval(t));
});

(async () => {
  await ready;
  const day = (n) => `${new Date(Date.now() + n * 864e5).toISOString().slice(0, 10)}T00:00:00Z`;
  const event = (title, feeAmount, extra) => ({ title, feeAmount, feeMandatory: true, date: day(3), time: '10:00', ...extra });
  await db('PUT', '', {
    authLinks: { linkedAuth: 'u_1' },
    users: {
      admin1: { role: 'admin', isActive: true }, pres: { role: 'admin', leadershipRole: 'president', isActive: true },
      u_1: { role: 'member', isActive: true, name: 'Linked' }, mem: { role: 'member', isActive: true }, inactive: { role: 'member', isActive: false },
    },
    events: {
      a: event('A', 300), b: event('B', 500), c: event('C', 400), past: event('Past', 10, { date: day(-3) }),
      opt: event('Optional', 999, { feeMandatory: false }),
    },
  });
  const wallet = async () => (await db('GET', 'wallets/u_1')) || {};
  const recharge = async (amount) => {
    const { id } = await call('linkedAuth', 'requestTopUp', { amount, method: 'cash' });
    return call('admin1', 'reviewTopUp', { uid: 'u_1', topUpId: id, approve: true });
  };
  const answer = (eventId, status = 'attending', more = {}) => call('linkedAuth', 'respondToPaidEvent', { eventId, status, ...more });

  // who may do what
  assert.deepStrictEqual(await call(null, 'requestTopUp', { amount: 5, method: 'cash' }), { error: 'unauthenticated' });
  assert.deepStrictEqual(await call('inactive', 'requestTopUp', { amount: 5, method: 'cash' }), { error: 'permission-denied' });
  assert.deepStrictEqual(await call('linkedAuth', 'requestTopUp', { amount: 5, method: 'upi' }), { error: 'invalid-argument' });
  const { id } = await call('linkedAuth', 'requestTopUp', { amount: 350, method: 'upi', proofUrl: 'https://x/p.jpg' });
  assert.strictEqual((await wallet()).balance, undefined, 'pending money is not spendable');
  const approve = { uid: 'u_1', topUpId: id, approve: true };
  for (const uid of ['linkedAuth', 'pres']) assert.deepStrictEqual(await call(uid, 'reviewTopUp', approve), { error: 'permission-denied' });
  assert.deepStrictEqual(await call('admin1', 'reviewTopUp', { ...approve, uid: 'u_1/topUps' }), { error: 'invalid-argument' });

  // two admins clicking at once credit it once
  const both = await Promise.all([call('admin1', 'reviewTopUp', approve), call('admin1', 'reviewTopUp', approve)]);
  assert.strictEqual(both.filter((r) => r.result === 'approved').length, 1);
  assert.strictEqual((await wallet()).balance, 350);

  // accepting charges once, also after changing the answer; no refund
  await Promise.all([answer('a'), answer('a')]);
  assert.strictEqual((await wallet()).balance, 50);
  assert.deepStrictEqual((await db('GET', 'events/a')).attendees, ['u_1']);
  await answer('a', 'not_attending');
  assert.strictEqual((await db('GET', 'events/a')).attendees ?? null, null);
  assert.deepStrictEqual(await answer('a'), { result: 'saved' });
  assert.strictEqual((await wallet()).balance, 50);

  // no charge for optional fees; past events are refused
  assert.deepStrictEqual(await answer('opt'), { result: 'saved' });
  assert.deepStrictEqual(await answer('past'), { error: 'failed-precondition' });
  assert.deepStrictEqual(await answer('past', 'not_attending'), { error: 'failed-precondition' });
  assert.strictEqual((await wallet()).balance, 50);

  // too low: neither attending nor a substitute is accepted, and nothing is charged
  const sub = { substituteName: 'Sub', substitutePhone: '9000000000' };
  assert.strictEqual((await answer('b')).result, 'low_balance');
  assert.strictEqual((await answer('b', 'substituted', sub)).result, 'low_balance');
  assert.strictEqual((await db('GET', 'events/b')).attendanceDetails ?? null, null);
  assert.strictEqual((await wallet()).balance, 50);

  // declining charges into debt; answering another event, even a free one, locks
  assert.deepStrictEqual(await answer('b', 'not_attending'), { result: 'saved' });
  assert.strictEqual((await wallet()).balance, -450);
  assert.strictEqual((await wallet()).locked, undefined);
  assert.strictEqual((await answer('opt', 'not_attending')).result, 'locked');
  assert.strictEqual((await answer('c', 'not_attending')).result, 'locked');
  assert.strictEqual((await wallet()).balance, -450);

  // clearing the debt unlocks, then a substitute is charged
  await recharge(400);
  assert.strictEqual((await wallet()).locked, true);
  await recharge(450);
  assert.strictEqual((await wallet()).locked, undefined);
  assert.deepStrictEqual(await answer('c', 'substituted', sub), { result: 'saved' });
  const w = await wallet();
  assert.strictEqual(w.balance ?? 0, 0);
  assert.strictEqual(Object.values(w.transactions).reduce((s, t) => s + t.amount, 0), 0);
  assert.strictEqual((await db('GET', 'events/c')).attendanceDetails.u_1.substitutionCount, 1);

  // rejection gives nothing and tells the member why
  const other = await call('mem', 'requestTopUp', { amount: 70, method: 'cash' });
  await call('admin1', 'reviewTopUp', { uid: 'mem', topUpId: other.id, approve: false, reason: 'Not received' });
  assert.strictEqual((await db('GET', 'wallets/mem')).balance, undefined);
  assert.ok(Object.values(await db('GET', 'notifications')).some((n) => n.userId === 'mem' && n.body.includes('Not received')));

  // member balance income: main admins only, credits each member once, shows as an approved top-up
  const before = (await wallet()).balance ?? 0;
  const inc = { id: 'inc1', memberIds: ['u_1', 'mem'], amount: 500, method: 'upi', date: '2026-12-22', remarks: 'Fees' };
  for (const uid of ['linkedAuth', 'pres']) assert.deepStrictEqual(await call(uid, 'addMemberIncome', inc), { error: 'permission-denied' });
  for (const change of [{ memberIds: [] }, { memberIds: ['ghost'] }, { memberIds: ['mem/topUps'] }, { amount: -5 }, { date: 'x' }, { method: 'card' }]) {
    assert.deepStrictEqual(await call('admin1', 'addMemberIncome', { ...inc, ...change }), { error: 'invalid-argument' });
  }
  assert.strictEqual(await db('GET', 'financialLedger'), null, 'a refused income leaves nothing behind');
  await Promise.all([call('admin1', 'addMemberIncome', inc), call('admin1', 'addMemberIncome', inc)]);
  assert.deepStrictEqual(await call('admin1', 'addMemberIncome', inc), { id: 'inc1' });
  assert.strictEqual((await wallet()).balance, before + 500);
  const mem = await db('GET', 'wallets/mem');
  assert.strictEqual(mem.balance, 500);
  assert.strictEqual(mem.topUps.inc1.status, 'approved');
  assert.strictEqual((await db('GET', 'financialLedger/inc1')).amount, 1000);
  assert.deepStrictEqual(await call('admin1', 'addMemberIncome', { ...inc, amount: 900 }), { error: 'failed-precondition' });
  assert.strictEqual((await db('GET', 'wallets/mem')).balance, 500);
  // a save cut short after one member is finished by saving again
  await db('DELETE', 'wallets/mem');
  await call('admin1', 'addMemberIncome', inc);
  assert.strictEqual((await db('GET', 'wallets/mem')).balance, 500);
  assert.strictEqual((await wallet()).balance, before + 500);

  // member expense: same checks, deducts once from each member, may go below zero
  const exp = { ...inc, id: 'exp1', amount: 700.5 };
  assert.deepStrictEqual(await call('pres', 'addMemberExpense', exp), { error: 'permission-denied' });
  assert.deepStrictEqual(await call('admin1', 'addMemberExpense', { ...exp, amount: -5 }), { error: 'invalid-argument' });
  assert.deepStrictEqual(await call('admin1', 'addMemberExpense', { ...inc }), { error: 'failed-precondition' }, 'an income id cannot be reused');
  await Promise.all([call('admin1', 'addMemberExpense', exp), call('admin1', 'addMemberExpense', exp)]);
  assert.strictEqual((await db('GET', 'wallets/mem')).balance, -200.5);
  assert.strictEqual((await wallet()).balance, before + 500 - 700.5);
  const spent = await db('GET', 'financialLedger/exp1');
  assert.deepStrictEqual([spent.type, spent.category, spent.amount], ['expense', 'member_expense', 1401]);
  assert.ok(Object.values(await db('GET', 'notifications')).some((n) => n.userId === 'mem' && n.body.includes('₹700.5 was deducted')));
  console.log('wallet flow: all checks pass');
})().then(() => 0, (e) => { console.error(e); return 1; }).then((code) => {
  const done = () => { fs.rmSync(dir, { recursive: true, force: true }); process.exit(code); };
  server.removeAllListeners('exit');
  if (server.exitCode !== null) return done();
  server.once('exit', done);
  server.kill();
});
