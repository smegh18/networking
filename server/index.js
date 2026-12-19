// NetConnect self-hosted backend: Realtime-Database-compatible REST + live updates (SSE),
// phone OTP sign-in via Fast2SMS, the existing Cloud Functions, and file uploads.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createStore, split, toWire, etagOf, pushId, applyQuery } = require('./store');
const { createRules } = require('./rules');
const { createAuth } = require('./auth');

const env = process.env;
const PORT = Number(env.PORT || 8080);
const DATA_DIR = path.resolve(env.DATA_DIR || path.join(__dirname, 'data'));
const ADMIN_KEY = env.ADMIN_KEY || '';
const PUBLIC_URL = (env.PUBLIC_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const RULES_FILE = env.RULES_FILE || path.join(__dirname, '..', 'database.rules.json');
const MAX_BODY = 20 * 1024 * 1024;

if (ADMIN_KEY.length < 32) throw new Error('ADMIN_KEY must be at least 32 characters');

const store = createStore(DATA_DIR);
const rules = createRules(JSON.parse(fs.readFileSync(RULES_FILE, 'utf8')));
const auth = createAuth({ dir: DATA_DIR, secret: env.JWT_SECRET, fast2smsKey: env.FAST2SMS_API_KEY, fast2smsRoute: env.FAST2SMS_ROUTE,isProd: env.NODE_ENV === 'production',
  firebaseHash: env.FIREBASE_HASH_SIGNER_KEY ? {
    signerKey: env.FIREBASE_HASH_SIGNER_KEY, saltSeparator: env.FIREBASE_HASH_SALT_SEPARATOR || 'Bw==',
    rounds: Number(env.FIREBASE_HASH_ROUNDS || 8), memCost: Number(env.FIREBASE_HASH_MEM_COST || 14),
  } : null });
const runtime = env.NO_FUNCTIONS ? null
  : require('./functions-runtime').createRuntime({ store, auth, dataDir: DATA_DIR, publicUrl: PUBLIC_URL });
if (runtime) {
  if (!env.NO_SCHEDULES) runtime.startSchedules();
  console.log('functions loaded:', runtime.names);
}
const FILES_DIR = path.join(DATA_DIR, 'files');

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,PUT,PATCH,POST,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization,Content-Type,X-Firebase-ETag,If-Match',
  'Access-Control-Expose-Headers': 'ETag',
};
function send(res, status, body, headers = {}) {
  const data = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json', ...CORS, ...headers });
  res.end(data);
}

