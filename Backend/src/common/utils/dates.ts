/**
 * Date helpers. All of them work in the server's local time zone, exactly like the legacy API
 * (day boundaries, "YYYY-MM" periods and document-number years depend on it).
 */

export const DAY_MS = 86_400_000;

export const startOfDay = (d: Date | string | number = new Date()): Date => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};

export const addDays = (d: Date | string | number, days: number): Date => {
  const x = new Date(d);
  x.setDate(x.getDate() + Number(days || 0));
  return x;
};

/** "YYYY-MM" for a date. */
export const periodOf = (d: Date | string | number = new Date()): string => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`;
};

/** Start (inclusive) and end (exclusive) dates for a "YYYY-MM" period. */
export const periodRange = (period: string): { start: Date; end: Date } => {
  const [y, m] = period.split('-').map(Number);
  return { start: new Date(y, m - 1, 1), end: new Date(y, m, 1) };
};

/** "YYYY-MM-DD" (local) for a date — used to bucket entries per day. */
export const dayKey = (d: Date | string | number): string => {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

/** Current calendar month [start, end). */
export const currentMonthRange = (now = new Date()): { start: Date; end: Date } => ({
  start: new Date(now.getFullYear(), now.getMonth(), 1),
  end: new Date(now.getFullYear(), now.getMonth() + 1, 1),
});

export const PERIOD_PATTERN = /^\d{4}-\d{2}$/;
