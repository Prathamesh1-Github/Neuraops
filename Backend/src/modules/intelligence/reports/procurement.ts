import { addDays, dayKey, periodOf, startOfDay } from '../../../common/utils/dates';
import { kpi } from '../catalog/kpi-registry';
import type { ReportBuilder } from '../engine/builder';
import { inPeriod, inPrevious, type Dataset, type ReceiptRec, type ReportContext } from '../engine/dataset';
import { cv, groupBy, pareto, pctChange, pctOf, round, sum } from '../engine/stats';
import type { Row } from '../engine/types';
import { fmt, lookups } from './common';

function receipts(ds: Dataset, ctx: ReportContext, previous = false): ReceiptRec[] {
  const f = ctx.filters;
  return ds.receipts.filter(
    (r) =>
      (previous ? inPrevious(r.date, ctx) : inPeriod(r.date, ctx)) &&
      (!f.supplier || r.supplier === f.supplier) &&
      (!f.material || r.materialCode === f.material),
  );
}

/** Day buckets up to ~2 months, months beyond. */
const bucketOf = (ctx: ReportContext) => (d: Date) => (ctx.days <= 62 ? dayKey(d) : periodOf(d));

/** G1 — Procurement spend analysis. */
export function procurementSpend(ds: Dataset, b: ReportBuilder): void {
  const { ctx } = b;
  const L = lookups(ds);
  const cur = receipts(ds, ctx);
  const prev = receipts(ds, ctx, true);
  const has = prev.length > 0;
  b.used('goods receipts', cur.length);
  if (!cur.length) b.noData('goods receipts');

  const spend = sum(cur.map((r) => r.value));
  const bySupplier = [...groupBy(cur, (r) => r.supplier)].map(([supplier, l]) => ({
    supplier,
    l,
    spend: sum(l.map((r) => r.value)),
  }));
  const top = bySupplier.reduce((m, x) => Math.max(m, x.spend), 0);
  const prevTop = [...groupBy(prev, (r) => r.supplier)].reduce(
    (m, [, l]) => Math.max(m, sum(l.map((r) => r.value))),
    0,
  );
  b.kpi(
    kpi('proc.spend', round(spend, 0), has ? round(sum(prev.map((r) => r.value)), 0) : null, { decimals: 0 }),
    kpi('proc.receipts', cur.length, has ? prev.length : null, { decimals: 0 }),
    kpi('proc.top_supplier_share', pctOf(top, spend), has ? pctOf(prevTop, sum(prev.map((r) => r.value))) : null),
  );

  const par = pareto(
    bySupplier,
    (x) => x.supplier,
    (x) => x.spend,
  );
  b.table(
    'suppliers',
    'Spend by supplier (ABC)',
    [
      { key: 'supplier', label: 'Supplier' },
      { key: 'spend', label: 'Spend excl. GST', unit: 'INR' },
      { key: 'share', label: 'Share', unit: '%' },
      { key: 'cumulative', label: 'Cumulative', unit: '%' },
      { key: 'abc', label: 'Class' },
      { key: 'receipts', label: 'Receipts', unit: 'count' },
      { key: 'materials', label: 'Materials', unit: 'count' },
    ],
    par.map((x) => ({
      supplier: x.key,
      spend: round(x.value, 0),
      share: x.share,
      cumulative: x.cumulativeShare,
      abc: x.abcClass,
      receipts: x.item.l.length,
      materials: new Set(x.item.l.map((r) => r.materialCode)).size,
    })),
    'Class A: suppliers making up the first 80% of spend; B: up to 95%; C: the rest.',
  );

  const matRows: Row[] = [...groupBy(cur, (r) => r.materialCode)].map(([code, l]) => {
    const qty = sum(l.map((r) => r.qty));
    const value = sum(l.map((r) => r.value));
    const sorted = [...l].sort((a, z) => a.date.getTime() - z.date.getTime());
    const prices = l.map((r) => r.price);
    return {
      material: `${code} · ${L.materialName(code)}`,
      qty: round(qty, 2),
      uom: L.materials.get(code)?.uom ?? '—',
      spend: round(value, 0),
      avgPrice: qty ? round(value / qty, 4) : null,
      minPrice: Math.min(...prices),
      maxPrice: Math.max(...prices),
      firstPrice: sorted[0].price,
      lastPrice: sorted[sorted.length - 1].price,
      priceChange: pctChange(sorted[sorted.length - 1].price, sorted[0].price),
      suppliers: new Set(l.map((r) => r.supplier)).size,
    };
  });
  matRows.sort((a, z) => Number(z.spend) - Number(a.spend));
  b.table(
    'materials',
    'Spend and price by material',
    [
      { key: 'material', label: 'Material' },
      { key: 'qty', label: 'Quantity', unit: 'qty' },
      { key: 'uom', label: 'Unit' },
      { key: 'spend', label: 'Spend', unit: 'INR' },
      { key: 'avgPrice', label: 'Weighted avg price', unit: 'INR/unit' },
      { key: 'minPrice', label: 'Min price', unit: 'INR/unit' },
      { key: 'maxPrice', label: 'Max price', unit: 'INR/unit' },
      { key: 'priceChange', label: 'First → last price', unit: '%' },
      { key: 'suppliers', label: 'Suppliers', unit: 'count' },
    ],
    matRows,
  );

  const bucket = bucketOf(ctx);
  const buckets = [...groupBy(cur, (r) => bucket(r.date))].sort(([a], [z]) => a.localeCompare(z));
  b.chart({
    id: 'trend',
    title: ctx.days <= 62 ? 'Daily spend' : 'Monthly spend',
    chart: 'bar',
    x: 'period',
    series: [{ key: 'spend', label: 'Spend', unit: 'INR' }],
    data: buckets.map(([period, l]) => ({ period, spend: round(sum(l.map((r) => r.value)), 0) })),
  });
  const topMaterials = matRows.slice(0, 4).map((r) => String(r.material).split(' · ')[0]);
  b.chart({
    id: 'price-trend',
    title: 'Purchase price trend (weighted average per receipt date)',
    chart: 'line',
    x: 'period',
    series: topMaterials.map((code) => ({ key: code, label: code, unit: 'INR/unit' as const })),
    data: buckets.map(([period, l]) => {
      const row: Row = { period };
      for (const code of topMaterials) {
        const ls = l.filter((r) => r.materialCode === code);
        const q = sum(ls.map((r) => r.qty));
        row[code] = q ? round(sum(ls.map((r) => r.value)) / q, 2) : null;
      }
      return row;
    }),
  });
  for (const r of matRows) {
    if (r.priceChange !== null && Math.abs(Number(r.priceChange)) >= 3) {
      b.finding({
        severity: Number(r.priceChange) > 0 ? 'warning' : 'info',
        title: `${r.material}: price ${Number(r.priceChange) > 0 ? 'rose' : 'fell'} ${fmt.pct(Math.abs(Number(r.priceChange)))}`,
        observation: `From ₹${r.firstPrice} to ₹${r.lastPrice} per ${r.uom} within the period.`,
        evidence: [`${r.suppliers} supplier(s)`, `Spend ${fmt.inr(Number(r.spend))}`],
        nature: 'fact',
        basis: 'actual',
        recommendation:
          Number(r.priceChange) > 0
            ? 'Check the effect on product costs and margins (product profitability) and review supplier terms.'
            : undefined,
      });
    }
  }
  b.method(
    'Spend = Σ quantity × price per GRN (excluding GST).',
    'Pareto / ABC by spend with cut-offs at 80% and 95%.',
  );
}

