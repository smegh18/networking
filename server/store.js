// In-memory JSON tree with an append-only journal, shaped like the Firebase Realtime Database.
// Writes copy only the nodes along the changed path, so every old root stays a valid snapshot
// (used for rules' `data`, trigger `before` values and ETags).
// shortcut: whole tree lives in RAM (~4 MB today); move to a real database past a few hundred MB.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const split = (p) => String(p || '').split('/').filter(Boolean);

function getAt(tree, parts) {
  let node = tree;
  for (const k of parts) {
    if (node === null || typeof node !== 'object' || !(k in node)) return null;
    node = node[k];
  }
  return node === undefined ? null : node;
}

// Firebase stores arrays as objects and drops nulls / empty objects.
function normalize(v) {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'object') return typeof v === 'number' && !Number.isFinite(v) ? null : v;
  const out = {};
  for (const [k, c] of Object.entries(v)) {
    const n = normalize(c);
    if (n !== null) out[k] = n;
  }
  return Object.keys(out).length ? out : null;
}

// Server values: {".sv":"timestamp"} and {".sv":{"increment":n}}.
function resolveSv(v, tree, parts, now) {
  if (v === null || typeof v !== 'object') return v;
  if ('.sv' in v) {
    if (v['.sv'] === 'timestamp') return now;
    if (v['.sv'] && typeof v['.sv'].increment === 'number') {
      const cur = getAt(tree, parts);
      return (typeof cur === 'number' ? cur : 0) + v['.sv'].increment;
    }
    return null;
  }
  const out = Array.isArray(v) ? [] : {};
  for (const [k, c] of Object.entries(v)) out[k] = resolveSv(c, tree, parts.concat(k), now);
  return out;
}

function setAt(tree, parts, value) {
  if (!parts.length) return value;
  const [k, ...rest] = parts;
  const base = tree && typeof tree === 'object' ? tree : {};
  const child = setAt(base[k] === undefined ? null : base[k], rest, value);
  const copy = { ...base };
  if (child === null) delete copy[k];
  else copy[k] = child;
  return Object.keys(copy).length ? copy : null;
}

// Objects with integer keys that are mostly filled come back as arrays, as in Firebase.
function toWire(v) {
  if (v === null || typeof v !== 'object') return v;
  const keys = Object.keys(v);
  const out = {};
  for (const k of keys) out[k] = toWire(v[k]);
  if (keys.length && keys.every((k) => /^(0|[1-9]\d*)$/.test(k))) {
    const max = Math.max(...keys.map(Number));
    if (max < 2 * keys.length) {
      const arr = new Array(max + 1).fill(null);
      for (const k of keys) arr[Number(k)] = out[k];
      return arr;
    }
  }
  return out;
}

const etagOf = (v) => crypto.createHash('sha1').update(JSON.stringify(v ?? null)).digest('base64');

// Firebase-style push ids: time-ordered, 20 chars.
const PUSH_CHARS = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
let lastPushTime = 0;
let lastRand = [];
function pushId() {
  let now = Date.now();
  const dup = now === lastPushTime;
  lastPushTime = now;
  let id = '';
  for (let i = 0; i < 8; i++) { id = PUSH_CHARS[now % 64] + id; now = Math.floor(now / 64); }
  if (!dup) lastRand = Array.from({ length: 12 }, () => crypto.randomInt(64));
  else {
    let i = 11;
    while (i >= 0 && lastRand[i] === 63) lastRand[i--] = 0;
    if (i >= 0) lastRand[i]++;
  }
  return id + lastRand.map((n) => PUSH_CHARS[n]).join('');
}

function createStore(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const snapFile = path.join(dir, 'db.json');
  const journalFile = path.join(dir, 'journal.jsonl');
  let root = fs.existsSync(snapFile) ? JSON.parse(fs.readFileSync(snapFile, 'utf8')) : null;
  if (fs.existsSync(journalFile)) {
    for (const line of fs.readFileSync(journalFile, 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        for (const [p, v] of JSON.parse(line)) root = setAt(root, split(p), v);
      } catch { /* torn last line from a crash: ignore */ }
    }
  }
  const listeners = new Set();

  function compact() {
    fs.writeFileSync(snapFile + '.tmp', JSON.stringify(root));
    fs.renameSync(snapFile + '.tmp', snapFile);
    fs.writeFileSync(journalFile, '');
  }
  compact();
  setInterval(compact, 60 * 60 * 1000).unref();

  // ops: [[path, value], ...] applied atomically. Returns { before, after }.
  function write(ops) {
    const before = root;
    let next = root;
    const now = Date.now();
    const norm = ops.map(([p, v]) => [split(p).join('/'), normalize(resolveSv(v, root, split(p), now))]);
    for (const [p, v] of norm) next = setAt(next, split(p), v);
    return { before, after: next, ops: norm };
  }
  function commit(w) {
    if (root !== w.before) throw new Error('store: stale commit');
    fs.appendFileSync(journalFile, JSON.stringify(w.ops) + '\n');
    root = w.after;
    for (const l of listeners) {
      try { l(w); } catch (e) { console.error('store listener', e); }
    }
  }

  return {
    get root() { return root; },
    get: (p) => getAt(root, split(p)),
    write,
    commit,
    // Owner write: skips rules but still notifies listeners and triggers.
    apply(ops) { const w = write(ops); commit(w); return w; },
    onCommit(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    compact,
  };
}

// Firebase REST query params: orderBy, equalTo, startAt, endAt, limitToFirst, limitToLast.
function applyQuery(value, q) {
  if (!q.orderBy || value === null || typeof value !== 'object') return value;
  const key = (e) => (q.orderBy === '$key' ? e[0] : q.orderBy === '$value' ? e[1]
    : getAt(e[1], split(q.orderBy)));
  const rank = (v) => (v === null || v === undefined ? 0 : v === false ? 1 : v === true ? 2
    : typeof v === 'number' ? 3 : typeof v === 'string' ? 4 : 5);
  const cmp = (a, b) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0);
  let entries = Object.entries(value);
  entries.sort((a, b) => cmp(key(a), key(b)) || (a[0] < b[0] ? -1 : 1));
  if ('equalTo' in q) entries = entries.filter((e) => cmp(key(e), q.equalTo) === 0);
  if ('startAt' in q) entries = entries.filter((e) => cmp(key(e), q.startAt) >= 0);
  if ('endAt' in q) entries = entries.filter((e) => cmp(key(e), q.endAt) <= 0);
  if (q.limitToFirst) entries = entries.slice(0, q.limitToFirst);
  if (q.limitToLast) entries = entries.slice(-q.limitToLast);
  return entries.length ? Object.fromEntries(entries) : null;
}

module.exports = { createStore, split, getAt, setAt, normalize, toWire, etagOf, pushId, applyQuery };