function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('Body too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
async function readJson(req) {
  const buf = await readBody(req);
  if (!buf.length) return undefined;
  try { return JSON.parse(buf.toString('utf8')); } catch { throw Object.assign(new Error('Invalid JSON'), { status: 400 }); }
}

// Returns { owner } | { uid, token } | null
function who(req, url) {
  const h = req.headers.authorization || '';
  const t = h.startsWith('Bearer ') ? h.slice(7) : url.searchParams.get('auth') || '';
  if (!t) return null;
  if (ADMIN_KEY && t.length === ADMIN_KEY.length && crypto.timingSafeEqual(Buffer.from(t), Buffer.from(ADMIN_KEY))) return { owner: true };
  return auth.verify(t);
}
const ruleAuth = (w) => (w && !w.owner ? { uid: w.uid, token: w.token } : null);

function parseQuery(url) {
  const q = {};
  for (const k of ['orderBy', 'equalTo', 'startAt', 'endAt', 'limitToFirst', 'limitToLast']) {
    const v = url.searchParams.get(k);
    if (v === null) continue;
    try { q[k] = JSON.parse(v); } catch { throw Object.assign(new Error(`Bad ${k}`), { status: 400 }); }
  }
  return q;
}

// ---------- database ----------
// Watches dbPath (with query) and calls emit(json) on each change; emit(null) when access is lost.
function watch(dbPath, w, q, emit) {
  const allowed = () => w?.owner || rules.canRead(ruleAuth(w), dbPath, store.root);
  if (!allowed()) return null;
  let last;
  const push = () => {
    if (!allowed()) { off(); emit(null); return; }
    const json = JSON.stringify(toWire(applyQuery(store.get(dbPath), q)));
    if (json !== last) { last = json; emit(json); }
  };
  const parts = split(dbPath);
  const off = store.onCommit(({ ops }) => {
    const touched = ops.some(([p]) => {
      const o = split(p);
      const n = Math.min(o.length, parts.length);
      for (let i = 0; i < n; i++) if (o[i] !== parts[i]) return false;
      return true;
    });
    if (touched) push();
  });
  push();
  return off;
}

const sse = (res) => res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no', ...CORS });

// Firebase-REST-style stream: one connection per location.
function handleStream(req, res, dbPath, w, q) {
  let off = null;
  const ka = setInterval(() => res.write('event: keep-alive\ndata: null\n\n'), 30e3);
  const stop = () => { off?.(); clearInterval(ka); };
  off = watch(dbPath, w, q, (json) => {
    if (json === null) { res.write('event: cancel\ndata: null\n\n'); stop(); res.end(); return; }
    res.write(`event: put\ndata: {"path":"/","data":${json}}\n\n`);
  });
  if (!off) { clearInterval(ka); return send(res, 401, { error: 'Permission denied' }); }
  sse(res);
  req.on('close', stop);
}

// Multiplexed stream for the app: GET /live opens one connection, POST /live/<id> adds or removes
// listeners on it, so a browser needs one connection however many listeners it has.
const liveConns = new Map(); // id -> { res, w, token, subs: Map<sid, off> }
function handleLiveOpen(req, res, url) {
  const w = who(req, url);
  const id = crypto.randomBytes(16).toString('hex');
  const conn = { res, w, subs: new Map() };
  liveConns.set(id, conn);
  sse(res);
  res.write(`event: hello\ndata: ${JSON.stringify({ id })}\n\n`);
  const ka = setInterval(() => res.write('event: keep-alive\ndata: null\n\n'), 30e3);
  req.on('close', () => {
    clearInterval(ka);
    for (const off of conn.subs.values()) off();
    liveConns.delete(id);
  });
}
async function handleLiveControl(req, res, url, id) {
  const conn = liveConns.get(id);
  if (!conn) return send(res, 404, { error: 'Unknown stream' });
  const body = (await readJson(req)) || {};
  const sid = String(body.sid || '');
  conn.subs.get(sid)?.();
  conn.subs.delete(sid);
  if (body.op === 'unsub') return send(res, 200, null);
  let q;
  try { q = Object.fromEntries(Object.entries(body.query || {}).filter(([k]) => ['orderBy', 'equalTo', 'startAt', 'endAt', 'limitToFirst', 'limitToLast'].includes(k))); }
  catch { return send(res, 400, { error: 'Bad query' }); }
  const dbPath = split(body.path).join('/');
  const off = watch(dbPath, conn.w, q, (json) => {
    if (json === null) { conn.subs.delete(sid); conn.res.write(`event: cancel\ndata: ${JSON.stringify({ sid })}\n\n`); return; }
    conn.res.write(`event: put\ndata: {"sid":${JSON.stringify(sid)},"data":${json}}\n\n`);
  });
  if (!off) return send(res, 401, { error: 'Permission denied' });
  conn.subs.set(sid, off);
  return send(res, 200, null);
}

async function handleDb(req, res, url) {
  const dbPath = split(decodeURIComponent(url.pathname.replace(/\.json$/, ''))).join('/');
  const w = who(req, url);
  if (req.method === 'GET' && (req.headers.accept || '').includes('text/event-stream')) {
    return handleStream(req, res, dbPath, w, parseQuery(url));
  }
  if (req.method === 'GET') {
    if (!w?.owner && !rules.canRead(ruleAuth(w), dbPath, store.root)) return send(res, 401, { error: 'Permission denied' });
    const raw = store.get(dbPath);
    const headers = req.headers['x-firebase-etag'] ? { ETag: etagOf(raw) } : {};
    if (url.searchParams.get('shallow') === 'true' && raw && typeof raw === 'object') {
      return send(res, 200, Object.fromEntries(Object.keys(raw).map((k) => [k, true])), headers);
    }
    return send(res, 200, toWire(applyQuery(raw, parseQuery(url))), headers);
  }

  const body = req.method === 'DELETE' ? null : await readJson(req);
  let ops;
  let result;
  if (req.method === 'PUT') { ops = [[dbPath, body]]; }
  else if (req.method === 'DELETE') { ops = [[dbPath, null]]; }
  else if (req.method === 'POST') { const id = pushId(); ops = [[`${dbPath}/${id}`, body]]; result = { name: id }; }
  else if (req.method === 'PATCH') {
    if (!body || typeof body !== 'object') return send(res, 400, { error: 'PATCH needs an object' });
    ops = Object.entries(body).map(([k, v]) => [dbPath ? `${dbPath}/${k}` : k, v]);
  } else return send(res, 405, { error: 'Method not allowed' });

  const ifMatch = req.headers['if-match'];
  if (ifMatch && ifMatch !== etagOf(store.get(dbPath))) {
    return send(res, 412, toWire(store.get(dbPath)), { ETag: etagOf(store.get(dbPath)) });
  }
  const wr = store.write(ops);
  if (!w?.owner && !rules.canWrite(ruleAuth(w), wr.ops, wr.before, wr.after)) return send(res, 401, { error: 'Permission denied' });
  store.commit(wr);
  const after = store.get(dbPath);
  return send(res, 200, result || (req.method === 'DELETE' ? null : toWire(req.method === 'PATCH' ? after : after)),
    req.headers['x-firebase-etag'] ? { ETag: etagOf(after) } : {});
}

// ---------- files ----------
function filePath(rel) {
  const parts = split(decodeURIComponent(rel));
  if (!parts.length || parts.some((p) => p === '..' || p === '.' || p.includes('\\') || p.endsWith('.meta.json'))) return null;
  return path.join(FILES_DIR, ...parts);
}
async function handleFiles(req, res, url) {
  const rel = url.pathname.slice('/files/'.length);
  const fp = filePath(rel);
  if (!fp) return send(res, 400, { error: 'Bad path' });
  if (req.method === 'GET') {
    if (!fs.existsSync(fp)) return send(res, 404, { error: 'Not found' });
    const meta = fs.existsSync(fp + '.meta.json') ? JSON.parse(fs.readFileSync(fp + '.meta.json', 'utf8')) : {};
    res.writeHead(200, { 'Content-Type': meta.contentType || 'application/octet-stream', 'Cache-Control': 'public, max-age=31536000', ...CORS });
    return fs.createReadStream(fp).pipe(res);
  }
  const w = who(req, url);
  if (!w) return send(res, 401, { error: 'Sign in to upload' });
  if (req.method === 'PUT' || req.method === 'POST') {
    const buf = await readBody(req);
    fs.mkdirSync(path.dirname(fp), { recursive: true });
    fs.writeFileSync(fp, buf);
    fs.writeFileSync(fp + '.meta.json', JSON.stringify({ contentType: req.headers['content-type'] || 'application/octet-stream', uploadedBy: w.uid || 'owner', size: buf.length }));
    return send(res, 200, { url: `${PUBLIC_URL}/files/${split(decodeURIComponent(rel)).map(encodeURIComponent).join('/')}`, size: buf.length });
  }
  if (req.method === 'DELETE') {
    fs.rmSync(fp, { force: true });
    fs.rmSync(fp + '.meta.json', { force: true });
    return send(res, 200, null);
  }
  return send(res, 405, { error: 'Method not allowed' });
}

// ---------- auth + functions ----------
async function handleApi(req, res, url) {
  const p = url.pathname;
  if (p === '/health') return send(res, 200, { ok: true });
  if (req.method === 'GET' && p === '/auth/me') {
    const w = who(req, url);
    if (!w || w.owner) return send(res, 401, { error: { code: 'unauthenticated', message: 'Not signed in' } });
    return send(res, 200, auth.profile(w.uid));
  }
  if (req.method !== 'POST') return send(res, 404, { error: 'Not found' });
  const body = (await readJson(req)) || {};
  if (p === '/auth/otp/send') return send(res, 200, await auth.sendOtp(body.phone));
  if (p === '/auth/otp/verify') {
    let linkUid;
    if (body.link) {
      const w = who(req, url);
      if (!w || w.owner) return send(res, 401, { error: { code: 'unauthenticated', message: 'Sign in first' } });
      linkUid = w.uid;
    }
    return send(res, 200, await auth.verifyOtp(body.phone, body.code, linkUid));
  }
  if (p === '/auth/password') return send(res, 200, await auth.passwordSignIn(body.email, body.password));
  if (p === '/auth/custom') {
    // custom tokens are our own signed tokens; exchanging one just re-validates it
    const v = auth.verify(body.token);
    if (!v) return send(res, 401, { error: { code: 'invalid-custom-token', message: 'Invalid token' } });
    return send(res, 200, { token: auth.sign(v.uid), uid: v.uid });
  }
  if (p.startsWith('/fn/') && runtime) {
    const w = who(req, url);
    try {
      const result = await runtime.call(p.slice(4), body.data ?? null, w && !w.owner ? w : null);
      return send(res, 200, { result: result === undefined ? null : result });
    } catch (e) {
      if (e instanceof runtime.HttpsError) {
        return send(res, runtime.HTTP_STATUS[e.code] || 500, { error: { status: e.code, message: e.message, details: e.details } });
      }
      console.error(`fn ${p} failed`, e);
      return send(res, 500, { error: { status: 'internal', message: 'Internal error' } });
    }
  }
  return send(res, 404, { error: 'Not found' });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
    if (url.pathname.endsWith('.json') && !url.pathname.startsWith('/files/')) return await handleDb(req, res, url);
    if (url.pathname.startsWith('/files/')) return await handleFiles(req, res, url);
    if (url.pathname === '/live' && req.method === 'GET') return handleLiveOpen(req, res, url);
    if (url.pathname.startsWith('/live/') && req.method === 'POST') return await handleLiveControl(req, res, url, url.pathname.slice(6));
    return await handleApi(req, res, url);
  } catch (e) {
    if (!e.status || e.status >= 500) console.error(e);
    if (!res.headersSent) send(res, e.status || 500, { error: { code: e.code || 'internal', message: e.status ? e.message : 'Internal error' } });
  }
});
server.listen(PORT, env.HOST || '127.0.0.1', () => console.log(`netconnect server on :${PORT} (data ${DATA_DIR})`));

module.exports = { server, store, auth };
