import { kpi } from '../catalog/kpi-registry';
import type { ReportBuilder } from '../engine/builder';
import { inPeriod, inPrevious, type Dataset, type ReportContext } from '../engine/dataset';
import { groupBy, pareto, pctOf, round, sum } from '../engine/stats';
import type { Row } from '../engine/types';
import { dailySeries, fmt, lookups, machineEntries, prevOrNull, productEntries } from './common';

interface QRow {
  date: Date;
  shift: string;
  productId: string | null;
  machine: string | null;
  total: number;
  scrap: number;
  rework: number;
  good: number;
  /** Null when the source has no material cost (machine entries). */
  materialCost: number | null;
}

/**
 * Quality source: product entries (they carry product, machine, shift and material cost and move
 * stock). Falls back to machine entries when a period has none.
 */
function qualityRows(
  ds: Dataset,
  ctx: ReportContext,
  previous: boolean,
): { rows: QRow[]; source: 'product' | 'machine' } {
  const pe = productEntries(ds, ctx, previous);
  if (pe.length) {
    return {
      source: 'product',
      rows: pe.map((e) => ({
        date: e.date,
        shift: e.shift,
        productId: e.productId,
        machine: e.machine,
        total: e.total,
        scrap: e.scrap,
        rework: e.rework,
        good: e.good,
        materialCost: e.materialCost,
      })),
    };
  }
  return {
    source: 'machine',
    rows: machineEntries(ds, ctx, previous).map((e) => ({
      date: e.date,
      shift: e.shift,
      productId: e.productId,
      machine: e.machine,
      total: e.total,
      scrap: e.scrap,
      rework: e.rework,
      good: e.good,
      materialCost: null,
    })),
  };
}

function q(rows: QRow[]) {
  const total = sum(rows.map((r) => r.total));
  const scrap = sum(rows.map((r) => r.scrap));
  const rework = sum(rows.map((r) => r.rework));
  const good = sum(rows.map((r) => r.good));
  const scrapCost = sum(
    rows.map((r) => (r.materialCost !== null && r.total ? (r.materialCost / r.total) * r.scrap : 0)),
  );
  const materialCost = sum(rows.map((r) => r.materialCost ?? 0));
  return {
    total,
    scrap,
    rework,
    good,
    scrapRate: pctOf(scrap, total),
    reworkRate: pctOf(rework, total),
    fpy: pctOf(good - rework, total),
    scrapCost,
    materialPerUnit: total ? materialCost / total : null,
    materialPerGood: good ? materialCost / good : null,
  };
}

