import { useEffect, useState } from 'react';
import { useAuthStore } from '../stores/authStore';
import { subscribeToPath } from '../services/firebase/realtimeDb';
import type { Event, Wallet } from '../types';

/** The signed-in member's live wallet; null until it loads or before their first top-up. */
export function useWallet(): Wallet | null {
  const uid = useAuthStore((s) => s.user?.uid);
  const [state, setState] = useState<{ uid: string; wallet: Wallet | null } | null>(null);

  useEffect(() => {
    if (!uid) return;
    return subscribeToPath<Wallet | null>(`wallets/${uid}`, (wallet) => setState({ uid, wallet }), null);
  }, [uid]);

  return state && state.uid === uid ? state.wallet : null;
}

/** What answering still costs this member: 0 when the event is free, its fee is optional, or it is already charged. */
export function feeDue(event: Event, wallet: Wallet | null): number {
  if (!event.feeMandatory || wallet?.transactions?.[`fee_${event.id}`]) return 0;
  return event.feeAmount || 0;
}

/** Too little balance (or a debt) to attend or send a substitute; the server refuses it too. */
export function isShortFor(event: Event, wallet: Wallet | null): boolean {
  const balance = wallet?.balance ?? 0;
  return balance < 0 || balance < feeDue(event, wallet);
}
