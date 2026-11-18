import type { MachineEntry } from '../engine/dataset';
import { pctOf, ratio, round } from '../engine/stats';

/**
 * Sums of machine entries. Ratios are always taken from sums (long runs weigh more than short ones),
 * exactly like production/oee.ts aggregateOee, which the unit test cross-checks.
 */
export interface MachineSums {
  entries: number;
  available: number;
  planned: number;
  downtime: number;
  changeover: number;
  run: number;
  /** Ideal seconds for all units made (ideal s × total). */
  idealSeconds: number;
  total: number;
  good: number;
  scrap: number;
  rework: number;
  capacity: number;
  /** Σ per entry of max(run − ideal time, 0), minutes. */
  speedLoss: number;
  /** Σ per entry ideal time of scrapped units, minutes. */
  qualityLoss: number;
  /** Entries where the ideal time exceeded run time (performance capped at 100%). */
  capped: number;
  /** Entries with downtime > 0. */
  withDowntime: number;
}

export function sumMachine(entries: readonly MachineEntry[]): MachineSums {
  const s: MachineSums = {
    entries: entries.length,
    available: 0,
    planned: 0,
    downtime: 0,
    changeover: 0,
    run: 0,
    idealSeconds: 0,
    total: 0,
    good: 0,
    scrap: 0,
    rework: 0,
    capacity: 0,
    speedLoss: 0,
    qualityLoss: 0,
    capped: 0,
    withDowntime: 0,
  };
  for (const e of entries) {
    s.available += e.available;
    s.planned += e.planned;
    s.downtime += e.downtime;
    s.changeover += e.changeover;
    s.run += e.run;
    s.idealSeconds += e.idealCycle * e.total;
    s.total += e.total;
    s.good += e.good;
    s.scrap += e.scrap;
    s.rework += e.rework;
    s.capacity += e.capacity;
    const idealMin = (e.idealCycle * e.total) / 60;
    s.speedLoss += Math.max(e.run - idealMin, 0);
    s.qualityLoss += (e.idealCycle * e.scrap) / 60;
    if (idealMin > e.run + 1e-9 && e.total > 0) s.capped += 1;
    if (e.downtime > 0) s.withDowntime += 1;
  }
  return s;
}

export interface MachineRatios {
  availability: number | null;
  performance: number | null;
  quality: number | null;
  oee: number | null;
  utilization: number | null;
  unitsPerHour: number | null;
  capacityAttainment: number | null;
  /** % the effective cycle is slower than ideal (negative: faster than the ideal recorded). */
  cycleDeviation: number | null;
  /** Effective seconds per unit = run seconds ÷ units. */
  effectiveCycle: number | null;
  /** Weighted ideal seconds per unit = Σ ideal × units ÷ units. */
  idealCycle: number | null;
  scrapRate: number | null;
  reworkRate: number | null;
  fpy: number | null;
}

export function machineRatios(s: MachineSums): MachineRatios {
  const a = ratio(s.run, s.planned);
  const pRaw = ratio(s.idealSeconds, s.run * 60);
  const p = pRaw === null ? null : Math.min(pRaw, 1);
  const q = ratio(s.good, s.total);
  const pct = (x: number | null) => (x === null ? null : round(x * 100, 2));
  return {
    availability: pct(a),
    performance: s.total ? pct(p) : null,
    quality: pct(q),
    oee: a !== null && p !== null && q !== null && s.total ? pct(a * p * q) : null,
    utilization: pctOf(s.run, s.available),
    unitsPerHour: s.run ? round(s.total / (s.run / 60), 1) : null,
    capacityAttainment: pctOf(s.total, s.capacity),
    cycleDeviation: s.idealSeconds ? round(((s.run * 60) / s.idealSeconds - 1) * 100, 2) : null,
    effectiveCycle: s.total ? round((s.run * 60) / s.total, 4) : null,
    idealCycle: s.total ? round(s.idealSeconds / s.total, 4) : null,
    scrapRate: pctOf(s.scrap, s.total),
    reworkRate: pctOf(s.rework, s.total),
    fpy: pctOf(s.good - s.rework, s.total),
  };
}

/** Hours with one decimal. */
export const hours = (minutes: number): number => round(minutes / 60, 1) ?? 0;
