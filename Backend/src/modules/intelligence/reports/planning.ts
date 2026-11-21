import { addDays, dayKey, startOfDay } from '../../../common/utils/dates';
import { kpi } from '../catalog/kpi-registry';
import { dailyTotals, eoq, materialMovements } from '../calc/inventory';
import { capacityPlan, CAPACITY_DEFAULTS, materialPlan } from '../calc/planning';
import { machineRatios, sumMachine } from '../calc/production';
import type { ReportBuilder } from '../engine/builder';
import { inPeriod, matchesEntry, type Dataset } from '../engine/dataset';
import { mean, pareto, pctOf, round, stdev, sum, zForServiceLevel } from '../engine/stats';
import { fmt, lookups } from './common';

/**
 * Operations Intelligence phase 2 reports: capacity (B4), material requirements (F8), inventory
 * optimisation (F5) and cost leakage (H8). Calculations live in calc/planning.ts and calc/inventory.ts,
 * shared with detection.
 */

const STATE_LABEL = {
  overloaded: 'Overloaded',
  tight: 'Tight (≥ 85%)',
  ok: 'OK',
  'under-used': 'Under-used (< 40%)',
  'no-demand': 'No open demand',
  'no-hours': 'No available hours on the master',
} as const;

/** B4 — Capacity: required versus available machine hours for the open order book. */
export function capacityAnalysis(ds: Dataset, b: ReportBuilder): void {
  const { ctx } = b;
  const L = lookups(ds);
  const opts = {
    horizonDays: ctx.options.horizonDays ?? CAPACITY_DEFAULTS.horizonDays,
    workingDaysPerWeek: ctx.options.workingDaysPerWeek ?? CAPACITY_DEFAULTS.workingDaysPerWeek,
    historyDays: ctx.options.historyDays ?? CAPACITY_DEFAULTS.historyDays,
  };
  const plan = capacityPlan(ds, opts);
  const machines = plan.machines.filter((m) => !ctx.filters.machine || m.machine === ctx.filters.machine);
  b.used('open orders in horizon', plan.openOrders).used('machines', machines.length);
  if (!plan.openOrders) b.note('There are no open orders due in the horizon, so no machine time is required.');

  const available = sum(machines.map((m) => m.availableHours ?? 0));
  const required = sum(machines.map((m) => m.requiredHours));
  const loaded = machines.filter((m) => m.utilisation !== null);
  const peak = loaded.length ? Math.max(...loaded.map((m) => m.utilisation!)) : null;
  const overloaded = machines.filter((m) => m.state === 'overloaded');
  const orders = plan.orders.filter((o) => !ctx.filters.machine || o.machine === ctx.filters.machine);
  const atRisk = orders.filter((o) => o.state === 'at-risk' || o.state === 'late');
  b.kpi(
    kpi('cap.available_hours', round(available, 0), null, { decimals: 0, note: `Next ${opts.horizonDays} days` }),
    kpi('cap.required_hours', round(required, 0), null, { decimals: 0 }),
    kpi('cap.peak_utilisation', peak, null, { decimals: 1 }),
    kpi('cap.overloaded_machines', overloaded.length, null, { decimals: 0 }),
    kpi('cap.orders_at_risk', atRisk.length, null, { decimals: 0 }),
  );

  b.table(
    'machines',
    'Machine load in the horizon',
    [
      { key: 'machine', label: 'Machine' },
      { key: 'status', label: 'Status now' },
      { key: 'available', label: 'Available', unit: 'h', basis: 'declared' },
      { key: 'theoretical', label: 'Required at ideal cycle', unit: 'h', basis: 'standard' },
      { key: 'required', label: 'Required (planning)', unit: 'h', basis: 'estimate' },
      { key: 'basis', label: 'Basis' },
      { key: 'utilisation', label: 'Utilisation', unit: '%' },
      { key: 'oee', label: 'Demonstrated OEE', unit: '%' },
      { key: 'state', label: 'Assessment' },
    ],
    machines.map((m) => ({
      machine: `${m.machine} · ${m.name}`,
      status: m.status,
      available: m.availableHours,
      theoretical: m.theoreticalHours,
      required: m.requiredHours,
      basis: m.basis,
      utilisation: m.utilisation,
      oee: m.demonstratedOee,
      state: STATE_LABEL[m.state],
    })),
    'Theoretical = routing cycle at 100%. Planning hours use good units per planned hour achieved on that machine for that product (demonstrated); otherwise theoretical ÷ the machine’s OEE (practical); otherwise theoretical.',
  );
  b.chart({
    id: 'utilisation',
    title: 'Utilisation by machine (%)',
    chart: 'bar',
    x: 'machine',
    series: [{ key: 'utilisation', label: 'Required ÷ available', unit: '%' }],
    data: loaded.map((m) => ({ machine: m.machine, utilisation: m.utilisation })),
  });
  b.table(
    'load',
    'What each machine has to make',
    [
      { key: 'machine', label: 'Machine' },
      { key: 'product', label: 'Product' },
      { key: 'qty', label: 'Quantity', unit: 'units' },
      { key: 'hours', label: 'Hours', unit: 'h', basis: 'estimate' },
      { key: 'basis', label: 'Basis' },
    ],
    machines.flatMap((m) =>
      m.products.map((p) => ({
        machine: m.machine,
        product: `${L.productCode(p.productId)} · ${L.productName(p.productId)}`,
        qty: p.qty,
        hours: p.hours,
        basis: p.basis,
      })),
    ),
    'Open order quantity not covered by finished stock, components included (e.g. preforms for bottles), net of component stock.',
  );
  b.table(
    'orders',
    'Order feasibility (due-date order)',
    [
      { key: 'order', label: 'Order' },
      { key: 'customer', label: 'Customer' },
      { key: 'product', label: 'Product' },
      { key: 'due', label: 'Due', unit: 'date' },
      { key: 'remaining', label: 'Open', unit: 'units' },
      { key: 'fromStock', label: 'From stock', unit: 'units' },
      { key: 'toMake', label: 'To make', unit: 'units' },
      { key: 'machine', label: 'Machine' },
      { key: 'cumulative', label: 'Machine hours up to this order', unit: 'h' },
      { key: 'availableBeforeDue', label: 'Hours available before due', unit: 'h' },
      { key: 'state', label: 'Assessment' },
    ],
    orders.map((o) => ({
      order: o.number,
      customer: L.customerName(o.customerId),
      product: L.productCode(o.productId),
      due: dayKey(o.due),
      remaining: o.remaining,
      fromStock: o.fromStock,
      toMake: o.toMake,
      machine: o.machine,
      cumulative: o.cumulativeHours,
      availableBeforeDue: o.availableBeforeDue,
      state: {
        'from-stock': 'From stock',
        feasible: 'Feasible',
        'at-risk': 'At risk',
        late: 'Already late',
        'no-routing': 'No routing',
      }[o.state],
    })),
  );
  if (plan.unrouted.length)
    b.note(
      `No machine routing for ${plan.unrouted.map((u) => `${L.productCode(u.productId)} (${fmt.n(u.qty)} units)`).join(', ')}: their machine time is not counted.`,
    );

  for (const m of overloaded)
    b.finding({
      severity: 'critical',
      title: `${m.machine} cannot make the open orders in ${opts.horizonDays} days`,
      observation: `${fmt.n(m.requiredHours, 0)} h required against ${fmt.n(m.availableHours, 0)} h available (${fmt.pct(m.utilisation)}). It is a candidate constraint: verifying it needs queue and WIP data.`,
      evidence: m.products.map(
        (p) => `${L.productCode(p.productId)}: ${fmt.n(p.qty)} units, ${fmt.n(p.hours, 1)} h (${p.basis})`,
      ),
      nature: 'fact',
      basis: 'estimate',
      recommendation: 'Add a shift, move work to another routed machine, or agree new dates for the latest orders.',
    });
  const under = machines.filter((m) => m.state === 'under-used');
  if (under.length && overloaded.length)
    b.finding({
      severity: 'info',
      title: 'Spare capacity elsewhere',
      observation: `${under.map((m) => `${m.machine} (${fmt.pct(m.utilisation)})`).join(', ')} are under 40% loaded. Moving work needs the product routed (and its mould available) on those machines.`,
      evidence: [],
      nature: 'fact',
      basis: 'estimate',
    });
  const late = orders.filter((o) => o.state === 'late');
  if (late.length)
    b.finding({
      severity: 'warning',
      title: `${late.length} order(s) already past their date with quantity to make`,
      observation: late.map((o) => `${o.number} (${fmt.n(o.toMake)} to make, due ${dayKey(o.due)})`).join('; '),
      evidence: [],
      nature: 'fact',
      basis: 'actual',
    });
  b.method(
    `Available hours = hours/day on the machine master × ${opts.horizonDays} days × ${opts.workingDaysPerWeek}/7.`,
    'Demand = open orders due within the horizon (and overdue), finished stock allocated to the earliest due orders first, then components exploded through the BOM net of their stock.',
    `Demonstrated rate = good units ÷ planned hours for that product on that machine over the last ${opts.historyDays} days.`,
    'Utilisation = required ÷ available. Overloaded > 100%, tight ≥ 85%, under-used < 40%.',
    'An order is at risk when the cumulative hours of its machine up to and including it (in due-date order) exceed the hours available before its due date.',
  );
}

