import { BadRequestError } from '../../common/errors/app-errors';
import { addDays, dayKey } from '../../common/utils/dates';
import type { Dataset, MachineEntry } from '../intelligence/engine/dataset';
import { pChart, WESTERN_ELECTRIC, type SpcMethod } from './spc';

/**
 * Quality views over machine entries and their optional defect lines (phase 3):
 * - a defect check sheet (tally of defect type × day, machine, shift or product);
 * - a p-chart of the scrap fraction per entry (spc.ts).
 * Units that no defect line classifies are shown as "Not classified", never assigned to a type.
 */

export const CHECK_SHEET_DIMS = ['day', 'machine', 'shift', 'product'] as const;
export type CheckSheetBy = (typeof CHECK_SHEET_DIMS)[number];
export const DISPOSITIONS = ['scrap', 'rework', 'all'] as const;
export type DispositionFilter = (typeof DISPOSITIONS)[number];
/** A by-day sheet wider than this is unreadable; choose a shorter period or another dimension. */
export const MAX_DAY_COLUMNS = 62;

const within = (d: Date, from: Date, toExcl: Date) => d >= from && d < toExcl;

function entriesFor(ds: Dataset, q: { from: Date; toExcl: Date; machine?: string; product?: string }) {
  return ds.machineEntries.filter(
    (e) =>
      within(e.date, q.from, q.toExcl) &&
      (!q.machine || e.machine === q.machine) &&
      (!q.product || e.productId === q.product),
  );
}

function namers(ds: Dataset) {
  const m = new Map(ds.machines.map((x) => [x.code, x.name]));
  const p = new Map(ds.products.map((x) => [x.id, x]));
  return {
    machine: (c: string) => (m.has(c) ? `${c} · ${m.get(c)}` : c),
    product: (id: string | null) =>
      id ? (p.has(id) ? `${p.get(id)!.code} · ${p.get(id)!.name}` : 'Deleted product') : 'No product recorded',
    productCode: (id: string | null) => (id ? (p.get(id)?.code ?? '?') : '—'),
  };
}

export function checkSheet(
  ds: Dataset,
  q: {
    from: Date;
    toExcl: Date;
    by: CheckSheetBy;
    disposition: DispositionFilter;
    machine?: string;
    product?: string;
  },
) {
  if (!CHECK_SHEET_DIMS.includes(q.by))
    throw new BadRequestError(`by must be one of ${CHECK_SHEET_DIMS.join(', ')}`, { by: 'Invalid value' });
  if (!DISPOSITIONS.includes(q.disposition))
    throw new BadRequestError(`disposition must be one of ${DISPOSITIONS.join(', ')}`, {
      disposition: 'Invalid value',
    });
  const days = Math.round((q.toExcl.getTime() - q.from.getTime()) / 86_400_000);
  if (q.by === 'day' && days > MAX_DAY_COLUMNS)
    throw new BadRequestError(
      `A check sheet by day can show at most ${MAX_DAY_COLUMNS} days; choose a shorter period or another dimension.`,
      { from: 'Period too long' },
    );
  const n = namers(ds);
  const entries = entriesFor(ds, q);
  const counts = (e: MachineEntry) =>
    q.disposition === 'scrap' ? e.scrap : q.disposition === 'rework' ? e.rework : e.scrap + e.rework;
  const lines = (e: MachineEntry) =>
    e.defects.filter((l) => q.disposition === 'all' || l.disposition === q.disposition);

  // Columns
  const colKey = (e: MachineEntry) =>
    q.by === 'day'
      ? dayKey(e.date)
      : q.by === 'machine'
        ? e.machine
        : q.by === 'shift'
          ? e.shift
          : (e.productId ?? '—');
  let columns: Array<{ key: string; label: string }>;
  if (q.by === 'day') {
    columns = [];
    for (let d = q.from; d < q.toExcl; d = addDays(d, 1)) columns.push({ key: dayKey(d), label: dayKey(d) });
  } else {
    const keys = [...new Set(entries.map(colKey))].sort();
    columns = keys.map((k) => ({
      key: k,
      label: q.by === 'machine' ? n.machine(k) : q.by === 'product' ? n.product(k === '—' ? null : k) : `${k} shift`,
    }));
  }
  const col = new Map(columns.map((c, i) => [c.key, i]));

  // Rows: every active type (a check sheet lists what to look for), plus inactive types that occur.
  const used = new Set(entries.flatMap((e) => lines(e).map((l) => l.typeId)));
  const types = ds.defectTypes.filter((t) => t.active || used.has(t.id));
  const known = new Set(types.map((t) => t.id));
  const row = new Map<string, number[]>(types.map((t) => [t.id, columns.map(() => 0)]));
  const deleted = columns.map(() => 0);
  const unclassified = columns.map(() => 0);
  const recorded = columns.map(() => 0);
  let withLines = 0;
  for (const e of entries) {
    const i = col.get(colKey(e));
    if (i === undefined) continue;
    const ls = lines(e);
    if (ls.length) withLines++;
    recorded[i] += counts(e);
    let classified = 0;
    for (const l of ls) {
      classified += l.qty;
      if (known.has(l.typeId)) row.get(l.typeId)![i] += l.qty;
      else deleted[i] += l.qty;
    }
    unclassified[i] += Math.max(counts(e) - classified, 0);
  }
  const total = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const rows = types.map((t) => {
    const cells = row.get(t.id)!;
    return {
      typeId: t.id,
      code: t.code,
      name: t.name,
      category: t.category,
      active: t.active,
      cells,
      total: total(cells),
    };
  });
  if (total(deleted) > 0)
    rows.push({
      typeId: '',
      code: '?',
      name: 'Deleted defect type',
      category: null,
      active: false,
      cells: deleted,
      total: total(deleted),
    });
  const recordedTotal = total(recorded);
  const unclassifiedTotal = total(unclassified);
  return {
    period: { from: dayKey(q.from), to: dayKey(addDays(q.toExcl, -1)) },
    by: q.by,
    disposition: q.disposition,
    columns,
    rows,
    unclassified: { cells: unclassified, total: unclassifiedTotal },
    columnTotals: recorded,
    total: recordedTotal,
    entries: entries.length,
    entriesWithLines: withLines,
    classifiedShare:
      recordedTotal > 0 ? Math.round(((recordedTotal - unclassifiedTotal) / recordedTotal) * 1000) / 10 : null,
    method: [
      'Each cell is the sum of the defect-line quantities of the machine entries in that column.',
      '"Not classified" is the scrap/rework an entry records minus what its defect lines classify.',
      'Column totals are the units the entries record, so classified + not classified = recorded.',
    ],
    limits: [
      'Defect lines are optional (owner decision OI-7); an entry without lines is wholly "not classified".',
      'Machine entries are the source; product entries are not used here.',
    ],
  };
}

