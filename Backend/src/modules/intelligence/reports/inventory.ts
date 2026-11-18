import { addDays, DAY_MS, dayKey, startOfDay } from '../../../common/utils/dates';
import { kpi } from '../catalog/kpi-registry';
import {
  dailyTotals,
  eoq,
  explodeDemand,
  fifoLayers,
  flowsBetween,
  materialMovements,
  productMovements,
  stockAt,
} from '../calc/inventory';
import type { ReportBuilder } from '../engine/builder';
import type { Dataset } from '../engine/dataset';
import { groupBy, mean, pctOf, round, stdev, sum, zForServiceLevel } from '../engine/stats';
import type { Row } from '../engine/types';
import { fmt, lookups, productEntries, prevOrNull } from './common';

const round2 = (x: number) => round(x, 2) ?? 0;

/** F1 — Inventory valuation and movement. */
export function inventoryValuation(ds: Dataset, b: ReportBuilder): void {
  const { ctx } = b;
  const mm = materialMovements(ds);
  const pm = productMovements(ds);
  const today = startOfDay(ds.today);
  const end = ctx.toExcl > today ? addDays(today, 1) : ctx.toExcl;
  const materials = ds.materials.filter((m) => !ctx.filters.material || m.code === ctx.filters.material);
  const products = ctx.filters.material ? [] : ds.products;
  b.used('materials', materials.length).used('products', products.length).used('goods receipts', ds.receipts.length);

  const rows: Row[] = [];
  let negatives = 0;
  const valueAt = (date: Date | null) => {
    if (!date) return { material: null, fg: null };
    let material = 0;
    let fg = 0;
    for (const m of materials) material += Math.max(stockAt(m.stock, mm.get(m.code), date), 0) * m.price;
    for (const p of products) fg += Math.max(stockAt(p.stock, pm.get(p.id), date), 0) * p.standardCost;
    return { material, fg };
  };
  for (const m of materials) {
    const mv = mm.get(m.code);
    const opening = stockAt(m.stock, mv, ctx.from);
    const closing = stockAt(m.stock, mv, end);
    const f = flowsBetween(mv, ctx.from, end);
    if (opening < -1e-6 || closing < -1e-6) negatives += 1;
    rows.push({
      type: m.type === 'raw' ? 'Raw material' : 'Packaging',
      code: m.code,
      name: m.name,
      category: m.category,
      location: m.location ?? '—',
      uom: m.uom,
      opening: round2(opening),
      received: round2(f.received),
      issued: round2(f.issued),
      closing: round2(closing),
      unitValue: m.price,
      openingValue: round(Math.max(opening, 0) * m.price, 0),
      closingValue: round(Math.max(closing, 0) * m.price, 0),
      lastPurchasePrice: m.lastPurchasePrice || null,
      closingAtLastPrice: m.lastPurchasePrice ? round(Math.max(closing, 0) * m.lastPurchasePrice, 0) : null,
    });
  }
  for (const p of products) {
    const mv = pm.get(p.id);
    const opening = stockAt(p.stock, mv, ctx.from);
    const closing = stockAt(p.stock, mv, end);
    const f = flowsBetween(mv, ctx.from, end);
    if (opening < -1e-6 || closing < -1e-6) negatives += 1;
    rows.push({
      type: p.components.length ? 'Finished goods' : 'Finished / semi-finished',
      code: p.code,
      name: p.name,
      category: p.category,
      location: '—',
      uom: 'Pieces',
      opening: round2(opening),
      received: round2(f.received),
      issued: round2(f.issued),
      closing: round2(closing),
      unitValue: p.standardCost,
      openingValue: round(Math.max(opening, 0) * p.standardCost, 0),
      closingValue: round(Math.max(closing, 0) * p.standardCost, 0),
      lastPurchasePrice: null,
      closingAtLastPrice: null,
    });
  }

  const now = valueAt(end);
  const before = valueAt(ctx.prevToExcl);
  b.kpi(
    kpi('inv.material_value', round(now.material, 0), before.material === null ? null : round(before.material, 0), {
      decimals: 0,
      note: 'At period end vs end of the comparison period',
    }),
    kpi('inv.fg_value', round(now.fg, 0), before.fg === null ? null : round(before.fg, 0), { decimals: 0 }),
    kpi(
      'inv.below_reorder',
      materials.filter((m) => m.reorderPoint > 0 && m.stock <= m.reorderPoint).length +
        products.filter((p) => p.reorderPoint > 0 && p.stock <= p.reorderPoint).length,
      null,
      { decimals: 0, note: 'Today' },
    ),
  );
  b.table(
    'items',
    'Stock movement and value',
    [
      { key: 'type', label: 'Type' },
      { key: 'code', label: 'Code' },
      { key: 'name', label: 'Item' },
      { key: 'category', label: 'Category' },
      { key: 'location', label: 'Location' },
      { key: 'uom', label: 'Unit' },
      { key: 'opening', label: 'Opening', unit: 'qty', basis: 'estimate' },
      { key: 'received', label: 'Received / produced', unit: 'qty' },
      { key: 'issued', label: 'Issued / consumed / delivered', unit: 'qty' },
      { key: 'closing', label: 'Closing', unit: 'qty', basis: 'estimate' },
      { key: 'unitValue', label: 'Unit value', unit: 'INR/unit', basis: 'standard' },
      { key: 'openingValue', label: 'Opening value', unit: 'INR', basis: 'standard' },
      { key: 'closingValue', label: 'Closing value', unit: 'INR', basis: 'standard' },
      { key: 'lastPurchasePrice', label: 'Last purchase price', unit: 'INR/unit' },
      { key: 'closingAtLastPrice', label: 'Closing at last purchase price', unit: 'INR' },
    ],
    rows,
    'Opening and closing are rebuilt from today’s stock by reversing receipts, consumption and deliveries after each date.',
  );
  const byCategory = groupBy(rows, (r) => `${r.type}|${r.category}`);
  b.chart({
    id: 'by-category',
    title: 'Closing value by category',
    chart: 'bar',
    x: 'category',
    series: [{ key: 'value', label: 'Closing value', unit: 'INR' }],
    data: [...byCategory].map(([k, l]) => ({
      category: k.split('|')[1] || k.split('|')[0],
      value: sum(l.map((r) => Number(r.closingValue) || 0)),
    })),
  });
  const stale = materials.filter(
    (m) => m.lastPurchasePrice > 0 && Math.abs(m.lastPurchasePrice - m.price) / m.price > 0.02,
  );
  if (stale.length) {
    b.finding({
      severity: 'info',
      title: 'Master price differs from the last purchase price',
      observation: `${stale.length} material(s) are valued at a master price more than 2% away from what was last paid.`,
      evidence: stale.slice(0, 8).map((m) => `${m.code}: master ₹${m.price}, last paid ₹${m.lastPurchasePrice}`),
      nature: 'fact',
      basis: 'actual',
      recommendation:
        'Decide the valuation method (weighted average or FIFO) so stock and product costs follow purchase prices.',
    });
  }
  if (negatives) {
    b.finding({
      severity: 'warning',
      title: 'Stock history does not reconcile',
      observation: `${negatives} item(s) show negative stock when transactions are reversed — stock was changed outside receipts, production and deliveries.`,
      evidence: ['Direct edits of stock on the material or product form are not recorded as movements.'],
      nature: 'fact',
      basis: 'actual',
      recommendation: 'Record stock adjustments with a reason (planned stock ledger) instead of editing stock levels.',
    });
  }
  b.method(
    'Materials valued at master price per unit, products at standard production cost (current values).',
    'Stock at a date = current stock − receipts on/after the date + issues on/after the date.',
    'Raw material issues = actual usage on product entries; packaging issues = whole packages per delivery; product receipts = good units produced; product issues = component use + deliveries.',
  );
}