/** F8 — Material requirements: open orders exploded through the BOM, in due-date order. */
export function materialRequirements(ds: Dataset, b: ReportBuilder): void {
  const { ctx } = b;
  const L = lookups(ds);
  const plan = materialPlan(ds, { usageDays: ctx.options.usageDays ?? 30 });
  const rows = plan.rows.filter((r) => !ctx.filters.material || r.code === ctx.filters.material);
  b.used('open orders', plan.orders).used('materials', rows.length);
  const short = rows.filter((r) => r.state === 'short');
  const below = rows.filter((r) => r.state === 'below-safety');
  const value = sum(rows.map((r) => r.net * r.price));
  b.kpi(
    kpi('mrp.materials_short', short.length, null, { decimals: 0 }),
    kpi('mrp.below_safety', below.length, null, { decimals: 0 }),
    ...(ctx.financial ? [kpi('mrp.requirement_value', round(value, 0), null, { decimals: 0 })] : []),
  );
  const order = { short: 0, 'below-safety': 1, covered: 2, 'no-demand': 3 } as const;
  const today = startOfDay(ds.today);
  b.table(
    'requirements',
    'Material requirements for open orders',
    [
      { key: 'material', label: 'Material' },
      { key: 'uom', label: 'Unit' },
      { key: 'stock', label: 'Stock', unit: 'qty', basis: 'actual' },
      { key: 'gross', label: 'Gross requirement', unit: 'qty', basis: 'standard' },
      { key: 'safety', label: 'Safety stock', unit: 'qty' },
      { key: 'net', label: 'Net to buy', unit: 'qty' },
      { key: 'firstNeed', label: 'First needed', unit: 'date' },
      { key: 'shortage', label: 'Runs out', unit: 'date' },
      { key: 'orderBy', label: 'Order by', unit: 'date' },
      { key: 'state', label: 'Status' },
      ...(ctx.financial
        ? [{ key: 'value', label: 'Net value', unit: 'INR' as const, basis: 'standard' as const }]
        : []),
    ],
    [...rows]
      .sort(
        (a, z) => order[a.state] - order[z.state] || (a.orderBy?.getTime() ?? 9e15) - (z.orderBy?.getTime() ?? 9e15),
      )
      .map((r) => ({
        material: `${r.code} · ${r.name}`,
        uom: r.uom,
        stock: round(r.stock, 2),
        gross: round(r.gross, 2),
        safety: r.safetyStock,
        net: round(r.net, 2),
        firstNeed: r.firstNeed ? dayKey(r.firstNeed) : null,
        shortage: r.shortageDate ? dayKey(r.shortageDate) : null,
        orderBy: r.orderBy ? dayKey(r.orderBy) : null,
        state: {
          short: r.orderBy && r.orderBy <= today ? 'Short — order now' : 'Short',
          'below-safety': 'Below safety stock',
          covered: 'Covered',
          'no-demand': 'No open demand',
        }[r.state],
        ...(ctx.financial ? { value: round(r.net * r.price, 0) } : {}),
      })),
    'Gross requirement = BOM quantity of the open order quantity not covered by finished or component stock; packaging in whole packages for the delivery.',
  );
  b.table(
    'consumption',
    `Planned versus actual consumption (last ${ctx.options.usageDays ?? 30} days)`,
    [
      { key: 'material', label: 'Material' },
      { key: 'planned', label: 'Planned (BOM of output)', unit: 'qty', basis: 'standard' },
      { key: 'actual', label: 'Actual (recorded)', unit: 'qty', basis: 'actual' },
      { key: 'variance', label: 'Variance', unit: '%' },
    ],
    rows
      .filter((r) => r.plannedUse > 0 || r.actualUse > 0)
      .map((r) => ({
        material: `${r.code} · ${r.name}`,
        planned: round(r.plannedUse, 2),
        actual: round(r.actualUse, 2),
        variance: pctOf(r.actualUse - r.plannedUse, r.plannedUse),
      })),
  );
  if (plan.composition.length)
    b.table(
      'composition',
      'Blend composition (BOM per unit)',
      [
        { key: 'product', label: 'Product' },
        { key: 'material', label: 'Material' },
        { key: 'qty', label: 'Per unit', unit: 'qty' },
        { key: 'uom', label: 'Unit' },
        { key: 'share', label: 'Share of same-unit inputs', unit: '%' },
      ],
      plan.composition.flatMap((c) =>
        c.lines.map((l) => ({
          product: `${L.productCode(c.productId)} · ${L.productName(c.productId)}`,
          material: `${l.code} · ${L.materialName(l.code)}`,
          qty: l.qtyPerUnit,
          uom: l.uom,
          share: l.share,
        })),
      ),
      'For blends such as resin with masterbatch: each input’s share of the inputs measured in the same unit.',
    );
  for (const r of short.slice(0, 8))
    b.finding({
      severity: r.orderBy && r.orderBy <= today ? 'critical' : 'warning',
      title: `${r.code} runs out on ${r.shortageDate ? dayKey(r.shortageDate) : '—'}`,
      observation: `Open orders need ${fmt.n(r.gross, 2)} ${r.uom} against ${fmt.n(r.stock, 2)} in stock; buy ${fmt.n(r.net, 2)} ${r.uom} (keeps safety stock) by ${r.orderBy ? dayKey(r.orderBy) : '—'} (${r.leadTimeDays}-day lead time).`,
      evidence: [`First needed ${r.firstNeed ? dayKey(r.firstNeed) : '—'}`],
      nature: 'fact',
      basis: 'estimate',
      recommendation:
        'Check open purchases with the supplier (purchase orders are not recorded), then place the order.',
    });
  b.method(
    'Open orders are taken in due-date order. Finished and component stock is allocated to the earliest orders first; what remains is exploded through the BOM (all levels).',
    'Raw material is needed at the due date minus the product’s production lead time; packaging at the due date.',
    'Projected balance = stock − cumulative requirement; it runs out when the balance goes below zero. Order by = run-out date − material lead time.',
    'Net to buy = gross + safety stock − stock (never negative).',
  );
}

