// Wallet money rules. Run: node scripts/wallet.test.js
const assert = require('assert');
const { balanceOf, buildTopUp, reviewTopUp, creditMember, debitMember, answerEvent } = require('../functions/lib/wallet');
const now = 'T';
const attend = (w, eventId, fee) => answerEvent(w, { eventId, eventTitle: eventId, fee, declined: false, now });
const decline = (w, eventId, fee) => answerEvent(w, { eventId, eventTitle: eventId, fee, declined: true, now });
const review = (w, topUpId, approve = true) => reviewTopUp(w, { topUpId, approve, by: 'admin', now });
const withTopUp = (w, id, amount) => ({ ...w, topUps: { ...(w && w.topUps), [id]: buildTopUp({ amount, method: 'cash' }, now) } });

// requests
for (const method of ['upi', 'netbanking', 'cheque']) assert.throws(() => buildTopUp({ amount: 100, method }, now), /proof/);
assert.strictEqual(buildTopUp({ amount: 100, method: 'netbanking', proofUrl: 'https://x' }, now).method, 'netbanking');
assert.throws(() => buildTopUp({ amount: 100, method: 'cheque', proofUrl: 'javascript:1' }, now), /proof/);
for (const amount of [0, -5, NaN, Infinity, '100', 1e9, 0.001]) assert.throws(() => buildTopUp({ amount, method: 'cash' }, now), /amount/);
assert.throws(() => buildTopUp({ amount: 100, method: 'card' }, now), /paid/);
assert.strictEqual(buildTopUp({ amount: 100, method: 'cash' }, now).proofUrl, undefined);

// approval credits once; rejection never credits
let w = withTopUp(null, 't1', 500);
assert.strictEqual(balanceOf(w), 0);
w = review(w, 't1').wallet;
assert.strictEqual(w.balance, 500);
assert.strictEqual(review(w, 't1').result, 'already_reviewed');
assert.strictEqual(review(w, 't1').wallet.balance, 500);
const rejected = review(withTopUp(w, 't2', 900), 't2', false).wallet;
assert.strictEqual(rejected.balance, 500);
assert.strictEqual(review(rejected, 't2').result, 'already_reviewed');
assert.deepStrictEqual(review(null, 'x'), { wallet: null, result: 'not_found' });

// an admin's member balance income: credited once per id, proof optional, clears a lock like a recharge
const income = (amount, extra) => buildTopUp({ amount, method: 'upi', ...extra }, now, { byAdmin: true });
assert.strictEqual(income(5).proofUrl, undefined);
assert.strictEqual(income(5, { method: 'cash', proofUrl: 'https://x' }).proofUrl, 'https://x');
assert.throws(() => income(5, { proofUrl: 'javascript:1' }), /proof/);
const credit = (wallet, amount) => creditMember(wallet, { topUpId: 'i1', topUp: income(amount), by: 'admin', now });
let c = credit(null, 40).wallet;
assert.strictEqual(c.balance, 40);
assert.strictEqual(c.topUps.i1.status, 'approved');
assert.strictEqual(c.transactions.topup_i1.balanceAfter, 40);
assert.strictEqual(credit(c, 40).wallet.balance, 40);
assert.strictEqual(credit({ balance: -30, locked: true }, 20).wallet.locked, true);
assert.strictEqual(credit({ balance: -30, locked: true }, 30).wallet.locked, undefined);

// an admin's member expense: deducted once per id, may go below zero, never locks by itself
const debit = (wallet, amount) => debitMember(wallet, { id: 'x1', amount, now });
c = debit(c, 100.5).wallet;
assert.strictEqual(c.balance, -60.5);
assert.deepStrictEqual(c.transactions.expense_x1, { type: 'member_expense', amount: -100.5, balanceAfter: -60.5, at: now });
assert.strictEqual(c.locked, undefined);
assert.strictEqual(debit(c, 100.5).wallet.balance, -60.5);
assert.strictEqual(debit(null, 20).wallet.balance, -20);
assert.strictEqual(debit({ balance: -5, locked: true }, 20).wallet.locked, true);

// a fee is charged once per event, exact balance is enough, no refund for changing the answer
let r = attend(w, 'e1', 300);
assert.strictEqual(r.result, 'ok');
assert.strictEqual(r.wallet.balance, 200);
assert.strictEqual(decline(r.wallet, 'e1', 300).wallet.balance, 200);
assert.strictEqual(attend(r.wallet, 'e1', 300).wallet.balance, 200);
assert.strictEqual(attend(r.wallet, 'e2', 200).wallet.balance, 0);

// too low to attend: refused with nothing charged or locked, however often they try
r = attend(r.wallet, 'e3', 500);
assert.strictEqual(r.result, 'low_balance');
assert.strictEqual(attend(r.wallet, 'e4', 500).result, 'low_balance');
assert.strictEqual(r.wallet.balance, 200);
assert.strictEqual(r.wallet.locked, undefined);

// declining is charged too, into debt; the debt must be cleared before attending that event
r = decline(r.wallet, 'e3', 500);
assert.strictEqual(r.result, 'ok');
assert.strictEqual(r.wallet.balance, -300);
assert.strictEqual(r.wallet.transactions.fee_e3.declined, true);
assert.strictEqual(r.wallet.locked, undefined);
assert.strictEqual(attend(r.wallet, 'e3', 500).result, 'low_balance');
assert.strictEqual(decline(r.wallet, 'e3', 500).wallet.balance, -300);
assert.strictEqual(decline(null, 'e9', 50).wallet.balance, -50);

// any answer to another event while in debt locks, charging nothing; free events included
for (const answer of [attend, decline]) for (const amount of [0, 400]) {
  const locked = answer(r.wallet, 'e4', amount);
  assert.strictEqual(locked.result, 'locked');
  assert.strictEqual(locked.wallet.locked, true);
  assert.strictEqual(locked.wallet.balance, -300);
}
r = decline(r.wallet, 'e4', 400);
assert.strictEqual(attend(r.wallet, 'e5', 1).result, 'locked');

// a recharge that leaves a debt keeps the lock; reaching zero unlocks
w = review(withTopUp(r.wallet, 't3', 100), 't3').wallet;
assert.strictEqual(w.balance, -200);
assert.strictEqual(w.locked, true);
w = review(withTopUp(w, 't4', 200), 't4').wallet;
assert.strictEqual(w.balance, 0);
assert.strictEqual(w.locked, undefined);
assert.strictEqual(attend(w, 'e3', 500).result, 'ok', 'already charged when declining');
assert.strictEqual(attend(w, 'free', 0).result, 'ok');
assert.strictEqual(attend(w, 'free', 0).wallet.transactions.fee_free, undefined);

// the ledger always adds up to the balance
const sum = Object.values(w.transactions).reduce((s, t) => s + t.amount, 0);
assert.strictEqual(sum, w.balance);
assert.strictEqual(attend({ balance: 0.3 }, 'e', 0.1).wallet.balance, 0.2);
console.log('wallet: all checks pass');
