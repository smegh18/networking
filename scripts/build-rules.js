// Generates database.rules.json. Edit the rules here, then run: npm run build:rules
// (and test: npx firebase emulators:exec --only database --project demo-test "node scripts/database-rules.test.js")
const fs = require('fs');
const path = require('path');

const SIGNED_IN = 'auth != null';
const ADMIN =
  "(root.child('users').child(auth.uid).child('role').val() === 'admin' || " +
  "root.child('users').child(auth.uid).child('role').val() === 'superadmin')";
// "This is me": my Auth uid, or the admin-created profile the server linked me to (authLinks).
// The link must exist: otherwise null === null would make every empty field "me".
const me = (x) =>
  `(${x} === auth.uid || (root.child('authLinks').child(auth.uid).exists() && ${x} === root.child('authLinks').child(auth.uid).val()))`;
const same = (field) => `newData.child('${field}').val() === data.child('${field}').val()`;
const val = (node, field) => `${node}.child('${field}').val()`;
const all = (...xs) => xs.map((x) => `(${x})`).join(' && ');
// Outer parens matter: callers write `${SIGNED_IN} && ${any(...)}`, and `&&` binds tighter than `||`.
const any = (...xs) => `(${xs.map((x) => `(${x})`).join(' || ')})`;
const adminOnly = { '.write': `${SIGNED_IN} && ${ADMIN}` };

const PRIVILEGED_USER_FIELDS = ['role', 'leadershipRole', 'isActive', 'gameRole', 'gamePoints', 'gameTeamId', 'gameJoinedAt'];

const users = {
  '.indexOn': ['phone', 'email', 'sponsoredByUid'], // checkIdentifiers login lookup; my inductions
  $uid: {
    '.write': `${SIGNED_IN} && ${any(
      ADMIN,
      // edit my own profile, privileged fields unchanged
      all('data.exists()', 'newData.exists()', me('$uid'), ...PRIVILEGED_USER_FIELDS.map(same)),
      // self-registration: inactive member only. The record may already hold the stub that
      // onAuthUserCreated/syncMyAccount writes (no role, not complete) before the form is submitted.
      all(
        "!data.exists() || (data.child('profileComplete').val() !== true && !data.child('role').exists())",
        '$uid === auth.uid',
        "!newData.child('role').exists() || newData.child('role').val() === 'member'",
        "!newData.child('leadershipRole').exists() || newData.child('leadershipRole').val() === 'member'",
        "newData.child('isActive').val() !== true",
        ...['gameRole', 'gamePoints', 'gameTeamId'].map((f) => `!newData.child('${f}').exists()`),
      ),
      // abandon my own unfinished registration
      all('!newData.exists()', me('$uid'), "data.child('isActive').val() !== true", "data.child('role').val() !== 'admin'", "data.child('role').val() !== 'superadmin'"),
    )}`,
    pinHash: { '.validate': false },
  },
};

// Business: recorded by the receiver (givenToId); approved by the giver, or the referrer for referral deals.
const approver = (node) => any(me(val(node, 'givenById')), me(val(node, 'referredById')));
const hasApprover = (node) => `${val(node, 'givenById')} !== '' && ${val(node, 'givenById')} !== null || ${val(node, 'referredById')} !== '' && ${val(node, 'referredById')} !== null`;
const businessNode = {
  $id: {
    '.write': `${SIGNED_IN} && ${any(
      ADMIN,
      // create: by the receiver; auto-approved only when no member giver/referrer must approve
      all('!data.exists()', me("newData.child('givenToId').val()"),
        any("newData.child('status').val() === 'pending'", all("newData.child('status').val() === 'approved'", `!(${hasApprover('newData')})`))),
      // receiver edits while still pending
      all('data.exists()', 'newData.exists()', me("data.child('givenToId').val()"),
        "data.child('status').val() === 'pending'", "newData.child('status').val() === 'pending'"),
      // approver decides pending -> approved/rejected; deal details unchanged
      all('data.exists()', 'newData.exists()', approver('data'), "data.child('status').val() === 'pending'",
        "newData.child('status').val() === 'approved' || newData.child('status').val() === 'rejected'",
        ...['amount', 'givenById', 'givenToId', 'referredById', 'referralId', 'type'].map(same)),
    )}`,
  },
};

const meetings = {
  '.indexOn': ['requesterId', 'requesteeId'],
  $id: {
    '.write': `${SIGNED_IN} && ${any(
      ADMIN,
      all('!data.exists()', me("newData.child('requesterId').val()"), "newData.child('status').val() === 'pending'"),
      all('data.exists()', 'newData.exists()', same('requesterId'), same('requesteeId'),
        any(me("data.child('requesterId').val()"), me("data.child('requesteeId').val()")),
        // only the invited person can accept or reject
        any(same('status'), me("data.child('requesteeId').val()"))),
    )}`,
  },
};