/** F5 — Inventory optimisation: ABC/XYZ, policy vs master settings, excess, slow movers, stock-out risk. */
export function inventoryOptimisation(ds: Dataset, b: ReportBuilder): void {
  const { ctx } = b;
  const service = ctx.options.serviceLevel ?? 95;
  const z = zForServiceLevel(service);
  const orderingCost = ctx.options.orderingCost ?? 2000;
  const holdingRate = ctx.options.holdingRate ?? 20;
  const nonMoving = ctx.options.nonMovingDays ?? 60;
  const today = startOfDay(ds.today);
  const mm = materialMovements(ds);
  const materials = ds.materials.filter((m) => !ctx.filters.material || m.code === ctx.filters.material);
  b.used('materials', materials.length);

  const stats = materials.map((m) => {
    const issues = mm.get(m.code)?.issues ?? [];
    const daily = dailyTotals(issues, ctx.from, ctx.days);
    const d = mean(daily) ?? 0;
    const weekly: number[] = [];
    for (let i = 0; i + 7 <= daily.length; i += 7) weekly.push(sum(daily.slice(i, i + 7)));
    const wm = mean(weekly);
    const wsd = stdev(weekly);
    const cv = wm && wsd !== null ? wsd / wm : null;
    const sd = stdev(daily);
    const lt = m.leadTimeDays;
    const ss = z !== null && sd !== null && lt > 0 ? Math.ceil(z * sd * Math.sqrt(lt)) : null;
    const rop = Math.ceil(d * lt + (ss ?? m.safetyStock));
    const q = eoq(d * 365, orderingCost, m.price, holdingRate);
    const maxPolicy = rop + Math.max(q ?? 0, m.moq);
    const lastIssue = issues.reduce<Date | null>((a, x) => (!a || x.date > a ? x.date : a), null);
    const slow = m.stock > 0 && (!lastIssue || lastIssue < addDays(today, -nonMoving));
    return {
      m,
      d,
      consumptionValue: sum(issues.filter((x) => inPeriod(x.date, ctx)).map((x) => x.qty)) * m.price,
      cv,
      ss,
      rop,
      eoq: q,
      excess: Math.max(m.stock - maxPolicy, 0),
      cover: d > 0 ? m.stock / d : null,
      lastIssue,
      slow,
    };
  });
  const abc = new Map(
    pareto(
      stats,
      (x) => x.m.code,
      (x) => x.consumptionValue,
    ).map((p) => [p.key, p.abcClass]),
  );
  const xyz = (cv: number | null) => (cv === null ? '—' : cv < 0.5 ? 'X' : cv < 1 ? 'Y' : 'Z');
  const stockValue = sum(stats.map((x) => Math.max(x.m.stock, 0) * x.m.price));
  const excessValue = sum(stats.map((x) => x.excess * x.m.price));
  const slowValue = sum(stats.filter((x) => x.slow).map((x) => x.m.stock * x.m.price));
  const atRisk = stats.filter((x) => x.cover !== null && x.cover < x.m.leadTimeDays);
  b.kpi(
    ...(ctx.financial
      ? [
          kpi('invopt.stock_value', round(stockValue, 0), null, { decimals: 0 }),
          kpi('invopt.excess_value', round(excessValue, 0), null, { decimals: 0 }),
          kpi('invopt.slow_value', round(slowValue, 0), null, { decimals: 0 }),
        ]
      : []),
    kpi('invopt.at_risk', atRisk.length, null, { decimals: 0 }),
  );
  b.table(
    'policy',
    'Stock policy by material',
    [
      { key: 'material', label: 'Material' },
      { key: 'abc', label: 'ABC' },
      { key: 'xyz', label: 'XYZ' },
      { key: 'dailyUse', label: 'Daily use', unit: 'qty' },
      { key: 'stock', label: 'Stock', unit: 'qty' },
      { key: 'cover', label: 'Cover', unit: 'days' },
      { key: 'leadTime', label: 'Lead time', unit: 'days' },
      { key: 'safety', label: 'Safety stock (master)', unit: 'qty', basis: 'declared' },
      { key: 'calcSafety', label: `Safety stock (${service}% service)`, unit: 'qty', basis: 'estimate' },
      { key: 'rop', label: 'Reorder point (master)', unit: 'qty', basis: 'declared' },
      { key: 'calcRop', label: 'Reorder point (calculated)', unit: 'qty', basis: 'estimate' },
      { key: 'eoq', label: 'EOQ', unit: 'qty', basis: 'estimate' },
      { key: 'excess', label: 'Excess over policy', unit: 'qty' },
      { key: 'lastIssue', label: 'Last used', unit: 'date' },
      ...(ctx.financial
        ? [{ key: 'value', label: 'Stock value', unit: 'INR' as const, basis: 'standard' as const }]
        : []),
    ],
    stats
      .sort(
        (a, z2) =>
          (abc.get(a.m.code) ?? 'C').localeCompare(abc.get(z2.m.code) ?? 'C') ||
          z2.consumptionValue - a.consumptionValue,
      )
      .map((x) => ({
        material: `${x.m.code} · ${x.m.name}`,
        abc: abc.get(x.m.code) ?? 'C',
        xyz: xyz(x.cv),
        dailyUse: round(x.d, 2),
        stock: round(x.m.stock, 2),
        cover: x.cover === null ? null : Math.floor(x.cover),
        leadTime: x.m.leadTimeDays,
        safety: x.m.safetyStock,
        calcSafety: x.ss,
        rop: x.m.reorderPoint,
        calcRop: x.rop,
        eoq: x.eoq,
        excess: round(x.excess, 2),
        lastIssue: x.lastIssue ? dayKey(x.lastIssue) : null,
        ...(ctx.financial ? { value: round(Math.max(x.m.stock, 0) * x.m.price, 0) } : {}),
      })),
    'ABC by consumption value in the period (A up to the item crossing 80%, B to 95%). XYZ by the coefficient of variation of weekly use: X < 0.5, Y < 1, Z ≥ 1.',
  );
  const off = stats.filter(
    (x) => x.m.reorderPoint > 0 && Math.abs(x.rop - x.m.reorderPoint) / x.m.reorderPoint > 0.3 && x.d > 0,
  );
  if (off.length)
    b.finding({
      severity: 'info',
      title: `${off.length} reorder point(s) differ from the calculated one by more than 30%`,
      observation: off
        .map((x) => `${x.m.code}: master ${fmt.n(x.m.reorderPoint)} vs calculated ${fmt.n(x.rop)}`)
        .join('; '),
      evidence: [`Service level ${service}%, period consumption`],
      nature: 'fact',
      basis: 'estimate',
      recommendation:
        'Review the reorder point on the material master; the calculation depends on the assumptions shown.',
    });
  if (ctx.financial && excessValue > 0)
    b.finding({
      severity: 'warning',
      title: `${fmt.inr(excessValue)} of stock above the policy maximum`,
      observation: stats
        .filter((x) => x.excess > 0)
        .sort((a, z2) => z2.excess * z2.m.price - a.excess * a.m.price)
        .slice(0, 5)
        .map((x) => `${x.m.code}: ${fmt.inr(x.excess * x.m.price)}`)
        .join('; '),
      evidence: ['Policy maximum = calculated reorder point + max(EOQ, MOQ)'],
      nature: 'fact',
      basis: 'estimate',
      recommendation: 'Pause or reduce orders for these materials until stock is back within policy.',
    });
  b.method(
    'Consumption = stock issues in the period: actual use on product entries, and packaging with each delivery.',
    `Safety stock = z(${service}%) × σ(daily use) × √lead time. Reorder point = daily use × lead time + safety stock (master safety stock when it cannot be calculated).`,
    `EOQ = √(2 × annual use × ₹${orderingCost} per order ÷ (${holdingRate}% × unit price)).`,
    `Slow-moving: stock with no issue in the last ${nonMoving} days.`,
  );
}

