const functions = require('firebase-functions/v1');
const admin = require('firebase-admin');
const crypto = require('crypto');

admin.initializeApp({
  databaseURL: "https://bbcn-networking-default-rtdb.firebaseio.com"
});

const FIRESTORE = admin.firestore();
const AUTH = admin.auth();
const RTDB = admin.database();

const OTP_EXPIRY_MS = 10 * 60 * 1000; // 10 minutes
const OTP_LENGTH = 6;

const DEFAULT_COUNTRY_CODE = '+91';
const DEFAULT_CHAPTER_ID = 'chapter001';

function generateOtp() {
  const digits = '0123456789';
  let code = '';
  for (let i = 0; i < OTP_LENGTH; i++) {
    code += digits[Math.floor(Math.random() * digits.length)];
  }
  return code;
}

function sanitizeEmailForDocId(email) {
  return (email || '').trim().toLowerCase().replace(/[^a-z0-9@._-]/g, '_');
}

function normalizeEmail(value) {
  return String(value || '').trim().toLowerCase();
}

function normalizePhoneDigits(value) {
  return String(value || '').replace(/\D/g, '');
}

function getPhoneTail(value) {
  const digits = normalizePhoneDigits(value);
  return digits.length > 10 ? digits.slice(-10) : digits;
}

function normalizePhoneE164(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (raw.startsWith('+')) return raw;
  const digits = normalizePhoneDigits(raw);
  if (!digits) return '';
  if (digits.length === 10) return `${DEFAULT_COUNTRY_CODE}${digits}`;
  // If caller provided country code digits without '+', assume it's already complete.
  return `+${digits}`;
}

// loginOnly: match only the primary `email`. businessEmail/contactEmail are profile fields any
// client could edit, so matching them let an attacker receive a victim's sign-in code.
async function findRtdbUidByEmail(email, { loginOnly = false } = {}) {
  const normalized = normalizeEmail(email);
  if (!normalized) return '';
  const snap = await RTDB.ref('users').once('value');
  if (!snap.exists()) return '';
  const users = snap.val() || {};
  for (const [uid, raw] of Object.entries(users)) {
    const u = raw || {};
    const candidates = loginOnly ? [u.email] : [u.email, u.businessEmail, u.contactEmail];
    if (candidates.some((c) => normalizeEmail(c) === normalized)) {
      return String(uid);
    }
  }
  return '';
}

// loginOnly: match only the primary `phone`, not WhatsApp fields (wrong-account sign-in).
async function findRtdbUidByPhone(value, { loginOnly = false } = {}) {
  const phoneTail = getPhoneTail(value);
  if (!phoneTail) return '';
  const snap = await RTDB.ref('users').once('value');
  if (!snap.exists()) return '';
  const users = snap.val() || {};
  for (const [uid, raw] of Object.entries(users)) {
    const u = raw || {};
    const socialLinks = u.socialLinks && typeof u.socialLinks === 'object' ? u.socialLinks : null;
    const candidates = loginOnly
      ? [u.phone]
      : [u.phone, u.whatsAppNumber, u.whatsapp, socialLinks && socialLinks.whatsapp];
    if (candidates.some((c) => getPhoneTail(c) === phoneTail)) {
      return String(uid);
    }
  }
  return '';
}

const { buildCard, buildDirectory, buildBusinessStats } = require('./lib/derived');

// Fast path for the normal login case: indexed exact match on the stored primary phone/email
// (10-digit phone, lower-case email). Callers fall back to the full scan for the wider matching.
async function quickFindUid(field, value) {
  if (!value) return '';
  try {
    const snap = await RTDB.ref('users').orderByChild(field).equalTo(value).limitToFirst(1).once('value');
    return snap.exists() ? Object.keys(snap.val())[0] : '';
  } catch (e) {
    console.error('[quickFindUid] query failed, using full scan:', field, e);
    return ''; // login must never break on the shortcut
  }
}

/** Rewrites stats/business (dashboard totals). `users` defaults to the directory, which is smaller. */
async function writeBusinessStats(users) {
  // shortcut: full recompute per change, last writer wins on concurrent writes (the 12-hourly rebuild
  // repairs it); switch to incremental counters if business writes become frequent.
  const val = (path) => RTDB.ref(path).once('value').then((snap) => snap.val() || {});
  const [u, business, chapters] = await Promise.all([users || val('directory'), val('business'), val('chapters')]);
  await RTDB.ref('stats/business').set({
    ...buildBusinessStats(u, business, chapters),
    updatedAt: admin.database.ServerValue.TIMESTAMP,
  });
}

/** Keeps directory/{uid} in step with users/{uid}; bumps the version apps use to refresh their cached copy. */
async function syncDirectory(uid, before, after) {
  const prev = before ? buildCard(before) : null;
  const next = after ? buildCard(after) : null;
  if (JSON.stringify(prev) === JSON.stringify(next)) return;
  await RTDB.ref().update({
    [`directory/${uid}`]: next,
    'meta/versions/directory': admin.database.ServerValue.TIMESTAMP,
  });
  // Totals depend on who counts as a live member and on each member's city.
  const statKey = (c) => c && JSON.stringify([c.isActive !== false && c.profileComplete !== false, (c.location && c.location.city) || '']);
  if (statKey(prev) !== statKey(next)) await writeBusinessStats();
}

/** Full repair of the directory and totals from the users node (also the first-time backfill). */
async function rebuildDerived(users) {
  const next = buildDirectory(users);
  const current = (await RTDB.ref('directory').once('value')).val() || {};
  const updates = {};
  for (const uid of new Set([...Object.keys(next), ...Object.keys(current)])) {
    if (JSON.stringify(next[uid] || null) !== JSON.stringify(current[uid] ? buildCard(current[uid]) : null)) {
      updates[`directory/${uid}`] = next[uid] || null;
    }
  }
  const changed = Object.keys(updates).length;
  if (changed) {
    updates['meta/versions/directory'] = admin.database.ServerValue.TIMESTAMP;
    await RTDB.ref().update(updates);
  }
  await writeBusinessStats(users);
  return changed;
}

const MAX_OTP_ATTEMPTS = 5;

/** Checks an email OTP; burns the code after MAX_OTP_ATTEMPTS wrong tries (6 digits is brute-forceable). */
async function checkEmailOtp(otpRef, code) {
  const otpSnap = await otpRef.get();
  if (!otpSnap.exists) {
    throw new functions.https.HttpsError('invalid-argument', 'Invalid or expired code.');
  }
  const { code: storedCode, expiresAt, attempts = 0 } = otpSnap.data();
  if (expiresAt && expiresAt < Date.now()) {
    await otpRef.delete();
    throw new functions.https.HttpsError('invalid-argument', 'Invalid or expired code.');
  }
  if (storedCode !== code) {
    if (attempts + 1 >= MAX_OTP_ATTEMPTS) await otpRef.delete();
    else await otpRef.update({ attempts: attempts + 1 });
    throw new functions.https.HttpsError('invalid-argument', 'Invalid or expired code.');
  }
}

/**
 * Callable: sendEmailOtp
 * Body: { email: string }
 * Generates a 6-digit OTP, stores it in Firestore, and queues an email via the "mail" collection.
 * Install the Firebase "Trigger Email from Firestore" extension so emails are sent when
 * documents are added to the "mail" collection (see extension docs for exact schema).
 */
