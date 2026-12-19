// Evaluates Firebase Realtime Database security rules (database.rules.json) on the server.
// Semantics followed: .read/.write grant if true at the location or any ancestor (cascade);
// .validate runs on every non-null node written (ancestors of the write + new descendants);
// a multi-path update checks each path, with newData = the whole update applied.
const { split, getAt, toWire } = require('./store');

class Snap {
  constructor(root, parts) { this.r = root; this.p = parts; }
  val() { return toWire(getAt(this.r, this.p)); }
  child(p) { return new Snap(this.r, this.p.concat(split(p))); }
  parent() { return new Snap(this.r, this.p.slice(0, -1)); }
  exists() { return getAt(this.r, this.p) !== null; }
  hasChild(p) { return this.child(p).exists(); }
  hasChildren(list) {
    const v = getAt(this.r, this.p);
    if (!v || typeof v !== 'object') return false;
    return list ? list.every((k) => this.hasChild(k)) : Object.keys(v).length > 0;
  }
  numChildren() { const v = getAt(this.r, this.p); return v && typeof v === 'object' ? Object.keys(v).length : 0; }
  isString() { return typeof getAt(this.r, this.p) === 'string'; }
  isNumber() { return typeof getAt(this.r, this.p) === 'number'; }
  isBoolean() { return typeof getAt(this.r, this.p) === 'boolean'; }
  getPriority() { return null; }
}

// Firebase rule strings are JS-compatible except for these string helpers.
/* eslint-disable no-extend-native */
for (const [name, fn] of Object.entries({
  contains(s) { return this.includes(s); },
  beginsWith(s) { return this.startsWith(s); },
  endsWith(s) { return String.prototype.endsWith.call(this, s); },
  matches(re) { return re.test(this); },
})) if (!String.prototype[name]) Object.defineProperty(String.prototype, name, { value: fn });

function compileNode(json) {
  const node = { children: {}, wildcard: null };
  const vars = [];
  for (const [k, v] of Object.entries(json || {})) {
    if (k === '.read' || k === '.write' || k === '.validate') node[k.slice(1)] = v;
    else if (k.startsWith('.')) continue; // .indexOn etc.
    else if (k.startsWith('$')) node.wildcard = { name: k, node: compileNode(v) };
    else node.children[k] = compileNode(v);
  }
  return node;
}

const fnCache = new Map();
function evalRule(expr, scope) {
  if (expr === true || expr === false) return expr;
  if (expr === undefined) return undefined;
  const names = Object.keys(scope);
  const cacheKey = names.join(',') + '|' + expr;
  let fn = fnCache.get(cacheKey);
  if (!fn) {
    // rules come from our own database.rules.json, never from clients
    fn = new Function(...names, `return (${expr});`);
    fnCache.set(cacheKey, fn);
  }
  try { return fn(...names.map((n) => scope[n])) === true; } catch { return false; }
}

function createRules(rulesJson) {
  const top = compileNode(rulesJson.rules);

  // Rule nodes (and their $ bindings) for each level from root to path.
  function chain(parts) {
    const out = [{ node: top, depth: 0, vars: {} }];
    let cur = top;
    let vars = {};
    for (let i = 0; i < parts.length; i++) {
      const k = parts[i];
      let next = cur.children[k];
      if (!next && cur.wildcard) { vars = { ...vars, [cur.wildcard.name]: k }; next = cur.wildcard.node; }
      if (!next) break;
      cur = next;
      out.push({ node: cur, depth: i + 1, vars });
    }
    return out;
  }

  const scope = (auth, oldRoot, newRoot, parts, depth, vars) => ({
    auth, now: Date.now(),
    root: new Snap(oldRoot, []),
    data: new Snap(oldRoot, parts.slice(0, depth)),
    newData: new Snap(newRoot, parts.slice(0, depth)),
    ...vars,
  });

  function canRead(auth, path, root) {
    const parts = split(path);
    return chain(parts).some(({ node, depth, vars }) =>
      evalRule(node.read, scope(auth, root, root, parts, depth, vars)) === true);
  }

  function validateTree(auth, oldRoot, newRoot, parts, node, vars) {
    const value = getAt(newRoot, parts);
    if (value === null) return true;
    if (node.validate !== undefined &&
        !evalRule(node.validate, scope(auth, oldRoot, newRoot, parts, parts.length, vars))) return false;
    if (typeof value !== 'object') return true;
    for (const k of Object.keys(value)) {
      let child = node.children[k];
      let v = vars;
      if (!child && node.wildcard) { child = node.wildcard.node; v = { ...vars, [node.wildcard.name]: k }; }
      if (child && !validateTree(auth, oldRoot, newRoot, parts.concat(k), child, v)) return false;
    }
    return true;
  }

  // ops: normalized [[path, value]] already applied to produce newRoot.
  function canWrite(auth, ops, oldRoot, newRoot) {
    for (const [p] of ops) {
      const parts = split(p);
      const levels = chain(parts);
      const granted = levels.some(({ node, depth, vars }) =>
        evalRule(node.write, scope(auth, oldRoot, newRoot, parts, depth, vars)) === true);
      if (!granted) return false;
      for (const { node, depth, vars } of levels) {
        if (depth === parts.length) {
          if (!validateTree(auth, oldRoot, newRoot, parts, node, vars)) return false;
        } else if (node.validate !== undefined && getAt(newRoot, parts.slice(0, depth)) !== null &&
          !evalRule(node.validate, scope(auth, oldRoot, newRoot, parts, depth, vars))) return false;
      }
    }
    return true;
  }

  return { canRead, canWrite };
}

module.exports = { createRules, Snap };
