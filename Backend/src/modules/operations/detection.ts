import { addDays, dayKey, startOfDay } from '../../common/utils/dates';
import { capacityPlan, materialPlan } from '../intelligence/calc/planning';
import { machineRatios, sumMachine } from '../intelligence/calc/production';
import type { Dataset } from '../intelligence/engine/dataset';
import { mean, pctOf, round, slope, stdev, sum } from '../intelligence/engine/stats';
import { MEASURE_BY_KPI, type Scope } from './measures';

/**
 * Deterministic problem detection. Each rule is a pure function of the dataset and its parameters;
 * a company can change the parameters or switch a rule off (oi_settings). No rule ever declares a
 * root cause or a validated problem: it raises an *anomaly* (statistically unusual against its own
 * baseline) or a *deviation* (against a standard, target or promise), with its evidence, confidence
 * and data limitations. A person validates it.
 */

export type ProblemCategory =
  | 'oee'
  | 'quality'
  | 'downtime'
  | 'cycle-time'
  | 'changeover'
  | 'material'
  | 'inventory-shortage'
  | 'excess-inventory'
  | 'dispatch'
  | 'cost'
  | 'customer-quality'
  | 'improvement-regression'
  | 'capacity'
  | 'kpi-target';

export type Confidence = 'high' | 'medium' | 'low';

export interface Impact {
  value: number;
  unit: 'INR' | 'units' | 'h' | 'days' | 'orders';
  /** actual: recorded amounts · standard: valued at master standards · estimate: derived with a stated assumption */
  basis: 'actual' | 'standard' | 'estimate';
  note: string;
}

export interface Signal {
  ruleKey: string;
  dedupeKey: string;
  category: ProblemCategory;
  kind: 'anomaly' | 'deviation';
  title: string;
  scope: Scope;
  scopeLabel: string;
  kpiId: string | null;
  unit: string | null;
  window: { from: string; to: string };
  baseline: { from: string; to: string; value: number | null } | null;
  actual: number | null;
  target: number | null;
  /** actual − baseline (or − target for deviations), in the KPI's unit (pp for %). */
  deviation: number | null;
  trend: 'worsening' | 'improving' | 'stable' | 'n/a';
  impact: Impact | null;
  confidence: Confidence;
  confidenceReason: string;
  reason: string;
  evidence: string[];
  limitations: string[];
  /** Permissions needed to see the signal. */
  requires: string[];
  /** The impact is money. */
  financial: boolean;
  /** Higher = more urgent (0–1), e.g. stock cover vs lead time. */
  urgency: number;
  /** Threshold the rule used for the deviation (for the priority magnitude factor). */
  threshold: number;
  /** Where to look in the existing reports. */
  drill: { report: string; filters: Record<string, string>; from: string; to: string } | null;
}

export interface RuleParam {
  key: string;
  label: string;
  default: number;
  min: number;
  max: number;
  unit?: string;
}

export interface RuleDefinition {
  key: string;
  name: string;
  category: ProblemCategory;
  description: string;
  requires: string[];
  params: RuleParam[];
}

/** Improvement projects the regression rule monitors (loaded by the service). */
export interface MonitoredProject {
  id: string;
  number: string;
  title: string;
  kpiId: string;
  scope: Scope;
  baseline: number;
  best: number;
}

export interface DetectionInput {
  ds: Dataset;
  /** Parameters per rule (defaults merged with company overrides). */
  params: Record<string, Record<string, number>>;
  enabled: Record<string, boolean>;
  projects: MonitoredProject[];
  /** Company KPI targets in force (oi_kpi_targets). */
  targets: Array<{ kpiId: string; scope: Scope; target: number; label: string }>;
}

const W = { key: 'windowDays', label: 'Recent window', default: 14, min: 7, max: 90, unit: 'days' };
const B = {
  key: 'baselineDays',
  label: 'Baseline window (before the recent window)',
  default: 56,
  min: 14,
  max: 365,
  unit: 'days',
};
const MIN = { key: 'minEntries', label: 'Minimum entries in each window', default: 5, min: 3, max: 100 };
const Z = {
  key: 'minZ',
  label: 'Statistical bar (σ of the baseline daily values, adjusted for the window length)',
  default: 2,
  min: 1,
  max: 4,
  unit: 'σ',
};