exports.sendEmailOtp = functions.region('us-central1').https.onCall(async (data, context) => {
  const email = (data && data.email) ? String(data.email).trim().toLowerCase() : '';
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new functions.https.HttpsError('invalid-argument', 'Valid email is required.');
  }

  const code = generateOtp();
  const docId = sanitizeEmailForDocId(email);
  const expiresAt = Date.now() + OTP_EXPIRY_MS;

  await FIRESTORE.collection('emailOtps').doc(docId).set({
    code,
    email,
    expiresAt,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
  });

  // Queue email: add a document to "mail" for the "Trigger Email from Firestore" extension.
  // Extension schema: https://github.com/firebase/extensions/tree/master/firestore-send-email
  await FIRESTORE.collection('mail').add({
    to: email,
    message: {
      subject: 'Your NetConnect verification code',
      text: `Your verification code is: ${code}\n\nIt expires in 10 minutes.\n\nIf you didn't request this, you can ignore this email.`,
      html: `<p>Your verification code is: <strong>${code}</strong></p><p>It expires in 10 minutes.</p><p>If you didn't request this, you can ignore this email.</p>`,
    },
  });

  return { success: true };
});

/**
 * Callable: verifyEmailOtpAndAttach
 * Body: { email: string, code: string }
 * Verifies the OTP, then attaches the verified email to the currently signed-in Auth user.
 * Used by phone-first registration so the Firebase Auth account is created with phone first.
 */
exports.verifyEmailOtpAndAttach = functions.region('us-central1').https.onCall(async (data, context) => {
  let uid = context.auth && context.auth.uid ? String(context.auth.uid) : '';
  const idToken = data && data.idToken ? String(data.idToken) : '';
  if (!uid && idToken) {
    try {
      const decoded = await AUTH.verifyIdToken(idToken);
      uid = decoded.uid;
    } catch (e) {
      throw new functions.https.HttpsError('unauthenticated', 'Phone verification session expired. Please restart registration.');
    }
  }

  if (!uid) {
    throw new functions.https.HttpsError('unauthenticated', 'Sign in required.');
  }

  const email = (data && data.email) ? String(data.email).trim().toLowerCase() : '';
  const code = (data && data.code) ? String(data.code).trim().replace(/\D/g, '') : '';
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new functions.https.HttpsError('invalid-argument', 'Valid email is required.');
  }
  if (code.length !== OTP_LENGTH) {
    throw new functions.https.HttpsError('invalid-argument', 'Invalid or expired code.');
  }

  try {
    const existingAuthUser = await AUTH.getUserByEmail(email);
    if (existingAuthUser.uid !== uid) {
      throw new functions.https.HttpsError('already-exists', 'This email is already registered. Please login instead.');
    }
  } catch (e) {
    if (e instanceof functions.https.HttpsError) throw e;
    if (!e || e.code !== 'auth/user-not-found') {
      throw new functions.https.HttpsError('internal', 'Auth error.');
    }
  }

  const rtdbUid = await findRtdbUidByEmail(email);
  if (rtdbUid && rtdbUid !== uid) {
    throw new functions.https.HttpsError('already-exists', 'This email is already registered. Please login instead.');
  }

  const docId = sanitizeEmailForDocId(email);
  const otpRef = FIRESTORE.collection('emailOtps').doc(docId);
  await checkEmailOtp(otpRef, code);

  await AUTH.updateUser(uid, { email, emailVerified: true });
  await otpRef.delete();

  return { email };
});

/**
 * Callable: checkIdentifiers
 * Body: { email?: string, phone?: string, excludeUid?: string }
 * Checks whether the email/phone are already used in Firebase Auth or RTDB.
 */
exports.checkIdentifiers = functions.region('us-central1').https.onCall(async (data) => {
  const excludeUid = data && data.excludeUid ? String(data.excludeUid) : '';
  const email = data && data.email ? normalizeEmail(data.email) : '';
  const phoneE164 = data && data.phone ? normalizePhoneE164(data.phone) : '';
  const phoneTail = getPhoneTail(data && data.phone ? data.phone : '');

  let emailAuthUid = '';
  if (email) {
    try {
      const u = await AUTH.getUserByEmail(email);
      emailAuthUid = u.uid;
    } catch (e) {
      if (!e || e.code !== 'auth/user-not-found') throw new functions.https.HttpsError('internal', 'Auth error.');
    }
  }

  let phoneAuthUid = '';
  if (phoneE164) {
    try {
      const u = await AUTH.getUserByPhoneNumber(phoneE164);
      phoneAuthUid = u.uid;
    } catch (e) {
      if (!e || e.code !== 'auth/user-not-found') throw new functions.https.HttpsError('internal', 'Auth error.');
    }
  }

  const quickEmailUid = await quickFindUid('email', email);
  const quickPhoneUid = await quickFindUid('phone', phoneTail);
  const rtdbEmailUid = quickEmailUid && quickEmailUid !== excludeUid
    ? quickEmailUid
    : (email ? await findRtdbUidByEmail(email) : '');
  const rtdbPhoneUid = quickPhoneUid && quickPhoneUid !== excludeUid
    ? quickPhoneUid
    : (phoneTail ? await findRtdbUidByPhone(phoneTail) : '');

  const emailInUse = !!((emailAuthUid && emailAuthUid !== excludeUid) || (rtdbEmailUid && rtdbEmailUid !== excludeUid));
  const phoneInUse = !!((phoneAuthUid && phoneAuthUid !== excludeUid) || (rtdbPhoneUid && rtdbPhoneUid !== excludeUid));

  let hasPinSetup = false;
  if (rtdbPhoneUid) {
    const snap = await RTDB.ref(`users/${rtdbPhoneUid}/hasPinSetup`).once('value');
    hasPinSetup = !!snap.val();
  }

  return {
    emailInUse,
    phoneInUse,
    emailUid: emailAuthUid || rtdbEmailUid || '',
    phoneUid: phoneAuthUid || rtdbPhoneUid || '',
    hasPinSetup,
  };
});

/**
 * Callable: syncMyAccount
 * Ensures the signed-in user's RTDB profile exists, and syncs Auth fields (email/phone/displayName)
 * from RTDB -> Auth. Helps repair drift for older accounts where Auth lacked phone/email updates.
 */
exports.syncMyAccount = functions.region('us-central1').https.onCall(async (_data, context) => {
  if (!context.auth || !context.auth.uid) {
    throw new functions.https.HttpsError('unauthenticated', 'Sign in required.');
  }

  const uid = String(context.auth.uid);
  const authUser = await AUTH.getUser(uid);

  const userRef = RTDB.ref(`users/${uid}`);
  const snap = await userRef.once('value');
  if (!snap.exists()) {
    const linkedTo = await linkExistingProfile(uid, authUser.phoneNumber);
    if (linkedTo) return { ok: true, linkedTo };
    await userRef.set({
      uid,
      email: authUser.email || '',
      phone: authUser.phoneNumber ? getPhoneTail(authUser.phoneNumber) : '',
      name: authUser.displayName || '',
      profileComplete: false,
      chapterId: DEFAULT_CHAPTER_ID,
      isActive: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      _authSync: { source: 'syncMyAccount', at: admin.database.ServerValue.TIMESTAMP },
    });
    return { ok: true, createdProfile: true };
  }

  const profile = snap.val() || {};
  const nextEmail = normalizeEmail(profile.email);
  const nextPhoneE164 = normalizePhoneE164(profile.phone);
  const nextName = String(profile.name || '').trim();

  const updates = {};
  if (nextEmail && nextEmail !== normalizeEmail(authUser.email)) {
    updates.email = nextEmail;
    updates.emailVerified = true;
  }
  if (nextPhoneE164 && nextPhoneE164 !== String(authUser.phoneNumber || '')) {
    updates.phoneNumber = nextPhoneE164;
  }
  if (nextName && nextName !== String(authUser.displayName || '')) {
    updates.displayName = nextName;
  }

  if (Object.keys(updates).length > 0) {
    await AUTH.updateUser(uid, updates);
  }

  await userRef.child('_authSync').set({
    source: 'syncMyAccount',
    at: admin.database.ServerValue.TIMESTAMP,
  });

  return { ok: true, updatedAuth: Object.keys(updates).length > 0 };
});

/**
 * Auth trigger: ensure RTDB has a user record stub for new Auth accounts.
 * This prevents "Auth exists but RTDB missing" conflicts when users abandon signup mid-way.
 */
