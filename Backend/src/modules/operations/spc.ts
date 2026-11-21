/**
 * Statistical process control for attribute data: a p-chart of the scrap fraction per machine entry.
 *
 * - Control limits come from the process itself (p̄ ± 3σ) and say whether the process is stable. They
 *   are never mixed with specification limits (what the customer or the product master allows), which
 *   are returned separately.
 * - Each entry is one subgroup of n = units produced, so limits vary with n.
 * - Western Electric rules are applied to the standardised distance z = (p − p̄) ÷ σ.
 * - With very large subgroups (tens of thousands of units per shift) real processes vary more between
 *   entries than the binomial model allows, so a plain p-chart flags nearly everything. The chart reports
 *   that ratio (σz, Laney) and offers Laney p′ limits as a method the user chooses; it never switches on
 *   its own.
 * - Capability (Cp/Cpk) is not calculated: it needs measured variables, not counts.
 */

export type SpcMethod = 'p' | 'laney';

export interface Subgroup {
  id: string;
  date: Date;
  label: string;
  /** Subgroup size: units produced. */
  n: number;
  /** Nonconforming units: scrap. */
  x: number;
}

export interface SpcRule {
  key: string;
  label: string;
}

export const WESTERN_ELECTRIC: readonly SpcRule[] = [
  { key: 'we1', label: 'One point beyond a 3σ control limit' },
  { key: 'we2', label: 'Two of three consecutive points beyond 2σ on the same side' },
  { key: 'we3', label: 'Four of five consecutive points beyond 1σ on the same side' },
  { key: 'we4', label: 'Eight consecutive points on the same side of the centre line' },
];

/** Fewer baseline subgroups than this and the limits are reported as provisional. */
export const MIN_BASELINE_SUBGROUPS = 20;
/** σz above this is reported as overdispersion (display rule; the user decides which method to use). */
export const OVERDISPERSION_NOTE_AT = 1.5;
/** d2 for moving ranges of two. */
const D2 = 1.128;

export interface PChartPoint {
  id: string;
  date: Date;
  label: string;
  n: number;
  x: number;
  p: number;
  ucl: number;
  lcl: number;
  /** Distance from the centre line in chart σ units (after the Laney adjustment when chosen). */
  z: number;
  inBaseline: boolean;
  signals: string[];
}

export interface PChartResult {
  chartType: SpcMethod;
  centreLine: number | null;
  /** Laney σz from the baseline: 1 means the binomial model fits; higher means extra variation. */
  sigmaZ: number | null;
  baseline: { subgroups: number; units: number; nonconforming: number; provisional: boolean };
  points: PChartPoint[];
  signals: Array<{ rule: string; label: string; points: number }>;
  /** Why no limits could be calculated (no data, no scrap, …), or null. */
  unavailable: string | null;
  notes: string[];
}

const r6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** Moving-range estimate of the spread of z (Laney σz). */
function sigmaZ(z: number[]): number | null {
  if (z.length < 2) return null;
  let s = 0;
  for (let i = 1; i < z.length; i++) s += Math.abs(z[i] - z[i - 1]);
  return s / (z.length - 1) / D2;
}

/** Mark each point that completes a Western Electric pattern. */
export function westernElectric(z: readonly number[]): string[][] {
  const out = z.map(() => [] as string[]);
  const side = (v: number) => (v > 0 ? 1 : v < 0 ? -1 : 0);
  for (let i = 0; i < z.length; i++) {
    if (Math.abs(z[i]) > 3) out[i].push('we1');
    const s = side(z[i]);
    if (!s) continue;
    // Points in the last `len` (fewer at the start of the series) beyond `beyond`σ on this side.
    const windowCount = (len: number, beyond: number) => {
      let c = 0;
      for (let j = Math.max(i - len + 1, 0); j <= i; j++) if (side(z[j]) === s && Math.abs(z[j]) > beyond) c++;
      return c;
    };
    // The current point must itself be part of the pattern.
    if (Math.abs(z[i]) > 2 && windowCount(3, 2) >= 2) out[i].push('we2');
    if (Math.abs(z[i]) > 1 && windowCount(5, 1) >= 4) out[i].push('we3');
    if (i >= 7 && z.slice(i - 7, i + 1).every((v) => side(v) === s)) out[i].push('we4');
  }
  return out;
}

