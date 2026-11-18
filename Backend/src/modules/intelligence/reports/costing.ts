import { kpi } from '../catalog/kpi-registry';
import { sumMachine } from '../calc/production';
import type { ReportBuilder } from '../engine/builder';
import { inPeriod, inPrevious, type Dataset, type ReportContext } from '../engine/dataset';
import { groupBy, pareto, pctChange, pctOf, round, sum } from '../engine/stats';
import type { Row } from '../engine/types';
import { fmt, lookups, machineEntries, prevOrNull, productEntries } from './common';

/** H1 + H2 + H4 — Product cost sheet: standard versus actual. */
export function productCostSheet(ds: Dataset, b: ReportBuilder): void {
  const { ctx } = b;
  const L = lookups(ds);
  const cur = productEntries(ds, ctx);
  const prev = productEntries(ds, ctx, true);
  const me = machineEntries(ds, ctx);
  const mePrev = machineEntries(ds, ctx, true);
  b.used('product entries', cur.length).used('machine entries', me.length);
  if (!cur.length) b.noData('product production entries');

  const prevBy = groupBy(prev, (e) => e.productId);
  const meBy = groupBy(
    me.filter((e) => e.productId),
    (e) => e.productId!,
  );
  const mePrevBy = groupBy(
    mePrev.filter((e) => e.productId),
    (e) => e.productId!,
  );

  const costOf = (list: typeof cur, machineList: typeof me, id: string) => {
    const p = L.products.get(id);
    const total = sum(list.map((e) => e.total));
    const good = sum(list.map((e) => e.good));
    const material = sum(list.map((e) => e.materialCost));
    // Usage (quantity) variance of raw materials at today's master price — same basis as the consumption report.
    const usage = sum(
      list.flatMap((e) =>
        e.materials.map((m) => ((m.actual ?? 0) - (m.estimated ?? 0)) * (L.materials.get(m.code)?.price ?? 0)),
      ),
    );
    const conversion = p ? p.laborCost + p.machineCost + p.overheadCost : 0;
    const ms = sumMachine(machineList);
    // Run time ÷ ideal time for this product's machine entries (≥ 1 when slower than ideal).
    const cycleRatio = ms.idealSeconds ? (ms.run * 60) / ms.idealSeconds : null;
    const machineAtActual = p && cycleRatio !== null ? p.machineCost * cycleRatio : (p?.machineCost ?? 0);
    const conversionActual = p ? p.laborCost + machineAtActual + p.overheadCost : 0;
    const perGood = good ? (material + conversionActual * total) / good : null;
    return {
      p,
      total,
      good,
      material,
      usage,
      conversion,
      cycleRatio,
      machineAtActual,
      perGood,
      scrapRate: pctOf(total - good, total),
    };
  };

  const rows: Row[] = [];
  let stdOutput = 0;
  let matVariance = 0;
  let usageVariance = 0;
  let prevStdOutput = 0;
  let prevMatVariance = 0;
  let prevUsageVariance = 0;
  for (const [id, list] of groupBy(cur, (e) => e.productId)) {
    const c = costOf(list, meBy.get(id) ?? [], id);
    const pc = costOf(prevBy.get(id) ?? [], mePrevBy.get(id) ?? [], id);
    if (!c.p) continue;
    const stdMaterialForTotal = c.p.materialCost * c.total;
    const mv = c.material - stdMaterialForTotal;
    stdOutput += c.good * c.p.standardCost;
    matVariance += mv;
    usageVariance += c.usage;
    if (pc.total) {
      prevStdOutput += pc.good * c.p.standardCost;
      prevMatVariance += pc.material - c.p.materialCost * pc.total;
      prevUsageVariance += pc.usage;
    }
    const variancePerUnit = c.perGood !== null ? c.perGood - c.p.standardCost : null;
    rows.push({
      product: c.p.name,
      good: c.good,
      scrapRate: c.scrapRate,
      stdMaterial: round(c.p.materialCost, 4),
      stdLabour: c.p.laborCost,
      stdMachine: c.p.machineCost,
      stdOverhead: c.p.overheadCost,
      stdCost: round(c.p.standardCost, 4),
      actualMaterialPerGood: c.good ? round(c.material / c.good, 4) : null,
      materialVariance: round(mv, 0),
      usageVariance: round(c.usage, 0),
      priceVariance: round(mv - c.usage, 0),
      cycleRatio: c.cycleRatio !== null ? round((c.cycleRatio - 1) * 100, 1) : null,
      machineAtActual: round(c.machineAtActual, 4),
      costPerGood: round(c.perGood, 4),
      previousCostPerGood: round(pc.perGood, 4),
      variancePerUnit: round(variancePerUnit, 4),
      varianceTotal: variancePerUnit !== null ? round(variancePerUnit * c.good, 0) : null,
      stdCostOfOutput: round(c.good * c.p.standardCost, 0),
    });

    // Cost per good part rising against the comparison period: show what moved with it.
    if (c.perGood !== null && pc.perGood !== null) {
      const change = pctChange(c.perGood, pc.perGood);
      if (change !== null && change > 3) {
        const evidence = [`Cost per good part ₹${round(pc.perGood, 4)} → ₹${round(c.perGood, 4)} (+${change}%)`];
        const matPer = (x: typeof c) => (x.total ? x.material / x.total : 0);
        const matChange = pctChange(matPer(c), matPer(pc));
        if (matChange && matChange > 0.5) evidence.push(`Material per unit made +${matChange}% (price or usage)`);
        if (c.scrapRate !== null && pc.scrapRate !== null && c.scrapRate > pc.scrapRate)
          evidence.push(`Rejection ${fmt.pct(pc.scrapRate, 2)} → ${fmt.pct(c.scrapRate, 2)}`);
        if (c.cycleRatio !== null && pc.cycleRatio !== null && c.cycleRatio > pc.cycleRatio) {
          evidence.push(
            `Run time vs ideal ${round((pc.cycleRatio - 1) * 100, 1)}% → ${round((c.cycleRatio - 1) * 100, 1)}% slower`,
          );
        }
        b.finding({
          severity: change > 8 ? 'critical' : 'warning',
          title: `${c.p.name}: cost per good part up ${change}%`,
          observation: `Against the comparison period, estimated cost per good part rose by ${change}%. Additional cost at this period's output: about ${fmt.inr((c.perGood - pc.perGood) * c.good)}.`,
          evidence,
          nature: 'association',
          basis: 'estimate',
          recommendation:
            'Review material consumption, rejection and cycle time for this product; the evidence lists which moved.',
        });
      }
    }
  }
  rows.sort((a, z) => Number(z.stdCostOfOutput) - Number(a.stdCostOfOutput));
  const hasPrev = prev.length > 0;
  b.kpi(
    kpi('cost.standard_cost_of_output', round(stdOutput, 0), prevOrNull(hasPrev, round(prevStdOutput, 0)), {
      decimals: 0,
    }),
    kpi('cost.material_cost_variance', round(matVariance, 0), prevOrNull(hasPrev, round(prevMatVariance, 0)), {
      decimals: 0,
    }),
    kpi('mat.variance_value', round(usageVariance, 0), prevOrNull(hasPrev, round(prevUsageVariance, 0)), {
      decimals: 0,
    }),
  );
  const single = new Set(cur.map((e) => e.productId));
  if (single.size === 1) {
    const [id] = single;
    const c = costOf(cur, meBy.get(id) ?? [], id);
    const pc = costOf(prev, mePrevBy.get(id) ?? [], id);
    b.kpi(
      kpi(
        'cost.material_per_good',
        c.good ? c.material / c.good : null,
        prevOrNull(hasPrev, pc.good ? pc.material / pc.good : null),
        { decimals: 4 },
      ),
    );
  }

  b.table(
    'cost-sheet',
    'Cost sheet per unit',
    [
      { key: 'product', label: 'Product' },
      { key: 'good', label: 'Good units', unit: 'units' },
      { key: 'scrapRate', label: 'Rejection', unit: '%' },
      { key: 'stdMaterial', label: 'Material (std)', unit: 'INR/unit', basis: 'standard' },
      { key: 'stdLabour', label: 'Labour (std)', unit: 'INR/unit', basis: 'standard' },
      { key: 'stdMachine', label: 'Machine (std)', unit: 'INR/unit', basis: 'standard' },
      { key: 'stdOverhead', label: 'Overhead (std)', unit: 'INR/unit', basis: 'standard' },
      { key: 'stdCost', label: 'Standard cost', unit: 'INR/unit', basis: 'standard' },
      { key: 'actualMaterialPerGood', label: 'Actual material per good unit', unit: 'INR/unit' },
      { key: 'materialVariance', label: 'Material cost vs standard', unit: 'INR' },
      { key: 'usageVariance', label: 'of which usage', unit: 'INR' },
      { key: 'priceVariance', label: 'of which price & other', unit: 'INR' },
      { key: 'cycleRatio', label: 'Run time over ideal', unit: '%' },
      { key: 'machineAtActual', label: 'Machine cost at actual cycle', unit: 'INR/unit', basis: 'estimate' },
      { key: 'costPerGood', label: 'Cost per good part', unit: 'INR/unit', basis: 'estimate' },
      { key: 'previousCostPerGood', label: 'Previous period', unit: 'INR/unit', basis: 'estimate' },
      { key: 'variancePerUnit', label: 'vs standard', unit: 'INR/unit', basis: 'estimate' },
      { key: 'varianceTotal', label: 'Total vs standard', unit: 'INR', basis: 'estimate' },
      { key: 'stdCostOfOutput', label: 'Standard cost of good output', unit: 'INR', basis: 'standard' },
    ],
    rows,
    'Cost per good part = (actual material + (labour + machine at actual cycle + overhead) × units made) ÷ good units. Scrap is carried by the good units; it is not added again.',
  );
  b.chart({
    id: 'elements',
    title: 'Standard cost elements per unit',
    chart: 'stacked-bar',
    x: 'product',
    series: [
      { key: 'stdMaterial', label: 'Material', unit: 'INR/unit' },
      { key: 'stdLabour', label: 'Labour', unit: 'INR/unit' },
      { key: 'stdMachine', label: 'Machine', unit: 'INR/unit' },
      { key: 'stdOverhead', label: 'Overhead', unit: 'INR/unit' },
    ],
    data: rows.map((r) => ({
      product: r.product,
      stdMaterial: r.stdMaterial,
      stdLabour: r.stdLabour,
      stdMachine: r.stdMachine,
      stdOverhead: r.stdOverhead,
    })),
  });
  b.note(
    'Not separately allocated yet: metered energy, packaging, mould cost, inspection, setup and changeover. Labour, machine and overhead are per-unit standards from the product.',
  );
  b.method(
    'Standard cost = BOM at master prices + components at standard cost + labour + machine + overhead (per unit, from the product).',
    'Actual material = Σ material cost recorded on product entries (actual quantities at master price at entry time).',
    'Material cost vs standard = actual material − standard material per unit × units made. Usage = Σ (actual − BOM quantity) × today’s master price; price & other = the remainder (master price changes since the entry, component cost changes).',
    'Machine cost at actual cycle (estimate) = standard machine cost × Σ run time ÷ Σ ideal time of this product’s machine entries.',
  );
}