/**
 * Admin-created profiles are keyed `u_<timestamp>`, not by the member's Auth uid. When an Auth
 * account's verified phone matches such a profile, record authLinks/{authUid} = profileKey so the
 * app opens that profile and DB rules treat the member as its owner. Clients cannot write authLinks.
 */
async function linkExistingProfile(uid, phoneNumber) {
  if (!phoneNumber) return '';
  const existing = await RTDB.ref(`authLinks/${uid}`).once('value');
  if (existing.exists()) return String(existing.val());
  const key = await findRtdbUidByPhone(phoneNumber, { loginOnly: true });
  if (!key || key === uid) return '';
  await RTDB.ref(`authLinks/${uid}`).set(key);
  return key;
}

exports.onAuthUserCreated = functions.region('us-central1').auth.user().onCreate(async (user) => {
  const uid = user.uid;
  const userRef = RTDB.ref(`users/${uid}`);
  const snap = await userRef.once('value');
  if (snap.exists()) return;
  // An existing profile with this phone: link to it instead of creating an empty duplicate.
  if (await linkExistingProfile(uid, user.phoneNumber)) return;

  await userRef.set({
    uid,
    email: user.email || '',
    phone: user.phoneNumber ? getPhoneTail(user.phoneNumber) : '',
    name: user.displayName || '',
    profileComplete: false,
    chapterId: '',
    isActive: false,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    _authSync: { source: 'auth.onCreate', at: admin.database.ServerValue.TIMESTAMP },
  });
});

/**
 * Auth trigger: remove RTDB profile when an Auth user is deleted.
 */
exports.onAuthUserDeleted = functions.region('us-central1').auth.user().onDelete(async (user) => {
  const uid = user.uid;
  await RTDB.ref(`users/${uid}`).remove();
});

/**
 * RTDB trigger: keep Firebase Auth in sync with the RTDB user profile.
 * - If /users/{uid} is deleted: delete Auth user (if any).
 * - If email/phone/name changes: update Auth user record.
 * - If Auth user is missing but RTDB has a profile: create Auth user with that UID.
 */
exports.onRtdbUserWrite = functions.region('us-central1').database.ref('/users/{uid}').onWrite(async (change, context) => {
  const uid = String(context.params.uid);

  try {
    await syncDirectory(uid, change.before.val(), change.after.val());
  } catch (e) {
    console.error('[onRtdbUserWrite] directory sync failed:', uid, e);
  }

  if (!change.after.exists()) {
    // A linked login keeps working: its profile lives under another key (authLinks), so removing
    // this record (e.g. a duplicate stub) must not delete the member's Auth account.
    if ((await RTDB.ref(`authLinks/${uid}`).once('value')).exists()) return null;
    try {
      await AUTH.deleteUser(uid);
    } catch (e) {
      if (!e || e.code !== 'auth/user-not-found') {
        console.error('[onRtdbUserWrite] deleteUser failed:', uid, e);
      }
    }
    return null;
  }

  const after = change.after.val() || {};
  const before = change.before.exists() ? (change.before.val() || {}) : {};

  // Notify admins when a user completes registration and requires approval.
  try {
    const becameProfileComplete = before.profileComplete !== true && after.profileComplete === true;
    const requiresApproval = after.isActive === false;
    if (becameProfileComplete && requiresApproval) {
      const usersSnap = await RTDB.ref('users').once('value');
      const usersVal = usersSnap.val() || {};
      const adminUids = Object.entries(usersVal)
        .filter(([, user]) => user && (user.role === 'admin' || user.role === 'superadmin'))
        .map(([adminUid]) => adminUid);

      const nowIso = new Date().toISOString();
      const title = 'New registration pending approval';
      const displayName = String(after.name || '').trim() || 'New user';
      const displayEmail = String(after.email || '').trim() || uid;
      const body = `${displayName} (${displayEmail}) is waiting for approval.`;

      const updates = {};
      adminUids.forEach((adminUid) => {
        const key = RTDB.ref('notifications').push().key;
        if (!key) return;
        updates[`notifications/${key}`] = {
          userId: adminUid,
          type: 'system',
          title,
          body,
          data: { kind: 'approval_request', uid, email: displayEmail, name: displayName },
          read: false,
          createdAt: nowIso,
        };
      });
      if (Object.keys(updates).length > 0) {
        await RTDB.ref().update(updates);
      }
    }
  } catch (e) {
    console.error('[onRtdbUserWrite] approval notification failed:', uid, e);
  }

  const nextEmail = normalizeEmail(after.email);
  const prevEmail = normalizeEmail(before.email);
  const nextPhoneE164 = normalizePhoneE164(after.phone);
  const prevPhoneE164 = normalizePhoneE164(before.phone);
  const nextName = String(after.name || '').trim();
  const prevName = String(before.name || '').trim();

  // Auth only mirrors email/phone/name. Skipping other writes (push token, points, _authSync) saves
  // an Auth call per write and stops a failing update from re-triggering itself through _authSync.
  if (change.before.exists() && nextEmail === prevEmail && nextPhoneE164 === prevPhoneE164 && nextName === prevName) {
    return null;
  }

  let userRecord = null;
  try {
    userRecord = await AUTH.getUser(uid);
  } catch (e) {
    if (e && e.code === 'auth/user-not-found') {
      // Create Auth user if RTDB profile exists without Auth account.
      const createPayload = {
        uid,
        ...(nextEmail ? { email: nextEmail, emailVerified: true } : {}),
        ...(nextPhoneE164 ? { phoneNumber: nextPhoneE164 } : {}),
        ...(nextName ? { displayName: nextName } : {}),
      };
      try {
        userRecord = await AUTH.createUser(createPayload);
      } catch (createErr) {
        console.error('[onRtdbUserWrite] createUser failed:', uid, createErr);
        return null;
      }
    } else {
      console.error('[onRtdbUserWrite] getUser failed:', uid, e);
      return null;
    }
  }

  const updates = {};
  if (nextEmail && nextEmail !== normalizeEmail(userRecord.email)) {
    updates.email = nextEmail;
    updates.emailVerified = true;
  }
  if (nextPhoneE164 && nextPhoneE164 !== String(userRecord.phoneNumber || '')) {
    updates.phoneNumber = nextPhoneE164;
  }
  if (nextName && nextName !== String(userRecord.displayName || '')) {
    updates.displayName = nextName;
  }

  if (Object.keys(updates).length === 0) return null;

  try {
    await AUTH.updateUser(uid, updates);
    await change.after.ref.child('_authSync').set({
      source: 'rtdb.onWrite',
      at: admin.database.ServerValue.TIMESTAMP,
    });
  } catch (e) {
    const code = e && typeof e.code === 'string' ? e.code : '';
    console.error('[onRtdbUserWrite] updateUser failed:', uid, code);

    // If admin tries to set an email/phone already used elsewhere, revert the RTDB field to avoid drift.
    const revert = {};
    if (code === 'auth/email-already-exists' && nextEmail && prevEmail) {
      revert.email = prevEmail;
    }
    if (code === 'auth/phone-number-already-exists' && nextPhoneE164 && prevPhoneE164) {
      revert.phone = normalizePhoneDigits(prevPhoneE164).slice(-10);
    }
    await change.after.ref.child('_authSync').set({
      source: 'rtdb.onWrite',
      at: admin.database.ServerValue.TIMESTAMP,
      error: code || 'auth/update-failed',
    });
    if (Object.keys(revert).length > 0) {
      await change.after.ref.update(revert);
    }
  }

  return null;
});


/**
 * RTDB trigger: send push notification via Expo Push API
 * when a new notification is added to /notifications/{notificationId}
 */
