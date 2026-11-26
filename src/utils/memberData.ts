// Pure helpers for per-member queries and server-maintained totals. No runtime imports: the node
// test (scripts/member-data.test.js) transpiles this file on its own.

// Fields that tie a record to a member; one indexed query per field, results merged.
export const OWNER_FIELDS: Record<
  'meetings' | 'referrals' | 'business' | 'visitorInvites' | 'gameTwistEntries' | 'gameMiscPoints',
  string[]
> = {
  meetings: ['requesterId', 'requesteeId'],
  referrals: ['giverId', 'receiverId'],
  business: ['givenById', 'givenToId', 'referredById'],
  visitorInvites: ['inviterUid'],
  gameTwistEntries: ['memberUid'],
  gameMiscPoints: ['memberUid'],
};

// Union of lists by id, ordered by id ascending (the whole node's key order); the first occurrence wins.
export function mergeById<T extends { id: string }>(lists: T[][]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const list of lists) {
    for (const item of list) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

// Same as cityKey in functions/lib/derived.js (RTDB keys cannot contain '.').
export function cityKey(city: string): string {
  return encodeURIComponent(String(city || '')).replace(/\./g, '%2E');
}

export interface BusinessTotals {
  bbcTotal: number;
  byChapter?: Record<string, number>;
  byCity?: Record<string, number>;
}

export function pickBusinessTotals(
  totals: BusinessTotals | null,
  chapterId?: string,
  city?: string,
): { bbcTotal: number; chapterBusiness: number; cityBusiness: number } {
  return {
    bbcTotal: totals?.bbcTotal || 0,
    chapterBusiness: (chapterId && totals?.byChapter?.[chapterId]) || 0,
    cityBusiness: (city && totals?.byCity?.[cityKey(city)]) || 0,
  };
}

// True when the device cache cannot be trusted: nothing cached, server version unknown, or they differ.
export function needsDirectoryFetch(cachedVersion: number | null, serverVersion: number | null): boolean {
  return cachedVersion === null || serverVersion === null || cachedVersion !== serverVersion;
}
