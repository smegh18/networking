// Stand-in for 'firebase/database' over the server's Realtime-Database-style REST API.
// Live listeners use Server-Sent Events.
import { BASE, BackendError, getToken } from './client';
import { authListeners } from './auth';
import { openSse } from './sse';

type Q = { orderBy?: string; equalTo?: unknown; startAt?: unknown; endAt?: unknown; limitToFirst?: number; limitToLast?: number };
const split = (p: string) => String(p || '').split('/').filter(Boolean);

class Reference {
  _parts: string[];
  _q: Q;
  constructor(parts: string[], q: Q = {}) { this._parts = parts; this._q = q; }
  get key() { return this._parts.length ? this._parts[this._parts.length - 1] : null; }
  get parent(): Reference | null { return this._parts.length ? new Reference(this._parts.slice(0, -1)) : null; }
  get root() { return new Reference([]); }
  get ref() { return new Reference(this._parts); }
  toString() { return `${BASE}/${this._parts.map(encodeURIComponent).join('/')}`; }
  toJSON() { return this.toString(); }
  isEqual(o: Reference | null) { return !!o && o.toString() === this.toString(); }
}

function url(r: Reference, extra: Record<string, string> = {}) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(r._q)) params.set(k, JSON.stringify(v));
  for (const [k, v] of Object.entries(extra)) params.set(k, v);
  const qs = params.toString();
  return `${BASE}/${r._parts.map(encodeURIComponent).join('/')}.json${qs ? `?${qs}` : ''}`;
}

const permissionDenied = () => Object.assign(new Error('PERMISSION_DENIED: Permission denied'), { code: 'PERMISSION_DENIED' });