exports.sendPushNotification = functions.region('us-central1').database.ref('/notifications/{notificationId}').onCreate(async (snap, context) => {
  const notificationId = context.params.notificationId;
  const data = snap.val();

  if (!data || !data.userId || !data.title) {
    return null;
  }

  try {
    const userSnap = await RTDB.ref(`users/${data.userId}/pushToken`).once('value');
    if (!userSnap.exists()) {
      console.log(`No push token for user ${data.userId}`);
      return null;
    }

    const pushToken = userSnap.val();
    if (!pushToken || !String(pushToken).startsWith('ExponentPushToken[')) {
      console.log(`Invalid push token for user ${data.userId}: ${pushToken}`);
      return null;
    }

    const message = {
      to: pushToken,
      sound: 'default',
      title: data.title,
      body: data.body,
      data: data.data || {},
    };

    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Accept-encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(message),
    });

    const receipt = await response.json();
    console.log(`Push sent to ${data.userId}, response:`, JSON.stringify(receipt));

    // Check if Expo explicitly rejected the push ticket
    let isError = false;
    let errorMessage = '';

    if (receipt && receipt.data) {
      const ticket = Array.isArray(receipt.data) ? receipt.data[0] : receipt.data;
      if (ticket && ticket.status === 'error') {
        isError = true;
        errorMessage = ticket.message || 'Unknown Expo Error';
      }
    } else if (receipt && receipt.errors) {
      isError = true;
      errorMessage = 'Validation error from Expo API';
    }

    if (isError) {
      console.error(`Expo rejected push to ${data.userId}: ${errorMessage}`);
      await snap.ref.update({ pushStatus: 'error', pushError: errorMessage });
    } else {
      await snap.ref.update({ pushStatus: 'sent' });
    }
  } catch (err) {
    console.error(`Error sending push to ${data.userId}:`, err);
    await snap.ref.update({ pushStatus: 'error', pushError: err.message });
  }

  return null;
});

/**
 * Callable: getTodaysBirthdays
 * Returns a lightweight array of users whose birthday is today.
 * Offloads heavy user-collection filtering from the client app.
 */
exports.getTodaysBirthdays = functions.region('us-central1').https.onCall(async (_data, context) => {
  if (!context.auth) throw new functions.https.HttpsError('unauthenticated', 'Sign in required.');
  const snap = await RTDB.ref('users').once('value');
  if (!snap.exists()) return [];

  const users = snap.val() || {};
  const today = new Date();
  const currentMonth = today.getMonth();
  const currentDate = today.getDate();

  const birthdayUsers = [];
  for (const [uid, user] of Object.entries(users)) {
    if (user && user.dateOfBirth) {
      try {
        const dob = new Date(user.dateOfBirth);
        if (dob.getMonth() === currentMonth && dob.getDate() === currentDate) {
          birthdayUsers.push({
            uid,
            name: user.name || '',
            phone: user.phone || '',
            socialLinks: user.socialLinks || {},
            profileImage: user.profileImage || '',
            businessCategory: user.businessCategory || '',
          });
        }
      } catch (err) {
        // Ignore invalid dates
      }
    }
  }

  return birthdayUsers;
});

/**
 * Callable: setPresidentCredentials
 * Body: { targetUid: string, password: string }
 * Sets the password for a given user and emails them their credentials.
 * Only accessible by global admins.
 */
exports.setPresidentCredentials = functions.region('us-central1').https.onCall(async (data, context) => {
  const callerUid = context.auth && context.auth.uid;
  if (!callerUid) {
    throw new functions.https.HttpsError('unauthenticated', 'Must be signed in.');
  }

  const { targetUid, password } = data || {};
  if (!targetUid || !password) {
    throw new functions.https.HttpsError('invalid-argument', 'Missing targetUid or password.');
  }

  if (String(password).length < 8) {
    throw new functions.https.HttpsError('invalid-argument', 'Password must be at least 8 characters.');
  }

  const [callerSnap, targetSnap] = await Promise.all([
    RTDB.ref(`users/${callerUid}`).once('value'),
    RTDB.ref(`users/${targetUid}`).once('value'),
  ]);
  const caller = callerSnap.val() || {};
  const target = targetSnap.val() || {};
  const callerIsSuper = caller.role === 'superadmin';
  const callerIsPresident = caller.leadershipRole === 'president';
  if (caller.role !== 'admin' && !callerIsSuper) {
    throw new functions.https.HttpsError('permission-denied', 'Only admins can perform this action.');
  }
  // Only president accounts can be given credentials here, and never an admin/superadmin unless
  // a superadmin is calling. Presidents are limited to their own chapter.
  if (target.leadershipRole !== 'president') {
    throw new functions.https.HttpsError('permission-denied', 'Credentials can only be set for chapter presidents.');
  }
  if (!callerIsSuper && target.role === 'superadmin') {
    throw new functions.https.HttpsError('permission-denied', 'You cannot change this account\'s password.');
  }
  if (!callerIsSuper && callerIsPresident && target.chapterId !== caller.chapterId) {
    throw new functions.https.HttpsError('permission-denied', 'Presidents can only manage their own chapter.');
  }

  const email = target.email;
  if (!email) {
    throw new functions.https.HttpsError('not-found', 'Target user email not found.');
  }

  // Update Auth password
  try {
    await AUTH.updateUser(targetUid, { password });
  } catch (err) {
    throw new functions.https.HttpsError('internal', `Failed to update password: ${err.message}`);
  }

  // Never email the password in plain text: send a link so the president sets their own.
  const resetLink = await AUTH.generatePasswordResetLink(email);
  await FIRESTORE.collection('mail').add({
    to: email,
    message: {
      subject: 'Welcome! Set up your Chapter President login',
      text: `Congratulations on being chosen as a Chapter President!\n\nYour admin panel login email is: ${email}\n\nChoose your password here:\n${resetLink}\n\nIf you didn't expect this, contact your admin.`,
      html: `<p>Congratulations on being chosen as a Chapter President!</p><p>Your admin panel login email is <strong>${email}</strong>.</p><p><a href="${resetLink}">Choose your password</a></p><p>If you didn't expect this, contact your admin.</p>`,
    },
  });

  return { success: true };
});

/**
 * Scheduled: cleanupIncompleteRegistrations
 * Runs every 12 hours. Removes users from RTDB and Auth that isAbandonedRegistration matches:
 * profileComplete === false, no business name, created over 24 hours ago, not admin/superadmin.
 */
exports.cleanupIncompleteRegistrations = functions
  .region('us-central1')
  .pubsub.schedule('every 12 hours')
  .onRun(async () => {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;

    const snap = await RTDB.ref('users').once('value');
    if (!snap.exists()) return null;

    const users = snap.val() || {};
    const removals = Object.keys(users).filter((uid) => isAbandonedRegistration(users[uid], cutoff));

    for (const uid of removals) {
      try {
        // Delete from RTDB (triggers onRtdbUserWrite which also deletes Auth)
        await RTDB.ref(`users/${uid}`).remove();
      } catch (e) {
        console.error(`[cleanup] Failed to remove RTDB user ${uid}:`, e);
      }
      try {
        // Explicitly delete Auth user as well (belt-and-suspenders)
        await AUTH.deleteUser(uid);
      } catch (e) {
        // Ignore auth/user-not-found (already deleted by trigger)
        if (!e || e.code !== 'auth/user-not-found') {
          console.error(`[cleanup] Failed to delete Auth user ${uid}:`, e);
        }
      }
    }

    if (removals.length > 0) {
      console.log(`[cleanup] Removed ${removals.length} incomplete registrations:`, removals);
    }

    // Same users read, so also repair any drift in the directory and totals.
    try {
      removals.forEach((uid) => { delete users[uid]; });
      const changed = await rebuildDerived(users);
      if (changed) console.log(`[cleanup] Repaired ${changed} directory entries.`);
    } catch (e) {
      console.error('[cleanup] rebuildDerived failed:', e);
    }
    return null;
  });

