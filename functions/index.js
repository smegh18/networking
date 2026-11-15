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

const MAX_OTP_ATTEMPTS = 5;
const MAX_PIN_FAILURES = 5;
const PIN_LOCK_MS = 15 * 60 * 1000;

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
 * Callable: verifyEmailOtp
 * Body: { email: string, code: string }
 * Verifies the OTP, then gets or creates the Firebase Auth user by email and returns a custom token.
 */
exports.verifyEmailOtp = functions.region('us-central1').https.onCall(async (data, context) => {
  const email = (data && data.email) ? String(data.email).trim().toLowerCase() : '';
  const code = (data && data.code) ? String(data.code).trim().replace(/\D/g, '') : '';
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new functions.https.HttpsError('invalid-argument', 'Valid email is required.');
  }
  if (code.length !== OTP_LENGTH) {
    throw new functions.https.HttpsError('invalid-argument', 'Invalid or expired code.');
  }

  const docId = sanitizeEmailForDocId(email);
  const otpRef = FIRESTORE.collection('emailOtps').doc(docId);
  await checkEmailOtp(otpRef, code);
  await otpRef.delete();

  // If a profile already exists in RTDB for this email, prefer that UID so Auth + RTDB stay aligned.
  const rtdbUid = await findRtdbUidByEmail(email, { loginOnly: true });

  let uid = '';
  if (rtdbUid) {
    uid = rtdbUid;
    try {
      const record = await AUTH.getUser(uid);
      if (!record.email) {
        await AUTH.updateUser(uid, { email, emailVerified: true });
      }
    } catch (e) {
      if (e && e.code === 'auth/user-not-found') {
        await AUTH.createUser({ uid, email, emailVerified: true });
      } else {
        throw new functions.https.HttpsError('internal', 'Auth error.');
      }
    }
  } else {
    try {
      const userRecord = await AUTH.getUserByEmail(email);
      uid = userRecord.uid;
    } catch (e) {
      if (e && e.code === 'auth/user-not-found') {
        const newUser = await AUTH.createUser({ email, emailVerified: true });
        uid = newUser.uid;
      } else {
        throw new functions.https.HttpsError('internal', 'Auth error.');
      }
    }
  }

  const token = await AUTH.createCustomToken(uid);
  return { token };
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

  const rtdbEmailUid = email ? await findRtdbUidByEmail(email) : '';
  const rtdbPhoneUid = phoneTail ? await findRtdbUidByPhone(phoneTail) : '';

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
 * Callable: setPin
 * Body: { pin: string }
 * Sets a 4-digit PIN for the currently authenticated user.
 */
exports.setPin = functions.region('us-central1').https.onCall(async (data, context) => {
  const uid = context.auth && context.auth.uid;
  if (!uid) throw new functions.https.HttpsError('unauthenticated', 'User must be authenticated to set a PIN.');

  const pin = data && data.pin ? String(data.pin) : '';
  if (!pin || pin.length !== 4) throw new functions.https.HttpsError('invalid-argument', 'PIN must be 4 digits.');

  if (!/^\d{4}$/.test(pin)) throw new functions.https.HttpsError('invalid-argument', 'PIN must be 4 digits.');

  // Salted scrypt hash stored in Firestore, which clients cannot read (firestore.rules denies all).
  // The old sha256(pin+uid) in world-readable RTDB could be cracked offline or overwritten.
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pin, salt, 32).toString('hex');
  await FIRESTORE.collection('pinHashes').doc(uid).set({ salt, hash, updatedAt: Date.now() });
  await FIRESTORE.collection('pinAttempts').doc(uid).delete();
  await RTDB.ref(`users/${uid}`).update({ pinHash: null, hasPinSetup: true });

  return { success: true };
});

/**
 * Callable: loginWithPin
 * Body: { phone: string, pin: string }
 * Verifies the PIN for a phone number and returns a Custom Auth Token.
 */