export const RULES: readonly RuleDefinition[] = [
  {
    key: 'oee-drop',
    name: 'OEE drop',
    category: 'oee',
    description: 'A machine’s OEE in the recent window is lower than in its baseline window.',
    requires: ['production.view', 'machines.view'],
    params: [W, B, MIN, Z, { key: 'minDropPp', label: 'Minimum drop', default: 5, min: 1, max: 50, unit: 'pp' }],
  },
  {
    key: 'scrap-rise',
    name: 'Scrap rate increase',
    category: 'quality',
    description: 'A product’s scrap rate in the recent window is higher than in its baseline window.',
    requires: ['production.view', 'products.view'],
    params: [
      W,
      B,
      MIN,
      Z,
      { key: 'minRisePp', label: 'Minimum rise', default: 0.5, min: 0.1, max: 20, unit: 'pp' },
      { key: 'minRelative', label: 'Minimum relative rise', default: 25, min: 5, max: 500, unit: '%' },
    ],
  },
  {
    key: 'scrap-above-tolerance',
    name: 'Scrap above defect tolerance',
    category: 'quality',
    description: 'A product’s scrap rate in the recent window exceeds the defect tolerance on the product master.',
    requires: ['production.view', 'products.view'],
    params: [W, MIN],
  },
  {
    key: 'downtime-rise',
    name: 'Downtime increase',
    category: 'downtime',
    description: 'A machine loses a larger share of planned time to downtime than in its baseline window.',
    requires: ['production.view', 'machines.view'],
    params: [W, B, MIN, Z, { key: 'minRisePp', label: 'Minimum rise', default: 5, min: 1, max: 50, unit: 'pp' }],
  },
  {
    key: 'cycle-slow',
    name: 'Cycle time slower than standard',
    category: 'cycle-time',
    description: 'A machine’s effective cycle (run time ÷ units) is slower than the ideal cycle on its entries.',
    requires: ['production.view', 'machines.view'],
    params: [
      W,
      MIN,
      { key: 'minDeviation', label: 'Minimum deviation from ideal', default: 15, min: 2, max: 200, unit: '%' },
    ],
  },
  {
    key: 'changeover-rise',
    name: 'Changeover time increase',
    category: 'changeover',
    description:
      'A machine spends a larger share of planned time on changeovers than in its baseline (only machines that record changeovers).',
    requires: ['production.view', 'machines.view'],
    params: [W, B, MIN, Z, { key: 'minRisePp', label: 'Minimum rise', default: 2, min: 0.5, max: 50, unit: 'pp' }],
  },
  {
    key: 'material-variance',
    name: 'Material usage above BOM',
    category: 'material',
    description:
      'Actual material used for a product exceeds its BOM by more than the material’s wastage allowance and the threshold.',
    requires: ['production.view', 'inventory.view'],
    params: [W, MIN, { key: 'minVariancePct', label: 'Minimum variance', default: 3, min: 0.5, max: 100, unit: '%' }],
  },
  {
    key: 'stockout-risk',
    name: 'Raw material stock-out risk',
    category: 'inventory-shortage',
    description: 'Stock covers fewer days of recent consumption than the material’s lead time.',
    requires: ['inventory.view', 'production.view'],
    params: [
      { key: 'usageDays', label: 'Consumption window', default: 30, min: 7, max: 180, unit: 'days' },
      { key: 'bufferDays', label: 'Safety buffer added to the lead time', default: 3, min: 0, max: 60, unit: 'days' },
    ],
  },
  {
    key: 'excess-stock',
    name: 'Excess or non-moving material',
    category: 'excess-inventory',
    description: 'Material stock covers far more days than recent consumption needs, or has not moved.',
    requires: ['inventory.view', 'production.view'],
    params: [
      { key: 'usageDays', label: 'Consumption window', default: 90, min: 30, max: 365, unit: 'days' },
      {
        key: 'maxCoverDays',
        label: 'Cover above which stock is excess',
        default: 180,
        min: 30,
        max: 1000,
        unit: 'days',
      },
      { key: 'minValue', label: 'Minimum stock value', default: 25000, min: 0, max: 100000000, unit: '₹' },
    ],
  },
  {
    key: 'fg-shortage',
    name: 'Finished goods short for orders due soon',
    category: 'dispatch',
    description: 'Open order quantity due within the horizon exceeds the product’s finished stock.',
    requires: ['sales.view', 'inventory.view'],
    params: [{ key: 'horizonDays', label: 'Due within', default: 14, min: 1, max: 90, unit: 'days' }],
  },
  {
    key: 'overdue-orders',
    name: 'Orders past their promised date',
    category: 'dispatch',
    description: 'A customer has open orders past the promised delivery date.',
    requires: ['sales.view', 'customers.view'],
    params: [{ key: 'minDaysLate', label: 'Days late before raising', default: 1, min: 0, max: 60, unit: 'days' }],
  },
  {
    key: 'otd-drop',
    name: 'On-time delivery drop',
    category: 'dispatch',
    description: 'Company-wide on-time delivery in the recent window is lower than in the baseline window.',
    requires: ['sales.view', 'inventory.view'],
    params: [
      { ...W, default: 30 },
      { ...B, default: 90 },
      { ...MIN, label: 'Minimum orders due in each window' },
      { key: 'minDropPp', label: 'Minimum drop', default: 10, min: 1, max: 100, unit: 'pp' },
    ],
  },
  {
    key: 'price-rise',
    name: 'Purchase price increase',
    category: 'cost',
    description: 'Receipts in the recent window were priced above the material’s earlier average receipt price.',
    requires: ['grn.view', 'inventory.view'],
    params: [
      { ...W, default: 30 },
      { ...B, default: 180 },
      { key: 'minRisePct', label: 'Minimum price rise', default: 5, min: 0.5, max: 200, unit: '%' },
    ],
  },
  {
    key: 'quality-claims',
    name: 'Customer quality claims',
    category: 'customer-quality',
    description: 'Credit notes for quality issues or returns were issued to a customer in the recent window.',
    requires: ['sales.view', 'customers.view'],
    params: [{ ...W, default: 30 }],
  },
  {
    key: 'capacity-overload',
    name: 'Machine overloaded by the open order book',
    category: 'capacity',
    description:
      'The machine hours needed for open orders in the horizon exceed the hours the machine has (same calculation as the capacity report).',
    requires: ['production.view', 'machines.view', 'products.view', 'sales.view'],
    params: [
      { key: 'horizonDays', label: 'Planning horizon', default: 28, min: 7, max: 120, unit: 'days' },
      { key: 'workingDaysPerWeek', label: 'Working days per week', default: 6, min: 1, max: 7, unit: 'days' },
      { key: 'minUtilisation', label: 'Raise above utilisation', default: 100, min: 80, max: 200, unit: '%' },
    ],
  },
  {
    key: 'mrp-shortage',
    name: 'Material short for open orders',
    category: 'inventory-shortage',
    description:
      'Exploding open orders through the BOM, the material runs out and must be ordered within the look-ahead (same calculation as the MRP report).',
    requires: ['inventory.view', 'sales.view', 'products.view'],
    params: [
      {
        key: 'lookaheadDays',
        label: 'Raise when the order-by date is within',
        default: 7,
        min: 0,
        max: 60,
        unit: 'days',
      },
    ],
  },
  {
    key: 'kpi-off-target',
    name: 'KPI off its target',
    category: 'kpi-target',
    description: 'A KPI the company set a target for is worse than the target over the recent window.',
    requires: [],
    params: [
      { ...W, default: 14 },
      { key: 'tolerancePct', label: 'Tolerance before raising', default: 5, min: 0, max: 50, unit: '% of target' },
    ],
  },
  {
    key: 'improvement-regression',
    name: 'Improvement not holding',
    category: 'improvement-regression',
    description:
      'A standardised improvement’s KPI has fallen back by more than the allowed share of the gain it achieved.',
    requires: [],
    params: [
      { key: 'windowDays', label: 'Monitoring window', default: 28, min: 7, max: 120, unit: 'days' },
      { key: 'maxLossPct', label: 'Share of the gain that may be lost', default: 50, min: 10, max: 100, unit: '%' },
    ],
  },
];

export const RULE_BY_KEY = new Map(RULES.map((r) => [r.key, r]));

export function defaultParams(rule: RuleDefinition): Record<string, number> {
  return Object.fromEntries(rule.params.map((p) => [p.key, p.default]));
}

// ── Helpers ──

interface Windows {
  recentFrom: Date;
  toExcl: Date;
  baseFrom: Date;
}

function windows(ds: Dataset, p: Record<string, number>): Windows {
  const toExcl = addDays(startOfDay(ds.today), 1);
  const recentFrom = addDays(toExcl, -p.windowDays);
  const baseFrom = addDays(recentFrom, -(p.baselineDays ?? 0));
  return { recentFrom, toExcl, baseFrom };
}

const lastDayKey = (toExcl: Date) => dayKey(addDays(toExcl, -1));
const range = (from: Date, toExcl: Date) => ({ from: dayKey(from), to: lastDayKey(toExcl) });

/**
 * Confidence that the recent mean differs from the baseline: z = |recent − baseline| ÷ (σ_daily ÷ √days_recent).
 * high: z ≥ max(3, minZ + 1) · medium: z ≥ minZ · otherwise low. Too few days → low.
 */
export function confidenceOf(
  baselineDaily: number[],
  recentDays: number,
  diff: number,
  minZ: number,
): { level: Confidence; z: number | null; reason: string } {
  const sd = stdev(baselineDaily);
  if (baselineDaily.length < 7 || recentDays < 3 || sd === null) {
    return {
      level: 'low',
      z: null,
      reason: `Too few days with data to test the change (${baselineDaily.length} baseline days, ${recentDays} recent days).`,
    };
  }
  if (sd === 0) {
    return {
      level: Math.abs(diff) > 0 ? 'high' : 'low',
      z: null,
      reason: 'The baseline did not vary from day to day, so any change stands out.',
    };
  }
  const z = Math.abs(diff) / (sd / Math.sqrt(recentDays));
  const level: Confidence = z >= Math.max(3, minZ + 1) ? 'high' : z >= minZ ? 'medium' : 'low';
  return {
    level,
    z: round(z, 2),
    reason: `The change is ${round(z, 1)}σ of the baseline’s day-to-day variation (σ ${round(sd, 2)} over ${baselineDaily.length} days, ${recentDays} recent days).`,
  };
}

function trendOf(daily: number[], higherIsWorse: boolean): Signal['trend'] {
  const s = slope(daily);
  if (s === null) return 'n/a';
  const m = Math.abs(mean(daily) ?? 0);
  if (Math.abs(s) * daily.length < Math.max(m * 0.05, 1e-9)) return 'stable';
  return s > 0 === higherIsWorse ? 'worsening' : 'improving';
}

const n0 = (x: number | null, d = 0) => (x === null ? '—' : x.toLocaleString('en-IN', { maximumFractionDigits: d }));
const inr = (x: number) => `₹${Math.round(x).toLocaleString('en-IN')}`;

interface Names {
  machine: (code: string) => string;
  product: (id: string) => string;
  material: (code: string) => string;
  customer: (id: string) => string;
}

function names(ds: Dataset): Names {
  const m = new Map(ds.machines.map((x) => [x.code, x.name]));
  const p = new Map(ds.products.map((x) => [x.id, `${x.code} · ${x.name}`]));
  const mat = new Map(ds.materials.map((x) => [x.code, `${x.code} · ${x.name}`]));
  const c = new Map(ds.customers.map((x) => [x.id, x.name]));
  return {
    machine: (code) => (m.has(code) ? `${code} · ${m.get(code)}` : code),
    product: (id) => p.get(id) ?? 'Deleted product',
    material: (code) => mat.get(code) ?? code,
    customer: (id) => c.get(id) ?? 'Deleted customer',
  };
}

