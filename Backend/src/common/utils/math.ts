/**
 * Numeric helpers. These reproduce the legacy helpers exactly (including how they treat
 * undefined / NaN as 0) because stored values and API responses depend on the same rounding.
 */

/** Round to 2 decimals (money / quantities) without float noise. Non-numbers count as 0. */
export const round2 = (n: unknown): number => Math.round((Number(n) || 0) * 100) / 100;

/** Round to 4 decimals (unit costs, material quantities). Non-numbers count as 0. */
export const round4 = (n: unknown): number => Math.round((Number(n) || 0) * 10000) / 10000;

/** Ratio (0–1) → percentage with 2 decimals, e.g. 0.83321 → 83.32. */
export const ratioToPct = (n: number): number => Math.round(n * 10000) / 100;

/** Safe division: returns 0 instead of NaN/Infinity. */
export const safeDiv = (a: number, b: number): number => (Number(b) ? Number(a) / Number(b) : 0);

/** Sum of `f(x)` over a list. */
export const sumBy = <T>(list: readonly T[], f: (x: T) => number): number => list.reduce((s, x) => s + f(x), 0);