/** F2 — Raw material consumption and variance. */
export function materialConsumption(ds: Dataset, b: ReportBuilder): void {
  const { ctx } = b;
  const L = lookups(ds);
  const entries = productEntries(ds, ctx);
  const prev = productEntries(ds, ctx, true);
  b.used('product entries', entries.length);
  if (!entries.length) b.noData('product production entries');

  type Agg = { std: number; actual: number; stdValue: number; actualValue: number; unmeasured: number };
  const agg = (list: typeof entries) => {
    const byMat = new Map<string, Agg>();
    let unmeasured = 0;
    for (const e of list) {
      let allEqual = e.materials.length > 0;
      for (const m of e.materials) {
        if (ctx.filters.material && m.code !== ctx.filters.material) continue;
        const price = L.materials.get(m.code)?.price ?? 0;
        const a = byMat.get(m.code) ?? { std: 0, actual: 0, stdValue: 0, actualValue: 0, unmeasured: 0 };
        a.std += m.estimated ?? 0;
        a.actual += m.actual ?? 0;
        a.stdValue += (m.estimated ?? 0) * price;
        a.actualValue += (m.actual ?? 0) * price;
        byMat.set(m.code, a);
        if (Math.abs((m.actual ?? 0) - (m.estimated ?? 0)) > 1e-9) allEqual = false;
      }
      if (allEqual) unmeasured += 1;
    }
    const all = [...byMat.values()];
    const stdValue = sum(all.map((a) => a.stdValue));
    const actualValue = sum(all.map((a) => a.actualValue));
    return {
      byMat,
      unmeasured,
      stdValue,
      actualValue,
      variance: actualValue - stdValue,
      variancePct: pctOf(actualValue - stdValue, stdValue),
    };
  };
  const cur = agg(entries);
  const p = agg(prev);
  const has = prev.length > 0;
  if (ctx.financial) {
    b.kpi(
      kpi(
        'mat.consumption_value',
        round(sum(entries.map((e) => e.materialCost)), 0),
        prevOrNull(has, round(sum(prev.map((e) => e.materialCost)), 0)),
        { decimals: 0 },
      ),
      kpi('mat.variance_value', round(cur.variance, 0), prevOrNull(has, round(p.variance, 0)), { decimals: 0 }),
    );
  }
  b.kpi(kpi('mat.variance_pct', cur.variancePct, prevOrNull(has, p.variancePct)));

  const received = new Map<string, number>();
  for (const r of ds.receipts)
    if (r.date >= ctx.from && r.date < ctx.toExcl)
      received.set(r.materialCode, (received.get(r.materialCode) ?? 0) + r.qty);
  const matRows = [...cur.byMat].map(([code, a]) => {
    const m = L.materials.get(code);
    return {
      material: `${code} · ${L.materialName(code)}`,
      uom: m?.uom ?? '—',
      received: round2(received.get(code) ?? 0),
      standard: round2(a.std),
      actual: round2(a.actual),
      variance: round2(a.actual - a.std),
      variancePct: pctOf(a.actual - a.std, a.std),
      allowance: m?.wastageRate || null,
      ...(ctx.financial
        ? { actualValue: round(a.actualValue, 0), varianceValue: round(a.actualValue - a.stdValue, 0) }
        : {}),
    };
  });
  b.table(
    'materials',
    'Consumption by material',
    [
      { key: 'material', label: 'Material' },
      { key: 'uom', label: 'Unit' },
      { key: 'received', label: 'Received', unit: 'qty' },
      { key: 'standard', label: 'BOM quantity', unit: 'qty', basis: 'standard' },
      { key: 'actual', label: 'Actual', unit: 'qty' },
      { key: 'variance', label: 'Variance', unit: 'qty' },
      { key: 'variancePct', label: 'Variance', unit: '%' },
      { key: 'allowance', label: 'Wastage allowance (master)', unit: '%', basis: 'standard' },
      ...(ctx.financial
        ? [
            { key: 'actualValue', label: 'Actual value', unit: 'INR' as const },
            { key: 'varianceValue', label: 'Variance value', unit: 'INR' as const },
          ]
        : []),
    ],
    matRows,
    'BOM quantity is for the total units made (good and scrap). Values at today’s master price.',
  );
  b.chart({
    id: 'variance',
    title: 'Usage variance by material (%)',
    chart: 'bar',
    x: 'material',
    series: [{ key: 'variancePct', label: 'Actual vs BOM', unit: '%' }],
    data: matRows.map((r) => ({ material: r.material.split(' · ')[0], variancePct: r.variancePct })),
  });

  // Per product: grams per good unit against part weight (yield) for materials bought by weight.
  const prodRows: Row[] = [];
  for (const [id, list] of groupBy(entries, (e) => e.productId)) {
    const prod = L.products.get(id);
    const good = sum(list.map((e) => e.good));
    const total = sum(list.map((e) => e.total));
    let kgStd = 0;
    let kgActual = 0;
    for (const e of list) {
      for (const m of e.materials) {
        if (L.materials.get(m.code)?.uom !== 'Kg') continue;
        kgStd += m.estimated ?? 0;
        kgActual += m.actual ?? 0;
      }
    }
    const weight = prod?.weightGrams || null;
    prodRows.push({
      product: L.productName(id),
      total,
      good,
      weight,
      bomGramsPerUnit: total ? round((kgStd * 1000) / total, 3) : null,
      bomAllowance: weight && total ? round(((kgStd * 1000) / total / weight - 1) * 100, 2) : null,
      actualGramsPerGood: good ? round((kgActual * 1000) / good, 3) : null,
      overWeight: weight && good ? round(((kgActual * 1000) / good / weight - 1) * 100, 2) : null,
      ...(ctx.financial
        ? { materialPerGood: good ? round(sum(list.map((e) => e.materialCost)) / good, 4) : null }
        : {}),
    });
  }
  b.table(
    'products',
    'Material yield by product (materials bought by weight)',
    [
      { key: 'product', label: 'Product' },
      { key: 'total', label: 'Units made', unit: 'units' },
      { key: 'good', label: 'Good units', unit: 'units' },
      { key: 'weight', label: 'Part weight', unit: 'qty', basis: 'standard' },
      { key: 'bomGramsPerUnit', label: 'BOM g per unit', unit: 'qty', basis: 'standard' },
      { key: 'bomAllowance', label: 'BOM allowance over part weight', unit: '%', basis: 'standard' },
      { key: 'actualGramsPerGood', label: 'Actual g per good unit', unit: 'qty' },
      { key: 'overWeight', label: 'Material used over part weight', unit: '%' },
      ...(ctx.financial
        ? [{ key: 'materialPerGood', label: 'Material cost per good unit', unit: 'INR/unit' as const }]
        : []),
    ],
    prodRows,
    'Grams. "Material used over part weight" includes scrap, purging and start-up losses — the full gap between material bought and material shipped in good parts.',
  );

  if (cur.unmeasured) {
    const share = pctOf(cur.unmeasured, entries.length) ?? 0;
    b.finding({
      severity: share > 50 ? 'warning' : 'info',
      title: 'Actual material use may not be measured',
      observation: `${cur.unmeasured} of ${entries.length} product entries (${fmt.pct(share)}) report actual usage exactly equal to the BOM, which is what the form saves when the field is left blank.`,
      evidence: ['Variance is understated for these entries.'],
      nature: 'fact',
      basis: 'actual',
      recommendation: 'Weigh material issued per run (or the hopper/dryer balance) and enter it as actual usage.',
    });
  }
  for (const r of matRows) {
    if (r.variancePct !== null && r.allowance && r.variancePct > r.allowance) {
      b.finding({
        severity: 'warning',
        title: `${r.material} usage above its wastage allowance`,
        observation: `Actual use exceeded the BOM by ${fmt.pct(r.variancePct, 2)} against an allowance of ${fmt.pct(r.allowance, 2)}.`,
        evidence: [`BOM ${fmt.n(r.standard, 2)} ${r.uom}, actual ${fmt.n(r.actual, 2)} ${r.uom}`],
        nature: 'fact',
        basis: 'actual',
        recommendation:
          'Check scrap, purging and start-up losses, and the BOM quantity for the products using this material.',
      });
    }
  }
  b.method(
    'BOM quantity = Σ estimated quantity stored on each product entry (BOM qty per unit × total units at the time of entry).',
    'Variance = actual − BOM; variance value at today’s master price. Material cost per good unit = Σ entry material cost ÷ Σ good units.',
  );
}

