/** Dates relative to the real today (captured before the virtual clock moves). */
const now = new Date();

export const TODAY = new Date(now.getFullYear(), now.getMonth(), now.getDate());

/** Day `offset` from today at hh:mm local time. */
export function day(offset: number, hour = 10, minute = 0): Date {
  const d = new Date(TODAY);
  d.setDate(d.getDate() + offset);
  d.setHours(hour, minute, 0, 0);
  return d;
}

/** Offset (in days) of a local ISO date (YYYY-MM-DD) from today. */
export function offsetOf(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.round((new Date(y, m - 1, d).getTime() - TODAY.getTime()) / 86_400_000);
}

/** Deterministic random numbers (mulberry32). */
export function rng(seed: number) {
  let s = seed | 0;
  const next = () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    between: (a: number, b: number) => a + (b - a) * next(),
    int: (a: number, b: number) => Math.floor(a + (b - a + 1) * next()),
    pick: <T>(xs: readonly T[]): T => xs[Math.floor(next() * xs.length)],
  };
}