const referrals = {
  // askId: closing an ask queries its referrals; unindexed, that downloads the whole node
  '.indexOn': ['askId', 'giverId', 'receiverId'],
  $id: {
    '.write': `${SIGNED_IN} && ${any(
      ADMIN,
      all('!data.exists()', me("newData.child('giverId').val()")),
      all('data.exists()', 'newData.exists()', same('giverId'), same('receiverId'), same('askId'),
        any(me("data.child('giverId').val()"), me("data.child('receiverId').val()"))),
    )}`,
    // closing an ask marks its open referrals lost (earns nothing), done by whoever closed the ask
    status: { '.write': `${SIGNED_IN} && newData.val() === 'lost'` },
    viewedBy: { '.write': SIGNED_IN },
  },
};

const visitorInvites = {
  '.indexOn': ['inviterUid'],
  $id: {
    '.write': `${SIGNED_IN} && ${any(
      ADMIN,
      all('!data.exists()', me("newData.child('inviterUid').val()"), "newData.child('status').val() !== 'attended'"),
      // inviter may edit, but only an admin marks a visitor attended (that is what scores)
      all('data.exists()', 'newData.exists()', me("data.child('inviterUid').val()"), same('inviterUid'),
        "newData.child('status').val() !== 'attended'", "data.child('status').val() !== 'attended'"),
    )}`,
  },
};

const asks = {
  '.indexOn': ['askerUid'],
  $id: {
    '.write': `${SIGNED_IN} && ${any(
      ADMIN,
      all('!data.exists()', me("newData.child('askerUid').val()"), "newData.child('status').val() === 'pending'"),
      all('data.exists()', 'newData.exists()', me("data.child('askerUid').val()"), same('askerUid'),
        "newData.child('status').val() === data.child('status').val() || newData.child('status').val() === 'closed'"),
    )}`,
    // approving an ask's business deal closes it; done by the deal's approver, not the asker
    status: { '.write': `${SIGNED_IN} && newData.val() === 'closed'` },
  },
};

const categoryRequests = {
  $id: {
    '.write': `${SIGNED_IN} && ${any(
      ADMIN,
      all('!data.exists()', me("newData.child('requestedById').val()"), "newData.child('status').val() === 'pending'"),
    )}`,
  },
};

// Members report an ask or a member; only admins act on a report.
const reports = {
  $id: {
    '.write': `${SIGNED_IN} && ${any(
      ADMIN,
      all('!data.exists()', me("newData.child('reporterUid').val()"), "newData.child('status').val() === 'open'"),
    )}`,
  },
};

const notifications = {
  '.indexOn': ['userId'],
  $id: {
    '.write': `${SIGNED_IN} && ${any(
      ADMIN,
      // member flows notify other members (incl. 'system' type from registration and business entries)
      all('!data.exists()', 'newData.exists()'),
      // only the recipient marks read or deletes
      all('data.exists()', me("data.child('userId').val()"), "!newData.exists() || newData.child('userId').val() === data.child('userId').val()"),
    )}`,
  },
};

// Mandatory-fee events are answered through respondToPaidEvent, which charges the wallet first.
const noFee = "root.child('events').child($eventId).child('feeMandatory').val() !== true";

const events = {
  '.indexOn': ['date'], // checkEventReminders queries upcoming events by date
  $eventId: {
    '.write': `${SIGNED_IN} && ${any(ADMIN, "!data.exists() && newData.child('status').val() === 'pending'")}`,
    ...Object.fromEntries(
      ['checkedInUsers', 'viewedBy', 'remindersSent', 'updatedAt'].map((k) => [k, { '.write': SIGNED_IN }]),
    ),
    attendees: { '.write': `${SIGNED_IN} && ${noFee}` },
    attendanceDetails: { '.write': `${SIGNED_IN} && ${noFee}` },
    attendanceRecords: {
      $uid: {
        // self check-in only with the live rotating QR token shown by the admin screen
        '.write': `${SIGNED_IN} && newData.exists() && newData.child('checkinToken').isString() && ${any(
          "newData.child('checkinToken').val() === root.child('events').child($eventId).child('checkinTokens').child('current').val()",
          "newData.child('checkinToken').val() === root.child('events').child($eventId).child('checkinTokens').child('previous').val()",
        )} && ${any(noFee, "root.child('wallets').child($uid).child('transactions').child('fee_' + $eventId).exists()")}`,
      },
    },
  },
};