/** F3 — Inventory ageing and expiry (FIFO issue assumed). */
export function inventoryAgeing(ds: Dataset, b: ReportBuilder): void {
  const { ctx } = b;
  const ageLimit = ctx.options.ageLimit ?? 180;
  const nonMovingDays = ctx.options.nonMovingDays ?? 90;
  const today = startOfDay(ds.today);
  const mm = materialMovements(ds);
  const receiptsBy = groupBy(ds.receipts, (r) => r.materialCode);
  const materials = ds.materials.filter((m) => !ctx.filters.material || m.code === ctx.filters.material);
  const earliest = ds.productEntries.reduce<Date | null>((d, e) => (!d || e.date < d ? e.date : d), null);
  const historyDays = earliest ? Math.floor((today.getTime() - startOfDay(earliest).getTime()) / DAY_MS) : 0;
  b.used('materials', materials.length).used('goods receipts', ds.receipts.length);

  const buckets = [
    { key: 'b30', label: '0–30 days', max: 30 },
    { key: 'b60', label: '31–60 days', max: 60 },
    { key: 'b90', label: '61–90 days', max: 90 },
    { key: 'b180', label: '91–180 days', max: 180 },
    { key: 'bOld', label: 'Over 180 days', max: Infinity },
  ];
  let expiredValue = 0;
  let agedValue = 0;
  const rows: Row[] = [];
  const batchRows: Row[] = [];
  const chartTotals: Record<string, number> = { unknown: 0 };
  for (const x of buckets) chartTotals[x.key] = 0;
  for (const m of materials) {
    const layers = fifoLayers(m.stock, receiptsBy.get(m.code) ?? []);
    const row: Row = { material: `${m.code} · ${m.name}`, uom: m.uom, stock: round2(m.stock) };
    for (const x of buckets) row[x.key] = 0;
    row.unknown = 0;
    for (const l of layers) {
      const value = l.qty * m.price;
      if (!l.receivedOn) {
        row.unknown = round2(Number(row.unknown) + l.qty);
        chartTotals.unknown += ctx.financial ? value : l.qty;
        continue;
      }
      const age = Math.floor((today.getTime() - startOfDay(l.receivedOn).getTime()) / DAY_MS);
      const bucket = buckets.find((x) => age <= x.max)!;
      row[bucket.key] = round2(Number(row[bucket.key]) + l.qty);
      chartTotals[bucket.key] += ctx.financial ? value : l.qty;
      if (age > ageLimit) agedValue += value;
      const expired = l.expiry && l.expiry < today;
      if (expired) expiredValue += value;
      const expiresIn = l.expiry ? Math.ceil((startOfDay(l.expiry).getTime() - today.getTime()) / DAY_MS) : null;
      batchRows.push({
        material: `${m.code} · ${m.name}`,
        batch: l.batch,
        supplier: l.supplier,
        receivedOn: dayKey(l.receivedOn),
        ageDays: age,
        qty: round2(l.qty),
        expiry: l.expiry ? dayKey(l.expiry) : null,
        expiryStatus:
          expiresIn === null
            ? 'No expiry recorded'
            : expiresIn < 0
              ? 'Expired'
              : expiresIn <= 30
                ? `Expires in ${expiresIn} days`
                : 'OK',
        ...(ctx.financial ? { value: round(value, 0) } : {}),
      });
    }
    const issues = mm.get(m.code)?.issues ?? [];
    const last = issues.reduce<Date | null>((d, x) => (!d || x.date > d ? x.date : d), null);
    const daysSince = last ? Math.floor((today.getTime() - startOfDay(last).getTime()) / DAY_MS) : null;
    const used = issues.filter((x) => x.date >= addDays(today, -ctx.days)).reduce((s, x) => s + x.qty, 0);
    const daily = used / ctx.days;
    row.lastUsed = last ? dayKey(last) : historyDays ? `None in ${historyDays} days` : 'None recorded';
    row.daysOfCover = daily > 0 ? Math.floor(m.stock / daily) : null;
    row.movement =
      m.stock <= 0
        ? 'No stock'
        : daysSince === null
          ? historyDays >= nonMovingDays
            ? 'Non-moving'
            : 'Not enough history'
          : daysSince >= nonMovingDays
            ? 'Non-moving'
            : daily > 0 && m.stock / daily > ageLimit
              ? 'Slow-moving'
              : 'Moving';
    rows.push(row);
  }

  if (ctx.financial) {
    b.kpi(
      kpi('inv.expired_value', round(expiredValue, 0), null, { decimals: 0 }),
      kpi('inv.aged_value', round(agedValue, 0), null, { decimals: 0, note: `Older than ${ageLimit} days` }),
    );
  } else {
    b.note('Stock values need the financial reports permission; quantities are shown instead.');
  }
  b.table(
    'ageing',
    'Ageing by material (quantity, FIFO estimate)',
    [
      { key: 'material', label: 'Material' },
      { key: 'uom', label: 'Unit' },
      { key: 'stock', label: 'Stock', unit: 'qty' },
      ...buckets.map((x) => ({ key: x.key, label: x.label, unit: 'qty' as const, basis: 'estimate' as const })),
      { key: 'unknown', label: 'Unknown age', unit: 'qty', basis: 'estimate' },
      { key: 'lastUsed', label: 'Last used' },
      { key: 'daysOfCover', label: 'Days of cover', unit: 'days' },
      { key: 'movement', label: 'Movement' },
    ],
    rows,
    `Unknown age = stock not covered by any recorded receipt (opening balances or manual edits). Slow-moving: cover beyond ${ageLimit} days; non-moving: unused for ${nonMovingDays} days.`,
  );
  b.chart({
    id: 'buckets',
    title: ctx.financial ? 'Stock value by age' : 'Stock quantity by age',
    chart: 'bar',
    x: 'bucket',
    series: [{ key: 'value', label: ctx.financial ? 'Value' : 'Quantity', unit: ctx.financial ? 'INR' : 'qty' }],
    data: [
      ...buckets.map((x) => ({ bucket: x.label, value: round(chartTotals[x.key], 0) })),
      { bucket: 'Unknown age', value: round(chartTotals.unknown, 0) },
    ],
  });
  b.table(
    'batches',
    'Batches estimated in stock',
    [
      { key: 'material', label: 'Material' },
      { key: 'batch', label: 'Batch' },
      { key: 'supplier', label: 'Supplier' },
      { key: 'receivedOn', label: 'Received', unit: 'date' },
      { key: 'ageDays', label: 'Age', unit: 'days', basis: 'estimate' },
      { key: 'qty', label: 'Quantity (estimate)', unit: 'qty', basis: 'estimate' },
      { key: 'expiry', label: 'Expiry', unit: 'date' },
      { key: 'expiryStatus', label: 'Expiry status' },
      ...(ctx.financial ? [{ key: 'value', label: 'Value', unit: 'INR' as const, basis: 'estimate' as const }] : []),
    ],
    batchRows.sort((a, z) => Number(z.ageDays) - Number(a.ageDays)),
  );
  const expired = batchRows.filter((r) => r.expiryStatus === 'Expired');
  if (expired.length) {
    b.finding({
      severity: 'critical',
      title: 'Batches past expiry may still be in stock',
      observation: `${expired.length} batch(es) past their expiry date are estimated to remain in stock.`,
      evidence: expired
        .slice(0, 8)
        .map((r) => `${r.material} batch ${r.batch}: expired ${r.expiry}, ~${fmt.n(Number(r.qty), 2)}`),
      nature: 'fact',
      basis: 'estimate',
      recommendation: 'Physically check these batches; quarantine or re-test before use.',
    });
  }
  const nonMoving = rows.filter((r) => r.movement === 'Non-moving');
  if (nonMoving.length) {
    b.finding({
      severity: 'warning',
      title: 'Non-moving stock',
      observation: `${nonMoving.length} material(s) with stock were not used for ${nonMovingDays} days or more.`,
      evidence: nonMoving.map((r) => `${r.material}: ${r.stock} ${r.uom}, last used ${r.lastUsed}`),
      nature: 'fact',
      basis: 'actual',
      recommendation: 'Confirm future demand; consider returning, reallocating or writing off.',
    });
  }
  b.method(
    'Current stock is assigned to receipts newest first (FIFO issue assumed); age = today − receipt date.',
    'Days of cover = stock ÷ average daily use over the report period.',
  );
}

