import { useEffect, useState } from 'react';
import { useAuthStore } from '../stores/authStore';
import type { User } from '../types';
import { subscribeToPath, subscribeToQueryByChild } from '../services/firebase/realtimeDb';
import { subscribeDirectory } from '../services/firebase/directoryCache';
import { OWNER_FIELDS, mergeById, type BusinessTotals } from '../utils/memberData';

// Shared empty list so consumers' memo/effect deps see a stable identity.
const EMPTY: never[] = [];

// The signed-in member's records: one indexed query per owner field, merged by id.
// State is keyed by path+uid so a changed member or path never shows the previous rows.
export function useMyRecords<T extends { id: string }>(path: keyof typeof OWNER_FIELDS) {
  const uid = useAuthStore((s) => s.user?.uid);
  const key = `${path}|${uid ?? ''}`;
  const [state, setState] = useState<{ key: string; items: T[]; loading: boolean }>({
    key,
    items: EMPTY as T[],
    loading: true,
  });

  useEffect(() => {
    if (!uid) return;

    let cancelled = false;
    const fields = OWNER_FIELDS[path];
    const lists: T[][] = fields.map(() => []);
    const delivered = fields.map(() => false);

    const unsubscribes = fields.map((field, i) =>
      subscribeToQueryByChild<T>(path, field, uid, (next) => {
        if (cancelled) return;
        lists[i] = next;
        delivered[i] = true;
        setState({ key, items: mergeById(lists), loading: !delivered.every(Boolean) });
      }),
    );

    return () => {
      cancelled = true;
      unsubscribes.forEach((unsubscribe) => unsubscribe());
    };
  }, [path, uid, key]);

  if (!uid) return { items: EMPTY as T[], loading: false };
  if (state.key !== key) return { items: EMPTY as T[], loading: true };
  return { items: state.items, loading: state.loading };
}

export function useDirectory() {
  const [items, setItems] = useState<User[]>(EMPTY);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const unsubscribe = subscribeDirectory((users) => {
      if (!cancelled) {
        setItems(users);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return { items, loading };
}

export function useBusinessTotals(): BusinessTotals | null {
  const [totals, setTotals] = useState<BusinessTotals | null>(null);

  useEffect(() => {
    let cancelled = false;
    const unsubscribe = subscribeToPath<BusinessTotals | null>(
      'stats/business',
      (next) => {
        if (!cancelled) setTotals(next);
      },
      null,
    );
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return totals;
}

export function useUserProfile(uid: string | undefined) {
  const [state, setState] = useState<{ uid: string | undefined; user: User | null }>({ uid: undefined, user: null });

  useEffect(() => {
    if (!uid) return;

    let cancelled = false;
    const unsubscribe = subscribeToPath<Partial<User> | null>(
      `users/${uid}`,
      (record) => {
        if (cancelled) return;
        setState({ uid, user: record ? ({ ...record, uid } as User) : null });
      },
      null,
    );
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [uid]);

  if (!uid) return { user: null, loading: false };
  if (state.uid !== uid) return { user: null, loading: true };
  return { user: state.user, loading: false };
}
