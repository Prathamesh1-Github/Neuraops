import { addDays, dayKey, startOfDay } from '../../common/utils/dates';
import { machineRatios, sumMachine } from '../intelligence/calc/production';
import { kpiDef } from '../intelligence/catalog/kpi-registry';
import type { Dataset, MachineEntry, OrderRec, ProductEntry } from '../intelligence/engine/dataset';
import { groupBy, pctOf, round, sum } from '../intelligence/engine/stats';
import type { Basis, Direction, Unit } from '../intelligence/engine/types';

/**
 * Shared, deterministic KPI measurement for Operations Intelligence.
 *
 * One function per KPI, built on the same primitives and source rules as the intelligence reports
 * (sumMachine/machineRatios, the quality report's product-entry-first rule, the material-consumption
 * aggregation, the order-fulfilment OTD rule). A unit test checks every measure against the matching
 * report KPI, so a project baseline, a detection rule and a report always show the same number.
 */

export const SCOPE_KEYS = ['machine', 'product', 'shift', 'material', 'customer'] as const;
export type ScopeKey = (typeof SCOPE_KEYS)[number];
export type Scope = Partial<Record<ScopeKey, string>>;

export interface MeasureResult {
  kpiId: string;
  kpiVersion: number;
  value: number | null;
  unit: Unit;
  basis: Basis;
  records: Record<string, number>;
  notes: string[];
  /** complete · partial (runs with stated gaps) · insufficient (no data, value is null) */
  completeness: 'complete' | 'partial' | 'insufficient';
}

export interface DailyPoint {
  day: string;
  value: number;
}

export interface Measure {
  kpiId: string;
  name: string;
  unit: Unit;
  direction: Direction;
  basis: Basis;
  version: number;
  /** View permissions of the modules the measure reads. */
  requires: string[];
  financial: boolean;
  dims: ScopeKey[];
  /** Fewer records than this make the result partial (and detection will not use it). */
  minRecords: number;
  measure(ds: Dataset, scope: Scope, from: Date, toExcl: Date): MeasureResult;
  /** One value per day with data (for σ and trend). */
  daily(ds: Dataset, scope: Scope, from: Date, toExcl: Date): DailyPoint[];
}

const within = (d: Date, from: Date, toExcl: Date) => d >= from && d < toExcl;

interface Selected<T> {
  items: T[];
  notes: string[];
  recordLabel: string;
}

function define<T extends { date: Date }>(cfg: {
  kpiId: string;
  requires: string[];
  financial?: boolean;
  dims: ScopeKey[];
  minRecords: number;
  select: (ds: Dataset, scope: Scope, from: Date, toExcl: Date) => Selected<T>;
  value: (items: T[], ds: Dataset, scope: Scope) => number | null;
  /** Notes that depend on the selected items (e.g. unmeasured lines). */
  explain?: (items: T[], ds: Dataset) => string[];
  /** Records to report besides the main count. */
  extraRecords?: (items: T[]) => Record<string, number>;
}): Measure {
  const def = kpiDef(cfg.kpiId);
  return {
    kpiId: def.id,
    name: def.name,
    unit: def.unit,
    direction: def.direction,
    basis: def.basis,
    version: def.version,
    requires: cfg.requires,
    financial: cfg.financial ?? false,
    dims: cfg.dims,
    minRecords: cfg.minRecords,
    measure(ds, scope, from, toExcl) {
      const sel = cfg.select(ds, scope, from, toExcl);
      const value = sel.items.length ? cfg.value(sel.items, ds, scope) : null;
      const notes = [...sel.notes, ...(cfg.explain?.(sel.items, ds) ?? [])];
      if (!sel.items.length) notes.push(`No ${sel.recordLabel} in the period for this scope.`);
      else if (sel.items.length < cfg.minRecords)
        notes.push(
          `Only ${sel.items.length} ${sel.recordLabel}; at least ${cfg.minRecords} are needed for a stable figure.`,
        );
      return {
        kpiId: def.id,
        kpiVersion: def.version,
        value: round(value, 2),
        unit: def.unit,
        basis: def.basis,
        records: { [sel.recordLabel]: sel.items.length, ...(cfg.extraRecords?.(sel.items) ?? {}) },
        notes,
        completeness:
          value === null
            ? 'insufficient'
            : sel.items.length < cfg.minRecords || sel.notes.length
              ? 'partial'
              : 'complete',
      };
    },
    daily(ds, scope, from, toExcl) {
      const sel = cfg.select(ds, scope, from, toExcl);
      const out: DailyPoint[] = [];
      for (const [day, items] of groupBy(sel.items, (x) => dayKey(x.date))) {
        const v = cfg.value(items, ds, scope);
        if (v !== null && Number.isFinite(v)) out.push({ day, value: v });
      }
      return out.sort((a, b) => a.day.localeCompare(b.day));
    },
  };
}