/** A recent-vs-baseline comparison of one measure for one scope. */
function compare(
  ds: Dataset,
  kpiId: string,
  scope: Scope,
  w: Windows,
  minEntries: number,
  minZ: number,
): {
  recent: number;
  base: number;
  diff: number;
  conf: ReturnType<typeof confidenceOf>;
  trend: Signal['trend'];
  recentRecords: number;
  baseRecords: number;
  notes: string[];
} | null {
  const m = MEASURE_BY_KPI.get(kpiId)!;
  const r = m.measure(ds, scope, w.recentFrom, w.toExcl);
  const b = m.measure(ds, scope, w.baseFrom, w.recentFrom);
  const rn = Object.values(r.records)[0] ?? 0;
  const bn = Object.values(b.records)[0] ?? 0;
  if (r.value === null || b.value === null || rn < minEntries || bn < minEntries) return null;
  const baseDaily = m.daily(ds, scope, w.baseFrom, w.recentFrom).map((d) => d.value);
  const recentDaily = m.daily(ds, scope, w.recentFrom, w.toExcl).map((d) => d.value);
  const diff = r.value - b.value;
  return {
    recent: r.value,
    base: b.value,
    diff,
    conf: confidenceOf(baseDaily, recentDaily.length, diff, minZ),
    trend: trendOf(recentDaily, m.direction === 'lower-better'),
    recentRecords: rn,
    baseRecords: bn,
    notes: [...new Set([...r.notes, ...b.notes])],
  };
}

function base(
  rule: RuleDefinition,
  p: Partial<Signal> & Pick<Signal, 'dedupeKey' | 'title' | 'scope' | 'scopeLabel' | 'reason' | 'window'>,
): Signal {
  return {
    ruleKey: rule.key,
    category: rule.category,
    kind: 'anomaly',
    kpiId: null,
    unit: null,
    baseline: null,
    actual: null,
    target: null,
    deviation: null,
    trend: 'n/a',
    impact: null,
    confidence: 'medium',
    confidenceReason: '',
    evidence: [],
    limitations: [],
    requires: rule.requires,
    financial: false,
    urgency: 0.3,
    threshold: 1,
    drill: null,
    ...p,
  };
}

const RANK: Record<Confidence, number> = { low: 0, medium: 1, high: 2 };

// ── Rules ──

type RuleFn = (input: DetectionInput, rule: RuleDefinition, p: Record<string, number>) => Signal[];

const oeeDrop: RuleFn = ({ ds }, rule, p) => {
  const w = windows(ds, p);
  const N = names(ds);
  const out: Signal[] = [];
  for (const mc of ds.machines) {
    const c = compare(ds, 'oee.oee', { machine: mc.code }, w, p.minEntries, p.minZ);
    if (!c || -c.diff < p.minDropPp || RANK[c.conf.level] < 1) continue;
    const recentEntries = ds.machineEntries.filter(
      (e) => e.machine === mc.code && e.date >= w.recentFrom && e.date < w.toExcl,
    );
    const s = sumMachine(recentEntries);
    const ideal = machineRatios(s).idealCycle;
    const lostUnits = ideal ? ((-c.diff / 100) * s.planned * 60) / ideal : null;
    const rb = machineRatios(
      sumMachine(
        ds.machineEntries.filter((e) => e.machine === mc.code && e.date >= w.baseFrom && e.date < w.recentFrom),
      ),
    );
    const rr = machineRatios(s);
    out.push(
      base(rule, {
        dedupeKey: `oee-drop:machine=${mc.code}`,
        title: `OEE dropped on ${mc.code}`,
        scope: { machine: mc.code },
        scopeLabel: N.machine(mc.code),
        kpiId: 'oee.oee',
        unit: '%',
        window: range(w.recentFrom, w.toExcl),
        baseline: { ...range(w.baseFrom, w.recentFrom), value: c.base },
        actual: c.recent,
        deviation: round(c.diff, 2),
        trend: c.trend,
        confidence: c.conf.level,
        confidenceReason: c.conf.reason,
        reason: `OEE ${n0(c.recent, 1)}% in the last ${p.windowDays} days vs ${n0(c.base, 1)}% before (−${n0(-c.diff, 1)} pp; rule: drop ≥ ${p.minDropPp} pp and ≥ ${p.minZ}σ).`,
        evidence: [
          `Availability ${n0(rb.availability, 1)}% → ${n0(rr.availability, 1)}%`,
          `Performance ${n0(rb.performance, 1)}% → ${n0(rr.performance, 1)}%`,
          `Quality ${n0(rb.quality, 1)}% → ${n0(rr.quality, 1)}%`,
          `${c.recentRecords} recent and ${c.baseRecords} baseline machine entries`,
        ],
        limitations: [
          ...c.notes,
          'Downtime has no reason recorded, so the loss can be located (availability, performance or quality) but not explained.',
        ],
        impact:
          lostUnits !== null
            ? {
                value: Math.round(lostUnits),
                unit: 'units',
                basis: 'estimate',
                note: 'Units the planned time would have produced at the baseline OEE (planned minutes × 60 ÷ ideal cycle × OEE drop).',
              }
            : null,
        threshold: p.minDropPp,
        drill: { report: 'machine-performance', filters: { machine: mc.code }, ...range(w.baseFrom, w.toExcl) },
      }),
    );
  }
  return out;
};

function productMaterialCostPerUnit(ds: Dataset, productId: string): number | null {
  const prod = ds.products.find((x) => x.id === productId);
  return prod && prod.materialCost > 0 ? prod.materialCost : null;
}

/**
 * Scrap by defect type on the machine entries of a product in a window, from the optional defect lines.
 * Evidence only: the largest defect is not presented as the cause of a rise.
 */
export function defectBreakdown(
  ds: Dataset,
  productId: string,
  from: Date,
  toExcl: Date,
): { evidence: string[]; limitation: string } {
  const entries = ds.machineEntries.filter((e) => e.productId === productId && e.date >= from && e.date < toExcl);
  const scrap = sum(entries.map((e) => e.scrap));
  const byType = new Map<string, number>();
  for (const e of entries)
    for (const l of e.defects.filter((x) => x.disposition === 'scrap'))
      byType.set(l.typeId, (byType.get(l.typeId) ?? 0) + l.qty);
  const classified = sum([...byType.values()]);
  if (!classified || scrap <= 0)
    return {
      evidence: [],
      limitation:
        'No defect lines are recorded on the machine entries of this product in the window, so the scrap cannot be broken down by defect.',
    };
  const code = new Map(ds.defectTypes.map((t) => [t.id, t.code]));
  const pct = (v: number) => `${n0((v / scrap) * 100, 0)}%`;
  const parts = [...byType.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([id, v]) => `${code.get(id) ?? 'deleted type'} ${n0(v)} (${pct(v)})`);
  return {
    evidence: [
      `Recorded defects on machine entries: ${parts.join(', ')}; not classified ${n0(scrap - classified)} (${pct(scrap - classified)}).`,
    ],
    limitation:
      'The defect breakdown comes from the optional defect lines on machine entries; the scrap rate comes from product entries. The largest defect is not necessarily the cause of the rise.',
  };
}