/**
 * Callable: deleteIncompleteRegistration
 * Allows a user with profileComplete !== true to delete their own
 * incomplete registration so they can re-register from scratch.
 */
exports.deleteIncompleteRegistration = functions
  .region('us-central1')
  .https.onCall(async (data, context) => {
    if (!context.auth || !context.auth.uid) {
      throw new functions.https.HttpsError('unauthenticated', 'Sign in required.');
    }

    const uid = String(context.auth.uid);

    // Verify the user's profile is actually incomplete
    const userSnap = await RTDB.ref(`users/${uid}`).once('value');
    if (userSnap.exists()) {
      const user = userSnap.val();
      if (user.profileComplete === true) {
        throw new functions.https.HttpsError(
          'failed-precondition',
          'Cannot restart: registration is already complete.'
        );
      }
      // Remove RTDB record
      await RTDB.ref(`users/${uid}`).remove();
    }

    // Delete Auth user
    try {
      await AUTH.deleteUser(uid);
    } catch (e) {
      if (!e || e.code !== 'auth/user-not-found') {
        throw new functions.https.HttpsError('internal', 'Failed to delete auth account.');
      }
    }

    return { success: true };
  });

/** Keeps the dashboard totals current whenever a business record is added, changed or removed. */
const { SHARED, OWNED, buildAccountDeletion } = require('./lib/accountDeletion');

/**
 * Callable: deleteMyAccount
 * A member permanently deletes their own account (App Store guideline 5.1.1(v)). Their profile, asks,
 * notifications and uploads are removed; records shared with other members stay without their name.
 */
exports.deleteMyAccount = functions
  .region('us-central1')
  .runWith({ timeoutSeconds: 300, memory: '512MB' })
  .https.onCall(async (_data, context) => {
    if (!context.auth || !context.auth.uid) {
      throw new functions.https.HttpsError('unauthenticated', 'Sign in required.');
    }
    const uid = String(context.auth.uid);
    const val = async (path) => (await RTDB.ref(path).once('value')).val();

    const links = (await val('authLinks')) || {};
    const key = String(links[uid] || uid);
    const uids = Array.from(new Set([uid, key, ...Object.keys(links).filter((a) => links[a] === key)]));
    const profile = (await val(`users/${key}`)) || {};
    if (profile.role === 'admin' || profile.role === 'superadmin') {
      throw new functions.https.HttpsError(
        'failed-precondition',
        'Admin accounts cannot be deleted here. Ask another admin to remove your admin role first.',
      );
    }

    // Files first: if this fails nothing else is lost and the member can try again.
    for (const name of ['bbcn-networking.firebasestorage.app', 'bbcn-networking.appspot.com']) {
      for (const id of uids) {
        try {
          await admin.storage().bucket(name).deleteFiles({ prefix: `profiles/${id}/` });
        } catch (e) {
          if (!e || e.code !== 404) throw e; // the client uploads to whichever bucket exists
        }
      }
    }

    const db = {};
    const paths = new Set([...Object.keys(SHARED), ...Object.keys(OWNED), 'wallets', 'walletNotes']);
    await Promise.all([...paths].map(async (path) => { db[path] = await val(path); }));
    await RTDB.ref().update(buildAccountDeletion(db, uids, profile));
    if (profile.email) {
      await FIRESTORE.collection('emailOtps').doc(sanitizeEmailForDocId(profile.email)).delete();
    }
    for (const id of uids) {
      try {
        await AUTH.deleteUser(id);
      } catch (e) {
        if (!e || e.code !== 'auth/user-not-found') throw e;
      }
    }
    return { success: true };
  });

exports.onBusinessWriteStats = functions.region('us-central1').database.ref('/business/{businessId}').onWrite(async () => {
  await writeBusinessStats();
  return null;
});

exports.onBusinessApproved = functions.database.ref('/business/{businessId}').onUpdate(async (change, context) => {
  const before = change.before.val();
  const after = change.after.val();

  if (after.status === 'approved' && before.status !== 'approved' && after.type === 'ask_board' && after.askId) {
    const askId = after.askId;
    console.log('Business approved, closing ask:', askId);

    await RTDB.ref(`asks/${askId}`).update({ status: 'closed' });

    const refsSnap = await RTDB.ref('referrals').orderByChild('askId').equalTo(askId).once('value');
    const refs = refsSnap.val() || {};

    const updates = {};
    for (const refId of Object.keys(refs)) {
      if (refs[refId].status === 'pending' || refs[refId].status === 'contacted') {
        updates[`referrals/${refId}/status`] = 'lost';
      }
    }

    if (Object.keys(updates).length > 0) {
      console.log('Marking referrals as lost:', updates);
      await RTDB.ref().update(updates);
    }
  }
});

/**
 * Scheduled Cloud Function: Automated Event Reminders (Item 28)
 * Checks events every 5 minutes and dispatches notifications at:
 * 24 hours, 12 hours, 6 hours, 3 hours, 1 hour, 30 minutes, 15 minutes before start.
 */
exports.checkEventReminders = functions.pubsub.schedule('every 5 minutes').onRun(async (_context) => {
  const REMINDER_WINDOWS = [
    { key: '24h', label: 'in 24 Hours', ms: 24 * 60 * 60 * 1000, tol: 35 * 60 * 1000 },
    { key: '12h', label: 'in 12 Hours', ms: 12 * 60 * 60 * 1000, tol: 30 * 60 * 1000 },
    { key: '6h', label: 'in 6 Hours', ms: 6 * 60 * 60 * 1000, tol: 25 * 60 * 1000 },
    { key: '3h', label: 'in 3 Hours', ms: 3 * 60 * 60 * 1000, tol: 20 * 60 * 1000 },
    { key: '1h', label: 'in 1 Hour', ms: 1 * 60 * 60 * 1000, tol: 15 * 60 * 1000 },
    { key: '30m', label: 'in 30 Minutes', ms: 30 * 60 * 1000, tol: 10 * 60 * 1000 },
    { key: '15m', label: 'in 15 Minutes', ms: 15 * 60 * 1000, tol: 10 * 60 * 1000 },
  ];

  try {
    // Runs 288x/day: read only events dated yesterday..+2 days (reminders look 24h ahead), and
    // users only when a reminder actually goes out. Reading whole nodes blew the download quota.
    const now = Date.now();
    const day = (offsetDays) => new Date(now + offsetDays * 86400000).toISOString().slice(0, 10);
    const eventsSnap = await RTDB.ref('events').orderByChild('date')
      .startAt(day(-1)).endAt(`${day(2)}`).once('value');
    if (!eventsSnap.exists()) return null;

    const events = eventsSnap.val() || {};
    let allUsers = null;
    const loadUsers = async () => {
      if (!allUsers) {
        const users = (await RTDB.ref('users').once('value')).val() || {};
        allUsers = Object.keys(users).map((uid) => ({ ...users[uid], uid }));
      }
      return allUsers;
    };

    const updates = {};
    const notifTime = new Date().toISOString();

    for (const [eventId, ev] of Object.entries(events)) {
      if (!ev || ev.status === 'pending' || ev.status === 'cancelled' || !ev.date) continue;

      // Parse start time
      const dateStr = ev.date.includes('T') ? ev.date.split('T')[0] : ev.date;
      const parts = dateStr.split('-');
      if (parts.length !== 3) continue;

      // Event times are entered in IST; the server runs in UTC.
      let hours = 9;
      let mins = 0;
      if (ev.time) {
        const match = ev.time.match(/(\d+):(\d+)\s*(AM|PM)?/i);
        if (match) {
          hours = parseInt(match[1], 10);
          mins = parseInt(match[2], 10);
          const ampm = match[3] ? match[3].toUpperCase() : null;
          if (ampm === 'PM' && hours < 12) hours += 12;
          if (ampm === 'AM' && hours === 12) hours = 0;
        }
      }
      const IST_OFFSET_MS = 330 * 60 * 1000;
      const startTime =
        Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), hours, mins) - IST_OFFSET_MS;
      const timeUntil = startTime - now;
      if (timeUntil < 0) continue;

      const remindersSent = ev.remindersSent || {};

      for (const win of REMINDER_WINDOWS) {
        const inWindow = timeUntil <= win.ms && timeUntil > win.ms - win.tol;
        if (inWindow && !remindersSent[win.key]) {
          await loadUsers(); // before the claim, so a failed read doesn't burn the reminder
          // Claim atomically so the app-side reminder check can't send the same batch.
          const claim = await RTDB.ref(`events/${eventId}/remindersSent/${win.key}`)
            .transaction((current) => (current ? undefined : true));
          if (!claim.committed) continue;
          const targetChapterIds = ev.chapterIds && ev.chapterIds.length > 0
            ? ev.chapterIds
            : ev.chapterId
            ? [ev.chapterId]
            : ['all'];

          const isUniversal = targetChapterIds.includes('all');
          const recipients = allUsers.filter((u) => {
            if (u.isActive === false) return false;
            if (isUniversal) return true;
            return u.chapterId && targetChapterIds.includes(u.chapterId);
          });

          for (const recipient of recipients) {
            const notifKey = RTDB.ref('notifications').push().key;
            if (notifKey) {
              updates[`notifications/${notifKey}`] = {
                id: notifKey,
                userId: recipient.uid,
                type: 'event',
                title: `Reminder: ${ev.title} ${win.label}!`,
                body: `${ev.title} starts ${win.label.toLowerCase()} at ${ev.location || 'BBC'}. Please be prepared!`,
                data: { eventId, screen: 'EventDetail' },
                read: false,
                createdAt: notifTime,
              };
            }
          }

        }
      }
    }

    if (Object.keys(updates).length > 0) {
      await RTDB.ref().update(updates);
      console.log(`[checkEventReminders] Dispatched ${Object.keys(updates).length} updates/notifications.`);
    }

    return null;
  } catch (err) {
    console.error('[checkEventReminders] Error:', err);
    return null;
  }
});


