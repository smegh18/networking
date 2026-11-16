// Shared admin time filter (Chapters, Business Transactions). Pure: no React or Firebase imports.

export type TimeFilterOption =
  | 'all'
  | 'last_15_days'
  | 'this_month'
  | 'last_month'
  | 'this_quarter'
  | 'this_year'
  | 'custom';

export const TIME_FILTER_OPTIONS: TimeFilterOption[] = [
  'all', 'last_15_days', 'this_month', 'last_month', 'this_quarter', 'this_year', 'custom',
];

export const TIME_FILTER_LABELS: Record<TimeFilterOption, string> = {
  all: 'All Time',
  last_15_days: 'Last 15 Days',
  this_month: 'This Month',
  last_month: 'Last Month',
  this_quarter: 'This Quarter',
  this_year: 'This Year',
  custom: 'Custom Range',
};

/** Inclusive range in epoch ms; null bounds mean "open". */
export interface TimeRange { startMs: number | null; endMs: number | null }

/** Parses a YYYY-MM-DD string as a local date; invalid or partial input returns null (never throws). */
export function parseLocalDate(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 ? d : null; // rejects 2026-02-31
}

/** Formats a Date as local YYYY-MM-DD (toISOString would shift a day in IST). */
export function formatLocalDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const endOfDay = (y: number, m: number, d: number) => new Date(y, m, d, 23, 59, 59, 999).getTime();

export function getTimeFilterRange(
  option: TimeFilterOption,
  customStart = '',
  customEnd = '',
  now: Date = new Date(),
): TimeRange {
  const y = now.getFullYear();
  const mo = now.getMonth();
  switch (option) {
    case 'last_15_days':
      // today plus the 14 days before it
      return { startMs: new Date(y, mo, now.getDate() - 14).getTime(), endMs: endOfDay(y, mo, now.getDate()) };
    case 'this_month':
      return { startMs: new Date(y, mo, 1).getTime(), endMs: endOfDay(y, mo + 1, 0) };
    case 'last_month':
      return { startMs: new Date(y, mo - 1, 1).getTime(), endMs: endOfDay(y, mo, 0) };
    case 'this_quarter': {
      const q = Math.floor(mo / 3) * 3;
      return { startMs: new Date(y, q, 1).getTime(), endMs: endOfDay(y, q + 3, 0) };
    }
    case 'this_year':
      return { startMs: new Date(y, 0, 1).getTime(), endMs: endOfDay(y, 11, 31) };
    case 'custom': {
      const s = parseLocalDate(customStart);
      const e = parseLocalDate(customEnd);
      return {
        startMs: s ? s.getTime() : null,
        endMs: e ? endOfDay(e.getFullYear(), e.getMonth(), e.getDate()) : null,
      };
    }
    default:
      return { startMs: null, endMs: null };
  }
}

/** True when the date falls in the range. Records without a usable date are kept only when unfiltered. */
export function isWithinTimeRange(dateStr: string | undefined, range: TimeRange): boolean {
  if (range.startMs === null && range.endMs === null) return true;
  if (!dateStr) return false;
  // Plain YYYY-MM-DD dates are local calendar days; full timestamps parse as-is.
  const ms = (parseLocalDate(dateStr) ?? new Date(dateStr)).getTime();
  if (Number.isNaN(ms)) return false;
  if (range.startMs !== null && ms < range.startMs) return false;
  if (range.endMs !== null && ms > range.endMs) return false;
  return true;
}