interface SaleLine {
  productId: string;
  customerId: string;
  qty: number;
  value: number;
}

function salesLines(ds: Dataset, ctx: ReportContext, previous = false): SaleLine[] {
  const f = ctx.filters;
  return ds.invoices
    .filter(
      (i) =>
        i.status !== 'Cancelled' &&
        (previous ? inPrevious(i.date, ctx) : inPeriod(i.date, ctx)) &&
        (!f.customer || i.customerId === f.customer),
    )
    .flatMap((i) =>
      i.items.map((it) => ({ productId: it.productId, customerId: i.customerId, qty: it.qty, value: it.value })),
    )
    .filter((l) => !f.product || l.productId === f.product);
}

/** Credit notes that reduce revenue (cancellations refund unbilled advances and are excluded). */
function creditLines(ds: Dataset, ctx: ReportContext, previous = false) {
  const f = ctx.filters;
  return ds.orders
    .filter((o) => (!f.product || o.productId === f.product) && (!f.customer || o.customerId === f.customer))
    .flatMap((o) => o.creditNotes.map((c) => ({ ...c, productId: o.productId, customerId: o.customerId })))
    .filter((c) => c.reason !== 'Cancellation' && (previous ? inPrevious(c.date, ctx) : inPeriod(c.date, ctx)));
}

