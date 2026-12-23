// Runs functions/index.js unchanged by swapping `firebase-functions` and `firebase-admin`
// for local stand-ins backed by our store and accounts.
const Module = require('module');
const path = require('path');
const fs = require('fs');
const { split, getAt, toWire, pushId, applyQuery } = require('./store');

class HttpsError extends Error {
  constructor(code, message, details) { super(message); this.code = code; this.details = details; }
}
const HTTP_STATUS = { 'invalid-argument': 400, 'failed-precondition': 400, 'out-of-range': 400, unauthenticated: 401,
  'permission-denied': 403, 'not-found': 404, 'already-exists': 409, aborted: 409, 'resource-exhausted': 429,
  cancelled: 499, unimplemented: 501, unavailable: 503, 'deadline-exceeded': 504 };

function createRuntime({ store, auth, dataDir, publicUrl }) {
  const callables = {};
  const dbTriggers = []; // { pattern: string[], event, handler }
  const schedules = [];

  // ---------- admin.database() ----------
  class DataSnapshot {
    constructor(root, parts, query) { this._v = query ? applyQuery(getAt(root, parts), query) : getAt(root, parts); this._root = root; this._parts = parts; }
    get key() { return this._parts.length ? this._parts[this._parts.length - 1] : null; }
    get ref() { return new Ref(this._parts); }
    val() { return toWire(this._v); }
    exists() { return this._v !== null; }
    child(p) { return new DataSnapshot(this._root, this._parts.concat(split(p))); }
    hasChild(p) { return this.child(p).exists(); }
    hasChildren() { return !!this._v && typeof this._v === 'object'; }
    numChildren() { return this._v && typeof this._v === 'object' ? Object.keys(this._v).length : 0; }
    forEach(cb) {
      if (!this._v || typeof this._v !== 'object') return false;
      // keys follow the query's sort order (applyQuery returns them sorted)
      for (const k of Object.keys(this._v)) {
        if (cb(new DataSnapshot(this._root, this._parts.concat(k))) === true) return true;
      }
      return false;
    }
    toJSON() { return this.val(); }
  }

  class Ref {
    constructor(parts, query = {}) { this._parts = parts; this._q = query; }
    get key() { return this._parts.length ? this._parts[this._parts.length - 1] : null; }
    get parent() { return this._parts.length ? new Ref(this._parts.slice(0, -1)) : null; }
    get root() { return new Ref([]); }
    get ref() { return new Ref(this._parts); }
    toString() { return `${publicUrl}/${this._parts.join('/')}`; }
    child(p) { return new Ref(this._parts.concat(split(p))); }
    _with(q) { return new Ref(this._parts, { ...this._q, ...q }); }
    orderByChild(c) { return this._with({ orderBy: c }); }
    orderByKey() { return this._with({ orderBy: '$key' }); }
    orderByValue() { return this._with({ orderBy: '$value' }); }
    equalTo(v) { return this._with({ equalTo: v }); }
    startAt(v) { return this._with({ startAt: v }); }
    endAt(v) { return this._with({ endAt: v }); }
    limitToFirst(n) { return this._with({ limitToFirst: n }); }
    limitToLast(n) { return this._with({ limitToLast: n }); }
    async once() { return new DataSnapshot(store.root, this._parts, Object.keys(this._q).length ? this._q : null); }
    get() { return this.once('value'); }
    async set(v) { store.apply([[this._parts.join('/'), v]]); }
    async update(obj) {
      const base = this._parts.join('/');
      store.apply(Object.entries(obj || {}).map(([k, v]) => [base ? `${base}/${k}` : k, v]));
    }
    async remove() { return this.set(null); }
    push(v) {
      const r = this.child(pushId());
      if (v === undefined) return r;
      const p = r.set(v).then(() => new Ref(r._parts)); // not r: r is thenable, so p would wait on itself
      r.then = p.then.bind(p); r.catch = p.catch.bind(p);
      return r;
    }
    async transaction(fn) {
      // Single-threaded: read-modify-write here cannot interleave with another write.
      const cur = toWire(store.get(this._parts.join('/')));
      const next = fn(cur === null ? null : JSON.parse(JSON.stringify(cur)));
      if (next === undefined) return { committed: false, snapshot: new DataSnapshot(store.root, this._parts) };
      store.apply([[this._parts.join('/'), next]]);
      return { committed: true, snapshot: new DataSnapshot(store.root, this._parts) };
    }
  }
  const database = () => ({ ref: (p) => new Ref(split(p)) });
  database.ServerValue = { TIMESTAMP: { '.sv': 'timestamp' }, increment: (n) => ({ '.sv': { increment: n } }) };

  // ---------- admin.firestore() (only emailOtps + mail are used) ----------
  // shortcut: the "mail" collection is stored but not sent; wire SMTP here when email is needed.
  const fsFile = path.join(dataDir, 'firestore.json');
  let fsData = fs.existsSync(fsFile) ? JSON.parse(fs.readFileSync(fsFile, 'utf8')) : {};
  const fsSave = () => fs.writeFileSync(fsFile, JSON.stringify(fsData));
  const fsResolve = (v) => JSON.parse(JSON.stringify(v, (k, x) => (x && x.__serverTimestamp ? new Date().toISOString() : x)));
  const docRef = (col, id) => ({
    id,
    async get() { const d = fsData[col]?.[id]; return { exists: !!d, id, data: () => d }; },
    async set(v, opts) { fsData[col] = fsData[col] || {}; fsData[col][id] = opts?.merge ? { ...fsData[col][id], ...fsResolve(v) } : fsResolve(v); fsSave(); },
    async update(v) { if (!fsData[col]?.[id]) throw new Error('No document to update'); fsData[col][id] = { ...fsData[col][id], ...fsResolve(v) }; fsSave(); },
    async delete() { if (fsData[col]) delete fsData[col][id]; fsSave(); },
  });
  const firestore = () => ({
    collection: (col) => ({
      doc: (id) => docRef(col, id || pushId()),
      async add(v) {
        const r = docRef(col, pushId()); await r.set(v);
        if (col === 'mail') console.log('[mail queued, not sent]', v.to, v.message?.subject);
        return r;
      },
    }),
  });
  firestore.FieldValue = { serverTimestamp: () => ({ __serverTimestamp: true }) };

  // ---------- admin.auth() ----------
  const adminAuth = () => ({
    createUser: auth.createUser, updateUser: auth.updateUser, deleteUser: auth.deleteUser,
    getUser: auth.getUser, getUserByEmail: auth.getUserByEmail, getUserByPhoneNumber: auth.getUserByPhoneNumber,
    createCustomToken: async (uid) => auth.sign(uid),
    async verifyIdToken(t) {
      const v = auth.verify(t);
      if (!v) throw Object.assign(new Error('invalid token'), { code: 'auth/id-token-expired' });
      return { ...v.token, uid: v.uid };
    },
    // shortcut: no email sending yet, so the reset link only points at the login page.
    generatePasswordResetLink: async () => `${publicUrl}/`,
  });

  // ---------- admin.storage() (account deletion) ----------
  // Every bucket name maps to this server's own files; Firebase Storage is never touched.
  const filesDir = path.join(dataDir, 'files');
  const storage = () => ({ bucket: () => ({
    async deleteFiles({ prefix } = {}) {
      const target = path.resolve(filesDir, String(prefix || ''));
      if (!target.startsWith(filesDir + path.sep)) throw new Error('deleteFiles: bad prefix');
      fs.rmSync(target, { recursive: true, force: true });
    },
  }) });

  const admin = { initializeApp: () => ({}), apps: [], database, firestore, auth: adminAuth, storage };

  // ---------- firebase-functions/v1 ----------
  const functionsMod = {};
  Object.assign(functionsMod, {
    region: () => functionsMod,
    runWith: () => functionsMod,
    https: { HttpsError, onCall: (handler) => ({ kind: 'callable', handler }) },
    database: {
      ref: (p) => {
        const pattern = split(p);
        const mk = (event) => (handler) => ({ kind: 'db', pattern, event, handler });
        return { onWrite: mk('write'), onCreate: mk('create'), onUpdate: mk('update'), onDelete: mk('delete') };
      },
    },
    auth: { user: () => ({ onCreate: (handler) => ({ kind: 'authCreate', handler }), onDelete: (handler) => ({ kind: 'authDelete', handler }) }) },
    pubsub: {
      schedule: (spec) => {
        const s = { timeZone: () => s, onRun: (handler) => ({ kind: 'schedule', spec, handler }) };
        return s;
      },
    },
    logger: console,
    config: () => ({}),
  });

  // ---------- load functions/index.js with the stand-ins ----------
  const fnDir = path.resolve(__dirname, '..', 'functions');
  const stand = { 'firebase-functions': functionsMod, 'firebase-functions/v1': functionsMod, 'firebase-admin': admin };
  const origLoad = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request in stand) return stand[request];
    return origLoad.call(this, request, parent, isMain);
  };
  let exported;
  try { exported = require(path.join(fnDir, 'index.js')); } finally { Module._load = origLoad; }

  // DISABLED_FUNCTIONS=sendPushNotification keeps a test copy from pushing to members' real phones.
  const disabled = new Set(String(process.env.DISABLED_FUNCTIONS || '').split(',').map((s) => s.trim()).filter(Boolean));
  for (const [name, def] of Object.entries(exported)) {
    if (!def || !def.kind) continue;
    if (disabled.has(name)) { console.log(`function ${name} disabled`); continue; }
    if (def.kind === 'callable') callables[name] = def.handler;
    else if (def.kind === 'db') dbTriggers.push({ name, ...def });
    else if (def.kind === 'authCreate') auth.onCreate((u) => def.handler(u, { eventType: 'user.create' }));
    else if (def.kind === 'authDelete') auth.onDelete((u) => def.handler(u, { eventType: 'user.delete' }));
    else if (def.kind === 'schedule') schedules.push({ name, ...def });
  }

  // ---------- database triggers ----------
  // Concrete paths matching `pattern` touched by a write of `opParts`.
  function matches(pattern, opParts, before, after) {
    for (let i = 0; i < Math.min(pattern.length, opParts.length); i++) {
      if (!pattern[i].startsWith('{') && pattern[i] !== opParts[i]) return [];
    }
    if (opParts.length >= pattern.length) return [opParts.slice(0, pattern.length)];
    const out = [];
    const walk = (parts) => {
      if (parts.length === pattern.length) { out.push(parts); return; }
      const seg = pattern[parts.length];
      if (!seg.startsWith('{')) { walk(parts.concat(seg)); return; }
      const keys = new Set([...Object.keys(getAt(before, parts) || {}), ...Object.keys(getAt(after, parts) || {})]);
      for (const k of keys) walk(parts.concat(k));
    };
    walk(opParts);
    return out;
  }

  store.onCommit(({ before, after, ops }) => {
    for (const t of dbTriggers) {
      const seen = new Set();
      for (const [p] of ops) {
        for (const parts of matches(t.pattern, split(p), before, after)) {
          const key = parts.join('/');
          if (seen.has(key)) continue;
          seen.add(key);
          const b = new DataSnapshot(before, parts);
          const a = new DataSnapshot(after, parts);
          if (JSON.stringify(b._v) === JSON.stringify(a._v)) continue;
          const kind = !b.exists() ? 'create' : !a.exists() ? 'delete' : 'update';
          if (t.event !== 'write' && t.event !== kind) continue;
          const params = {};
          t.pattern.forEach((s, i) => { if (s.startsWith('{')) params[s.slice(1, -1)] = parts[i]; });
          const context = { params, timestamp: new Date().toISOString(), eventType: t.event };
          const arg = t.event === 'create' ? a : t.event === 'delete' ? b : { before: b, after: a };
          setImmediate(() => Promise.resolve(t.handler(arg, context))
            .catch((e) => console.error(`trigger ${t.name} failed`, e)));
        }
      }
    }
  });

  // ---------- schedules ----------
  function startSchedules() {
    for (const s of schedules) {
      const m = /^every (\d+) (minute|hour)s?$/.exec(s.spec);
      if (!m) { console.warn(`schedule ${s.name}: unsupported "${s.spec}", skipped`); continue; }
      const ms = Number(m[1]) * (m[2] === 'minute' ? 60e3 : 3600e3);
      let running = false;
      setInterval(async () => {
        if (running) return;
        running = true;
        try { await s.handler({ timestamp: new Date().toISOString() }); } catch (e) { console.error(`schedule ${s.name} failed`, e); }
        running = false;
      }, ms).unref();
    }
  }

  async function call(name, data, authInfo) {
    const handler = callables[name];
    if (!handler) throw Object.assign(new HttpsError('not-found', `Function ${name} not found.`));
    return handler(data, { auth: authInfo ? { uid: authInfo.uid, token: authInfo.token } : undefined });
  }

  return { call, startSchedules, HttpsError, HTTP_STATUS, names: { callables: Object.keys(callables), triggers: dbTriggers.map((t) => t.name), schedules: schedules.map((s) => s.name) } };
}

module.exports = { createRuntime, HttpsError };