const scrapRise: RuleFn = ({ ds }, rule, p) => {
  const w = windows(ds, p);
  const N = names(ds);
  const out: Signal[] = [];
  for (const prod of ds.products) {
    const c = compare(ds, 'quality.scrap_rate', { product: prod.id }, w, p.minEntries, p.minZ);
    if (!c || c.diff < p.minRisePp || RANK[c.conf.level] < 1) continue;
    if (c.base > 0 && (c.diff / c.base) * 100 < p.minRelative) continue;
    const recentTotal = sum(
      ds.productEntries
        .filter((e) => e.productId === prod.id && e.date >= w.recentFrom && e.date < w.toExcl)
        .map((e) => e.total),
    );
    const extraScrap = (c.diff / 100) * recentTotal;
    const unitCost = productMaterialCostPerUnit(ds, prod.id);
    const defects = defectBreakdown(ds, prod.id, w.recentFrom, w.toExcl);
    out.push(
      base(rule, {
        dedupeKey: `scrap-rise:product=${prod.id}`,
        title: `Scrap rate rose on ${prod.code}`,
        scope: { product: prod.id },
        scopeLabel: N.product(prod.id),
        kpiId: 'quality.scrap_rate',
        unit: '%',
        window: range(w.recentFrom, w.toExcl),
        baseline: { ...range(w.baseFrom, w.recentFrom), value: c.base },
        actual: c.recent,
        target: prod.defectTolerance > 0 ? prod.defectTolerance : null,
        deviation: round(c.diff, 2),
        trend: c.trend,
        confidence: c.conf.level,
        confidenceReason: c.conf.reason,
        reason: `Scrap ${n0(c.recent, 2)}% in the last ${p.windowDays} days vs ${n0(c.base, 2)}% before (+${n0(c.diff, 2)} pp; rule: ≥ ${p.minRisePp} pp, ≥ ${p.minRelative}% relative and ≥ ${p.minZ}σ).`,
        evidence: [
          `${c.recentRecords} recent and ${c.baseRecords} baseline entries`,
          `≈ ${n0(extraScrap)} more scrapped units than the baseline rate would give on ${n0(recentTotal)} units made`,
          ...defects.evidence,
        ],
        limitations: [...c.notes, defects.limitation],
        impact: unitCost
          ? {
              value: Math.round(extraScrap * unitCost),
              unit: 'INR',
              basis: 'estimate',
              note: 'Extra scrapped units × standard material cost per unit. An estimate, not a recorded loss.',
            }
          : {
              value: Math.round(extraScrap),
              unit: 'units',
              basis: 'estimate',
              note: 'Extra scrapped units vs the baseline rate.',
            },
        financial: !!unitCost,
        threshold: p.minRisePp,
        drill: { report: 'quality-performance', filters: { product: prod.id }, ...range(w.baseFrom, w.toExcl) },
      }),
    );
  }
  return out;
};

const scrapAboveTolerance: RuleFn = ({ ds }, rule, p) => {
  const w = windows(ds, { ...p, baselineDays: 0 });
  const N = names(ds);
  const m = MEASURE_BY_KPI.get('quality.scrap_rate')!;
  const out: Signal[] = [];
  for (const prod of ds.products) {
    if (!(prod.defectTolerance > 0)) continue;
    const r = m.measure(ds, { product: prod.id }, w.recentFrom, w.toExcl);
    const n = Object.values(r.records)[0] ?? 0;
    if (r.value === null || n < p.minEntries || r.value <= prod.defectTolerance) continue;
    const daily = m.daily(ds, { product: prod.id }, w.recentFrom, w.toExcl).map((d) => d.value);
    const daysOver = daily.filter((v) => v > prod.defectTolerance).length;
    out.push(
      base(rule, {
        dedupeKey: `scrap-above-tolerance:product=${prod.id}`,
        kind: 'deviation',
        title: `${prod.code} scrap above its defect tolerance`,
        scope: { product: prod.id },
        scopeLabel: N.product(prod.id),
        kpiId: 'quality.scrap_rate',
        unit: '%',
        window: range(w.recentFrom, w.toExcl),
        actual: r.value,
        target: prod.defectTolerance,
        deviation: round(r.value - prod.defectTolerance, 2),
        trend: trendOf(daily, true),
        confidence: daysOver >= Math.max(3, daily.length / 2) ? 'high' : 'medium',
        confidenceReason: `${daysOver} of ${daily.length} days with entries were above the tolerance.`,
        reason: `Scrap ${n0(r.value, 2)}% in the last ${p.windowDays} days against a defect tolerance of ${n0(prod.defectTolerance, 2)}% on the product master.`,
        evidence: [`${n} entries in the window`, `${daysOver} of ${daily.length} days above tolerance`],
        limitations: r.notes,
        threshold: Math.max(prod.defectTolerance * 0.25, 0.1),
        drill: { report: 'quality-performance', filters: { product: prod.id }, ...range(w.recentFrom, w.toExcl) },
      }),
    );
  }
  return out;
};

/**
 * Downtime + changeover by reason on a machine in a window, from the optional reason lines (owner decision D9).
 * Evidence only: the largest reason is not presented as the cause of a rise.
 */
export function stopBreakdown(
  ds: Dataset,
  machine: string,
  from: Date,
  toExcl: Date,
): { evidence: string[]; limitation: string } {
  const entries = ds.machineEntries.filter((e) => e.machine === machine && e.date >= from && e.date < toExcl);
  const stopped = sum(entries.map((e) => e.downtime + e.changeover));
  const byReason = new Map<string, number>();
  for (const e of entries)
    for (const l of e.stops) byReason.set(l.reasonId, (byReason.get(l.reasonId) ?? 0) + l.minutes);
  const classified = sum([...byReason.values()]);
  if (!classified || stopped <= 0)
    return {
      evidence: [],
      limitation:
        'No downtime reasons are recorded on this machine in the window; MTBF/MTTR on the machine master are declared, not measured.',
    };
  const name = new Map(ds.downtimeReasons.map((r) => [r.id, r.name]));
  const pct = (v: number) => `${n0((v / stopped) * 100, 0)}%`;
  const parts = [...byReason.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([id, v]) => `${name.get(id) ?? 'deleted reason'} ${n0(v)} min (${pct(v)})`);
  return {
    evidence: [
      `Recorded stop reasons: ${parts.join(', ')}; not classified ${n0(stopped - classified)} min (${pct(stopped - classified)}).`,
    ],
    limitation:
      'Reasons come from the optional reason lines (downtime + changeover minutes); the largest reason is not necessarily the cause of the rise.',
  };
}

const machineShareRise =
  (kpiId: 'time.downtime_share' | 'time.changeover_share', label: string): RuleFn =>
  ({ ds }, rule, p) => {
    const w = windows(ds, p);
    const N = names(ds);
    const out: Signal[] = [];
    for (const mc of ds.machines) {
      if (kpiId === 'time.changeover_share') {
        const recorded = ds.machineEntries.some(
          (e) => e.machine === mc.code && e.changeover > 0 && e.date >= w.baseFrom && e.date < w.recentFrom,
        );
        if (!recorded) continue;
      }
      const c = compare(ds, kpiId, { machine: mc.code }, w, p.minEntries, p.minZ);
      if (!c || c.diff < p.minRisePp || RANK[c.conf.level] < 1) continue;
      const planned = sumMachine(
        ds.machineEntries.filter((e) => e.machine === mc.code && e.date >= w.recentFrom && e.date < w.toExcl),
      ).planned;
      const extraHours = ((c.diff / 100) * planned) / 60;
      out.push(
        base(rule, {
          dedupeKey: `${rule.key}:machine=${mc.code}`,
          title: `${label} rose on ${mc.code}`,
          scope: { machine: mc.code },
          scopeLabel: N.machine(mc.code),
          kpiId,
          unit: '%',
          window: range(w.recentFrom, w.toExcl),
          baseline: { ...range(w.baseFrom, w.recentFrom), value: c.base },
          actual: c.recent,
          deviation: round(c.diff, 2),
          trend: c.trend,
          confidence: c.conf.level,
          confidenceReason: c.conf.reason,
          reason: `${label} took ${n0(c.recent, 1)}% of planned time in the last ${p.windowDays} days vs ${n0(c.base, 1)}% before (+${n0(c.diff, 1)} pp; rule: ≥ ${p.minRisePp} pp and ≥ ${p.minZ}σ).`,
          evidence: [
            `≈ ${n0(extraHours, 1)} more hours than the baseline share`,
            `${c.recentRecords} recent and ${c.baseRecords} baseline entries`,
            ...(kpiId === 'time.downtime_share' ? stopBreakdown(ds, mc.code, w.recentFrom, w.toExcl).evidence : []),
          ],
          limitations: [
            ...c.notes,
            kpiId === 'time.downtime_share'
              ? stopBreakdown(ds, mc.code, w.recentFrom, w.toExcl).limitation
              : 'See Operations › SMED for changeovers recorded with from/to product and internal/external minutes; entries without that detail are one number.',
          ],
          impact: {
            value: round(extraHours, 1) ?? 0,
            unit: 'h',
            basis: 'actual',
            note: 'Extra hours vs the baseline share of the same planned time.',
          },
          threshold: p.minRisePp,
          drill: {
            report: kpiId === 'time.downtime_share' ? 'downtime-analysis' : 'production-losses',
            filters: { machine: mc.code },
            ...range(w.baseFrom, w.toExcl),
          },
        }),
      );
    }
    return out;
  };

