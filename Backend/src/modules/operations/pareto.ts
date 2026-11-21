import { addDays, dayKey, startOfDay } from '../../common/utils/dates';
import { BadRequestError } from '../../common/errors/app-errors';
import type { Dataset, MachineEntry, OrderRec } from '../intelligence/engine/dataset';
import { pareto, round, sum } from '../intelligence/engine/stats';
import type { Unit } from '../intelligence/engine/types';

/**
 * Pareto explorer: rank a loss by a dimension, with shares, cumulative shares and the ABC class from
 * the same `pareto()` the reports use. It ranks what the data shows; it does not force 80/20.
 */

interface Contribution {
  key: string;
  label: string;
  value: number;
}

interface ParetoMeasure {
  key: string;
  label: string;
  unit: Unit;
  requires: string[];
  financial: boolean;
  dims: string[];
  method: string;
  limits: string[];
  collect: (ds: Dataset, by: string, from: Date, toExcl: Date, n: Names) => Contribution[];
}

interface Names {
  machine: (c: string | null) => string;
  product: (id: string | null) => string;
  material: (c: string) => string;
  customer: (id: string) => string;
}

const within = (d: Date, from: Date, toExcl: Date) => d >= from && d < toExcl;

function keyed(by: string, e: { machine: string | null; productId: string | null; shift: string }, n: Names) {
  if (by === 'machine') return { key: e.machine ?? '—', label: n.machine(e.machine) };
  if (by === 'product') return { key: e.productId ?? '—', label: n.product(e.productId) };
  return { key: e.shift, label: `${e.shift} shift` };
}

const machineLoss =
  (pick: (e: MachineEntry) => number) => (ds: Dataset, by: string, from: Date, toExcl: Date, n: Names) =>
    ds.machineEntries.filter((e) => within(e.date, from, toExcl)).map((e) => ({ ...keyed(by, e, n), value: pick(e) }));

/** Key of the "Not classified" bar: units an entry counts but no defect line classifies. */
export const UNCLASSIFIED = '__unclassified';

/**
 * Scrap or rework units by defect type from the optional defect lines of machine entries. Units a line
 * does not cover are ranked as "Not classified" rather than spread over the types, so the total always
 * equals the units the entries record.
 */
const defectLoss = (disposition: 'scrap' | 'rework') => (ds: Dataset, by: string, from: Date, toExcl: Date) => {
  const types = new Map(ds.defectTypes.map((t) => [t.id, t]));
  const out: Contribution[] = [];
  for (const e of ds.machineEntries.filter((x) => within(x.date, from, toExcl))) {
    let classified = 0;
    for (const l of e.defects.filter((x) => x.disposition === disposition)) {
      const t = types.get(l.typeId);
      classified += l.qty;
      out.push(
        by === 'category'
          ? { key: t?.category ?? '—', label: t?.category ?? 'No category', value: l.qty }
          : { key: l.typeId, label: t ? `${t.code} · ${t.name}` : 'Deleted defect type', value: l.qty },
      );
    }
    const rest = (disposition === 'scrap' ? e.scrap : e.rework) - classified;
    if (rest > 1e-9) out.push({ key: UNCLASSIFIED, label: 'Not classified', value: rest });
  }
  return out;
};

/** Downtime + changeover minutes by reason (owner decision D9); minutes no line covers stay "Not classified". */
function stopsByReason(ds: Dataset, by: string, from: Date, toExcl: Date): Contribution[] {
  const reasons = new Map(ds.downtimeReasons.map((r) => [r.id, r]));
  const out: Contribution[] = [];
  for (const e of ds.machineEntries.filter((x) => within(x.date, from, toExcl))) {
    let classified = 0;
    for (const l of e.stops) {
      const r = reasons.get(l.reasonId);
      classified += l.minutes;
      out.push(
        by === 'planned'
          ? r?.planned
            ? { key: 'planned', label: 'Planned stops', value: l.minutes / 60 }
            : { key: 'unplanned', label: 'Unplanned stops', value: l.minutes / 60 }
          : { key: l.reasonId, label: r ? r.name : 'Deleted reason', value: l.minutes / 60 },
      );
    }
    const rest = e.downtime + e.changeover - classified;
    if (rest > 1e-9) out.push({ key: UNCLASSIFIED, label: 'Not classified', value: rest / 60 });
  }
  return out;
}

