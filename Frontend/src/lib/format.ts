// Formatting helpers. Everything is Indian locale (₹, lakh/crore grouping).

const inrFmt = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const inr2Fmt = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inr4Fmt = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 4 });

const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** ₹1,23,456 */
export const inr = (n: unknown) => (isNum(n) ? inrFmt.format(n) : '—');
/** ₹1,23,456.78 */
export const inr2 = (n: unknown) => (isNum(n) ? inr2Fmt.format(n) : '—');
/** Unit prices: up to 4 decimals (₹2.7531) */
export const inrUnit = (n: unknown) => (isNum(n) ? inr4Fmt.format(n) : '—');

/** Compact rupees for tiles: ₹1.4 Cr, ₹70.6 L, ₹45.2k */
export function inrCompact(n: unknown): string {
  if (!isNum(n)) return '—';
  const sign = n < 0 ? '−' : '';
  const a = Math.abs(n);
  if (a >= 1e7) return `${sign}₹${(a / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `${sign}₹${(a / 1e5).toFixed(1)} L`;
  if (a >= 1e3) return `${sign}₹${(a / 1e3).toFixed(1)}k`;
  return `${sign}₹${a.toFixed(0)}`;
}

/** 1,23,456 (or with decimals) */
export const num = (n: unknown, decimals = 0) =>
  isNum(n) ? n.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: decimals }) : '—';

/** Compact count: 1.2M, 345k */
export function numCompact(n: unknown): string {
  if (!isNum(n)) return '—';
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(0)}k`;
  return num(n);
}

export const pct = (n: unknown, decimals = 1) => (isNum(n) ? `${n.toFixed(decimals)}%` : '—');

export function date(d: unknown): string {
  if (!d) return '—';
  const x = new Date(d as string);
  return Number.isNaN(x.getTime()) ? '—' : x.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function shortDate(d: unknown): string {
  if (!d) return '—';
  const x = new Date(d as string);
  return Number.isNaN(x.getTime()) ? '—' : x.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
}

export function dateTime(d: unknown): string {
  if (!d) return '—';
  const x = new Date(d as string);
  return x.toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** yyyy-mm-dd for <input type="date"> */
export function toInputDate(d: unknown): string {
  if (!d) return '';
  const x = new Date(d as string);
  if (Number.isNaN(x.getTime())) return '';
  const off = x.getTimezoneOffset();
  return new Date(x.getTime() - off * 60000).toISOString().slice(0, 10);
}

export const today = () => toInputDate(new Date());

export function relativeDays(d: unknown): string {
  if (!d) return '—';
  const days = Math.round((new Date(d as string).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'yesterday';
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

export function periodLabel(period?: string | null): string {
  if (!period) return '—';
  const [y, m] = period.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

/** Safe number parse for form inputs: '' → null. */
export function parseNum(v: string): number | null {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

export const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
