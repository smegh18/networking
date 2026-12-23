import { httpsCallable } from 'firebase/functions';
import { functions } from '../../../firebase.config';
import { uploadPaymentProof } from './storage';
import type { EventAttendanceDetail, TopUpMethod } from '../../types';

export type PaidEventResult = 'saved' | 'low_balance' | 'locked';

// Balances change only in Cloud Functions (functions/index.js); the app asks and then listens.
const requestTopUpCallable = httpsCallable<{ amount: number; method: TopUpMethod; proofUrl?: string }, { id: string }>(
  functions,
  'requestTopUp',
);
const reviewTopUpCallable = httpsCallable<
  { uid: string; topUpId: string; approve: boolean; reason?: string },
  { result: string; balance: number }
>(functions, 'reviewTopUp');
const respondToPaidEventCallable = httpsCallable<{ eventId: string } & EventAttendanceDetail, { result: PaidEventResult }>(
  functions,
  'respondToPaidEvent',
);

type MemberEntry = {
  /** Made once per form, so saving again after an error cannot change a wallet twice. */
  id: string;
  memberIds: string[];
  /** Rupees per member. */
  amount: number;
  method: TopUpMethod;
  date: string;
  proofUrl?: string;
  remarks: string;
};
const memberEntryCallables = {
  income: httpsCallable<MemberEntry, { id: string }>(functions, 'addMemberIncome'),
  expense: httpsCallable<MemberEntry, { id: string }>(functions, 'addMemberExpense'),
};

export const METHOD_LABELS: Record<TopUpMethod, string> = { upi: 'UPI', netbanking: 'Netbanking', cheque: 'Cheque', cash: 'Cash' };

export const formatRupees = (amount: number) =>
  `${amount < 0 ? '−\u2060' : ''}₹${Math.abs(amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

export async function requestTopUp(uid: string, amount: number, method: TopUpMethod, proofUri?: string): Promise<void> {
  const proofUrl = proofUri && method !== 'cash' ? await uploadPaymentProof(uid, proofUri) : undefined;
  await requestTopUpCallable(proofUrl ? { amount, method, proofUrl } : { amount, method });
}

export async function reviewTopUp(uid: string, topUpId: string, approve: boolean, reason = ''): Promise<void> {
  await reviewTopUpCallable({ uid, topUpId, approve, reason });
}

/** Main admin: records member balance income or a member expense, and credits or deducts it in each member's wallet. */
export async function addMemberEntry(type: 'income' | 'expense', entry: MemberEntry): Promise<void> {
  await memberEntryCallables[type](entry);
}

export async function respondToPaidEvent(eventId: string, detail: EventAttendanceDetail): Promise<PaidEventResult> {
  return (await respondToPaidEventCallable({ eventId, ...detail })).data.result;
}