/** G2 + G4 — Supplier scorecard and dependency. */
export function supplierScorecard(ds: Dataset, b: ReportBuilder): void {
  const { ctx } = b;
  const cur = receipts(ds, ctx);
  b.used('goods receipts', cur.length);
  if (!cur.length) b.noData('goods receipts');
  const spend = sum(cur.map((r) => r.value));
  b.kpi(
    kpi('proc.spend', round(spend, 0), null, { decimals: 0 }),
    kpi('proc.receipts', cur.length, null, { decimals: 0 }),
  );

  // Market average per material across suppliers in the period (quantity-weighted).
  const marketAvg = new Map<string, number>();
  for (const [code, l] of groupBy(cur, (r) => r.materialCode))
    marketAvg.set(code, sum(l.map((r) => r.value)) / sum(l.map((r) => r.qty)));
  // Who supplied each material over the last year.
  const yearAgo = addDays(startOfDay(ds.today), -365);
  const sources = new Map<string, Set<string>>();
  for (const r of ds.receipts.filter((x) => x.date >= yearAgo)) {
    const s = sources.get(r.materialCode) ?? new Set<string>();
    s.add(r.supplier);
    sources.set(r.materialCode, s);
  }
  const credit = new Map(ds.suppliers.map((s) => [s.name, s.creditDays]));
  const rows = [...groupBy(cur, (r) => r.supplier)].map(([supplier, l]) => {
    const v = sum(l.map((r) => r.value));
    let indexNum = 0;
    let indexDen = 0;
    let cvNum = 0;
    for (const [code, ls] of groupBy(l, (r) => r.materialCode)) {
      const value = sum(ls.map((r) => r.value));
      const avg = value / sum(ls.map((r) => r.qty));
      const m = marketAvg.get(code);
      if (m) {
        indexNum += (avg / m) * value;
        indexDen += value;
      }
      cvNum += (cv(ls.map((r) => r.price)) ?? 0) * value;
    }
    const materials = new Set(l.map((r) => r.materialCode));
    const singleSource = [...materials].filter((c) => (sources.get(c)?.size ?? 0) === 1);
    return {
      supplier,
      spend: round(v, 0),
      share: pctOf(v, spend),
      receipts: l.length,
      materials: materials.size,
      avgReceipt: round(v / l.length, 0),
      priceIndex: indexDen ? round((indexNum / indexDen) * 100, 1) : null,
      priceVariability: round((cvNum / v) * 100, 2),
      withExpiry: pctOf(l.filter((r) => r.expiry).length, l.length),
      singleSource: singleSource.map((c) => c).join(', ') || '—',
      creditDays: credit.get(supplier) ?? null,
      lastReceipt: dayKey(l.reduce((d, r) => (r.date > d ? r.date : d), l[0].date)),
      onTime: null,
      quality: null,
    };
  });
  rows.sort((a, z) => Number(z.spend) - Number(a.spend));
  b.table(
    'suppliers',
    'Supplier scorecard',
    [
      { key: 'supplier', label: 'Supplier' },
      { key: 'spend', label: 'Spend', unit: 'INR' },
      { key: 'share', label: 'Share of spend', unit: '%' },
      { key: 'receipts', label: 'Receipts', unit: 'count' },
      { key: 'materials', label: 'Materials', unit: 'count' },
      { key: 'priceIndex', label: 'Price vs other suppliers (100 = average)', unit: 'ratio' },
      { key: 'priceVariability', label: 'Price variability (CV)', unit: '%' },
      { key: 'withExpiry', label: 'Receipts with expiry date', unit: '%' },
      { key: 'singleSource', label: 'Sole source for' },
      { key: 'creditDays', label: 'Credit days', unit: 'days' },
      { key: 'lastReceipt', label: 'Last receipt', unit: 'date' },
      { key: 'onTime', label: 'On-time delivery', unit: '%' },
      { key: 'quality', label: 'Accepted quality', unit: '%' },
    ],
    rows,
    'Price index compares each supplier’s average price with all suppliers of the same material in the period, weighted by spend. On-time delivery and accepted quality stay empty until purchase orders and incoming inspection are recorded.',
  );
  for (const r of rows) {
    if (r.singleSource !== '—' && (r.share ?? 0) >= 20) {
      b.finding({
        severity: 'warning',
        title: `${r.supplier} is the only source for key materials`,
        observation: `${r.singleSource} were bought only from ${r.supplier} over the last year, and the supplier holds ${fmt.pct(r.share)} of spend.`,
        evidence: [`${r.receipts} receipts in the period`],
        nature: 'fact',
        basis: 'actual',
        recommendation: 'Qualify a second source or agree buffer stock for these materials.',
      });
    }
    if (r.priceIndex !== null && r.priceIndex >= 105) {
      b.finding({
        severity: 'info',
        title: `${r.supplier} priced above other suppliers`,
        observation: `Average ${round(r.priceIndex - 100, 1)}% above other suppliers of the same materials in the period.`,
        evidence: [`Spend ${fmt.inr(Number(r.spend))}`],
        nature: 'fact',
        basis: 'actual',
        recommendation:
          'Compare grades and terms before concluding — prices may differ for quality or delivery reasons not recorded here.',
      });
    }
  }
  b.method(
    'Price variability = coefficient of variation of unit prices per material, weighted by spend.',
    'Sole source: the only supplier of that material in the last 365 days of receipts.',
  );
}