/**
 * p-chart over subgroups in time order. `inBaseline` selects the subgroups the limits are calculated
 * from (default: all of them, i.e. trial limits); the limits are then applied to every subgroup.
 */
export function pChart(
  subgroups: readonly Subgroup[],
  opts: { method?: SpcMethod; inBaseline?: (s: Subgroup) => boolean } = {},
): PChartResult {
  const method = opts.method ?? 'p';
  const usable = subgroups.filter((s) => s.n > 0).sort((a, b) => a.date.getTime() - b.date.getTime());
  const isBase = opts.inBaseline ?? (() => true);
  const base = usable.filter(isBase);
  const units = base.reduce((a, s) => a + s.n, 0);
  const bad = base.reduce((a, s) => a + s.x, 0);
  const baseline = {
    subgroups: base.length,
    units,
    nonconforming: bad,
    provisional: base.length < MIN_BASELINE_SUBGROUPS,
  };
  const empty = (unavailable: string): PChartResult => ({
    chartType: method,
    centreLine: null,
    sigmaZ: null,
    baseline,
    points: usable.map((s) => ({
      ...s,
      p: r6(s.x / s.n),
      ucl: 0,
      lcl: 0,
      z: 0,
      inBaseline: isBase(s),
      signals: [],
    })),
    signals: [],
    unavailable,
    notes: [],
  });
  if (!usable.length) return empty('No machine entries with units produced in this selection.');
  if (base.length < 2) return empty('The baseline needs at least two entries with units produced.');
  const pBar = bad / units;
  if (pBar <= 0) return empty('No scrap was recorded in the baseline, so there is no variation to chart.');
  if (pBar >= 1) return empty('Every unit in the baseline was scrapped; a p-chart cannot be drawn.');

  const sigma = (n: number) => Math.sqrt((pBar * (1 - pBar)) / n);
  const zRaw = (s: Subgroup) => (s.x / s.n - pBar) / sigma(s.n);
  const sz = sigmaZ(base.map(zRaw));
  const factor = method === 'laney' ? (sz ?? 1) : 1;

  const zs = usable.map((s) => zRaw(s) / factor);
  const marks = westernElectric(zs);
  const points: PChartPoint[] = usable.map((s, i) => {
    const half = 3 * sigma(s.n) * factor;
    return {
      ...s,
      p: r6(s.x / s.n),
      ucl: r6(Math.min(pBar + half, 1)),
      lcl: r6(Math.max(pBar - half, 0)),
      z: Math.round(zs[i] * 100) / 100,
      inBaseline: isBase(s),
      signals: marks[i],
    };
  });

  const notes: string[] = [];
  if (baseline.provisional)
    notes.push(
      `Limits are provisional: the baseline has ${base.length} entries; at least ${MIN_BASELINE_SUBGROUPS} are recommended.`,
    );
  if (sz !== null && sz > OVERDISPERSION_NOTE_AT)
    notes.push(
      method === 'p'
        ? `Entries vary ${round2(sz)}× more than the binomial model expects (σz = ${round2(sz)}). With large subgroups this makes p-chart limits very tight and most points signal. Laney p′ limits widen them by σz; choose that method if the extra variation is part of the normal process.`
        : `Laney p′ limits are ${round2(sz)}× wider than p-chart limits (σz = ${round2(sz)}).`,
    );
  if (method === 'laney' && sz !== null && sz < 1)
    notes.push(`σz = ${round2(sz)} is below 1, so Laney limits are narrower than p-chart limits.`);

  return {
    chartType: method,
    centreLine: r6(pBar),
    sigmaZ: sz === null ? null : Math.round(sz * 1000) / 1000,
    baseline,
    points,
    signals: WESTERN_ELECTRIC.map((r) => ({
      rule: r.key,
      label: r.label,
      points: points.filter((p) => p.signals.includes(r.key)).length,
    })),
    unavailable: null,
    notes,
  };
}

const round2 = (v: number) => Math.round(v * 100) / 100;