const cycleSlow: RuleFn = ({ ds }, rule, p) => {
  const w = windows(ds, { ...p, baselineDays: 0 });
  const N = names(ds);
  const m = MEASURE_BY_KPI.get('cycle.deviation')!;
  const out: Signal[] = [];
  for (const mc of ds.machines) {
    const r = m.measure(ds, { machine: mc.code }, w.recentFrom, w.toExcl);
    const n = Object.values(r.records)[0] ?? 0;
    if (r.value === null || n < p.minEntries || r.value < p.minDeviation) continue;
    const s = sumMachine(
      ds.machineEntries.filter((e) => e.machine === mc.code && e.date >= w.recentFrom && e.date < w.toExcl),
    );
    const ratios = machineRatios(s);
    const daily = m.daily(ds, { machine: mc.code }, w.recentFrom, w.toExcl).map((d) => d.value);
    out.push(
      base(rule, {
        dedupeKey: `cycle-slow:machine=${mc.code}`,
        kind: 'deviation',
        title: `${mc.code} runs slower than its ideal cycle`,
        scope: { machine: mc.code },
        scopeLabel: N.machine(mc.code),
        kpiId: 'cycle.deviation',
        unit: '%',
        window: range(w.recentFrom, w.toExcl),
        actual: r.value,
        target: 0,
        deviation: r.value,
        trend: trendOf(daily, true),
        confidence: n >= 2 * p.minEntries ? 'high' : 'medium',
        confidenceReason: `${n} entries in the window.`,
        reason: `Effective cycle ${n0(ratios.effectiveCycle, 3)} s/unit vs ideal ${n0(ratios.idealCycle, 3)} s/unit (+${n0(r.value, 1)}%; rule: ≥ ${p.minDeviation}%).`,
        evidence: [`Speed loss ≈ ${n0(s.speedLoss / 60, 1)} h in the window`, `${n} machine entries`],
        limitations: [
          ...r.notes,
          'Effective cycle includes micro-stops (run time ÷ units). If the ideal cycle on the machine master is wrong, the deviation is too.',
        ],
        impact: {
          value: round(s.speedLoss / 60, 1) ?? 0,
          unit: 'h',
          basis: 'standard',
          note: 'Run time beyond the ideal time for the units made.',
        },
        threshold: p.minDeviation,
        drill: { report: 'production-efficiency', filters: { machine: mc.code }, ...range(w.recentFrom, w.toExcl) },
      }),
    );
  }
  return out;
};

const materialVariance: RuleFn = ({ ds }, rule, p) => {
  const w = windows(ds, { ...p, baselineDays: 0 });
  const N = names(ds);
  const mats = new Map(ds.materials.map((m) => [m.code, m]));
  const out: Signal[] = [];
  for (const prod of ds.products) {
    const entries = ds.productEntries.filter(
      (e) => e.productId === prod.id && e.date >= w.recentFrom && e.date < w.toExcl,
    );
    if (entries.length < p.minEntries) continue;
    const byMat = new Map<string, { std: number; actual: number; measured: number; lines: number }>();
    for (const e of entries)
      for (const l of e.materials) {
        const a = byMat.get(l.code) ?? { std: 0, actual: 0, measured: 0, lines: 0 };
        a.std += l.estimated ?? 0;
        a.actual += l.actual ?? 0;
        a.lines += 1;
        if (Math.abs((l.actual ?? 0) - (l.estimated ?? 0)) > 1e-9) a.measured += 1;
        byMat.set(l.code, a);
      }
    for (const [code, a] of byMat) {
      const mat = mats.get(code);
      const pct = pctOf(a.actual - a.std, a.std);
      const allowance = mat?.wastageRate ?? 0;
      if (pct === null || pct < Math.max(p.minVariancePct, allowance) || a.measured === 0) continue;
      const value = (a.actual - a.std) * (mat?.price ?? 0);
      out.push(
        base(rule, {
          dedupeKey: `material-variance:product=${prod.id}:material=${code}`,
          kind: 'deviation',
          title: `${prod.code} uses more ${code} than its BOM`,
          scope: { product: prod.id, material: code },
          scopeLabel: `${N.product(prod.id)} — ${N.material(code)}`,
          kpiId: 'mat.variance_pct',
          unit: '%',
          window: range(w.recentFrom, w.toExcl),
          actual: pct,
          target: allowance || 0,
          deviation: round(pct - allowance, 2),
          confidence: a.measured === a.lines && entries.length >= 2 * p.minEntries ? 'high' : 'medium',
          confidenceReason: `${a.measured} of ${a.lines} lines record an actual quantity different from the BOM.`,
          reason: `Actual ${n0(a.actual, 2)} ${mat?.uom ?? ''} vs BOM ${n0(a.std, 2)} (+${n0(pct, 2)}%) over ${entries.length} entries; allowance ${n0(allowance, 2)}%, rule ≥ ${p.minVariancePct}%.`,
          evidence: [`Excess ${n0(a.actual - a.std, 2)} ${mat?.uom ?? ''}`, `${entries.length} product entries`],
          limitations: [
            ...(a.measured < a.lines
              ? [`${a.lines - a.measured} lines equal the BOM exactly and may be unmeasured.`]
              : []),
            'Valued at the material master price (standard), not the price actually paid.',
            'Material batches are not tracked into consumption.',
          ],
          impact: mat?.price
            ? { value: Math.round(value), unit: 'INR', basis: 'standard', note: 'Excess quantity × master price.' }
            : null,
          financial: !!mat?.price,
          threshold: p.minVariancePct,
          drill: {
            report: 'material-consumption',
            filters: { product: prod.id, material: code },
            ...range(w.recentFrom, w.toExcl),
          },
        }),
      );
    }
  }
  return out;
};

/** Average daily raw material use from product entries (actual quantity) over the window. */
function dailyUsage(ds: Dataset, days: number): Map<string, number> {
  const toExcl = addDays(startOfDay(ds.today), 1);
  const from = addDays(toExcl, -days);
  const use = new Map<string, number>();
  for (const e of ds.productEntries)
    if (e.date >= from && e.date < toExcl)
      for (const l of e.materials) use.set(l.code, (use.get(l.code) ?? 0) + (l.actual ?? 0));
  for (const [k, v] of use) use.set(k, v / days);
  return use;
}

const stockoutRisk: RuleFn = ({ ds }, rule, p) => {
  const N = names(ds);
  const use = dailyUsage(ds, p.usageDays);
  const today = startOfDay(ds.today);
  const out: Signal[] = [];
  for (const m of ds.materials.filter((x) => x.type === 'raw')) {
    const d = use.get(m.code) ?? 0;
    if (d <= 0) continue;
    const cover = m.stock / d;
    const need = m.leadTimeDays + p.bufferDays;
    if (cover >= need) continue;
    const shortBy = Math.max(need * d - m.stock, 0);
    out.push(
      base(rule, {
        dedupeKey: `stockout-risk:material=${m.code}`,
        kind: 'deviation',
        title: `${m.code} may run out before a new receipt arrives`,
        scope: { material: m.code },
        scopeLabel: N.material(m.code),
        unit: 'days',
        window: { from: dayKey(addDays(today, -p.usageDays + 1)), to: dayKey(today) },
        actual: round(cover, 1),
        target: need,
        deviation: round(cover - need, 1),
        confidence: 'high',
        confidenceReason: 'Arithmetic on current stock and recorded consumption.',
        reason: `Stock ${n0(m.stock, 2)} ${m.uom} covers ${n0(cover, 1)} days at ${n0(d, 2)} ${m.uom}/day (last ${p.usageDays} days); lead time ${m.leadTimeDays} + ${p.bufferDays} buffer days.`,
        evidence: [
          `Reorder point ${n0(m.reorderPoint, 2)} ${m.uom}, safety stock ${n0(m.safetyStock, 2)} ${m.uom}`,
          `≈ ${n0(shortBy, 2)} ${m.uom} needed to cover the lead time and buffer`,
        ],
        limitations: [
          'No purchase orders exist, so material already ordered but not received is unknown.',
          'Consumption is the recent average; open orders are not exploded here (see the Replenishment report).',
        ],
        impact: {
          value: round(Math.max(need - cover, 0), 1) ?? 0,
          unit: 'days',
          basis: 'estimate',
          note: 'Days of demand not covered before the lead time ends.',
        },
        urgency: Math.min(Math.max(1 - cover / Math.max(need, 1), 0), 1),
        threshold: Math.max(need * 0.2, 1),
        drill: {
          report: 'replenishment',
          filters: { material: m.code },
          from: dayKey(addDays(today, -29)),
          to: dayKey(today),
        },
      }),
    );
  }
  return out;
};

