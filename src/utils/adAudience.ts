import type { Ad, Chapter } from '../types';

/**
 * Extracts explicit chapter IDs targeted by the ad.
 * Returns an empty array if the ad targets all chapters/users.
 */
export function getAdAudienceChapterIds(
  ad: Pick<Ad, 'chapterId' | 'chapterIds' | 'targetAudience'> | null | undefined,
): string[] {
  if (!ad) return [];
  if (ad.targetAudience === 'all') return [];

  const explicitIds = Array.isArray(ad.chapterIds)
    ? Array.from(new Set(ad.chapterIds.map((id) => String(id || '').trim()).filter(Boolean)))
    : [];

  if (explicitIds.length > 0) {
    if (explicitIds.includes('all')) return [];
    return explicitIds;
  }

  const legacyId = String(ad.chapterId || '').trim();
  if (!legacyId || legacyId === 'all') {
    return [];
  }

  return [legacyId];
}

/**
 * Returns true if the ad targets all users / all chapters.
 */
export function isUniversalAd(
  ad: Pick<Ad, 'chapterId' | 'chapterIds' | 'targetAudience'> | null | undefined,
): boolean {
  if (!ad) return false;
  if (ad.targetAudience === 'all') return true;
  if (ad.chapterId === 'all') return true;
  if (Array.isArray(ad.chapterIds) && ad.chapterIds.includes('all')) return true;
  // If no targetAudience and no chapterIds specified, default to universal for backward compatibility
  if (!ad.targetAudience && (!ad.chapterIds || ad.chapterIds.length === 0) && !ad.chapterId) {
    return true;
  }
  return false;
}

/**
 * Checks if an ad is visible to a user belonging to the specified chapter.
 */
export function isAdVisibleToChapter(
  ad: Pick<Ad, 'chapterId' | 'chapterIds' | 'targetAudience'> | null | undefined,
  chapterId: string | null | undefined,
): boolean {
  if (!ad) return false;
  if (isUniversalAd(ad)) return true;

  const normalizedChapterId = String(chapterId || '').trim();
  if (!normalizedChapterId) return false;

  return getAdAudienceChapterIds(ad).includes(normalizedChapterId);
}

/**
 * Returns a human-friendly label for targeted chapters.
 */
export function getAdAudienceLabel(
  ad: Pick<Ad, 'chapterId' | 'chapterIds' | 'targetAudience'> | null | undefined,
  chapters: Chapter[],
): string {
  if (!ad || isUniversalAd(ad)) return 'All Users (All Chapters)';

  const targetIds = getAdAudienceChapterIds(ad);
  if (targetIds.length === 0) return 'All Users (All Chapters)';

  const selectedChapterNames = targetIds
    .map((cId) => chapters.find((chapter) => chapter.id === cId)?.name || cId)
    .filter(Boolean);

  if (selectedChapterNames.length === 0) return 'All Users (All Chapters)';
  if (selectedChapterNames.length === 1) return selectedChapterNames[0];
  if (selectedChapterNames.length <= 2) return selectedChapterNames.join(', ');
  return `${selectedChapterNames.length} Chapters (${selectedChapterNames[0]}, ${selectedChapterNames[1]}...)`;
}