// ── Tournament scoring & elimination (server is the only writer of points) ──────────────────
// The scoring rules live in src/services/firebase/scoringEngine.ts; functions/engine is its
// compiled copy (npm run build:engine). Clients only compute scores for display.
const { computeTournamentScores, isTeamInTournament, LEGACY_TOURNAMENT_ID } = require('./engine/scoringEngine');
const { pickEliminations } = require('./lib/elimination');

const SCORE_PATHS = {
  teams: 'gameTeams', users: 'users', meetings: 'meetings', business1: 'business',
  business2: 'businesses', referrals: 'referrals', visitors: 'visitorInvites', events: 'events',
  twists: 'gameTwistEntries', misc: 'gameMiscPoints', tourney: 'gameTournaments',
};

async function recalculateAndWriteScores() {
  const keys = Object.keys(SCORE_PATHS);
  const snaps = await Promise.all(keys.map((k) => RTDB.ref(SCORE_PATHS[k]).once('value')));
  const raw = {};
  keys.forEach((k, i) => { raw[k] = snaps[i].val() || {}; });
  const { updates } = computeTournamentScores(raw, Date.now());
  if (Object.keys(updates).length > 0) await RTDB.ref().update(updates);
  return Object.keys(updates).length;
}

async function requireAdmin(context) {
  const uid = context.auth && context.auth.uid;
  if (!uid) throw new functions.https.HttpsError('unauthenticated', 'Sign in required.');
  const role = (await RTDB.ref(`users/${uid}/role`).once('value')).val();
  if (role !== 'admin' && role !== 'superadmin') {
    throw new functions.https.HttpsError('permission-denied', 'Only admins can perform this action.');
  }
  return uid;
}

/**
 * Team elimination or deletion: members are dealt round-robin into `survivors` and each keeps their
 * original join date, so all their activity (and its points) counts for the team they move to.
 * Only the team's own bonus (not tied to any member) is split among the receiving teams.
 */
async function moveMembersWithPoints(team, survivors, updates) {
  const members = Array.from(new Set(team.memberUids || []));
  const distributed = [];
  if (!survivors.length) {
    members.forEach((uid) => {
      updates[`users/${uid}/gameTeamId`] = null;
      updates[`users/${uid}/gameJoinedAt`] = null;
    });
    return { pointsPerTeam: 0, distributed };
  }
  const joinedAt = {};
  await Promise.all(members.map(async (uid) => {
    const own = (await RTDB.ref(`users/${uid}/gameJoinedAt`).once('value')).val();
    joinedAt[uid] = own || (team.memberJoinedAt && team.memberJoinedAt[uid]) || team.createdAt || new Date().toISOString();
  }));
  const receiving = new Set();
  survivors.forEach((t, index) => {
    const roster = [...(t.memberUids || [])];
    members.forEach((uid, i) => {
      if (i % survivors.length !== index) return;
      if (!roster.includes(uid)) roster.push(uid);
      receiving.add(t.id);
      distributed.push({ memberUid: uid, targetTeamId: t.id, targetTeamName: t.name });
      updates[`users/${uid}/gameTeamId`] = t.id;
      updates[`users/${uid}/gameJoinedAt`] = joinedAt[uid];
      updates[`gameTeams/${t.id}/memberJoinedAt/${uid}`] = joinedAt[uid];
    });
    updates[`gameTeams/${t.id}/memberUids`] = roster;
  });
  const bonus = Math.max(0, Number(team.eliminationBonus) || 0);
  const bonusPerTeam = receiving.size ? Math.floor(bonus / receiving.size) : 0;
  if (bonusPerTeam > 0) {
    survivors.filter((t) => receiving.has(t.id)).forEach((t) => {
      updates[`gameTeams/${t.id}/eliminationBonus`] = (t.eliminationBonus || 0) + bonusPerTeam;
    });
  }
  return { pointsPerTeam: bonusPerTeam, distributed };
}

async function loadTeams() {
  const val = (await RTDB.ref('gameTeams').once('value')).val() || {};
  return Object.keys(val).map((id) => ({ ...val[id], id }));
}

/** Eliminates the lowest active team of each chapter if the tournament deadline has passed. Lock is atomic. */
async function processEliminationIfDue(tournamentId) {
  const tRef = RTDB.ref(`gameTournaments/${tournamentId}`);
  const tourney = (await tRef.once('value')).val();
  if (!tourney || tourney.status !== 'active' || !tourney.weeklyEliminationDeadline) return null;
  if (Date.now() < new Date(tourney.weeklyEliminationDeadline).getTime()) return null;

  const lock = await tRef.child('eliminationLock').transaction((cur) => (cur ? undefined : true));
  if (!lock.committed) return null;
  try {
    const fresh = (await tRef.child('weeklyEliminationDeadline').once('value')).val();
    if (!fresh || Date.now() < new Date(fresh).getTime()) return null;

    await recalculateAndWriteScores(); // eliminate on current totals
    // Only this tournament's teams compete (legacy teams without tournamentId belong to the legacy cup only).
    const rounds = pickEliminations((await loadTeams()).filter((t) => isTeamInTournament(t, tournamentId)));
    if (!rounds.length) return null;

    const now = new Date().toISOString();
    const names = rounds.map((r) => r.eliminated.name).join(', ');
    const updates = {
      // Clear the deadline so elimination only occurs when admin sets a new custom deadline (no auto weekly cycle)
      [`gameTournaments/${tournamentId}/weeklyEliminationDeadline`]: null,
      [`gameTournaments/${tournamentId}/lastEliminatedTeamName`]: names,
      [`gameTournaments/${tournamentId}/lastEliminatedAt`]: now,
    };
    // One team per chapter; its members move to that chapter's surviving teams and take their points along.
    for (const { eliminated, survivors } of rounds) {
      updates[`gameTeams/${eliminated.id}/isEliminated`] = true;
      updates[`gameTeams/${eliminated.id}/eliminatedAt`] = now;
      updates[`gameTeams/${eliminated.id}/memberUids`] = [];
      // Kept on the eliminated team so admins can see who went where and with how many points.
      const moved = (await moveMembersWithPoints(eliminated, survivors, updates)).distributed;
      await Promise.all(moved.map(async (m) => {
        m.points = Number((await RTDB.ref(`users/${m.memberUid}/gamePoints`).once('value')).val()) || 0;
      }));
      updates[`gameTeams/${eliminated.id}/movedMembers`] = moved;
    }
    await RTDB.ref().update(updates);
    return names;
  } finally {
    await tRef.child('eliminationLock').remove();
  }
}