const excessStock: RuleFn = ({ ds }, rule, p) => {
  const N = names(ds);
  const use = dailyUsage(ds, p.usageDays);
  const today = startOfDay(ds.today);
  const lastReceipt = new Map<string, Date>();
  for (const r of ds.receipts)
    if (!lastReceipt.has(r.materialCode) || r.date > lastReceipt.get(r.materialCode)!)
      lastReceipt.set(r.materialCode, r.date);
  const out: Signal[] = [];
  for (const m of ds.materials.filter((x) => x.type === 'raw')) {
    const value = m.stock * m.price;
    if (m.stock <= 0 || value < p.minValue) continue;
    const d = use.get(m.code) ?? 0;
    const cover = d > 0 ? m.stock / d : null;
    if (cover !== null && cover <= p.maxCoverDays) continue;
    out.push(
      base(rule, {
        dedupeKey: `excess-stock:material=${m.code}`,
        kind: 'deviation',
        title:
          cover === null
            ? `${m.code} has not been used in ${p.usageDays} days`
            : `${m.code} stock covers ${n0(cover)} days`,
        scope: { material: m.code },
        scopeLabel: N.material(m.code),
        unit: 'days',
        window: { from: dayKey(addDays(today, -p.usageDays + 1)), to: dayKey(today) },
        actual: cover === null ? null : round(cover, 0),
        target: p.maxCoverDays,
        deviation: cover === null ? null : round(cover - p.maxCoverDays, 0),
        confidence: 'high',
        confidenceReason: 'Arithmetic on current stock and recorded consumption.',
        reason:
          cover === null
            ? `${n0(m.stock, 2)} ${m.uom} in stock and no recorded use in the last ${p.usageDays} days.`
            : `${n0(m.stock, 2)} ${m.uom} in stock vs ${n0(d, 2)} ${m.uom}/day used (last ${p.usageDays} days); limit ${p.maxCoverDays} days.`,
        evidence: [
          lastReceipt.has(m.code) ? `Last receipt ${dayKey(lastReceipt.get(m.code)!)}` : 'No receipt on record',
        ],
        limitations: ['Consumption is from product entries only; stock reserved for future orders is not considered.'],
        impact: {
          value: Math.round(value),
          unit: 'INR',
          basis: 'standard',
          note: 'Stock value at the master price (capital tied up), not a loss.',
        },
        financial: true,
        urgency: 0.2,
        threshold: p.maxCoverDays,
        drill: {
          report: 'inventory-ageing',
          filters: { material: m.code },
          from: dayKey(addDays(today, -29)),
          to: dayKey(today),
        },
      }),
    );
  }
  return out;
};

const fgShortage: RuleFn = ({ ds }, rule, p) => {
  const N = names(ds);
  const today = startOfDay(ds.today);
  const horizon = addDays(today, p.horizonDays + 1);
  const out: Signal[] = [];
  for (const prod of ds.products) {
    const open = ds.orders.filter(
      (o) => o.productId === prod.id && o.status === 'In Progress' && o.remaining > 0 && o.dueDate < horizon,
    );
    const due = sum(open.map((o) => o.remaining));
    if (!open.length || due <= prod.stock) continue;
    const earliest = open.reduce((a, o) => (o.dueDate < a ? o.dueDate : a), open[0].dueDate);
    const daysToDue = Math.round((startOfDay(earliest).getTime() - today.getTime()) / 86_400_000);
    out.push(
      base(rule, {
        dedupeKey: `fg-shortage:product=${prod.id}`,
        kind: 'deviation',
        title: `${prod.code} stock short of orders due within ${p.horizonDays} days`,
        scope: { product: prod.id },
        scopeLabel: N.product(prod.id),
        unit: 'units',
        window: { from: dayKey(today), to: dayKey(addDays(horizon, -1)) },
        actual: prod.stock,
        target: due,
        deviation: round(prod.stock - due, 0),
        confidence: 'high',
        confidenceReason: 'Arithmetic on open orders and current finished stock.',
        reason: `${n0(due)} units due on ${open.length} open orders by ${dayKey(addDays(horizon, -1))}; ${n0(prod.stock)} in finished stock.`,
        evidence: open
          .slice(0, 5)
          .map((o) => `${o.number ?? o.id}: ${n0(o.remaining)} due ${dayKey(o.dueDate)} (${N.customer(o.customerId)})`),
        limitations: ['There is no production plan, so output already scheduled for these orders is unknown.'],
        impact: {
          value: Math.round(due - prod.stock),
          unit: 'units',
          basis: 'actual',
          note: 'Open quantity due beyond finished stock.',
        },
        urgency: daysToDue <= 0 ? 1 : Math.max(1 - daysToDue / (p.horizonDays + 1), 0.3),
        threshold: Math.max(due * 0.1, 1),
        drill: {
          report: 'order-fulfilment',
          filters: { product: prod.id },
          from: dayKey(addDays(today, -29)),
          to: dayKey(today),
        },
      }),
    );
  }
  return out;
};

const overdueOrders: RuleFn = ({ ds }, rule, p) => {
  const N = names(ds);
  const today = startOfDay(ds.today);
  const daysLateOf = (due: Date) => Math.round((today.getTime() - startOfDay(due).getTime()) / 86_400_000);
  const late = ds.orders.filter(
    (o) => o.status === 'In Progress' && o.remaining > 0 && daysLateOf(o.dueDate) >= Math.max(1, p.minDaysLate),
  );
  const byCustomer = new Map<string, typeof late>();
  for (const o of late) byCustomer.set(o.customerId, [...(byCustomer.get(o.customerId) ?? []), o]);
  const out: Signal[] = [];
  for (const [cust, orders] of byCustomer) {
    const daysLate = orders.map((o) => daysLateOf(o.dueDate));
    const maxLate = Math.max(...daysLate);
    const qty = sum(orders.map((o) => o.remaining));
    const value = sum(orders.map((o) => o.remaining * o.price));
    out.push(
      base(rule, {
        dedupeKey: `overdue-orders:customer=${cust}`,
        kind: 'deviation',
        title: `${N.customer(cust)}: ${orders.length} order${orders.length > 1 ? 's' : ''} past the promised date`,
        scope: { customer: cust },
        scopeLabel: N.customer(cust),
        unit: 'days',
        window: {
          from: dayKey(orders.reduce((a, o) => (o.dueDate < a ? o.dueDate : a), orders[0].dueDate)),
          to: dayKey(today),
        },
        actual: maxLate,
        target: 0,
        deviation: maxLate,
        confidence: 'high',
        confidenceReason: 'Promised dates and deliveries are recorded.',
        reason: `${orders.length} open orders, ${n0(qty)} units undelivered, up to ${maxLate} days late.`,
        evidence: orders
          .slice(0, 5)
          .map(
            (o, i) =>
              `${o.number ?? o.id}: ${n0(o.remaining)} units, due ${dayKey(o.dueDate)} (${daysLate[i]} days late)`,
          ),
        limitations: ['There is no production plan or dispatch schedule, so the reason for the delay is not recorded.'],
        impact: {
          value: Math.round(value),
          unit: 'INR',
          basis: 'actual',
          note: 'Undelivered order value at the order price (excl. GST).',
        },
        financial: true,
        urgency: 1,
        threshold: 3,
        drill: {
          report: 'order-fulfilment',
          filters: { customer: cust },
          from: dayKey(addDays(today, -29)),
          to: dayKey(today),
        },
      }),
    );
  }
  return out;
};

