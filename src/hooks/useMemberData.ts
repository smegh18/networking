import { useEffect, useState } from 'react';
import { useAuthStore } from '../stores/authStore';
import type { User } from '../types';
import { subscribeToPath, subscribeToQueryByChild } from '../services/firebase/realtimeDb';
import { subscribeDirectory } from '../services/firebase/directoryCache';
import { OWNER_FIELDS, mergeById, type BusinessTotals } from '../utils/memberData';

// The signed-in member's records: one indexed query per owner field, merged by id.
export function useMyRecords<T extends { id: string }>(path: keyof typeof OWNER_FIELDS) {
  const uid = useAuthStore((s) => s.user?.uid);
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setItems([]);
    if (!uid) {
      setLoading(false);
      return;
    }
    setLoading(true);

    let cancelled = false;
    const fields = OWNER_FIELDS[path];
    const lists: T[][] = fields.map(() => []);
    const delivered = fields.map(() => false);

    const unsubscribes = fields.map((field, i) =>
      subscribeToQueryByChild<T>(path, field, uid, (next) => {
        if (cancelled) return;
        lists[i] = next;
        delivered[i] = true;
        setItems(mergeById(lists));
        if (delivered.every(Boolean)) setLoading(false);
      }),
    );

    return () => {
      cancelled = true;
      unsubscribes.forEach((unsubscribe) => unsubscribe());
    };
  }, [path, uid]);

  return { items, loading };
}

export function useDirectory() {
  const [items, setItems] = useState<User[]>([]);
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
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(!!uid);

  useEffect(() => {
    setUser(null);
    if (!uid) {
      setLoading(false);
      return;
    }
    setLoading(true);

    let cancelled = false;
    const unsubscribe = subscribeToPath<Partial<User> | null>(
      `users/${uid}`,
      (record) => {
        if (cancelled) return;
        setUser(record ? ({ ...record, uid } as User) : null);
        setLoading(false);
      },
      null,
    );
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [uid]);

  return { user, loading };
}