async function runTournamentCycle() {
  const tourneys = (await RTDB.ref('gameTournaments').once('value')).val() || {};
  const eliminated = [];
  for (const [id, t] of Object.entries(tourneys)) {
    if (t && t.status === 'active') {
      const name = await processEliminationIfDue(id);
      if (name) eliminated.push(name);
    }
  }
  const changed = await recalculateAndWriteScores();
  return { eliminated, changed };
}

// Every run downloads ~the whole DB to recompute scores; every 5 minutes cost ~0.6 GB/day.
exports.tournamentCycle = functions.pubsub.schedule('every 30 minutes').onRun(async () => {
  try {
    const res = await runTournamentCycle();
    if (res.eliminated.length || res.changed) console.log('[tournamentCycle]', JSON.stringify(res));
  } catch (err) {
    console.error('[tournamentCycle] Error:', err);
  }
  return null;
});

/**
 * The native app signs in with @react-native-firebase, but reads the database and calls functions
 * through the JS SDK, which DB rules require to be signed in too. Swaps a verified native ID token
 * for a custom token for the same uid (no extra privilege).
 */
exports.getJsAuthToken = functions.region('us-central1').https.onCall(async (data) => {
  const idToken = data && typeof data.idToken === 'string' ? data.idToken : '';
  if (!idToken) throw new functions.https.HttpsError('invalid-argument', 'idToken is required.');
  let decoded;
  try {
    decoded = await AUTH.verifyIdToken(idToken, true);
  } catch {
    throw new functions.https.HttpsError('unauthenticated', 'Session expired. Please sign in again.');
  }
  return { token: await AUTH.createCustomToken(decoded.uid) };
});

/** Admin "sync now": runs a due elimination and rewrites scores immediately. */
exports.recalculateScores = functions.region('us-central1').https.onCall(async (_data, context) => {
  await requireAdmin(context);
  return runTournamentCycle();
});

/**
 * Admin: delete a team. By default its members and points are redistributed across the active teams of
 * the same tournament; with { redistribute: false } members become unassigned and its points are dropped.
 */
exports.deleteTeamAndRedistribute = functions.region('us-central1').https.onCall(async (data, context) => {
  await requireAdmin(context);
  const teamId = data && data.teamId ? String(data.teamId) : '';
  const teams = await loadTeams();
  const team = teams.find((t) => t.id === teamId);
  if (!team) throw new functions.https.HttpsError('not-found', 'Team not found.');
  const redistribute = !(data && data.redistribute === false);
  const teamTournId = team.tournamentId || LEGACY_TOURNAMENT_ID;
  const survivors = redistribute
    ? teams.filter((t) => t.id !== teamId && !t.isEliminated && isTeamInTournament(t, teamTournId))
    : [];
  const updates = { [`gameTeams/${teamId}`]: null };
  if (team.sponsorUid && !(team.memberUids || []).includes(team.sponsorUid)) {
    updates[`users/${team.sponsorUid}/gameTeamId`] = null;
  }
  // Deletion (unlike elimination): points travel with each member to the team they join.
  const { pointsPerTeam, distributed } = await moveMembersWithPoints(team, survivors, updates);
  await RTDB.ref().update(updates);
  await recalculateAndWriteScores();
  return {
    deletedTeam: { id: team.id, name: team.name },
    survivingTeams: survivors.map((t) => ({ id: t.id, name: t.name })),
    distributedMembers: distributed,
    pointsPerTeam,
  };
});


const { findDuplicateStubs, findReversedAskReferrals, isAbandonedRegistration } = require('./lib/duplicateStubs');

/**
 * Admin: links members stuck on an empty duplicate profile to their real one.
 * { dryRun: true } only lists matches. Otherwise each stub is linked first, then removed.
 */
exports.repairDuplicateProfiles = functions.region('us-central1').https.onCall(async (data, context) => {
  await requireAdmin(context);
  const [usersSnap, referralsSnap, asksSnap] = await Promise.all([
    RTDB.ref('users').once('value'), RTDB.ref('referrals').once('value'), RTDB.ref('asks').once('value'),
  ]);
  const users = usersSnap.val() || {};
  const matches = findDuplicateStubs(users);
  const referralFixes = findReversedAskReferrals(referralsSnap.val() || {}, asksSnap.val() || {});
  if (data && data.dryRun) return { dryRun: true, matches, referralFixes: referralFixes.length };

  // Old ask-board referrals stored giver and receiver backwards; put them right.
  const refUpdates = {};
  referralFixes.forEach((f) => {
    Object.entries(f.update).forEach(([k, v]) => { refUpdates[`referrals/${f.id}/${k}`] = v; });
  });
  if (Object.keys(refUpdates).length) await RTDB.ref().update(refUpdates);

  const repaired = [];
  for (const m of matches) {
    // The stub key is the member's Auth uid (stubs are created under it); verify before linking.
    try {
      await AUTH.getUser(m.stubKey);
    } catch (e) {
      continue;
    }
    await RTDB.ref(`authLinks/${m.stubKey}`).set(m.realKey); // link first: the delete trigger checks it
    await RTDB.ref(`users/${m.stubKey}`).remove();
    repaired.push(m);
  }
  return { dryRun: false, matches: repaired, referralFixes: referralFixes.length };
});

// ---------- Wallet: balances change only here, never from a client (database rules deny it) ----------
const { balanceOf, money, buildTopUp, reviewTopUp, creditMember, debitMember, answerEvent } = require('./lib/wallet');

/** The signed-in member's profile key (admin-created profiles are linked through authLinks). */
async function requireActiveMember(context) {
  const authUid = context.auth && context.auth.uid;
  if (!authUid) throw new functions.https.HttpsError('unauthenticated', 'Sign in required.');
  const uid = String((await RTDB.ref(`authLinks/${authUid}`).once('value')).val() || authUid);
  const user = (await RTDB.ref(`users/${uid}`).once('value')).val();
  if (!user || user.isActive === false) {
    throw new functions.https.HttpsError('permission-denied', 'Your account is not active.');
  }
  return uid;
}

