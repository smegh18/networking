import { useMemo } from 'react';
import { useRealtimeCollection } from '../../hooks/useRealtimeData';
import type { User } from '../../types';

/** A–Z by name, ignoring case; every admin member list and dropdown uses this order. */
export const byMemberName = (a: Pick<User, 'name'>, b: Pick<User, 'name'>) =>
  (a.name || '').trim().localeCompare((b.name || '').trim(), 'en', { sensitivity: 'base' });

/** Live members, sorted by name. */
export function useAdminUsers(idKey = 'uid') {
  const { items, loading } = useRealtimeCollection<User>('users', idKey);
  const sorted = useMemo(() => [...items].sort(byMemberName), [items]);
  return { items: sorted, loading };
}