// ── Sources (same filters as intelligence/reports/common.ts) ──

function machineEntries(ds: Dataset, s: Scope, from: Date, toExcl: Date): MachineEntry[] {
  return ds.machineEntries.filter(
    (e) =>
      within(e.date, from, toExcl) &&
      (!s.machine || e.machine === s.machine) &&
      (!s.product || e.productId === s.product) &&
      (!s.shift || e.shift === s.shift),
  );
}

function productEntries(ds: Dataset, s: Scope, from: Date, toExcl: Date): ProductEntry[] {
  return ds.productEntries.filter(
    (e) =>
      within(e.date, from, toExcl) &&
      (!s.machine || e.machine === s.machine) &&
      (!s.product || e.productId === s.product) &&
      (!s.shift || e.shift === s.shift) &&
      (!s.material || e.materials.some((m) => m.code === s.material)),
  );
}

const machineSel = (ds: Dataset, s: Scope, from: Date, toExcl: Date): Selected<MachineEntry> => ({
  items: machineEntries(ds, s, from, toExcl),
  notes: [],
  recordLabel: 'machine entries',
});

interface QRow {
  date: Date;
  total: number;
  scrap: number;
  rework: number;
  good: number;
}

/** Quality source rule of the quality report: product entries, machine entries when a period has none. */
function qualitySel(ds: Dataset, s: Scope, from: Date, toExcl: Date): Selected<QRow> {
  const pe = productEntries(ds, s, from, toExcl);
  if (pe.length) return { items: pe, notes: [], recordLabel: 'product entries' };
  const me = machineEntries(ds, s, from, toExcl);
  return {
    items: me,
    notes: me.length ? ['No product entries in the period: machine entries used instead.'] : [],
    recordLabel: me.length ? 'machine entries' : 'product entries',
  };
}

const machine = (pick: (r: ReturnType<typeof machineRatios>) => number | null) => (items: MachineEntry[]) =>
  pick(machineRatios(sumMachine(items)));

const PRODUCTION = ['production.view', 'machines.view'];
const MACHINE_DIMS: ScopeKey[] = ['machine', 'product', 'shift'];

/** Orders due in the window, judged exactly like the order-fulfilment report. */
interface DueOrder {
  date: Date;
  order: OrderRec;
}

function dueOrders(ds: Dataset, s: Scope, from: Date, toExcl: Date): Selected<DueOrder> {
  const today = startOfDay(ds.today);
  const effective = (o: OrderRec) => o.delivered + o.remaining;
  const items = ds.orders
    .filter(
      (o) =>
        o.status !== 'Fully Cancelled' &&
        within(o.dueDate, from, toExcl) &&
        effective(o) > 0 &&
        (o.dueDate < today || o.remaining <= 0) &&
        (!s.customer || o.customerId === s.customer) &&
        (!s.product || o.productId === s.product),
    )
    .map((order) => ({ date: order.dueDate, order }));
  return { items, notes: [], recordLabel: 'orders due' };
}

function onTime(o: OrderRec): boolean {
  const effective = o.delivered + o.remaining;
  const cutoff = addDays(startOfDay(o.dueDate), 1);
  const by = Math.min(sum(o.deliveries.filter((d) => d.date < cutoff).map((d) => d.qty)), effective);
  return by >= effective - 1e-9;
}

/** Material usage variance, aggregated as in the material-consumption report. */
function variancePct(items: ProductEntry[], ds: Dataset, s: Scope): number | null {
  const price = new Map(ds.materials.map((m) => [m.code, m.price]));
  let std = 0;
  let actual = 0;
  for (const e of items)
    for (const m of e.materials) {
      if (s.material && m.code !== s.material) continue;
      const p = price.get(m.code) ?? 0;
      std += (m.estimated ?? 0) * p;
      actual += (m.actual ?? 0) * p;
    }
  return pctOf(actual - std, std);
}

function unmeasured(items: ProductEntry[]): number {
  return items.filter(
    (e) => e.materials.length > 0 && e.materials.every((m) => Math.abs((m.actual ?? 0) - (m.estimated ?? 0)) <= 1e-9),
  ).length;
}

