/** Add days to a yyyy-mm-dd string and return yyyy-mm-dd (local time, no TZ drift). */
export function addDaysISO(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const x = new Date(y, m - 1, d + (days || 0));
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}

/** "YYYY-MM" for a date (defaults to now). */
export function periodOf(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Previous month's "YYYY-MM". */
export function previousPeriod(d = new Date()): string {
  return periodOf(new Date(d.getFullYear(), d.getMonth() - 1, 1));
}
