// Accounts (replacing Firebase Auth), signed tokens, and phone OTP sent through Fast2SMS.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const b64u = (b) => Buffer.from(b).toString('base64url');

function createAuth({ dir, secret, fast2smsKey, fast2smsRoute, isProd, firebaseHash }) {
  if (!secret || secret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
  const file = path.join(dir, 'accounts.json');
  // { uid: { uid, phoneNumber, email, passwordHash, displayName, disabled, createdAt } }
  let accounts = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const save = () => {
    fs.writeFileSync(file + '.tmp', JSON.stringify(accounts, null, 1));
    fs.renameSync(file + '.tmp', file);
  };
  const createdHooks = [];
  const deletedHooks = [];

  // ---- tokens (HS256 JWT) ----
  // shortcut: 30-day tokens with no revocation list; add refresh tokens if accounts get compromised.
  const TOKEN_TTL_S = 30 * 24 * 3600;
  function sign(uid, extra = {}) {
    const a = accounts[uid] || {};
    const now = Math.floor(Date.now() / 1000);
    const body = { uid, sub: uid, phone_number: a.phoneNumber || null, email: a.email || null,
      ...extra, iat: now, exp: now + TOKEN_TTL_S };
    const head = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const payload = b64u(JSON.stringify(body));
    const sig = crypto.createHmac('sha256', secret).update(`${head}.${payload}`).digest('base64url');
    return `${head}.${payload}.${sig}`;
  }
  function verify(token) {
    const [head, payload, sig] = String(token || '').split('.');
    if (!head || !payload || !sig) return null;
    const want = crypto.createHmac('sha256', secret).update(`${head}.${payload}`).digest();
    const got = Buffer.from(sig, 'base64url');
    if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
    let body;
    try { body = JSON.parse(Buffer.from(payload, 'base64url')); } catch { return null; }
    if (!body.uid || body.exp < Date.now() / 1000) return null;
    const a = accounts[body.uid];
    if (!a || a.disabled) return null;
    return { uid: body.uid, token: { ...body, phone_number: a.phoneNumber || null, email: a.email || null } };
  }

  // ---- passwords (scrypt) ----
  const hashPassword = (pw) => {
    const salt = crypto.randomBytes(16);
    return `scrypt$${salt.toString('base64')}$${crypto.scryptSync(pw, salt, 64).toString('base64')}`;
  };
  const checkPassword = (pw, stored) => {
    const [kind, salt, hash] = String(stored || '').split('$');
    if (kind === 'fbscrypt') return checkFirebaseScrypt(pw, salt, hash);
    if (kind !== 'scrypt') return false;
    const got = crypto.scryptSync(String(pw), Buffer.from(salt, 'base64'), 64);
    const want = Buffer.from(hash, 'base64');
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  };

  // Firebase Auth's modified scrypt, for passwords imported from `firebase auth:export`.
  // Parameters: Firebase console > Authentication > Users > ⋮ > Password hash parameters.
  function checkFirebaseScrypt(pw, salt, hash) {
    const h = firebaseHash;
    if (!h) return false;
    const derived = crypto.scryptSync(String(pw), Buffer.concat([Buffer.from(salt, 'base64'), Buffer.from(h.saltSeparator, 'base64')]), 32,
      { N: 2 ** h.memCost, r: h.rounds, p: 1, maxmem: 256 * 1024 * 1024 });
    const c = crypto.createCipheriv('aes-256-ctr', derived, Buffer.alloc(16, 0));
    const got = Buffer.concat([c.update(Buffer.from(h.signerKey, 'base64')), c.final()]);
    const want = Buffer.from(hash, 'base64');
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  }

  // ---- account admin API (mirrors the parts of admin.auth() the functions use) ----
  const notFound = () => Object.assign(new Error('There is no user record.'), { code: 'auth/user-not-found' });
  const view = (a) => a && {
    uid: a.uid, phoneNumber: a.phoneNumber || undefined, email: a.email || undefined,
    displayName: a.displayName || undefined, disabled: !!a.disabled,
    metadata: { creationTime: new Date(a.createdAt).toUTCString(), lastSignInTime: a.lastSignInAt ? new Date(a.lastSignInAt).toUTCString() : null },
    customClaims: a.claims || {},
  };
  const byField = (f, v) => Object.values(accounts).find((a) => v && a[f] === v);
  const newUid = () => crypto.randomBytes(21).toString('base64url').replace(/[-_]/g, 'x').slice(0, 28);

  async function createUser(props = {}) {
    const uid = props.uid || newUid();
    if (accounts[uid]) throw Object.assign(new Error('uid exists'), { code: 'auth/uid-already-exists' });
    if (props.phoneNumber && byField('phoneNumber', props.phoneNumber))
      throw Object.assign(new Error('phone exists'), { code: 'auth/phone-number-already-exists' });
    if (props.email && byField('email', props.email.toLowerCase()))
      throw Object.assign(new Error('email exists'), { code: 'auth/email-already-exists' });
    accounts[uid] = { uid, phoneNumber: props.phoneNumber || null, email: props.email ? props.email.toLowerCase() : null,
      displayName: props.displayName || null, disabled: !!props.disabled, createdAt: Date.now(),
      passwordHash: props.password ? hashPassword(props.password) : (props.passwordHash || null) };
    save();
    const rec = view(accounts[uid]);
    for (const h of createdHooks) Promise.resolve().then(() => h(rec)).catch((e) => console.error('onCreate hook', e));
    return rec;
  }
  async function updateUser(uid, props = {}) {
    const a = accounts[uid];
    if (!a) throw notFound();
    if ('phoneNumber' in props) a.phoneNumber = props.phoneNumber || null;
    if ('email' in props) a.email = props.email ? props.email.toLowerCase() : null;
    if ('displayName' in props) a.displayName = props.displayName || null;
    if ('disabled' in props) a.disabled = !!props.disabled;
    if (props.password) a.passwordHash = hashPassword(props.password);
    save();
    return view(a);
  }
  async function deleteUser(uid) {
    const a = accounts[uid];
    if (!a) throw notFound();
    delete accounts[uid];
    save();
    const rec = view(a);
    for (const h of deletedHooks) Promise.resolve().then(() => h(rec)).catch((e) => console.error('onDelete hook', e));
  }
  const getUser = async (uid) => view(accounts[uid]) || Promise.reject(notFound());
  const getUserByEmail = async (e) => view(byField('email', String(e).toLowerCase())) || Promise.reject(notFound());
  const getUserByPhoneNumber = async (p) => view(byField('phoneNumber', p)) || Promise.reject(notFound());

  // ---- phone OTP ----
  const otps = new Map(); // phone -> { hash, exp, attempts, sends: [ts] }
  const otpHash = (phone, code) => crypto.createHmac('sha256', secret).update(`${phone}:${code}`).digest('hex');
  const normPhone = (p) => {
    const digits = String(p || '').replace(/[^\d+]/g, '');
    if (/^\+91\d{10}$/.test(digits)) return digits;
    if (/^\d{10}$/.test(digits)) return `+91${digits}`;
    return null;
  };

  async function sendOtp(rawPhone) {
    const phone = normPhone(rawPhone);
    if (!phone) throw httpError(400, 'invalid-argument', 'Enter a valid Indian mobile number.');
    const now = Date.now();
    const rec = otps.get(phone) || { sends: [] };
    rec.sends = rec.sends.filter((t) => now - t < 3600e3);
    if (rec.sends.length && now - rec.sends[rec.sends.length - 1] < 30e3)
      throw httpError(429, 'too-many-requests', 'Wait 30 seconds before asking for another code.');
    if (rec.sends.length >= 5) throw httpError(429, 'too-many-requests', 'Too many codes requested. Try again later.');
    const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
    if (fast2smsKey) {
      const r = await fetch('https://www.fast2sms.com/dev/bulkV2', {
        method: 'POST',
        headers: { authorization: fast2smsKey, 'content-type': 'application/json' },
        // FAST2SMS_ROUTE=q: Quick SMS (no DLT, ~₹7/SMS). Default 'otp' needs Fast2SMS OTP/DLT approval.
        body: JSON.stringify(fast2smsRoute === 'q'
          ? { route: 'q', message: `Your Brahmin Connect login code is ${code}. It expires in 5 minutes. Do not share it.`, language: 'english', flash: 0, numbers: phone.slice(3) }
          : { route: 'otp', variables_values: code, numbers: phone.slice(3) }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok || body.return !== true) {
        console.error('fast2sms failed', r.status, body);
        throw httpError(502, 'unavailable', 'Could not send the SMS. Try again shortly.');
      }
    } else if (isProd) {
      throw httpError(500, 'internal', 'SMS is not configured.');
    } else {
      console.log(`[dev] OTP for ${phone}: ${code}`);
    }
    rec.sends.push(now);
    Object.assign(rec, { hash: otpHash(phone, code), exp: now + 5 * 60e3, attempts: 0 });
    otps.set(phone, rec);
    return { phone };
  }

  // linkUid: attach the verified phone to that signed-in account instead of signing in.
  async function verifyOtp(rawPhone, code, linkUid) {
    const phone = normPhone(rawPhone);
    const rec = phone && otps.get(phone);
    if (!rec || !rec.hash || Date.now() > rec.exp) throw httpError(400, 'code-expired', 'The code has expired. Ask for a new one.');
    if (++rec.attempts > 5) { rec.hash = null; throw httpError(429, 'too-many-requests', 'Too many wrong codes. Ask for a new one.'); }
    const got = otpHash(phone, String(code || '').trim());
    if (!crypto.timingSafeEqual(Buffer.from(got), Buffer.from(rec.hash)))
      throw httpError(400, 'invalid-verification-code', 'That code is not right.');
    rec.hash = null;
    if (linkUid) {
      const owner = byField('phoneNumber', phone);
      if (owner && owner.uid !== linkUid) throw httpError(409, 'credential-already-in-use', 'This number belongs to another account.');
      await updateUser(linkUid, { phoneNumber: phone });
      return { token: sign(linkUid), uid: linkUid, isNew: false };
    }
    let a = byField('phoneNumber', phone);
    const isNew = !a;
    if (!a) a = accounts[(await createUser({ phoneNumber: phone })).uid];
    if (a.disabled) throw httpError(403, 'user-disabled', 'This account is disabled.');
    a.lastSignInAt = Date.now();
    save();
    return { token: sign(a.uid), uid: a.uid, isNew };
  }

  async function passwordSignIn(email, password) {
    const a = byField('email', String(email || '').trim().toLowerCase());
    if (!a || !checkPassword(password, a.passwordHash)) throw httpError(400, 'invalid-credential', 'Wrong email or password.');
    if (a.disabled) throw httpError(403, 'user-disabled', 'This account is disabled.');
    if (a.passwordHash.startsWith('fbscrypt$')) a.passwordHash = hashPassword(password);
    a.lastSignInAt = Date.now();
    save();
    return { token: sign(a.uid), uid: a.uid };
  }

  return {
    sign, verify, sendOtp, verifyOtp, passwordSignIn, normPhone,
    createUser, updateUser, deleteUser, getUser, getUserByEmail, getUserByPhoneNumber,
    onCreate: (h) => createdHooks.push(h), onDelete: (h) => deletedHooks.push(h),
    profile: (uid) => view(accounts[uid]),
    importAccounts(list) { for (const a of list) accounts[a.uid] = { createdAt: Date.now(), ...accounts[a.uid], ...a }; save(); },
  };
}

function httpError(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}

module.exports = { createAuth, httpError };