/** E1 + E2 + E4 + E5 — Quality performance, rejection Pareto, quality cost and trend. */
export function qualityPerformance(ds: Dataset, b: ReportBuilder): void {
  const { ctx } = b;
  const L = lookups(ds);
  const cur = qualityRows(ds, ctx, false);
  const prev = qualityRows(ds, ctx, true);
  const has = prev.rows.length > 0;
  const s = q(cur.rows);
  const p = q(prev.rows);
  b.used(cur.source === 'product' ? 'product entries' : 'machine entries', cur.rows.length);
  if (!cur.rows.length) b.noData('production entries');
  if (cur.source === 'machine')
    b.note('No product entries in the period: quality is taken from machine entries, without material cost.');
  else {
    // Machine entries (OEE) record the same output separately; say so when they tell a different story,
    // so the rejection rate here can be reconciled with OEE quality on the machine reports.
    const me = machineEntries(ds, ctx, false);
    const meTotal = me.reduce((t, e) => t + e.total, 0);
    if (meTotal > 0) {
      const meRate = (100 * me.reduce((t, e) => t + e.scrap, 0)) / meTotal;
      if (s.scrapRate !== null && Math.abs(meRate - s.scrapRate) >= 0.5)
        b.note(
          `Rejection here comes from product entries (${fmt.n(s.total)} units). Machine entries for the same period record ${fmt.n(meTotal)} units at ${meRate.toFixed(2)}% rejection — that figure drives OEE quality on the machine reports. Check that both are entered for every run.`,
        );
    }
  }

  const claims = (inRange: (d: Date) => boolean) =>
    sum(
      ds.orders
        .filter(
          (o) =>
            (!ctx.filters.product || o.productId === ctx.filters.product) &&
            (!ctx.filters.customer || o.customerId === ctx.filters.customer),
        )
        .flatMap((o) => o.creditNotes)
        .filter((c) => inRange(c.date) && (c.reason === 'Quality Issue' || c.reason === 'Return'))
        .map((c) => c.amount),
    );

  b.kpi(
    kpi('quality.scrap_rate', s.scrapRate, prevOrNull(has, p.scrapRate)),
    kpi('quality.fpy', s.fpy, prevOrNull(has, p.fpy)),
    kpi('quality.rework_rate', s.reworkRate, prevOrNull(has, p.reworkRate)),
  );
  if (ctx.financial && cur.source === 'product') {
    b.kpi(
      kpi(
        'quality.scrap_material_cost',
        round(s.scrapCost, 0),
        prevOrNull(has && prev.source === 'product', round(p.scrapCost, 0)),
        { decimals: 0 },
      ),
    );
  }
  if (ctx.financial && ctx.can('sales.view')) {
    b.kpi(
      kpi(
        'quality.claims_value',
        claims((d) => inPeriod(d, ctx)),
        ctx.prevFrom ? claims((d) => inPrevious(d, ctx)) : null,
        { decimals: 0 },
      ),
    );
  }

  b.chart({
    id: 'trend',
    title: 'Daily rejection and rework rate',
    chart: 'line',
    x: 'date',
    series: [
      { key: 'scrapRate', label: 'Rejection', unit: '%' },
      { key: 'reworkRate', label: 'Rework', unit: '%' },
    ],
    data: dailySeries(cur.rows, ctx, (l) => {
      const x = q(l);
      return { scrapRate: x.scrapRate, reworkRate: x.reworkRate };
    }),
  });

  // Pareto of scrap by product, machine and shift (defect types are not recorded).
  const paretoChart = (id: string, title: string, key: (r: QRow) => string, label: (k: string) => string) => {
    const groups = [...groupBy(cur.rows, key)].map(([k, l]) => ({ k, scrap: sum(l.map((r) => r.scrap)) }));
    const par = pareto(
      groups,
      (g) => g.k,
      (g) => g.scrap,
    );
    b.chart({
      id,
      title,
      chart: 'pareto',
      x: 'name',
      series: [
        { key: 'scrap', label: 'Scrap', unit: 'units' },
        { key: 'cumulative', label: 'Cumulative share', unit: '%' },
      ],
      data: par.map((x) => ({ name: label(x.key), scrap: x.value, cumulative: x.cumulativeShare })),
    });
  };
  paretoChart(
    'pareto-product',
    'Scrap Pareto by product',
    (r) => r.productId ?? '',
    (k) => L.productName(k || null),
  );
  paretoChart(
    'pareto-machine',
    'Scrap Pareto by machine',
    (r) => r.machine ?? '',
    (k) => (k ? k : 'No machine recorded'),
  );

  const prevByProduct = groupBy(prev.rows, (r) => r.productId ?? '');
  const rows: Row[] = [...groupBy(cur.rows, (r) => r.productId ?? '')].map(([id, l]) => {
    const x = q(l);
    const tol = id ? (L.products.get(id)?.defectTolerance ?? 0) : 0;
    const prevRate = q(prevByProduct.get(id) ?? []).scrapRate;
    return {
      product: L.productName(id || null),
      total: x.total,
      scrap: x.scrap,
      scrapRate: x.scrapRate,
      previousRate: has ? prevRate : null,
      tolerance: tol > 0 ? tol : null,
      status:
        tol > 0 && x.scrapRate !== null
          ? x.scrapRate > tol
            ? 'Above tolerance'
            : 'Within tolerance'
          : 'No tolerance set',
      reworkRate: x.reworkRate,
      fpy: x.fpy,
      ...(ctx.financial && cur.source === 'product' ? { scrapCost: round(x.scrapCost, 0) } : {}),
    };
  });
  b.table(
    'products',
    'Quality by product',
    [
      { key: 'product', label: 'Product' },
      { key: 'total', label: 'Units', unit: 'units' },
      { key: 'scrap', label: 'Scrap', unit: 'units' },
      { key: 'scrapRate', label: 'Rejection', unit: '%' },
      { key: 'previousRate', label: 'Previous', unit: '%' },
      { key: 'tolerance', label: 'Defect tolerance', unit: '%', basis: 'standard' },
      { key: 'status', label: 'Against tolerance' },
      { key: 'reworkRate', label: 'Rework', unit: '%' },
      { key: 'fpy', label: 'First-pass yield', unit: '%' },
      ...(ctx.financial && cur.source === 'product'
        ? [{ key: 'scrapCost', label: 'Scrap material cost', unit: 'INR' as const }]
        : []),
    ],
    rows,
    'Defect tolerance is the value set on each product. Scrap material cost is already inside material consumption — it is not an extra cost.',
  );
  b.table(
    'shifts',
    'Quality by shift',
    [
      { key: 'shift', label: 'Shift' },
      { key: 'total', label: 'Units', unit: 'units' },
      { key: 'scrapRate', label: 'Rejection', unit: '%' },
      { key: 'reworkRate', label: 'Rework', unit: '%' },
      { key: 'fpy', label: 'First-pass yield', unit: '%' },
    ],
    [...groupBy(cur.rows, (r) => r.shift)].map(([shift, l]) => {
      const x = q(l);
      return { shift, total: x.total, scrapRate: x.scrapRate, reworkRate: x.reworkRate, fpy: x.fpy };
    }),
  );

  for (const r of rows) {
    if (r.status === 'Above tolerance') {
      b.finding({
        severity: 'warning',
        title: `${r.product} rejection above its tolerance`,
        observation: `Rejection ${fmt.pct(r.scrapRate as number, 2)} against a tolerance of ${fmt.pct(r.tolerance as number, 2)}.`,
        evidence: [`${fmt.n(r.scrap as number)} of ${fmt.n(r.total as number)} units scrapped`],
        nature: 'fact',
        basis: 'actual',
        recommendation:
          'Review the machines and periods contributing most scrap for this product (see the Pareto charts).',
      });
    }
  }

  // Cross-module: rejection change together with material cost per good unit (quality ↔ costing).
  if (ctx.financial && cur.source === 'product' && prev.source === 'product') {
    for (const [id, l] of groupBy(cur.rows, (r) => r.productId ?? '')) {
      const pl = prevByProduct.get(id);
      if (!id || !pl?.length) continue;
      const a = q(l);
      const z = q(pl);
      if (a.scrapRate === null || z.scrapRate === null || a.materialPerGood === null || z.materialPerGood === null)
        continue;
      const rateUp = a.scrapRate - z.scrapRate;
      const costUp = ((a.materialPerGood - z.materialPerGood) / z.materialPerGood) * 100;
      if (rateUp > 0.25 && costUp > 0.5) {
        // Extra scrapped units at this period's material cost per unit made.
        const extraScrapCost = ((a.scrapRate - z.scrapRate) / 100) * a.total * (a.materialPerUnit ?? 0);
        b.finding({
          severity: 'warning',
          title: `${L.productName(id)}: rejection and material cost per good unit both rose`,
          observation: `Rejection rose ${round(rateUp, 2)} pp while material cost per good unit rose ${round(costUp, 1)}%. The extra scrap alone accounts for about ${fmt.inr(extraScrapCost)} of material in this period.`,
          evidence: [
            `Rejection ${fmt.pct(z.scrapRate, 2)} → ${fmt.pct(a.scrapRate, 2)}`,
            `Material per good unit ₹${round(z.materialPerGood, 4)} → ₹${round(a.materialPerGood, 4)}`,
          ],
          nature: 'association',
          basis: 'estimate',
          recommendation:
            'Investigate process stability and material condition for this product; a price change can also raise material cost per unit (see purchase price variance).',
        });
      }
    }
  }
  b.method(
    'Source: product entries (they move stock and carry material cost); machine entries only when a period has no product entries.',
    'Rejection = Σ scrap ÷ Σ total; rework = Σ rework ÷ Σ total; first-pass yield = Σ (good − rework) ÷ Σ total.',
    'Scrap material cost = Σ entry material cost ÷ entry total × entry scrap (product entries).',
    'Quality claims = credit notes with reason Quality Issue or Return, dated in the period.',
  );
}