const MEASURES: readonly ParetoMeasure[] = [
  {
    key: 'scrap-units',
    label: 'Scrap units',
    unit: 'units',
    requires: ['production.view'],
    financial: false,
    dims: ['product', 'machine', 'shift'],
    method: 'Σ scrap units on product entries (machine entries when the period has no product entries).',
    limits: ['To rank scrap by defect, use "Scrap by defect type" (machine entries with defect lines).'],
    collect(ds, by, from, toExcl, n) {
      const pe = ds.productEntries.filter((e) => within(e.date, from, toExcl));
      const rows = pe.length
        ? pe.map((e) => ({ machine: e.machine, productId: e.productId, shift: e.shift, scrap: e.scrap }))
        : ds.machineEntries.filter((e) => within(e.date, from, toExcl));
      return rows.map((e) => ({ ...keyed(by, e, n), value: e.scrap }));
    },
  },
  {
    key: 'scrap-by-defect',
    label: 'Scrap by defect type',
    unit: 'units',
    requires: ['production.view'],
    financial: false,
    dims: ['defect', 'category'],
    method:
      'Σ scrap units on the defect lines of machine entries. Scrap units no line classifies are ranked as "Not classified".',
    limits: [
      'Defect lines are optional, so the classified part depends on what operators record.',
      'Machine entries, not product entries, are the source (defects are recorded where the machine runs).',
    ],
    collect: defectLoss('scrap'),
  },
  {
    key: 'rework-by-defect',
    label: 'Rework by defect type',
    unit: 'units',
    requires: ['production.view'],
    financial: false,
    dims: ['defect', 'category'],
    method:
      'Σ rework units on the defect lines of machine entries. Reworked units no line classifies are ranked as "Not classified".',
    limits: ['Defect lines are optional, so the classified part depends on what operators record.'],
    collect: defectLoss('rework'),
  },
  {
    key: 'scrap-cost',
    label: 'Scrap material cost',
    unit: 'INR',
    requires: ['production.view'],
    financial: true,
    dims: ['product', 'machine', 'shift'],
    method: 'Per product entry: material cost ÷ total units × scrap units (material is consumed for every unit made).',
    limits: ['Material valued at the master price at the time of the entry.'],
    collect(ds, by, from, toExcl, n) {
      return ds.productEntries
        .filter((e) => within(e.date, from, toExcl) && e.total > 0)
        .map((e) => ({ ...keyed(by, e, n), value: (e.materialCost / e.total) * e.scrap }));
    },
  },
  {
    key: 'downtime-hours',
    label: 'Downtime hours',
    unit: 'h',
    requires: ['production.view', 'machines.view'],
    financial: false,
    dims: ['machine', 'shift', 'product'],
    method: 'Σ downtime minutes ÷ 60 on machine entries.',
    limits: ['To rank stops by cause, use "Stop time by reason" (machine entries with downtime reason lines).'],
    collect: machineLoss((e) => e.downtime / 60),
  },
  {
    key: 'stops-by-reason',
    label: 'Stop time by reason',
    unit: 'h',
    requires: ['production.view', 'machines.view'],
    financial: false,
    dims: ['reason', 'planned'],
    method:
      'Σ minutes on the downtime reason lines of machine entries ÷ 60. Downtime + changeover minutes no line covers are ranked as "Not classified".',
    limits: [
      'Reason lines are optional (owner decision D9), so the classified part depends on what operators record.',
      'Planned/unplanned follows each reason’s setting at the time of the analysis.',
    ],
    collect: stopsByReason,
  },
  {
    key: 'changeover-hours',
    label: 'Changeover hours',
    unit: 'h',
    requires: ['production.view', 'machines.view'],
    financial: false,
    dims: ['machine', 'product', 'shift'],
    method: 'Σ changeover minutes ÷ 60 on machine entries.',
    limits: ['Machines that do not record changeovers show none.'],
    collect: machineLoss((e) => e.changeover / 60),
  },
  {
    key: 'oee-loss-hours',
    label: 'OEE loss hours',
    unit: 'h',
    requires: ['production.view', 'machines.view'],
    financial: false,
    dims: ['loss', 'machine', 'shift', 'product'],
    method:
      'Per machine entry: downtime + changeover (availability), run time beyond ideal time (performance), ideal time of scrapped units (quality); hours. Each minute is counted in one loss only.',
    limits: ['Performance loss is 0 where an entry ran faster than its recorded ideal cycle.'],
    collect(ds, by, from, toExcl, n) {
      const out: Contribution[] = [];
      for (const e of ds.machineEntries.filter((x) => within(x.date, from, toExcl))) {
        const ideal = (e.idealCycle * e.total) / 60;
        const losses = {
          'Availability: downtime': e.downtime,
          'Availability: changeover': e.changeover,
          'Performance: speed loss': Math.max(e.run - ideal, 0),
          'Quality: scrapped units': (e.idealCycle * e.scrap) / 60,
        };
        if (by === 'loss') for (const [k, v] of Object.entries(losses)) out.push({ key: k, label: k, value: v / 60 });
        else out.push({ ...keyed(by, e, n), value: sum(Object.values(losses)) / 60 });
      }
      return out;
    },
  },
  {
    key: 'material-variance',
    label: 'Excess material value',
    unit: 'INR',
    requires: ['production.view', 'inventory.view'],
    financial: true,
    dims: ['material', 'product'],
    method: 'Per material line: (actual − BOM quantity) × master price, excess only (savings are not netted).',
    limits: ['Lines where actual = BOM may be unmeasured (the form saves the BOM when the field is blank).'],
    collect(ds, by, from, toExcl, n) {
      const price = new Map(ds.materials.map((m) => [m.code, m.price]));
      const out: Contribution[] = [];
      for (const e of ds.productEntries.filter((x) => within(x.date, from, toExcl)))
        for (const l of e.materials) {
          const v = ((l.actual ?? 0) - (l.estimated ?? 0)) * (price.get(l.code) ?? 0);
          out.push(
            by === 'material'
              ? { key: l.code, label: n.material(l.code), value: v }
              : { key: e.productId, label: n.product(e.productId), value: v },
          );
        }
      return out;
    },
  },
  {
    key: 'credit-notes',
    label: 'Credit note value',
    unit: 'INR',
    requires: ['sales.view', 'customers.view'],
    financial: true,
    dims: ['reason', 'customer', 'product'],
    method: 'Σ credit note amounts dated in the period.',
    limits: [],
    collect(ds, by, from, toExcl, n) {
      const out: Contribution[] = [];
      for (const o of ds.orders)
        for (const c of o.creditNotes.filter((x) => within(x.date, from, toExcl)))
          out.push(
            by === 'reason'
              ? { key: c.reason, label: c.reason, value: c.amount }
              : by === 'customer'
                ? { key: o.customerId, label: n.customer(o.customerId), value: c.amount }
                : { key: o.productId, label: n.product(o.productId), value: c.amount },
          );
      return out;
    },
  },
  {
    key: 'late-orders',
    label: 'Late orders',
    unit: 'count',
    requires: ['sales.view', 'customers.view'],
    financial: false,
    dims: ['customer', 'product'],
    method:
      'Orders due in the period that were not fully delivered by the promised date (open orders already past due count as late).',
    limits: ['No dispatch schedule or delay reason is recorded.'],
    collect(ds, by, from, toExcl, n) {
      const today = startOfDay(ds.today);
      const late = (o: OrderRec) => {
        const eff = o.delivered + o.remaining;
        const cutoff = addDays(startOfDay(o.dueDate), 1);
        const by_ = Math.min(sum(o.deliveries.filter((d) => d.date < cutoff).map((d) => d.qty)), eff);
        return by_ < eff - 1e-9;
      };
      return ds.orders
        .filter(
          (o) =>
            o.status !== 'Fully Cancelled' &&
            within(o.dueDate, from, toExcl) &&
            o.delivered + o.remaining > 0 &&
            (o.dueDate < today || o.remaining <= 0) &&
            late(o),
        )
        .map((o) =>
          by === 'customer'
            ? { key: o.customerId, label: n.customer(o.customerId), value: 1 }
            : { key: o.productId, label: n.product(o.productId), value: 1 },
        );
    },
  },
];

