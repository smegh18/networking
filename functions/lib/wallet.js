// Pure wallet rules used inside RTDB transactions on wallets/{uid}; tested by scripts/wallet.test.js.
// wallets/{uid} = { balance, locked, transactions: {id: ...}, topUps: {id: ...} }; the balance may go negative
// Balance, ledger, lock and top-up status share one node so each change is a single atomic transaction.
const money = (n) => Math.round(Number(n) * 100) / 100;
const balanceOf = (wallet) => money((wallet && wallet.balance) || 0);

const METHODS = ['upi', 'netbanking', 'cheque', 'cash'];
const MAX_TOP_UP = 1000000;

/** Validates a top-up; returns the record to store, or throws a message for the user. An admin may add one without proof. */
function buildTopUp(input, now, { byAdmin = false } = {}) {
  const { amount, method, proofUrl } = input || {};
  const value = typeof amount === 'number' ? money(amount) : NaN;
  if (!(value > 0) || value > MAX_TOP_UP) throw new Error('Enter a valid amount.');
  if (!METHODS.includes(method)) throw new Error('Choose how you paid.');
  if (byAdmin ? !proofUrl : method === 'cash') return { amount: value, method, status: 'pending', createdAt: now };
  if (typeof proofUrl !== 'string' || !/^https:\/\//.test(proofUrl) || proofUrl.length > 2000) {
    throw new Error('Attach the payment proof.');
  }
  return { amount: value, method, proofUrl, status: 'pending', createdAt: now };
}

/** Approves or rejects a pending top-up. Returns { wallet, result }: 'approved' | 'rejected' | 'not_found' | 'already_reviewed'. */
function reviewTopUp(current, { topUpId, approve, reason, by, now }) {
  const topUp = current && current.topUps && current.topUps[topUpId];
  if (!topUp) return { wallet: current, result: 'not_found' };
  if (topUp.status !== 'pending') return { wallet: current, result: 'already_reviewed' };
  const reviewed = { ...topUp, status: approve ? 'approved' : 'rejected', reviewedBy: by, reviewedAt: now };
  if (!approve && reason) reviewed.reason = reason;
  const wallet = { ...current, topUps: { ...current.topUps, [topUpId]: reviewed } };
  if (!approve) return { wallet, result: 'rejected', topUp: reviewed };

  wallet.balance = money(balanceOf(current) + topUp.amount);
  wallet.transactions = {
    ...current.transactions,
    [`topup_${topUpId}`]: { type: 'topup', amount: topUp.amount, balanceAfter: wallet.balance, method: topUp.method, at: now },
  };
  if (wallet.balance >= 0) delete wallet.locked;
  return { wallet, result: 'approved', topUp: reviewed };
}

/** Main admin's member balance income: an already approved top-up. Repeating the same id credits nothing more. */
function creditMember(current, { topUpId, topUp, by, now }) {
  if (current && current.topUps && current.topUps[topUpId]) return { wallet: current, result: 'already_reviewed' };
  const wallet = { ...current, topUps: { ...(current && current.topUps), [topUpId]: topUp } };
  return reviewTopUp(wallet, { topUpId, approve: true, by, now });
}

/** Main admin's member expense: may take the balance below zero. Repeating the same id deducts nothing more. */
function debitMember(current, { id, amount, now }) {
  const txId = `expense_${id}`;
  if (current && current.transactions && current.transactions[txId]) return { wallet: current, result: 'already_deducted' };
  const balance = money(balanceOf(current) - amount);
  const tx = { type: 'member_expense', amount: -amount, balanceAfter: balance, at: now };
  return { wallet: { ...current, balance, transactions: { ...(current && current.transactions), [txId]: tx } }, result: 'deducted' };
}

/**
 * A member answers an event. A mandatory fee is charged once per event for any answer, declining
 * included; only declining may take the balance below zero. `fee` is 0 for free and optional-fee events.
 * Returns { wallet, result }: 'ok' | 'low_balance' (cannot attend) | 'locked' (answered another event while in debt).
 */
function answerEvent(current, { eventId, eventTitle, fee, declined, now }) {
  const wallet = { ...(current || {}) };
  if (wallet.locked) return { wallet, result: 'locked' };
  const txId = `fee_${eventId}`;
  const charged = !!(wallet.transactions && wallet.transactions[txId]);
  const balance = balanceOf(wallet);
  if (balance < 0 && !charged) {
    wallet.locked = true;
    return { wallet, result: 'locked' };
  }
  const due = charged ? 0 : fee;
  // Also covers "decline into debt, then accept": the debt must be cleared before attending.
  if (!declined && balance < due) return { wallet, result: 'low_balance' };
  if (due > 0) {
    wallet.balance = money(balance - due);
    const tx = { type: 'event_fee', amount: -due, balanceAfter: wallet.balance, eventId, eventTitle, at: now };
    if (declined) tx.declined = true;
    wallet.transactions = { ...wallet.transactions, [txId]: tx };
  }
  return { wallet, result: 'ok' };
}

module.exports = { money, balanceOf, buildTopUp, reviewTopUp, creditMember, debitMember, answerEvent };