/** H8 — Cost leakage without double counting. */
export function costLeakage(ds: Dataset, b: ReportBuilder): void {
  const { ctx } = b;
  const L = lookups(ds);
  const price = new Map(ds.materials.map((m) => [m.code, m.price]));
  const entries = ds.productEntries.filter((e) => inPeriod(e.date, ctx) && matchesEntry(e, ctx.filters));
  b.used('product entries', entries.length);
  if (!entries.length) b.noData('product production entries');

  const byProduct = new Map<string, { excess: number; scrap: number }>();
  let excess = 0;
  let scrapCost = 0;
  for (const e of entries) {
    let bomValue = 0;
    let ex = 0;
    for (const l of e.materials) {
      const p = price.get(l.code) ?? 0;
      bomValue += (l.estimated ?? 0) * p;
      ex += Math.max((l.actual ?? 0) - (l.estimated ?? 0), 0) * p;
    }
    // Scrapped units at their BOM material value: the excess over BOM is counted once, above.
    const sc = e.total > 0 ? (bomValue / e.total) * e.scrap : 0;
    excess += ex;
    scrapCost += sc;
    const r = byProduct.get(e.productId) ?? { excess: 0, scrap: 0 };
    r.excess += ex;
    r.scrap += sc;
    byProduct.set(e.productId, r);
  }

  let ppv: number | null = null;
  if (ctx.can('grn.view')) {
    ppv = sum(
      ds.receipts
        .filter((r) => inPeriod(r.date, ctx) && !ctx.filters.product && !ctx.filters.machine)
        .map((r) => Math.max(r.price - (price.get(r.materialCode) ?? r.price), 0) * r.qty),
    );
    b.used('goods receipts', ds.receipts.filter((r) => inPeriod(r.date, ctx)).length);
  } else b.note('Purchase price variance is left out: your role cannot view goods receipts.');
  let claims: number | null = null;
  if (ctx.can('sales.view')) {
    claims = sum(
      ds.orders
        .filter((o) => !ctx.filters.product || o.productId === ctx.filters.product)
        .flatMap((o) => o.creditNotes)
        .filter((c) => inPeriod(c.date, ctx) && (c.reason === 'Quality Issue' || c.reason === 'Return'))
        .map((c) => c.amount),
    );
  } else b.note('Quality claims are left out: your role cannot view sales.');
  if (ctx.filters.machine && claims !== null) {
    b.note('Quality claims are per order, not per machine: they are left out when a machine is selected.');
    claims = null;
  }
  const machineEntries = ds.machineEntries.filter((e) => inPeriod(e.date, ctx) && matchesEntry(e, ctx.filters));
  const ms = sumMachine(machineEntries);
  const lostHours = (ms.downtime + ms.changeover + ms.speedLoss) / 60;
  const total = excess + scrapCost + (ppv ?? 0) + (claims ?? 0);

  b.kpi(
    kpi('leak.valued_total', round(total, 0), null, { decimals: 0 }),
    kpi('leak.excess_material', round(excess, 0), null, { decimals: 0 }),
    kpi('leak.scrap_material', round(scrapCost, 0), null, { decimals: 0 }),
    ...(ppv !== null ? [kpi('leak.price_variance', round(ppv, 0), null, { decimals: 0 })] : []),
    ...(claims !== null ? [kpi('leak.quality_claims', round(claims, 0), null, { decimals: 0 })] : []),
    kpi('leak.unvalued_hours', round(lostHours, 1), null, { decimals: 1 }),
  );
  const lines = [
    { line: 'Material used above BOM', value: excess, basis: 'standard' },
    { line: 'Scrapped material (BOM value)', value: scrapCost, basis: 'standard' },
    ...(ppv !== null ? [{ line: 'Paid above standard price', value: ppv, basis: 'actual' }] : []),
    ...(claims !== null ? [{ line: 'Quality claims (credit notes)', value: claims, basis: 'actual' }] : []),
  ];
  b.table(
    'leakage',
    'Where the money went',
    [
      { key: 'line', label: 'Leakage' },
      { key: 'value', label: 'Value', unit: 'INR' },
      { key: 'share', label: 'Share', unit: '%' },
      { key: 'basis', label: 'Basis' },
    ],
    lines.map((l) => ({ line: l.line, value: round(l.value, 0), share: pctOf(l.value, total), basis: l.basis })),
    'Each rupee is counted once: scrap is valued at the BOM quantity, so material above BOM in scrapped units is in the first line only.',
  );
  b.chart({
    id: 'leakage-pareto',
    title: 'Cost leakage Pareto',
    chart: 'pareto',
    x: 'line',
    series: [
      { key: 'value', label: 'Value', unit: 'INR' },
      { key: 'cumulative', label: 'Cumulative share', unit: '%' },
    ],
    data: pareto(
      lines,
      (l) => l.line,
      (l) => l.value,
    ).map((p) => ({ line: p.key, value: round(p.value, 0), cumulative: p.cumulativeShare })),
  });
  b.table(
    'products',
    'Material leakage by product',
    [
      { key: 'product', label: 'Product' },
      { key: 'excess', label: 'Above BOM', unit: 'INR' },
      { key: 'scrap', label: 'Scrapped material', unit: 'INR' },
      { key: 'total', label: 'Total', unit: 'INR' },
    ],
    [...byProduct.entries()]
      .map(([id, v]) => ({
        product: `${L.productCode(id)} · ${L.productName(id)}`,
        excess: round(v.excess, 0),
        scrap: round(v.scrap, 0),
        total: round(v.excess + v.scrap, 0),
      }))
      .sort((a, z) => (z.total ?? 0) - (a.total ?? 0)),
  );
  const r = machineRatios(ms);
  b.table(
    'time',
    'Machine time lost (not valued)',
    [
      { key: 'loss', label: 'Loss' },
      { key: 'hours', label: 'Hours', unit: 'h' },
    ],
    [
      { loss: 'Downtime', hours: round(ms.downtime / 60, 1) },
      { loss: 'Changeover', hours: round(ms.changeover / 60, 1) },
      { loss: 'Speed loss (run time beyond ideal)', hours: round(ms.speedLoss / 60, 1) },
    ],
    `Valuing these hours needs a machine-hour rate policy (decision D4). OEE in the period: ${fmt.pct(r.oee)}.`,
  );
  if (total > 0) {
    const top = [...lines].sort((a, z) => z.value - a.value)[0];
    b.finding({
      severity: 'info',
      title: `Largest valued leakage: ${top.line}`,
      observation: `${fmt.inr(top.value)} of ${fmt.inr(total)} (${fmt.pct(pctOf(top.value, total))}).`,
      evidence: lines.map((l) => `${l.line}: ${fmt.inr(l.value)} (${l.basis})`),
      nature: 'fact',
      basis: 'standard',
    });
  }
  b.method(
    'Material above BOM = Σ max(actual − BOM quantity, 0) × master price per material line; savings on other lines are not netted.',
    'Scrapped material = scrap units × (BOM material value of the entry ÷ total units).',
    'Paid above standard = Σ max(receipt price − master price, 0) × quantity received.',
    'Quality claims = credit notes with reason Quality Issue or Return.',
    'Lost machine hours are reported in hours only.',
  );
}