/** G3 — Purchase price variance. */
export function purchasePriceVariance(ds: Dataset, b: ReportBuilder): void {
  const { ctx } = b;
  const L = lookups(ds);
  const cur = receipts(ds, ctx);
  b.used('goods receipts', cur.length);
  if (!cur.length) b.noData('goods receipts');
  const history = groupBy(
    [...ds.receipts].sort((a, z) => a.date.getTime() - z.date.getTime()),
    (r) => r.materialCode,
  );
  const previousOf = (r: ReceiptRec) => {
    const list = history.get(r.materialCode) ?? [];
    const i = list.findIndex((x) => x.id === r.id);
    return i > 0 ? list[i - 1] : null;
  };
  const rows = [...cur]
    .sort((a, z) => z.date.getTime() - a.date.getTime())
    .map((r) => {
      const master = L.materials.get(r.materialCode)?.price ?? null;
      const prevR = previousOf(r);
      return {
        date: dayKey(r.date),
        grn: r.grn,
        material: `${r.materialCode} · ${L.materialName(r.materialCode)}`,
        supplier: r.supplier,
        qty: r.qty,
        price: r.price,
        masterPrice: master,
        ppvStandard: master !== null ? round((r.price - master) * r.qty, 0) : null,
        previousPrice: prevR?.price ?? null,
        previousSupplier: prevR?.supplier ?? null,
        change: prevR ? pctChange(r.price, prevR.price) : null,
        ppvPrevious: prevR ? round((r.price - prevR.price) * r.qty, 0) : null,
      };
    });
  const totStd = sum(rows.map((r) => r.ppvStandard ?? 0));
  const totPrev = sum(rows.map((r) => r.ppvPrevious ?? 0));
  b.kpi(
    kpi('proc.ppv_standard', round(totStd, 0), null, { decimals: 0 }),
    kpi('proc.ppv_previous', round(totPrev, 0), null, { decimals: 0 }),
  );
  b.table(
    'receipts',
    'Receipts and price variance',
    [
      { key: 'date', label: 'Date', unit: 'date' },
      { key: 'grn', label: 'GRN' },
      { key: 'material', label: 'Material' },
      { key: 'supplier', label: 'Supplier' },
      { key: 'qty', label: 'Quantity', unit: 'qty' },
      { key: 'price', label: 'Price', unit: 'INR/unit' },
      { key: 'masterPrice', label: 'Master price (today)', unit: 'INR/unit', basis: 'standard' },
      { key: 'ppvStandard', label: 'Variance vs master', unit: 'INR' },
      { key: 'previousPrice', label: 'Previous receipt price', unit: 'INR/unit' },
      { key: 'previousSupplier', label: 'Previous supplier' },
      { key: 'change', label: 'Change', unit: '%' },
      { key: 'ppvPrevious', label: 'Variance vs previous', unit: 'INR' },
    ],
    rows,
    'Positive = paid more. Variance = (price − reference) × quantity.',
  );
  const byMat = [...groupBy(rows, (r) => r.material)].map(([material, l]) => ({
    material: material.split(' · ')[0],
    vsMaster: sum(l.map((r) => r.ppvStandard ?? 0)),
    vsPrevious: sum(l.map((r) => r.ppvPrevious ?? 0)),
  }));
  b.chart({
    id: 'by-material',
    title: 'Price variance by material',
    chart: 'bar',
    x: 'material',
    series: [
      { key: 'vsMaster', label: 'vs master price', unit: 'INR' },
      { key: 'vsPrevious', label: 'vs previous receipt', unit: 'INR' },
    ],
    data: byMat.map((x) => ({
      material: x.material,
      vsMaster: round(x.vsMaster, 0),
      vsPrevious: round(x.vsPrevious, 0),
    })),
  });
  for (const x of byMat
    .filter((m) => m.vsPrevious > 0)
    .sort((a, z) => z.vsPrevious - a.vsPrevious)
    .slice(0, 3)) {
    b.finding({
      severity: 'warning',
      title: `${x.material}: price increases cost ${fmt.inr(x.vsPrevious)}`,
      observation: 'Paid more than on the previous receipt of the same material.',
      evidence: rows
        .filter((r) => r.material.startsWith(x.material) && (r.ppvPrevious ?? 0) > 0)
        .slice(0, 5)
        .map((r) => `${r.date} ${r.supplier}: ₹${r.previousPrice} → ₹${r.price}`),
      nature: 'fact',
      basis: 'actual',
      recommendation: 'Review with the supplier; check product margins for products using this material.',
    });
  }
  b.method(
    'Previous receipt = the latest earlier GRN of the same material, any supplier.',
    'Master price is the current material price; its history is not stored.',
  );
}