async function rest(method: string, r: Reference, body?: unknown, headers: Record<string, string> = {}) {
  const t = getToken();
  let res: Response;
  try {
    res = await fetch(url(r), {
      method,
      headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new BackendError('unavailable', 'Network error. Check your connection.', 0);
  }
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (res.status === 401) throw permissionDenied();
  if (!res.ok && res.status !== 412) throw new BackendError('internal', json?.error?.message || json?.error || res.statusText, res.status);
  return { json, res };
}

// Firebase child order: by the query's orderBy value when there is one, then by key
// (integer keys first, numerically; then strings).
function keyCmp(a: string, b: string) {
  const ia = /^-?\d{1,15}$/.test(a);
  const ib = /^-?\d{1,15}$/.test(b);
  if (ia && ib) return Number(a) - Number(b);
  if (ia !== ib) return ia ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}
function rank(v: unknown) {
  return v === null || v === undefined ? 0 : v === false ? 1 : v === true ? 2 : typeof v === 'number' ? 3 : typeof v === 'string' ? 4 : 5;
}
function valCmp(a: any, b: any) { return rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0); }
const childAt = (v: any, parts: string[]) => parts.reduce((n, k) => (n && typeof n === 'object' ? n[k] ?? null : null), v);

class DataSnapshot {
  ref: Reference;
  _v: any;
  _q: Q;
  constructor(ref: Reference, v: any, q: Q = {}) { this.ref = ref; this._v = v === undefined ? null : v; this._q = q; }
  get key() { return this.ref.key; }
  get size() { return this._v && typeof this._v === 'object' ? Object.keys(this._v).length : 0; }
  val() { return this._v; }
  exportVal() { return this._v; }
  toJSON() { return this._v; }
  exists() { return this._v !== null; }
  child(p: string) { return new DataSnapshot(new Reference(this.ref._parts.concat(split(p))), childAt(this._v, split(p))); }
  hasChild(p: string) { return childAt(this._v, split(p)) !== null; }
  hasChildren() { return this.size > 0; }
  numChildren() { return this.size; }
  forEach(cb: (s: DataSnapshot) => boolean | void) {
    if (!this._v || typeof this._v !== 'object') return false;
    const ob = this._q.orderBy;
    const sortVal = (k: string) => (ob === '$value' ? this._v[k] : ob && ob !== '$key' ? childAt(this._v[k], split(ob)) : undefined);
    const keys = Object.keys(this._v).sort((a, b) =>
      (ob && ob !== '$key' ? valCmp(sortVal(a), sortVal(b)) : 0) || keyCmp(a, b));
    for (const k of keys) if (cb(this.child(k)) === true) return true;
    return false;
  }
}

export const getDatabase = (..._args: unknown[]) => ({});
export const ref = (_db: unknown, path?: string) => new Reference(split(path || ''));
export const child = (parent: Reference, path: string) => new Reference(parent._parts.concat(split(path)));

type Constraint = (q: Q) => Q;
export const orderByChild = (c: string): Constraint => (q) => ({ ...q, orderBy: c });
export const orderByKey = (): Constraint => (q) => ({ ...q, orderBy: '$key' });
export const orderByValue = (): Constraint => (q) => ({ ...q, orderBy: '$value' });
export const equalTo = (v: unknown): Constraint => (q) => ({ ...q, equalTo: v });
export const startAt = (v: unknown): Constraint => (q) => ({ ...q, startAt: v });
export const endAt = (v: unknown): Constraint => (q) => ({ ...q, endAt: v });
export const limitToFirst = (n: number): Constraint => (q) => ({ ...q, limitToFirst: n });
export const limitToLast = (n: number): Constraint => (q) => ({ ...q, limitToLast: n });
export const query = (r: Reference, ...cs: Constraint[]) => new Reference(r._parts, cs.reduce((q, c) => c(q), r._q));

export async function get(r: Reference) {
  const { json } = await rest('GET', r);
  return new DataSnapshot(new Reference(r._parts), json, r._q);
}
export async function set(r: Reference, v: unknown) { await rest('PUT', r.ref, v ?? null); }
export async function update(r: Reference, v: Record<string, unknown>) { await rest('PATCH', r.ref, v); }
export async function remove(r: Reference) { await rest('DELETE', r.ref); }
export const serverTimestamp = () => ({ '.sv': 'timestamp' });
export const increment = (n: number) => ({ '.sv': { increment: n } });

const PUSH_CHARS = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
function pushId() {
  let now = Date.now();
  let id = '';
  for (let i = 0; i < 8; i++) { id = PUSH_CHARS[now % 64] + id; now = Math.floor(now / 64); }
  for (let i = 0; i < 12; i++) id += PUSH_CHARS[Math.floor(Math.random() * 64)];
  return id;
}
export function push(r: Reference, v?: unknown) {
  const c: any = new Reference(r._parts.concat(pushId()));
  if (v === undefined) return c;
  const p = set(c, v).then(() => new Reference(c._parts)); // not c: c is thenable, so p would wait on itself
  c.then = p.then.bind(p);
  c.catch = p.catch.bind(p);
  return c;
}

export async function runTransaction(r: Reference, fn: (cur: any) => any) {
  for (let attempt = 0; attempt < 25; attempt++) {
    const { json, res } = await rest('GET', r.ref, undefined, { 'X-Firebase-ETag': 'true' });
    const next = fn(json === null ? null : JSON.parse(JSON.stringify(json)));
    if (next === undefined) return { committed: false, snapshot: new DataSnapshot(r.ref, json) };
    const put = await rest('PUT', r.ref, next, { 'If-Match': res.headers.get('ETag') || '' });
    if (put.res.status !== 412) return { committed: true, snapshot: new DataSnapshot(r.ref, put.json) };
  }
  throw new Error('runTransaction: too many concurrent changes, try again');
}

// ---- live listeners: one shared server stream (GET /live) carries every listener ----
type Live = { sid: string; r: Reference; cb: (s: DataSnapshot) => void; err?: (e: Error) => void };
const live = new Map<string, Live>();
let es: { close(): void } | null = null;
let streamId: string | null = null;
let nextSid = 1;

async function control(body: Record<string, unknown>) {
  if (!streamId) return; // subscribed on 'hello'
  const res = await fetch(`${BASE}/live/${streamId}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }).catch(() => null);
  if (res && res.status === 401 && body.op !== 'unsub') {
    const l = live.get(String(body.sid));
    live.delete(String(body.sid));
    l?.err?.(permissionDenied());
  }
}
const subscribe = (l: Live) => control({ sid: l.sid, path: l.r._parts.join('/'), query: l.r._q });

function connect() {
  es?.close();
  streamId = null;
  if (!live.size) { es = null; return; }
  const t = getToken();
  es = openSse(`${BASE}/live${t ? `?auth=${encodeURIComponent(t)}` : ''}`, {
    hello: (d) => {
      streamId = JSON.parse(d).id;
      live.forEach(subscribe); // also re-subscribes after a dropped stream reconnects
    },
    put: (d) => {
      const { sid, data } = JSON.parse(d);
      const l = live.get(sid);
      l?.cb(new DataSnapshot(new Reference(l.r._parts), data, l.r._q));
    },
    cancel: (d) => {
      const { sid } = JSON.parse(d);
      const l = live.get(sid);
      live.delete(sid);
      l?.err?.(permissionDenied());
    },
  });
}
authListeners.add(connect);

export function onValue(r: Reference, cb: (s: DataSnapshot) => void, errOrOpts?: any, maybeOpts?: any) {
  const err = typeof errOrOpts === 'function' ? errOrOpts : undefined;
  const onlyOnce = (typeof errOrOpts === 'object' && errOrOpts?.onlyOnce) || maybeOpts?.onlyOnce;
  if (onlyOnce) {
    get(r).then(cb, (e) => err?.(e));
    return () => {};
  }
  const l: Live = { sid: String(nextSid++), r, cb, err };
  live.set(l.sid, l);
  if (!es) connect();
  else subscribe(l);
  return () => {
    if (!live.delete(l.sid)) return;
    control({ sid: l.sid, op: 'unsub' });
  };
}

export function off(r?: Reference) {
  for (const l of [...live.values()]) {
    if (!r || l.r.toString() === r.toString()) { live.delete(l.sid); control({ sid: l.sid, op: 'unsub' }); }
  }
}

export type { DataSnapshot, Reference as DatabaseReference };