export const PARETO_MEASURES = MEASURES.map(({ collect: _c, ...m }) => m);
const BY_KEY = new Map(MEASURES.map((m) => [m.key, m]));

function names(ds: Dataset): Names {
  const m = new Map(ds.machines.map((x) => [x.code, x.name]));
  const p = new Map(ds.products.map((x) => [x.id, `${x.code} · ${x.name}`]));
  const mat = new Map(ds.materials.map((x) => [x.code, `${x.code} · ${x.name}`]));
  const c = new Map(ds.customers.map((x) => [x.id, x.name]));
  return {
    machine: (code) => (code ? (m.has(code) ? `${code} · ${m.get(code)}` : code) : 'No machine recorded'),
    product: (id) => (id ? (p.get(id) ?? 'Deleted product') : 'No product recorded'),
    material: (code) => mat.get(code) ?? code,
    customer: (id) => c.get(id) ?? 'Deleted customer',
  };
}

function aggregate(rows: Contribution[]): Contribution[] {
  const map = new Map<string, Contribution>();
  for (const r of rows) {
    const a = map.get(r.key) ?? { key: r.key, label: r.label, value: 0 };
    a.value += r.value;
    map.set(r.key, a);
  }
  return [...map.values()];
}

export function paretoMeasure(key: string) {
  const m = BY_KEY.get(key);
  if (!m) throw new BadRequestError(`Unknown measure ${key}`, { measure: 'Unknown measure' });
  return m;
}

