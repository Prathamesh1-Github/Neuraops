/** Small, dependency-free statistics used by the reports. Every function is total (no NaN / Infinity). */

export const sum = (xs: readonly number[]): number => xs.reduce((s, x) => s + (Number.isFinite(x) ? x : 0), 0);

export const ratio = (a: number, b: number): number | null => (b ? a / b : null);

/** a ÷ b as a percentage, 2 decimals; null when b is 0. */
export const pctOf = (a: number, b: number): number | null => (b ? round((a / b) * 100, 2) : null);

export function round(x: number | null | undefined, decimals = 2): number | null {
  if (x === null || x === undefined || !Number.isFinite(x)) return null;
  const f = 10 ** decimals;
  return Math.round(x * f) / f;
}

export function mean(xs: readonly number[]): number | null {
  return xs.length ? sum(xs) / xs.length : null;
}

/** Sample standard deviation (n − 1). Null below two values. */
export function stdev(xs: readonly number[]): number | null {
  if (xs.length < 2) return null;
  const m = sum(xs) / xs.length;
  return Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1));
}

/** Coefficient of variation (σ ÷ μ). Null when undefined. */
export function cv(xs: readonly number[]): number | null {
  const m = mean(xs);
  const s = stdev(xs);
  return m && s !== null ? s / Math.abs(m) : null;
}

/** Relative change in % (current vs previous). Null when there is no usable previous value. */
export function pctChange(current: number | null, previous: number | null): number | null {
  if (current === null || previous === null || previous === 0) return null;
  return round(((current - previous) / Math.abs(previous)) * 100, 2);
}

/** Least-squares slope of y over x = 0..n−1 (units of y per step). Null below three points. */
export function slope(ys: readonly number[]): number | null {
  const n = ys.length;
  if (n < 3) return null;
  const mx = (n - 1) / 2;
  const my = sum(ys) / n;
  let num = 0;
  let den = 0;
  ys.forEach((y, x) => {
    num += (x - mx) * (y - my);
    den += (x - mx) ** 2;
  });
  return den ? num / den : null;
}

export interface ParetoItem<T> {
  item: T;
  key: string;
  value: number;
  share: number;
  cumulativeShare: number;
  /** A: within the first 80% · B: up to 95% · C: the rest (configurable cut-offs). */
  abcClass: 'A' | 'B' | 'C';
}

/**
 * Pareto / ABC ordering by value (descending). An item is class A while the cumulative share
 * *before* it is below the A cut-off, so the item that crosses 80% is still A.
 */
export function pareto<T>(
  items: readonly T[],
  key: (x: T) => string,
  value: (x: T) => number,
  cutoffs: { a: number; b: number } = { a: 80, b: 95 },
): Array<ParetoItem<T>> {
  const rows = items
    .map((item) => ({ item, key: key(item), value: Math.max(value(item), 0) }))
    .filter((r) => r.value > 0);
  rows.sort((a, b) => b.value - a.value || a.key.localeCompare(b.key));
  const total = sum(rows.map((r) => r.value));
  let cum = 0;
  return rows.map((r) => {
    // Cumulative SHARE before this item (the cut-offs are percentages, not amounts).
    const beforeShare = total ? (cum / total) * 100 : 0;
    cum += r.value;
    const share = total ? (r.value / total) * 100 : 0;
    return {
      ...r,
      share: round(share, 2) ?? 0,
      cumulativeShare: round(total ? (cum / total) * 100 : 0, 2) ?? 0,
      abcClass: beforeShare < cutoffs.a ? 'A' : beforeShare < cutoffs.b ? 'B' : 'C',
    };
  });
}

/** Group by key, keeping first-seen key order. */
export function groupBy<T>(items: readonly T[], key: (x: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const x of items) {
    const k = key(x);
    const list = out.get(k);
    if (list) list.push(x);
    else out.set(k, [x]);
  }
  return out;
}

/** Normal-distribution z for common one-sided service levels (no table lookup beyond these). */
export function zForServiceLevel(level: number): number | null {
  const table: Record<string, number> = { '90': 1.2816, '95': 1.6449, '97.5': 1.96, '98': 2.0537, '99': 2.3263 };
  return table[String(level)] ?? null;
}