const otdDrop: RuleFn = ({ ds }, rule, p) => {
  const w = windows(ds, p);
  const m = MEASURE_BY_KPI.get('fulfil.otd_orders')!;
  const r = m.measure(ds, {}, w.recentFrom, w.toExcl);
  const b = m.measure(ds, {}, w.baseFrom, w.recentFrom);
  const rn = Object.values(r.records)[0] ?? 0;
  const bn = Object.values(b.records)[0] ?? 0;
  if (r.value === null || b.value === null || rn < p.minEntries || bn < p.minEntries) return [];
  const diff = r.value - b.value;
  if (-diff < p.minDropPp) return [];
  // Two proportions: z = |p1 − p2| ÷ √(p̄(1 − p̄)(1/n1 + 1/n2)).
  const p1 = r.value / 100;
  const p2 = b.value / 100;
  const pooled = (p1 * rn + p2 * bn) / (rn + bn);
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / rn + 1 / bn));
  const z = se ? Math.abs(p1 - p2) / se : 0;
  const level: Confidence = z >= 3 ? 'high' : z >= 2 ? 'medium' : 'low';
  if (level === 'low') return [];
  return [
    base(rule, {
      dedupeKey: 'otd-drop:company',
      title: 'On-time delivery dropped',
      scope: {},
      scopeLabel: 'Whole company',
      kpiId: 'fulfil.otd_orders',
      unit: '%',
      window: range(w.recentFrom, w.toExcl),
      baseline: { ...range(w.baseFrom, w.recentFrom), value: b.value },
      actual: r.value,
      deviation: round(diff, 2),
      confidence: level,
      confidenceReason: `Two-proportion test: z = ${round(z, 2)} (${rn} recent and ${bn} baseline orders due).`,
      reason: `${n0(r.value, 1)}% of orders due in the last ${p.windowDays} days were delivered on time vs ${n0(b.value, 1)}% before (−${n0(-diff, 1)} pp).`,
      evidence: [`${rn} orders due in the recent window, ${bn} in the baseline`],
      limitations: [...r.notes, 'Orders still within their promised date are not judged yet.'],
      threshold: p.minDropPp,
      urgency: 0.7,
      drill: { report: 'order-fulfilment', filters: {}, ...range(w.baseFrom, w.toExcl) },
    }),
  ];
};

const priceRise: RuleFn = ({ ds }, rule, p) => {
  const w = windows(ds, p);
  const N = names(ds);
  const out: Signal[] = [];
  const byMat = new Map<string, typeof ds.receipts>();
  for (const r of ds.receipts) if (r.price > 0) byMat.set(r.materialCode, [...(byMat.get(r.materialCode) ?? []), r]);
  for (const [code, list] of byMat) {
    const recent = list.filter((r) => r.date >= w.recentFrom && r.date < w.toExcl);
    const before = list.filter((r) => r.date >= w.baseFrom && r.date < w.recentFrom);
    if (!recent.length || !before.length) continue;
    const avg = (xs: typeof list) => sum(xs.map((r) => r.price * r.qty)) / sum(xs.map((r) => r.qty));
    const a = avg(recent);
    const b = avg(before);
    const risePct = ((a - b) / b) * 100;
    if (risePct < p.minRisePct) continue;
    const qty = sum(recent.map((r) => r.qty));
    out.push(
      base(rule, {
        dedupeKey: `price-rise:material=${code}`,
        kind: 'deviation',
        title: `${code} bought ${n0(risePct, 1)}% dearer`,
        scope: { material: code },
        scopeLabel: N.material(code),
        unit: 'INR/unit',
        window: range(w.recentFrom, w.toExcl),
        baseline: { ...range(w.baseFrom, w.recentFrom), value: round(b, 2) },
        actual: round(a, 2),
        deviation: round(a - b, 2),
        confidence: before.length >= 3 ? 'high' : 'medium',
        confidenceReason: `${recent.length} recent and ${before.length} earlier receipts (quantity-weighted averages).`,
        reason: `Average receipt price ₹${n0(a, 2)} in the last ${p.windowDays} days vs ₹${n0(b, 2)} before (+${n0(risePct, 1)}%; rule ≥ ${p.minRisePct}%).`,
        evidence: recent
          .slice(-5)
          .map((r) => `${r.grn ?? r.batch} ${dayKey(r.date)}: ₹${n0(r.price, 2)} × ${n0(r.qty, 2)} from ${r.supplier}`),
        limitations: ['No purchase orders: agreed prices and quotations are not recorded.'],
        impact: {
          value: Math.round((a - b) * qty),
          unit: 'INR',
          basis: 'actual',
          note: 'Price difference × quantity received in the window.',
        },
        financial: true,
        threshold: p.minRisePct,
        drill: { report: 'purchase-price-variance', filters: { material: code }, ...range(w.baseFrom, w.toExcl) },
      }),
    );
  }
  return out;
};

const qualityClaims: RuleFn = ({ ds }, rule, p) => {
  const w = windows(ds, { ...p, baselineDays: 0 });
  const N = names(ds);
  const byCustomer = new Map<string, Array<{ order: string; date: Date; amount: number; reason: string }>>();
  for (const o of ds.orders)
    for (const c of o.creditNotes)
      if ((c.reason === 'Quality Issue' || c.reason === 'Return') && c.date >= w.recentFrom && c.date < w.toExcl)
        byCustomer.set(o.customerId, [
          ...(byCustomer.get(o.customerId) ?? []),
          { order: o.number ?? o.id, date: c.date, amount: c.amount, reason: c.reason },
        ]);
  const out: Signal[] = [];
  for (const [cust, notes] of byCustomer) {
    const amount = sum(notes.map((n) => n.amount));
    out.push(
      base(rule, {
        dedupeKey: `quality-claims:customer=${cust}`,
        kind: 'deviation',
        title: `${N.customer(cust)}: ${notes.length} quality claim${notes.length > 1 ? 's' : ''}`,
        scope: { customer: cust },
        scopeLabel: N.customer(cust),
        unit: 'count',
        window: range(w.recentFrom, w.toExcl),
        actual: notes.length,
        target: 0,
        deviation: notes.length,
        confidence: 'high',
        confidenceReason: 'Credit notes are recorded with their reason.',
        reason: `${notes.length} credit note(s) for quality issues or returns in the last ${p.windowDays} days, ${inr(amount)} in total.`,
        evidence: notes.map((n) => `${n.order} ${dayKey(n.date)}: ${n.reason}, ${inr(n.amount)}`),
        limitations: [
          'Returned goods are not inspected or restocked in NeuraOps (decision D3), and defect types are not recorded.',
        ],
        impact: { value: Math.round(amount), unit: 'INR', basis: 'actual', note: 'Credit note value.' },
        financial: true,
        urgency: 0.8,
        threshold: 1,
        drill: { report: 'quality-performance', filters: {}, ...range(w.recentFrom, w.toExcl) },
      }),
    );
  }
  return out;
};

const improvementRegression: RuleFn = ({ ds, projects }, rule, p) => {
  const toExcl = addDays(startOfDay(ds.today), 1);
  const from = addDays(toExcl, -p.windowDays);
  const out: Signal[] = [];
  for (const proj of projects) {
    const m = MEASURE_BY_KPI.get(proj.kpiId);
    if (!m) continue;
    const r = m.measure(ds, proj.scope, from, toExcl);
    const n = Object.values(r.records)[0] ?? 0;
    if (r.value === null || n < m.minRecords) continue;
    const gain = proj.best - proj.baseline;
    if (Math.abs(gain) < 1e-9) continue;
    const kept = (r.value - proj.baseline) / gain;
    if (kept * 100 >= 100 - p.maxLossPct) continue;
    out.push(
      base(rule, {
        dedupeKey: `improvement-regression:project=${proj.id}`,
        kind: 'deviation',
        title: `${proj.number}: improvement not holding`,
        scope: proj.scope,
        scopeLabel: `${proj.number} · ${proj.title}`,
        kpiId: proj.kpiId,
        unit: m.unit,
        window: range(from, toExcl),
        baseline: { from: '', to: '', value: proj.baseline },
        actual: r.value,
        target: proj.best,
        deviation: round(r.value - proj.best, 2),
        confidence: n >= 2 * m.minRecords ? 'high' : 'medium',
        confidenceReason: `${n} records in the monitoring window.`,
        reason: `${m.name} is ${n0(r.value, 2)} over the last ${p.windowDays} days: ${n0(Math.max(kept, 0) * 100, 0)}% of the gain from ${n0(proj.baseline, 2)} (baseline) to ${n0(proj.best, 2)} (best check) is kept; rule: keep ≥ ${100 - p.maxLossPct}%.`,
        evidence: [`Project ${proj.number}`],
        limitations: r.notes,
        urgency: 0.6,
        threshold: Math.abs(gain) / 2,
        requires: m.requires,
        drill: null,
      }),
    );
  }
  return out;
};