// Written only by Cloud Functions. Read by the member and main admins (not chapter presidents).
const MAIN_ADMIN = `${val("root.child('users').child(auth.uid)", 'role')} === 'superadmin' || (${val("root.child('users').child(auth.uid)", 'role')} === 'admin' && ${val("root.child('users').child(auth.uid)", 'leadershipRole')} !== 'president')`;
const wallets = {
  '.read': `${SIGNED_IN} && (${MAIN_ADMIN})`,
  '.write': false,
  $uid: { '.read': `${SIGNED_IN} && ${me('$uid')}` },
};

// Main admins' private notes on members and top-ups; members cannot read them.
const walletNotes = {
  '.read': `${SIGNED_IN} && (${MAIN_ADMIN})`,
  $uid: { $key: { '.write': `${SIGNED_IN} && (${MAIN_ADMIN})`, '.validate': 'newData.isString() && newData.val().length <= 500' } },
};

// Main admins' own income/expense book, never shown to members. Member balance income and member
// expenses also change wallets, so only Cloud Functions add it, and afterwards only its date, proof and remarks can change.
// Deleting sets deletedAt: the entry stays as the archive, and nobody can remove it for good.
const ledgerDetail = { '.write': `${SIGNED_IN} && (${MAIN_ADMIN}) && data.parent().exists()` };
const financialLedger = {
  '.read': `${SIGNED_IN} && (${MAIN_ADMIN})`,
  $id: {
    '.write': `${SIGNED_IN} && (${MAIN_ADMIN}) && newData.exists() && data.child('credited').val() !== true && newData.child('category').val() !== 'member_balance' && newData.child('category').val() !== 'member_expense'`,
    date: ledgerDetail,
    proofUrl: ledgerDetail,
    remarks: ledgerDetail,
    updatedAt: ledgerDetail,
    updatedBy: ledgerDetail,
    deletedAt: ledgerDetail,
    deletedBy: ledgerDetail,
    '.validate': all(
      `(newData.child('type').val() === 'income' && newData.child('category').isString() && newData.child('category').val().matches(/^(member_balance|sponsorship|advertisement)$/))
        || (newData.child('type').val() === 'expense' && newData.child('category').isString() && newData.child('category').val().matches(/^(meeting|event|webinar|training|member_expense|others)$/))`.replace(/\s+/g, ' '),
      "(newData.child('category').val() !== 'member_balance' && newData.child('category').val() !== 'member_expense') || newData.child('memberIds').hasChildren()",
      "newData.child('method').isString()", "newData.child('method').val().matches(/^(upi|netbanking|cheque|cash)$/)",
      "newData.child('amount').isNumber()", "newData.child('amount').val() > 0",
      "newData.child('date').isString()", "newData.child('date').val().matches(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/)",
      "!newData.child('proofUrl').exists() || (newData.child('proofUrl').isString() && newData.child('proofUrl').val().beginsWith('https://'))",
      "newData.child('remarks').isString()", "newData.child('remarks').val().length <= 500",
    ),
  },
};

const rules = {
  rules: {
    authLinks: { '.write': false },
    users,
    business: { '.indexOn': ['givenById', 'givenToId', 'referredById', 'referralId'], ...businessNode },
    businesses: businessNode,
    meetings,
    referrals,
    visitorInvites,
    events,
    gameTeams: adminOnly,
    gameTournaments: adminOnly,
    gameMiscPoints: { '.indexOn': ['memberUid'], ...adminOnly },
    gameTwists: adminOnly,
    // deleted points-ledger records, kept so an admin can restore them
    gameLedgerArchive: adminOnly,
    gameTwistEntries: {
      '.indexOn': ['memberUid'],
      $entryId: {
        '.write': `${SIGNED_IN} && ${any(ADMIN, all(
          'newData.exists()',
          "newData.child('status').val() === 'draft' || newData.child('status').val() === 'pending'",
          "!newData.child('pointsAwarded').exists()", "!newData.child('reviewedBy').exists()",
          "!data.exists() || data.child('status').val() === 'draft' || data.child('status').val() === 'pending'",
        ))}`,
      },
    },
    chapters: adminOnly,
    ads: adminOnly,
    notifications,
    asks,
    categoryRequests,
    reports,
    // Server-maintained read models (Cloud Functions write them with the Admin SDK): without these
    // entries they would fall under $other and any member could overwrite them.
    directory: { '.write': false },
    stats: { '.write': false },
    meta: { '.write': false },
    wallets,
    walletNotes,
    financialLedger,
    $other: { '.write': SIGNED_IN },
  },
};

// Reads are granted per node: a grant at the root would cascade and expose wallets.
for (const node of Object.values(rules.rules)) node['.read'] = node['.read'] || SIGNED_IN;

fs.writeFileSync(path.join(__dirname, '..', 'database.rules.json'), `${JSON.stringify(rules, null, 2)}\n`);
console.log('wrote database.rules.json');