export function runPareto(
  ds: Dataset,
  q: {
    measure: string;
    by: string;
    from: Date;
    toExcl: Date;
    prevFrom: Date | null;
    prevToExcl: Date | null;
    compareLabel: string | null;
  },
) {
  const m = paretoMeasure(q.measure);
  if (!m.dims.includes(q.by))
    throw new BadRequestError(`${m.label} can be ranked by ${m.dims.join(', ')}`, {
      by: 'Not available for this measure',
    });
  const n = names(ds);
  const cur = aggregate(m.collect(ds, q.by, q.from, q.toExcl, n));
  const prev = q.prevFrom && q.prevToExcl ? aggregate(m.collect(ds, q.by, q.prevFrom, q.prevToExcl, n)) : null;
  const prevBy = new Map((prev ?? []).map((p) => [p.key, p.value]));
  const ranked = pareto(
    cur,
    (x) => x.key,
    (x) => x.value,
  );
  const total = sum(ranked.map((r) => r.value));
  const negatives = cur.filter((c) => c.value < 0).length;
  const decimals = m.unit === 'INR' || m.unit === 'units' || m.unit === 'count' ? 0 : 1;
  const items = ranked.map((r) => ({
    key: r.key,
    label: r.item.label,
    value: round(r.value, decimals),
    share: r.share,
    cumulativeShare: r.cumulativeShare,
    abcClass: r.abcClass,
    previous: prev ? round(Math.max(prevBy.get(r.key) ?? 0, 0), decimals) : null,
  }));
  const aCount = items.filter((i) => i.abcClass === 'A').length;
  const unclassified = items.find((i) => i.key === UNCLASSIFIED);
  const coverage =
    unclassified && total > 0
      ? [
          `${round(100 - ((unclassified.value ?? 0) / total) * 100, 1)}% of the units are classified by a defect line; "Not classified" is the rest, not an estimate.`,
        ]
      : [];
  return {
    measure: { key: m.key, label: m.label, unit: m.unit, financial: m.financial },
    by: q.by,
    period: { from: dayKey(q.from), to: dayKey(addDays(q.toExcl, -1)) },
    comparison:
      q.prevFrom && q.prevToExcl
        ? { from: dayKey(q.prevFrom), to: dayKey(addDays(q.prevToExcl, -1)), label: q.compareLabel ?? '' }
        : null,
    total: round(total, decimals),
    previousTotal: prev ? round(sum(prev.map((p) => Math.max(p.value, 0))), decimals) : null,
    items,
    summary: items.length
      ? `${aCount} of ${items.length} ${q.by === 'loss' ? 'loss types' : q.by === 'category' ? 'categories' : `${q.by}s`} make up ${items[aCount - 1]?.cumulativeShare ?? 0}% of the total (class A, up to the item that crosses 80%).`
      : 'Nothing to rank in this period.',
    method: [
      m.method,
      'Ranked by value; share = value ÷ total; class A until the cumulative share before the item reaches 80%, B to 95%, then C.',
    ],
    limits: [
      ...m.limits,
      ...coverage,
      ...(negatives ? [`${negatives} item(s) with a negative value (saving) are left out of the ranking.`] : []),
    ],
  };
}