const capacityOverload: RuleFn = ({ ds }, rule, p) => {
  const plan = capacityPlan(ds, {
    horizonDays: p.horizonDays,
    workingDaysPerWeek: p.workingDaysPerWeek,
    historyDays: 60,
  });
  const N = names(ds);
  const today = startOfDay(ds.today);
  const prodName = new Map(ds.products.map((x) => [x.id, x.code]));
  return plan.machines
    .filter((m) => m.utilisation !== null && m.utilisation > p.minUtilisation)
    .map((m) =>
      base(rule, {
        dedupeKey: `capacity-overload:machine=${m.machine}`,
        kind: 'deviation',
        title: `${m.machine} is overloaded by open orders`,
        scope: { machine: m.machine },
        scopeLabel: N.machine(m.machine),
        unit: '%',
        window: { from: dayKey(today), to: dayKey(addDays(plan.horizonEnd, -1)) },
        actual: m.utilisation,
        target: 100,
        deviation: round((m.utilisation ?? 0) - 100, 1),
        confidence: m.basis === 'demonstrated' ? 'high' : 'medium',
        confidenceReason: `Required hours on the ${m.basis} basis (${m.basis === 'demonstrated' ? 'rates achieved on this machine' : 'no rate history for some products'}).`,
        reason: `${n0(m.requiredHours, 0)} h required for open orders due within ${p.horizonDays} days against ${n0(m.availableHours, 0)} h available (${n0(m.utilisation, 1)}%).`,
        evidence: m.products.map(
          (x) => `${prodName.get(x.productId) ?? x.productId}: ${n0(x.qty)} units, ${n0(x.hours, 1)} h (${x.basis})`,
        ),
        limitations: [
          'A candidate constraint: queues and WIP are not recorded, so it is not verified.',
          'No shift calendar or production plan; available hours come from the machine master.',
        ],
        impact: {
          value: round(m.requiredHours - (m.availableHours ?? 0), 1) ?? 0,
          unit: 'h',
          basis: 'estimate',
          note: 'Machine hours short in the horizon.',
        },
        urgency: 0.8,
        threshold: 15,
        drill: {
          report: 'capacity-analysis',
          filters: { machine: m.machine },
          from: dayKey(addDays(today, -29)),
          to: dayKey(today),
        },
      }),
    );
};

const mrpShortage: RuleFn = ({ ds }, rule, p) => {
  const N = names(ds);
  const today = startOfDay(ds.today);
  const limit = addDays(today, p.lookaheadDays + 1);
  return materialPlan(ds)
    .rows.filter((r) => r.state === 'short' && r.orderBy && r.orderBy < limit)
    .map((r) =>
      base(rule, {
        dedupeKey: `mrp-shortage:material=${r.code}`,
        kind: 'deviation',
        title: `${r.code} short for open orders`,
        scope: { material: r.code },
        scopeLabel: N.material(r.code),
        unit: r.uom,
        window: { from: dayKey(today), to: dayKey(r.shortageDate ?? today) },
        actual: round(r.stock, 2),
        target: round(r.gross, 2),
        deviation: round(r.stock - r.gross, 2),
        confidence: 'high',
        confidenceReason: 'Arithmetic on open orders, BOM and stock.',
        reason: `Open orders need ${n0(r.gross, 2)} ${r.uom} against ${n0(r.stock, 2)} in stock; runs out ${r.shortageDate ? dayKey(r.shortageDate) : '—'}; order ${n0(r.net, 2)} ${r.uom} by ${r.orderBy ? dayKey(r.orderBy) : '—'}.`,
        evidence: [`Lead time ${r.leadTimeDays} days, safety stock ${n0(r.safetyStock, 2)} ${r.uom}`],
        limitations: ['Purchase orders are not recorded, so material already ordered is not counted as supply.'],
        impact: r.price
          ? {
              value: Math.round(r.net * r.price),
              unit: 'INR',
              basis: 'standard',
              note: 'Net requirement at the master price (to buy, not a loss).',
            }
          : null,
        financial: !!r.price,
        urgency: r.orderBy && r.orderBy <= today ? 1 : 0.7,
        threshold: Math.max(r.gross * 0.1, 1),
        drill: {
          report: 'material-requirements',
          filters: { material: r.code },
          from: dayKey(addDays(today, -29)),
          to: dayKey(today),
        },
      }),
    );
};

const kpiOffTarget: RuleFn = ({ ds, targets }, rule, p) => {
  const toExcl = addDays(startOfDay(ds.today), 1);
  const from = addDays(toExcl, -p.windowDays);
  const out: Signal[] = [];
  for (const t of targets) {
    const m = MEASURE_BY_KPI.get(t.kpiId);
    if (!m) continue;
    const r = m.measure(ds, t.scope, from, toExcl);
    const n = Object.values(r.records)[0] ?? 0;
    if (r.value === null || n < m.minRecords) continue;
    const tol = (Math.abs(t.target) * p.tolerancePct) / 100;
    const worse = m.direction === 'lower-better' ? r.value > t.target + tol : r.value < t.target - tol;
    if (!worse) continue;
    const key =
      Object.entries(t.scope)
        .map(([k, v]) => `${k}=${v}`)
        .join(':') || 'company';
    out.push(
      base(rule, {
        dedupeKey: `kpi-off-target:${t.kpiId}:${key}`,
        kind: 'deviation',
        title: `${m.name} off target — ${t.label}`,
        scope: t.scope,
        scopeLabel: t.label,
        kpiId: t.kpiId,
        unit: m.unit,
        window: range(from, toExcl),
        actual: r.value,
        target: t.target,
        deviation: round(r.value - t.target, 2),
        confidence: n >= 2 * m.minRecords ? 'high' : 'medium',
        confidenceReason: `${n} records in the window.`,
        reason: `${m.name} ${n0(r.value, 2)} over the last ${p.windowDays} days against a company target of ${n0(t.target, 2)} (tolerance ${p.tolerancePct}%).`,
        evidence: [`Target set by the company (Operations › KPI targets)`],
        limitations: r.notes,
        threshold: Math.max(tol, 0.1),
        requires: m.requires,
        drill: null,
      }),
    );
  }
  return out;
};

const RULE_FNS: Record<string, RuleFn> = {
  'oee-drop': oeeDrop,
  'scrap-rise': scrapRise,
  'scrap-above-tolerance': scrapAboveTolerance,
  'downtime-rise': machineShareRise('time.downtime_share', 'Downtime'),
  'cycle-slow': cycleSlow,
  'changeover-rise': machineShareRise('time.changeover_share', 'Changeover time'),
  'material-variance': materialVariance,
  'stockout-risk': stockoutRisk,
  'excess-stock': excessStock,
  'fg-shortage': fgShortage,
  'overdue-orders': overdueOrders,
  'otd-drop': otdDrop,
  'price-rise': priceRise,
  'quality-claims': qualityClaims,
  'improvement-regression': improvementRegression,
  'capacity-overload': capacityOverload,
  'mrp-shortage': mrpShortage,
  'kpi-off-target': kpiOffTarget,
};

/** Run every enabled rule. Pure: same dataset and parameters → same signals. */
export function detect(input: DetectionInput): Signal[] {
  const out: Signal[] = [];
  for (const rule of RULES) {
    if (input.enabled[rule.key] === false) continue;
    const p = { ...defaultParams(rule), ...(input.params[rule.key] ?? {}) };
    out.push(...RULE_FNS[rule.key](input, rule, p));
  }
  // An order-driven shortage (MRP) is more specific than the consumption-based stock-out risk: keep one.
  const mrp = new Set(out.filter((s) => s.ruleKey === 'mrp-shortage').map((s) => s.scope.material));
  return out.filter((s) => s.ruleKey !== 'stockout-risk' || !mrp.has(s.scope.material));
}

export const RULE_KEYS_WITH_FN = Object.keys(RULE_FNS);