exports.loginWithPin = functions.region('us-central1').https.onCall(async (data) => {
  const phone = data && data.phone ? String(data.phone) : '';
  const pin = data && data.pin ? String(data.pin) : '';
  const phoneTail = getPhoneTail(phone);

  if (!phoneTail || !pin || pin.length !== 4) {
    throw new functions.https.HttpsError('invalid-argument', 'Phone and 4-digit PIN are required.');
  }

  const uid = await findRtdbUidByPhone(phoneTail, { loginOnly: true });
  if (!uid) {
    throw new functions.https.HttpsError('not-found', 'User not found for this phone number.');
  }

  // Lock out after repeated failures: a 4-digit PIN has only 10,000 values.
  const attemptsRef = FIRESTORE.collection('pinAttempts').doc(uid);
  const attemptsSnap = await attemptsRef.get();
  const { failures = 0, lockedUntil = 0 } = attemptsSnap.exists ? attemptsSnap.data() : {};
  if (lockedUntil > Date.now()) {
    throw new functions.https.HttpsError('resource-exhausted', 'Too many wrong PINs. Try again in 15 minutes or sign in with OTP.');
  }

  // Legacy RTDB hashes are ignored on purpose: anyone could have written them. Those users set a new PIN.
  const pinSnap = await FIRESTORE.collection('pinHashes').doc(uid).get();
  if (!pinSnap.exists) {
    throw new functions.https.HttpsError('failed-precondition', 'No PIN is setup for this account.');
  }
  const { salt, hash } = pinSnap.data();
  const computed = crypto.scryptSync(pin, salt, 32);
  const stored = Buffer.from(hash, 'hex');
  if (stored.length !== computed.length || !crypto.timingSafeEqual(stored, computed)) {
    const nextFailures = failures + 1;
    await attemptsRef.set(
      nextFailures >= MAX_PIN_FAILURES
        ? { failures: 0, lockedUntil: Date.now() + PIN_LOCK_MS }
        : { failures: nextFailures, lockedUntil: 0 },
    );
    throw new functions.https.HttpsError('unauthenticated', 'Invalid PIN.');
  }
  await attemptsRef.delete();

  try {
    const customToken = await AUTH.createCustomToken(uid);
    return { customToken };
  } catch (error) {
    console.error('[loginWithPin] Error creating custom token:', error);
    throw new functions.https.HttpsError('internal', 'Failed to generate authentication token.');
  }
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
      isActive: true,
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
exports.getTodaysBirthdays = functions.region('us-central1').https.onCall(async () => {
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
 * Runs every 12 hours. Removes users from RTDB and Auth who:
 * - Have profileComplete !== true
 * - Were created more than 1 hour ago
 * - Are not admin/superadmin
 */
exports.cleanupIncompleteRegistrations = functions
  .region('us-central1')
  .pubsub.schedule('every 12 hours')
  .onRun(async () => {
    const ONE_HOUR_MS = 60 * 60 * 1000;
    const cutoff = Date.now() - ONE_HOUR_MS;

    const snap = await RTDB.ref('users').once('value');
    if (!snap.exists()) return null;

    const users = snap.val() || {};
    const removals = [];

    for (const [uid, user] of Object.entries(users)) {
      // Only target incomplete registrations
      if (user.profileComplete === true) continue;
      // Never touch admins
      if (user.role === 'admin' || user.role === 'superadmin') continue;

      const createdMs = new Date(user.createdAt).getTime();
      if (isNaN(createdMs) || createdMs > cutoff) continue;

      removals.push(uid);
    }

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
    const [eventsSnap, usersSnap] = await Promise.all([
      RTDB.ref('events').once('value'),
      RTDB.ref('users').once('value'),
    ]);

    if (!eventsSnap.exists() || !usersSnap.exists()) return null;

    const events = eventsSnap.val() || {};
    const users = usersSnap.val() || {};
    const now = Date.now();
    const allUsers = Object.keys(users).map((uid) => ({ ...users[uid], uid }));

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
                body: `${ev.title} starts ${win.label.toLowerCase()} at ${ev.location || 'BBCN'}. Please be prepared!`,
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
const { computeTournamentScores } = require('./engine/scoringEngine');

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

/** Moves members of `team` round-robin into `survivors` and splits its points evenly as eliminationBonus. */
function redistributeTeam(team, survivors, updates, now) {
  const pointsPerTeam = survivors.length ? Math.floor(Math.max(0, team.points || 0) / survivors.length) : 0;
  const members = Array.from(new Set(team.memberUids || []));
  const distributed = [];
  survivors.forEach((t, index) => {
    updates[`gameTeams/${t.id}/points`] = (t.points || 0) + pointsPerTeam;
    updates[`gameTeams/${t.id}/eliminationBonus`] = (t.eliminationBonus || 0) + pointsPerTeam;
    const roster = [...(t.memberUids || [])];
    members.forEach((uid, i) => {
      if (i % survivors.length !== index) return;
      if (!roster.includes(uid)) roster.push(uid);
      distributed.push({ memberUid: uid, targetTeamId: t.id, targetTeamName: t.name });
      updates[`users/${uid}/gameTeamId`] = t.id;
      // Fresh join date: the old team's points were split evenly, members must not carry them too.
      updates[`users/${uid}/gameJoinedAt`] = now;
      updates[`gameTeams/${t.id}/memberJoinedAt/${uid}`] = now;
    });
    updates[`gameTeams/${t.id}/memberUids`] = roster;
  });
  if (!survivors.length) members.forEach((uid) => { updates[`users/${uid}/gameTeamId`] = null; });
  return { pointsPerTeam, distributed };
}

async function loadTeams() {
  const val = (await RTDB.ref('gameTeams').once('value')).val() || {};
  return Object.keys(val).map((id) => ({ ...val[id], id }));
}

/** Eliminates the lowest active team if the tournament deadline has passed. Lock is atomic. */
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
    const active = (await loadTeams()).filter((t) => (!t.tournamentId || t.tournamentId === tournamentId) && !t.isEliminated);
    if (active.length <= 1) return null;
    active.sort((a, b) => (a.points || 0) - (b.points || 0));
    const [eliminated, ...survivors] = active;

    const now = new Date().toISOString();
    const updates = {
      [`gameTeams/${eliminated.id}/isEliminated`]: true,
      [`gameTeams/${eliminated.id}/eliminatedAt`]: now,
      [`gameTeams/${eliminated.id}/memberUids`]: [],
      // Clear the deadline so elimination only occurs when admin sets a new custom deadline (no auto weekly cycle)
      [`gameTournaments/${tournamentId}/weeklyEliminationDeadline`]: null,
      [`gameTournaments/${tournamentId}/lastEliminatedTeamName`]: eliminated.name,
      [`gameTournaments/${tournamentId}/lastEliminatedAt`]: now,
    };
    redistributeTeam(eliminated, survivors, updates, now);
    await RTDB.ref().update(updates);
    return eliminated.name;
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

exports.tournamentCycle = functions.pubsub.schedule('every 5 minutes').onRun(async () => {
  try {
    const res = await runTournamentCycle();
    if (res.eliminated.length || res.changed) console.log('[tournamentCycle]', JSON.stringify(res));
  } catch (err) {
    console.error('[tournamentCycle] Error:', err);
  }
  return null;
});

/** Admin "sync now": runs a due elimination and rewrites scores immediately. */
exports.recalculateScores = functions.region('us-central1').https.onCall(async (_data, context) => {
  await requireAdmin(context);
  return runTournamentCycle();
});

/** Admin: delete a team and redistribute its members and points across active teams. */
exports.deleteTeamAndRedistribute = functions.region('us-central1').https.onCall(async (data, context) => {
  await requireAdmin(context);
  const teamId = data && data.teamId ? String(data.teamId) : '';
  const teams = await loadTeams();
  const team = teams.find((t) => t.id === teamId);
  if (!team) throw new functions.https.HttpsError('not-found', 'Team not found.');
  const teamTournId = team.tournamentId || 'bbcn_cup_2026';
  const survivors = teams.filter((t) => t.id !== teamId && (t.tournamentId === teamTournId || (!t.tournamentId && teamTournId === 'bbcn_cup_2026')) && !t.isEliminated);
  const updates = { [`gameTeams/${teamId}`]: null };
  if (team.sponsorUid && !(team.memberUids || []).includes(team.sponsorUid)) {
    updates[`users/${team.sponsorUid}/gameTeamId`] = null;
  }
  const { pointsPerTeam, distributed } = redistributeTeam(team, survivors, updates, new Date().toISOString());
  await RTDB.ref().update(updates);
  await recalculateAndWriteScores();
  return {
    deletedTeam: { id: team.id, name: team.name },
    survivingTeams: survivors.map((t) => ({ id: t.id, name: t.name })),
    distributedMembers: distributed,
    pointsPerTeam,
  };
});


const { findDuplicateStubs, findReversedAskReferrals } = require('./lib/duplicateStubs');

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