export function scrapPChart(
  ds: Dataset,
  q: {
    from: Date;
    toExcl: Date;
    machine?: string;
    product?: string;
    method: SpcMethod;
    baselineFrom?: Date;
    baselineToExcl?: Date;
  },
) {
  if (q.method !== 'p' && q.method !== 'laney')
    throw new BadRequestError('method must be p or laney', { method: 'Invalid value' });
  if ((q.baselineFrom && !q.baselineToExcl) || (!q.baselineFrom && q.baselineToExcl))
    throw new BadRequestError('Give both baseline dates or neither', { baselineFrom: 'Incomplete baseline' });
  const n = namers(ds);
  const entries = entriesFor(ds, q);
  const products = new Set(entries.map((e) => e.productId));
  const machines = new Set(entries.map((e) => e.machine));
  const bFrom = q.baselineFrom;
  const bTo = q.baselineToExcl;
  const chart = pChart(
    entries.map((e) => ({
      id: e.id,
      date: e.date,
      label: `${dayKey(e.date)} ${e.shift} · ${e.machine}${q.product ? '' : ` · ${n.productCode(e.productId)}`}`,
      n: e.total,
      x: e.scrap,
    })),
    { method: q.method, inBaseline: bFrom && bTo ? (s) => within(s.date, bFrom, bTo) : undefined },
  );
  const product = q.product ? ds.products.find((p) => p.id === q.product) : undefined;
  const notes = [...chart.notes];
  if (products.size > 1)
    notes.push(
      `Entries of ${products.size} products are charted together. Different products have different scrap levels; filter by product for a meaningful centre line.`,
    );
  if (!q.machine && machines.size > 1) notes.push(`Entries of ${machines.size} machines are charted together.`);
  return {
    period: { from: dayKey(q.from), to: dayKey(addDays(q.toExcl, -1)) },
    baselinePeriod: bFrom && bTo ? { from: dayKey(bFrom), to: dayKey(addDays(bTo, -1)) } : null,
    scope: {
      machine: q.machine ? n.machine(q.machine) : null,
      product: q.product ? n.product(q.product) : null,
    },
    ...chart,
    notes,
    rules: WESTERN_ELECTRIC,
    specification:
      product && product.defectTolerance > 0
        ? {
            upper: product.defectTolerance / 100,
            source: `Defect tolerance on the product master (${product.defectTolerance}%). A specification limit, not a control limit.`,
          }
        : null,
    method: [
      'One point per machine entry: p = scrap units ÷ units produced.',
      'Centre line p̄ = Σ scrap ÷ Σ units over the baseline entries (all entries in the period when no baseline is given: trial limits).',
      'Control limits p̄ ± 3·√(p̄(1−p̄)/n) per entry; Laney p′ multiplies the 3σ band by σz, the moving-range spread of the standardised points.',
      'Signals use the Western Electric rules on the standardised distance from the centre line.',
    ],
    limits: [
      'Control limits show what the process does; they are not targets or specification limits.',
      'Capability (Cp, Cpk) is not calculated: it needs measured dimensions or weights, which are not recorded.',
      'A signal says the process changed; it does not say why.',
    ],
  };
}