export const MEASURES: readonly Measure[] = [
  define({
    kpiId: 'oee.oee',
    requires: PRODUCTION,
    dims: MACHINE_DIMS,
    minRecords: 5,
    select: machineSel,
    value: machine((r) => r.oee),
  }),
  define({
    kpiId: 'oee.availability',
    requires: PRODUCTION,
    dims: MACHINE_DIMS,
    minRecords: 5,
    select: machineSel,
    value: machine((r) => r.availability),
  }),
  define({
    kpiId: 'oee.performance',
    requires: PRODUCTION,
    dims: MACHINE_DIMS,
    minRecords: 5,
    select: machineSel,
    value: machine((r) => r.performance),
    explain: (items) => {
      const capped = sumMachine(items).capped;
      return capped ? [`${capped} entries ran faster than the recorded ideal cycle (performance capped at 100%).`] : [];
    },
  }),
  define({
    kpiId: 'oee.quality',
    requires: PRODUCTION,
    dims: MACHINE_DIMS,
    minRecords: 5,
    select: machineSel,
    value: machine((r) => r.quality),
  }),
  define({
    kpiId: 'cycle.deviation',
    requires: PRODUCTION,
    dims: MACHINE_DIMS,
    minRecords: 5,
    select: machineSel,
    value: machine((r) => r.cycleDeviation),
  }),
  define({
    kpiId: 'time.downtime_share',
    requires: PRODUCTION,
    dims: MACHINE_DIMS,
    minRecords: 5,
    select: machineSel,
    value: (items) => {
      const s = sumMachine(items);
      return pctOf(s.downtime, s.planned);
    },
  }),
  define({
    kpiId: 'time.changeover_share',
    requires: PRODUCTION,
    dims: MACHINE_DIMS,
    minRecords: 5,
    select: machineSel,
    value: (items) => {
      const s = sumMachine(items);
      return pctOf(s.changeover, s.planned);
    },
    explain: (items) =>
      items.length && items.every((e) => e.changeover === 0)
        ? ['No changeover time is recorded on these entries: 0 may mean "not recorded".']
        : [],
  }),
  define({
    kpiId: 'quality.scrap_rate',
    requires: ['production.view'],
    dims: MACHINE_DIMS,
    minRecords: 5,
    select: qualitySel,
    value: (items) => pctOf(sum(items.map((r) => r.scrap)), sum(items.map((r) => r.total))),
  }),
  define({
    kpiId: 'quality.fpy',
    requires: ['production.view'],
    dims: MACHINE_DIMS,
    minRecords: 5,
    select: qualitySel,
    value: (items) =>
      pctOf(sum(items.map((r) => r.good)) - sum(items.map((r) => r.rework)), sum(items.map((r) => r.total))),
  }),
  define({
    kpiId: 'quality.rework_rate',
    requires: ['production.view'],
    dims: MACHINE_DIMS,
    minRecords: 5,
    select: qualitySel,
    value: (items) => pctOf(sum(items.map((r) => r.rework)), sum(items.map((r) => r.total))),
  }),
  define({
    kpiId: 'mat.variance_pct',
    requires: ['production.view', 'inventory.view'],
    dims: ['product', 'material', 'machine', 'shift'],
    minRecords: 5,
    select: (ds, s, from, toExcl) => ({
      items: productEntries(ds, s, from, toExcl),
      notes: [],
      recordLabel: 'product entries',
    }),
    value: variancePct,
    explain: (items) => {
      const n = unmeasured(items);
      return n
        ? [
            `${n} of ${items.length} product entries report actual usage equal to the BOM (what the form saves when it is left blank), so their variance may be unmeasured.`,
          ]
        : [];
    },
    extraRecords: (items) => ({ 'entries with actual = BOM': unmeasured(items) }),
  }),
  define({
    kpiId: 'fulfil.otd_orders',
    requires: ['sales.view', 'inventory.view'],
    dims: ['customer', 'product'],
    minRecords: 5,
    select: dueOrders,
    value: (items) => pctOf(items.filter((x) => onTime(x.order)).length, items.length),
  }),
];

export const MEASURE_BY_KPI = new Map(MEASURES.map((m) => [m.kpiId, m]));

/** Measure a KPI for a scope and period; refuses dimensions the KPI cannot be cut by. */
export function measureKpi(ds: Dataset, kpiId: string, scope: Scope, from: Date, toExcl: Date): MeasureResult {
  const m = MEASURE_BY_KPI.get(kpiId);
  if (!m) throw new Error(`KPI ${kpiId} cannot be measured for projects`);
  return m.measure(ds, cleanScope(m, scope), from, toExcl);
}

/** Keep only the dimensions the measure supports (others would silently not filter). */
export function cleanScope(m: Measure, scope: Scope): Scope {
  const out: Scope = {};
  for (const k of m.dims) if (scope[k]) out[k] = scope[k];
  return out;
}

export function unsupportedScope(m: Measure, scope: Scope): ScopeKey[] {
  return SCOPE_KEYS.filter((k) => scope[k] && !m.dims.includes(k));
}
