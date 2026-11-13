import { ratioToPct } from '../../common/utils/math';

/** Inputs of one machine production entry (times in minutes, idealCycleTime in seconds per unit). */
export interface ProductionInputs {
  plannedProductionTime?: number | null;
  totalDowntime?: number | null;
  changeoverTime?: number | null;
  totalUnitsProduced?: number | null;
  scrapUnits?: number | null;
  reworkUnits?: number | null;
  idealCycleTime?: number | null;
}

export interface ProductionCalculated {
  actualMachineRunTime: number;
  actualProductionTime: number;
  totalTimeTaken: number;
  goodUnitsProduced: number;
  goodUnitsWithoutRework: number;
  maxProductionCapacity: number;
  availability: number;
  performance: number;
  quality: number;
  oee: number;
}

/**
 * Per-entry OEE (unchanged from the legacy model):
 *   run time      = planned − downtime − changeover
 *   availability  = run ÷ planned
 *   performance   = ideal cycle × units ÷ run seconds   (capped at 100%)
 *   quality       = good ÷ total
 *   OEE           = availability × performance × quality
 */
export function calculateProduction(p: ProductionInputs): ProductionCalculated {
  const planned = Number(p.plannedProductionTime) || 0;
  const runTime = Math.max(planned - (Number(p.totalDowntime) || 0) - (Number(p.changeoverTime) || 0), 0);
  const total = Number(p.totalUnitsProduced) || 0;
  const scrap = Number(p.scrapUnits) || 0;
  const rework = Number(p.reworkUnits) || 0;
  const good = Math.max(total - scrap, 0);
  const ideal = Number(p.idealCycleTime) || 0;

  const availability = planned > 0 ? runTime / planned : 0;
  // Performance can't exceed 100% — if it would, the ideal cycle time entered is too slow.
  const performance = runTime > 0 && ideal > 0 ? Math.min((ideal * total) / (runTime * 60), 1) : 0;
  const quality = total > 0 ? good / total : 0;

  return {
    actualMachineRunTime: runTime,
    actualProductionTime: runTime,
    totalTimeTaken: planned,
    goodUnitsProduced: good,
    goodUnitsWithoutRework: Math.max(good - rework, 0),
    maxProductionCapacity: ideal > 0 ? Math.floor((planned * 60) / ideal) : 0,
    availability: ratioToPct(availability),
    performance: ratioToPct(performance),
    quality: ratioToPct(quality),
    oee: ratioToPct(availability * performance * quality),
  };
}

export interface OeeEntry {
  plannedProductionTime: number;
  availableMachineTime: number;
  actualMachineRunTime: number;
  totalDowntime: number;
  changeoverTime: number;
  idealCycleTime: number;
  totalUnitsProduced: number;
  goodUnitsProduced: number;
  goodUnitsWithoutRework: number;
  scrapUnits: number;
  maxProductionCapacity: number;
}

export interface OeeAggregate {
  entries: number;
  plannedMinutes: number;
  availableMinutes: number;
  runMinutes: number;
  downtimeMinutes: number;
  changeoverMinutes: number;
  totalUnits: number;
  goodUnits: number;
  scrapUnits: number;
  reworkUnits: number;
  availability: number;
  performance: number;
  quality: number;
  oee: number;
  defectRate: number;
  reworkRate: number;
  firstPassYield: number;
  capacityUtilization: number;
  utilization: number;
  unitsPerHour: number;
}

/**
 * Aggregate OEE over many entries using SUMS (not averages of percentages), so long shifts weigh
 * more than short ones:
 *   availability = Σ run ÷ Σ planned;  performance = Σ(ideal × units) ÷ Σ run (capped);
 *   quality = Σ good ÷ Σ total;  OEE = availability × performance × quality
 */
export function aggregateOee(entries: readonly OeeEntry[]): OeeAggregate {
  const t = entries.reduce(
    (a, p) => {
      a.planned += p.plannedProductionTime || 0;
      a.available += p.availableMachineTime || 0;
      a.run += p.actualMachineRunTime || 0;
      a.downtime += p.totalDowntime || 0;
      a.changeover += p.changeoverTime || 0;
      a.idealSeconds += (p.idealCycleTime || 0) * (p.totalUnitsProduced || 0);
      a.total += p.totalUnitsProduced || 0;
      a.good += p.goodUnitsProduced || 0;
      a.goodFirstPass += p.goodUnitsWithoutRework || 0;
      a.scrap += p.scrapUnits || 0;
      a.capacity += p.maxProductionCapacity || 0;
      return a;
    },
    {
      planned: 0,
      available: 0,
      run: 0,
      downtime: 0,
      changeover: 0,
      idealSeconds: 0,
      total: 0,
      good: 0,
      goodFirstPass: 0,
      scrap: 0,
      capacity: 0,
    },
  );
  const ratio = (a: number, b: number) => (b ? a / b : 0);
  const availability = ratio(t.run, t.planned);
  const performance = Math.min(ratio(t.idealSeconds, t.run * 60), 1);
  const quality = ratio(t.good, t.total);
  return {
    entries: entries.length,
    plannedMinutes: t.planned,
    availableMinutes: t.available,
    runMinutes: t.run,
    downtimeMinutes: t.downtime,
    changeoverMinutes: t.changeover,
    totalUnits: t.total,
    goodUnits: t.good,
    scrapUnits: t.scrap,
    reworkUnits: t.good - t.goodFirstPass,
    availability: ratioToPct(availability),
    performance: ratioToPct(performance),
    quality: ratioToPct(quality),
    oee: ratioToPct(availability * performance * quality),
    defectRate: ratioToPct(ratio(t.scrap, t.total)),
    reworkRate: ratioToPct(ratio(t.good - t.goodFirstPass, t.total)),
    firstPassYield: ratioToPct(ratio(t.goodFirstPass, t.total)),
    capacityUtilization: ratioToPct(ratio(t.total, t.capacity)),
    utilization: ratioToPct(ratio(t.run, t.available)),
    unitsPerHour: Math.round(ratio(t.total, t.run / 60) * 10) / 10,
  };
}

/** Group items by a key, preserving first-seen key order (like the legacy `(by[k] ||= []).push(x)`). */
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