function profitOf(ds: Dataset, lines: SaleLine[], credits: Array<{ amount: number }>) {
  const L = lookups(ds);
  const revenue = sum(lines.map((l) => l.value));
  const credit = sum(credits.map((c) => c.amount));
  const qty = sum(lines.map((l) => l.qty));
  let cost = 0;
  let uncosted = 0;
  for (const l of lines) {
    const std = L.products.get(l.productId)?.standardCost ?? 0;
    if (std <= 0) uncosted += l.value;
    cost += l.qty * std;
  }
  const net = revenue - credit;
  return { revenue, credit, net, qty, cost, contribution: net - cost, margin: pctOf(net - cost, net), uncosted };
}

function profitability(ds: Dataset, b: ReportBuilder, by: 'product' | 'customer'): void {
  const { ctx } = b;
  const L = lookups(ds);
  const cur = salesLines(ds, ctx);
  const prev = salesLines(ds, ctx, true);
  const credits = creditLines(ds, ctx);
  const prevCredits = creditLines(ds, ctx, true);
  b.used('invoice lines', cur.length).used('credit notes', credits.length);
  if (!cur.length) b.noData('invoices');
  const t = profitOf(ds, cur, credits);
  const pt = profitOf(ds, prev, prevCredits);
  const has = prev.length > 0;
  b.kpi(
    kpi('profit.net_revenue', round(t.net, 0), prevOrNull(has, round(pt.net, 0)), { decimals: 0 }),
    kpi('profit.contribution', round(t.contribution, 0), prevOrNull(has, round(pt.contribution, 0)), { decimals: 0 }),
    kpi('profit.margin', t.margin, prevOrNull(has, pt.margin)),
    kpi('sales.units', t.qty, prevOrNull(has, pt.qty), { decimals: 0 }),
  );
  if (by === 'customer') {
    const claims = sum(
      credits.filter((c) => c.reason === 'Quality Issue' || c.reason === 'Return').map((c) => c.amount),
    );
    const prevClaims = sum(
      prevCredits.filter((c) => c.reason === 'Quality Issue' || c.reason === 'Return').map((c) => c.amount),
    );
    b.kpi(kpi('quality.claims_value', claims, ctx.prevFrom ? prevClaims : null, { decimals: 0 }));
  }

  const keyOf = (x: { productId: string; customerId: string }) => (by === 'product' ? x.productId : x.customerId);
  const creditBy = groupBy(credits, keyOf);
  const prevBy = groupBy(prev, keyOf);
  const prevCreditBy = groupBy(prevCredits, keyOf);
  const groups = [...groupBy(cur, keyOf)].map(([k, l]) => {
    const g = profitOf(ds, l, creditBy.get(k) ?? []);
    const pg = profitOf(ds, prevBy.get(k) ?? [], prevCreditBy.get(k) ?? []);
    return { k, l, g, pg };
  });
  const par = pareto(
    groups,
    (x) => x.k,
    (x) => x.g.net,
  );
  const classOf = new Map(par.map((x) => [x.key, x.abcClass]));
  const rows: Row[] = groups
    .sort((a, z) => z.g.net - a.g.net)
    .map(({ k, l, g, pg }) => {
      const p = L.products.get(k);
      return {
        name: by === 'product' ? L.productName(k) : L.customerName(k),
        abc: classOf.get(k) ?? 'C',
        qty: g.qty,
        revenue: round(g.revenue, 0),
        credits: round(g.credit, 0),
        net: round(g.net, 0),
        ...(by === 'product'
          ? {
              asp: g.qty ? round(g.revenue / g.qty, 4) : null,
              listPrice: p?.sellingPrice ?? null,
              stdCost: p ? round(p.standardCost, 4) : null,
            }
          : {
              products: new Set(l.map((x) => x.productId)).size,
              claims: round(
                sum((creditBy.get(k) ?? []).filter((c) => c.reason !== 'Rate Difference').map((c) => c.amount)),
                0,
              ),
            }),
        cost: round(g.cost, 0),
        contribution: round(g.contribution, 0),
        margin: g.margin,
        previousMargin: has ? pg.margin : null,
        revenueShare: pctOf(g.net, t.net),
        contributionShare: pctOf(g.contribution, t.contribution),
      };
    });
  const nameLabel = by === 'product' ? 'Product' : 'Customer';
  b.table(
    by,
    `Profitability by ${by}`,
    [
      { key: 'name', label: nameLabel },
      { key: 'abc', label: 'Revenue class' },
      { key: 'qty', label: 'Units invoiced', unit: 'units' },
      { key: 'revenue', label: 'Invoiced', unit: 'INR' },
      { key: 'credits', label: 'Credit notes', unit: 'INR' },
      { key: 'net', label: 'Net revenue', unit: 'INR' },
      ...(by === 'product'
        ? [
            { key: 'asp', label: 'Avg selling price', unit: 'INR/unit' as const },
            { key: 'listPrice', label: 'List price', unit: 'INR/unit' as const, basis: 'standard' as const },
            { key: 'stdCost', label: 'Standard cost', unit: 'INR/unit' as const, basis: 'standard' as const },
          ]
        : [
            { key: 'products', label: 'Products', unit: 'count' as const },
            { key: 'claims', label: 'Returns and quality claims', unit: 'INR' as const },
          ]),
      { key: 'cost', label: 'Cost of sales (std)', unit: 'INR', basis: 'standard' },
      { key: 'contribution', label: 'Contribution', unit: 'INR', basis: 'standard' },
      { key: 'margin', label: 'Margin', unit: '%', basis: 'standard' },
      { key: 'previousMargin', label: 'Previous margin', unit: '%', basis: 'standard' },
      { key: 'revenueShare', label: 'Share of revenue', unit: '%' },
      { key: 'contributionShare', label: 'Share of contribution', unit: '%' },
    ],
    rows,
  );
  b.chart({
    id: 'revenue-contribution',
    title: `Net revenue and contribution by ${by}`,
    chart: 'bar',
    x: 'name',
    series: [
      { key: 'net', label: 'Net revenue', unit: 'INR' },
      { key: 'contribution', label: 'Contribution', unit: 'INR' },
    ],
    data: rows.slice(0, 12).map((r) => ({ name: r.name, net: r.net, contribution: r.contribution })),
  });

  for (const r of rows) {
    if (Number(r.contribution) < 0) {
      b.finding({
        severity: 'critical',
        title: `${r.name} sold below standard cost`,
        observation: `Contribution ${fmt.inr(Number(r.contribution))} on net revenue of ${fmt.inr(Number(r.net))}.`,
        evidence: [`${fmt.n(Number(r.qty))} units`, `Cost of sales ${fmt.inr(Number(r.cost))}`],
        nature: 'fact',
        basis: 'standard',
        recommendation: 'Review price, credit notes and the standard cost of this item.',
      });
    } else if (r.abc === 'A' && t.margin !== null && r.margin !== null && Number(r.margin) < t.margin - 5) {
      b.finding({
        severity: 'warning',
        title: `${r.name}: high revenue, low margin`,
        observation: `One of the largest revenue items (${fmt.pct(Number(r.revenueShare))} of revenue) but its margin is ${fmt.pct(Number(r.margin))} against ${fmt.pct(t.margin)} overall.`,
        evidence: [`Contribution share ${fmt.pct(Number(r.contributionShare))}`],
        nature: 'fact',
        basis: 'standard',
        recommendation: 'High volume does not mean high profit — review pricing and cost for this item.',
      });
    }
    if (r.previousMargin !== null && r.margin !== null && Number(r.previousMargin) - Number(r.margin) > 3) {
      b.finding({
        severity: 'warning',
        title: `${r.name}: margin down ${round(Number(r.previousMargin) - Number(r.margin), 1)} pp`,
        observation: `Margin ${fmt.pct(Number(r.previousMargin))} → ${fmt.pct(Number(r.margin))} on standard cost.`,
        evidence:
          by === 'product'
            ? [`Average selling price ₹${r.asp}`, `Standard cost ₹${r.stdCost}`]
            : [`Net revenue ${fmt.inr(Number(r.net))}`],
        nature: 'fact',
        basis: 'standard',
        recommendation:
          'Check selling prices, credit notes and material price changes (purchase price variance) for the items involved.',
      });
    }
  }
  if (t.uncosted > 0)
    b.note(
      `${fmt.inr(t.uncosted)} of revenue is for products without a standard cost; their contribution is overstated.`,
    );
  b.method(
    'Net revenue = invoice item values (excluding GST and delivery charges, cancelled invoices excluded) − credit notes for returns, quality issues and rate differences dated in the period.',
    'Cost of sales = units invoiced × current standard production cost. Contribution = net revenue − cost of sales.',
  );
}

/** H5 + I4 — Product profitability. */
export const productProfitability = (ds: Dataset, b: ReportBuilder) => profitability(ds, b, 'product');
/** H6 — Customer profitability. */
export const customerProfitability = (ds: Dataset, b: ReportBuilder) => profitability(ds, b, 'customer');