/** F4 + G5 — Stock reorder and replenishment. */
export function replenishment(ds: Dataset, b: ReportBuilder): void {
  const { ctx } = b;
  const service = ctx.options.serviceLevel ?? 95;
  const z = zForServiceLevel(service);
  const orderingCost = ctx.options.orderingCost ?? 2000;
  const holdingRate = ctx.options.holdingRate ?? 20;
  const today = startOfDay(ds.today);
  const mm = materialMovements(ds);
  const materials = ds.materials.filter((m) => !ctx.filters.material || m.code === ctx.filters.material);
  b.used('materials', materials.length);

  // Open sales orders → finished demand → material requirement (net of product stock, component by component).
  let requirement = new Map<string, number>();
  const openOrders = ds.orders.filter((o) => o.status === 'In Progress' && o.remaining > 0);
  if (ctx.can('sales.view')) {
    const demand = new Map<string, number>();
    for (const o of openOrders) demand.set(o.productId, (demand.get(o.productId) ?? 0) + o.remaining);
    requirement = explodeDemand(ds.products, demand).materials;
    // Packaging goes with deliveries: whole packages for the open quantity.
    for (const m of ds.materials.filter((x) => x.type === 'packaging')) {
      for (const p of m.packs) {
        const qty = demand.get(p.productId) ?? 0;
        if (qty > 0 && p.unitsPerPackage > 0)
          requirement.set(m.code, (requirement.get(m.code) ?? 0) + Math.ceil(qty / p.unitsPerPackage));
      }
    }
    b.used('open orders', openOrders.length);
  } else {
    b.note('Open sales orders are not included: your role cannot view sales.');
  }

  let below = 0;
  const rows = materials.map((m) => {
    const issues = mm.get(m.code)?.issues ?? [];
    const daily = dailyTotals(issues, ctx.from, ctx.days);
    const d = mean(daily) ?? 0;
    const sd = stdev(daily);
    const lt = m.leadTimeDays;
    const statSafety = z !== null && sd !== null && lt > 0 ? Math.ceil(z * sd * Math.sqrt(lt)) : null;
    const req = requirement.get(m.code) ?? 0;
    const demandDuringLead = Math.max(d * lt, req);
    const rop = Math.ceil(demandDuringLead + m.safetyStock);
    const e = eoq(d * 365, orderingCost, m.price, holdingRate);
    const position = m.stock;
    const needOrder = position <= rop || position - req < m.safetyStock;
    const qty = needOrder ? Math.max(m.moq, e ?? Math.ceil(d * lt), Math.ceil(rop - position)) : 0;
    const stockout = d > 0 ? addDays(today, Math.floor(position / d)) : null;
    const orderBy = stockout ? addDays(stockout, -lt) : null;
    if (needOrder) below += 1;
    return {
      material: `${m.code} · ${m.name}`,
      uom: m.uom,
      stock: round2(m.stock),
      dailyUse: round2(d),
      variability: sd !== null && d > 0 ? round((sd / d) * 100, 0) : null,
      leadTime: lt,
      openOrderNeed: round2(req),
      safetyStock: m.safetyStock,
      statSafetyStock: statSafety,
      reorderPoint: m.reorderPoint,
      calcReorderPoint: rop,
      daysOfCover: d > 0 ? Math.floor(m.stock / d) : null,
      stockoutDate: stockout ? dayKey(stockout) : null,
      orderBy: orderBy ? dayKey(orderBy) : null,
      eoq: e,
      moq: m.moq,
      recommendedQty: qty,
      status: !needOrder
        ? 'OK'
        : position - req < m.safetyStock || position <= m.safetyStock
          ? 'Order now — below safety stock'
          : 'Order now',
      supplier: m.preferredSuppliers[0] ?? null,
    };
  });
  rows.sort(
    (a, zr) =>
      (a.status === 'OK' ? 1 : 0) - (zr.status === 'OK' ? 1 : 0) || (a.daysOfCover ?? 1e9) - (zr.daysOfCover ?? 1e9),
  );
  b.kpi(
    kpi('inv.needs_order', below, null, { decimals: 0, note: 'Today' }),
    kpi('inv.below_reorder', materials.filter((m) => m.reorderPoint > 0 && m.stock <= m.reorderPoint).length, null, {
      decimals: 0,
      note: 'Materials, configured reorder point',
    }),
  );
  b.table(
    'materials',
    'Replenishment by material',
    [
      { key: 'material', label: 'Material' },
      { key: 'uom', label: 'Unit' },
      { key: 'stock', label: 'Stock', unit: 'qty' },
      { key: 'dailyUse', label: 'Avg daily use', unit: 'qty' },
      { key: 'variability', label: 'Daily variability (CV)', unit: '%' },
      { key: 'leadTime', label: 'Lead time', unit: 'days', basis: 'standard' },
      { key: 'openOrderNeed', label: 'Needed for open orders', unit: 'qty', basis: 'estimate' },
      { key: 'safetyStock', label: 'Safety stock (set)', unit: 'qty', basis: 'standard' },
      { key: 'statSafetyStock', label: `Safety stock at ${service}% (calc.)`, unit: 'qty', basis: 'estimate' },
      { key: 'reorderPoint', label: 'Reorder point (set)', unit: 'qty', basis: 'standard' },
      { key: 'calcReorderPoint', label: 'Reorder point (calc.)', unit: 'qty', basis: 'estimate' },
      { key: 'daysOfCover', label: 'Days of cover', unit: 'days' },
      { key: 'stockoutDate', label: 'Projected stock-out', unit: 'date', basis: 'estimate' },
      { key: 'orderBy', label: 'Order by', unit: 'date', basis: 'estimate' },
      { key: 'eoq', label: 'EOQ', unit: 'qty', basis: 'estimate' },
      { key: 'moq', label: 'MOQ', unit: 'qty' },
      { key: 'recommendedQty', label: 'Suggested order', unit: 'qty', basis: 'estimate' },
      { key: 'status', label: 'Status' },
      { key: 'supplier', label: 'Preferred supplier' },
    ],
    rows,
    `Calculated reorder point = max(average daily use × lead time, open-order requirement) + safety stock (set). EOQ assumes ₹${orderingCost} per order and ${holdingRate}% annual holding cost.`,
  );
  const urgent = rows.filter((r) => r.status !== 'OK');
  for (const r of urgent.slice(0, 6)) {
    b.finding({
      severity: r.status.includes('safety') ? 'critical' : 'warning',
      title: `${r.material}: reorder needed`,
      observation:
        r.openOrderNeed > 0
          ? `Open orders need about ${fmt.n(r.openOrderNeed, 2)} ${r.uom} against ${fmt.n(r.stock, 2)} in stock.`
          : `Stock of ${fmt.n(r.stock, 2)} ${r.uom} is at or below the calculated reorder point of ${fmt.n(r.calcReorderPoint)}.`,
      evidence: [
        `Average use ${fmt.n(r.dailyUse, 2)} ${r.uom}/day, lead time ${r.leadTime} days`,
        r.stockoutDate ? `Projected stock-out ${r.stockoutDate}` : 'No recent consumption',
      ],
      nature: 'fact',
      basis: 'estimate',
      recommendation: `Suggested order ${fmt.n(r.recommendedQty)} ${r.uom}, subject to confirming material already on order (purchase orders are not recorded).`,
    });
  }
  if (z === null) b.note(`No z-value for a ${service}% service level; choose 90, 95, 97.5, 98 or 99.`);
  b.method(
    'Average daily use and variability from consumption in the report period (zero-filled days).',
    'Statistical safety stock = z × σ(daily use) × √(lead time) — a suggestion; the safety stock set on the material is used for decisions.',
    'Open-order requirement: remaining quantity of open sales orders, netted against product stock, exploded through components and BOM; packaging in whole packages.',
    'Suggested order = max(MOQ, EOQ or lead-time demand, reorder point − stock) when stock is at or below the calculated reorder point.',
  );
}