/** Ids from clients become database paths: refuse anything that could reach another node. */
function requireKey(value, name) {
  if (typeof value !== 'string' || !/^[^.#$[\]/\s]{1,200}$/.test(value)) {
    throw new functions.https.HttpsError('invalid-argument', `${name} is required.`);
  }
  return value;
}

/** Member: ask for a wallet top-up; it waits as pending until an admin reviews it. */
exports.requestTopUp = functions.region('us-central1').https.onCall(async (data, context) => {
  const uid = await requireActiveMember(context);
  let topUp;
  try {
    topUp = buildTopUp(data, new Date().toISOString());
  } catch (e) {
    throw new functions.https.HttpsError('invalid-argument', e.message);
  }
  const ref = RTDB.ref(`wallets/${uid}/topUps`).push();
  await ref.set(topUp);
  return { id: ref.key };
});

/** A main admin, not a chapter president. */
async function requireMainAdmin(context) {
  const by = await requireAdmin(context);
  const admin = (await RTDB.ref(`users/${by}`).once('value')).val() || {};
  if (admin.role !== 'superadmin' && admin.leadershipRole === 'president') {
    throw new functions.https.HttpsError('permission-denied', 'Only main admins can do this.');
  }
  return by;
}

async function notifyWallet(uid, title, body) {
  try {
    await RTDB.ref('notifications').push({ userId: uid, type: 'system', title, body, read: false, createdAt: new Date().toISOString() });
  } catch (e) {
    console.error('wallet notification failed', e); // the money is already recorded
  }
}

/** Main admin: approve or reject a top-up. */
exports.reviewTopUp = functions.region('us-central1').https.onCall(async (data, context) => {
  const by = await requireMainAdmin(context);
  const uid = requireKey(data && data.uid, 'uid');
  const topUpId = requireKey(data && data.topUpId, 'topUpId');
  if (typeof data.approve !== 'boolean') throw new functions.https.HttpsError('invalid-argument', 'approve is required.');
  const reason = String(data.reason || '').trim().slice(0, 300);

  // Always return a value: the first run may see a null cache, and only the last run is committed.
  let outcome;
  await RTDB.ref(`wallets/${uid}`).transaction((current) => {
    outcome = reviewTopUp(current, { topUpId, approve: data.approve, reason, by, now: new Date().toISOString() });
    return outcome.wallet;
  });
  if (outcome.result === 'not_found') throw new functions.https.HttpsError('not-found', 'Top-up not found.');
  if (outcome.result === 'already_reviewed') {
    throw new functions.https.HttpsError('failed-precondition', 'This top-up was already reviewed.');
  }

  const amount = `₹${outcome.topUp.amount}`;
  await notifyWallet(
    uid,
    data.approve ? 'Wallet recharged' : 'Top-up not approved',
    data.approve
      ? `${amount} was added. Your balance is ₹${balanceOf(outcome.wallet)}.`
      : `Your ${amount} top-up was rejected.${reason ? ` Reason: ${reason}` : ''}`,
  );
  return { result: outcome.result, balance: balanceOf(outcome.wallet) };
});

/**
 * Main admin: member balance income or member expense. Records it in financialLedger/{id}, then credits
 * `amount` to each member as an approved top-up, or deducts it. Calling again with the same id finishes
 * a save that was cut short and never changes a wallet twice.
 */
const memberEntry = (type) => functions.region('us-central1').https.onCall(async (data, context) => {
  const by = await requireMainAdmin(context);
  const id = requireKey(data && data.id, 'id');
  const bad = (message) => new functions.https.HttpsError('invalid-argument', message);
  const memberIds = [...new Set(Array.isArray(data.memberIds) ? data.memberIds : [])].map((uid) => requireKey(uid, 'memberIds'));
  if (!memberIds.length || memberIds.length > 1000) throw bad('Select at least one member.');
  const date = String(data.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw bad('Choose a date.');
  const now = new Date().toISOString();
  let topUp;
  try {
    topUp = buildTopUp(data, now, { byAdmin: true });
  } catch (e) {
    throw bad(e.message);
  }
  const users = await Promise.all(memberIds.map((uid) => RTDB.ref(`users/${uid}`).once('value')));
  if (users.some((u) => !u.exists())) throw bad('A selected member no longer exists. Refresh and try again.');

  const entry = {
    type,
    category: type === 'income' ? 'member_balance' : 'member_expense',
    memberIds: Object.fromEntries(memberIds.map((uid) => [uid, true])),
    method: topUp.method,
    amount: money(topUp.amount * memberIds.length),
    date,
    remarks: String(data.remarks || '').trim().slice(0, 500),
    credited: true,
    createdAt: now,
    createdBy: by,
  };
  if (topUp.proofUrl) entry.proofUrl = topUp.proofUrl;
  const saved = (await RTDB.ref(`financialLedger/${id}`).transaction((current) => current || entry)).snapshot.val();
  const same = saved.credited === true && saved.type === type && saved.amount === entry.amount && saved.method === entry.method
    && Object.keys(saved.memberIds || {}).sort().join() === [...memberIds].sort().join();
  if (!same) throw new functions.https.HttpsError('failed-precondition', 'This entry was already saved with other details. Close this form and check the list.');

  await Promise.all(memberIds.map(async (uid) => {
    let outcome;
    await RTDB.ref(`wallets/${uid}`).transaction((current) => {
      outcome = type === 'income'
        ? creditMember(current, { topUpId: id, topUp, by, now })
        : debitMember(current, { id, amount: topUp.amount, now });
      return outcome.wallet;
    });
    if (outcome.result === 'approved') {
      await notifyWallet(uid, 'Wallet recharged', `₹${topUp.amount} was added. Your balance is ₹${balanceOf(outcome.wallet)}.`);
    } else if (outcome.result === 'deducted') {
      await notifyWallet(uid, 'Wallet deduction', `₹${topUp.amount} was deducted. Your balance is ₹${balanceOf(outcome.wallet)}.`);
    }
  }));
  return { id };
});
exports.addMemberIncome = memberEntry('income');
exports.addMemberExpense = memberEntry('expense');

/**
 * Member: answer an event that involves the wallet (a mandatory fee, or any event while in debt).
 * The fee is charged once per event for any answer, declining included, and never refunded;
 * database rules refuse a direct answer to mandatory-fee events.
 */
exports.respondToPaidEvent = functions.region('us-central1').https.onCall(async (data, context) => {
  const uid = await requireActiveMember(context);
  const eventId = requireKey(data && data.eventId, 'eventId');
  const status = data.status;
  if (!['attending', 'not_attending', 'substituted'].includes(status)) {
    throw new functions.https.HttpsError('invalid-argument', 'status is required.');
  }
  const eventRef = RTDB.ref(`events/${eventId}`);
  const event = (await eventRef.once('value')).val();
  if (!event) throw new functions.https.HttpsError('not-found', 'Event not found.');

  const now = new Date().toISOString();
  const previous = (event.attendanceDetails && event.attendanceDetails[uid]) || {};
  const detail = { status, updatedAt: now };
  // Keep the count when the answer changes, or switching answers would reset the limit.
  if (previous.substitutionCount) detail.substitutionCount = previous.substitutionCount;
  if (status === 'substituted') {
    detail.substituteName = String(data.substituteName || '').trim().slice(0, 100);
    detail.substitutePhone = String(data.substitutePhone || '').replace(/\D/g, '').slice(0, 15);
    detail.substitutionCount = (previous.substitutionCount || 0) + 1;
    if (!detail.substituteName || detail.substitutePhone.length < 10) {
      throw new functions.https.HttpsError('invalid-argument', 'Substitute name and phone are required.');
    }
    if (detail.substitutionCount > 2) {
      throw new functions.https.HttpsError('failed-precondition', 'No substitutions left for this event.');
    }
  }

  const today = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10); // IST
  if (['pending', 'rejected', 'cancelled'].includes(event.status) || String(event.date || '').slice(0, 10) < today) {
    throw new functions.https.HttpsError('failed-precondition', 'This event is not open for responses.');
  }
  const fee = event.feeMandatory === true ? money(event.feeAmount || 0) : 0;
  let outcome;
  await RTDB.ref(`wallets/${uid}`).transaction((current) => {
    outcome = answerEvent(current, { eventId, eventTitle: String(event.title || ''), fee, declined: status === 'not_attending', now });
    return outcome.wallet;
  });
  if (outcome.result !== 'ok') return { result: outcome.result, balance: balanceOf(outcome.wallet), fee };

  // If this part fails after the charge, answering again costs nothing: the fee is already in the ledger.
  await eventRef.child('attendees').transaction((current) => {
    const list = Object.values(current || {}).filter((id) => id && id !== uid);
    return status === 'attending' ? [...list, uid] : list;
  });
  await eventRef.update({ [`attendanceDetails/${uid}`]: detail, updatedAt: now });
  return { result: 'saved' };
});
