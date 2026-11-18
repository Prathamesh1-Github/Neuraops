import { addDays, DAY_MS, dayKey, periodOf, startOfDay } from '../../../common/utils/dates';
import { kpi } from '../catalog/kpi-registry';
import type { ReportBuilder } from '../engine/builder';
import { inPeriod, inPrevious, type Dataset, type OrderRec, type ReportContext } from '../engine/dataset';
import { groupBy, pareto, pctOf, round, sum } from '../engine/stats';
import type { Row } from '../engine/types';
import { fmt, lookups, productEntries } from './common';

function invoices(ds: Dataset, ctx: ReportContext, previous = false) {
  const f = ctx.filters;
  return ds.invoices
    .filter(
      (i) =>
        i.status !== 'Cancelled' &&
        (previous ? inPrevious(i.date, ctx) : inPeriod(i.date, ctx)) &&
        (!f.customer || i.customerId === f.customer),
    )
    .map((i) => ({ ...i, items: i.items.filter((it) => !f.product || it.productId === f.product) }))
    .filter((i) => i.items.length);
}

function orders(ds: Dataset, ctx: ReportContext): OrderRec[] {
  const f = ctx.filters;
  return ds.orders.filter(
    (o) => (!f.customer || o.customerId === f.customer) && (!f.product || o.productId === f.product),
  );
}

/** I1 — Sales performance. */
export function salesPerformance(ds: Dataset, b: ReportBuilder): void {
  const { ctx } = b;
  const L = lookups(ds);
  const cur = invoices(ds, ctx);
  const prev = invoices(ds, ctx, true);
  const has = prev.length > 0;
  b.used('invoices', cur.length);
  if (!cur.length) b.noData('invoices');
  const items = cur.flatMap((i) => i.items.map((it) => ({ ...it, customerId: i.customerId, date: i.date })));
  const prevItems = prev.flatMap((i) => i.items);
  const value = sum(items.map((x) => x.value));
  const qty = sum(items.map((x) => x.qty));
  const pv = sum(prevItems.map((x) => x.value));
  const pq = sum(prevItems.map((x) => x.qty));
  const all = orders(ds, ctx).filter((o) => o.status !== 'Fully Cancelled');
  const received = all.filter((o) => inPeriod(o.orderDate, ctx));
  const prevReceived = all.filter((o) => inPrevious(o.orderDate, ctx));
  b.kpi(
    kpi('sales.revenue', round(value, 0), has ? round(pv, 0) : null, { decimals: 0 }),
    kpi('sales.units', qty, has ? pq : null, { decimals: 0 }),
    kpi('sales.asp', qty ? value / qty : null, has && pq ? pv / pq : null, { decimals: 4 }),
    kpi('sales.orders_received', received.length, ctx.prevFrom ? prevReceived.length : null, { decimals: 0 }),
    kpi(
      'sales.order_intake_value',
      round(sum(received.map((o) => o.qty * o.price)), 0),
      ctx.prevFrom ? round(sum(prevReceived.map((o) => o.qty * o.price)), 0) : null,
      { decimals: 0 },
    ),
  );
  const bucket = (d: Date) => (ctx.days <= 62 ? dayKey(d) : periodOf(d));
  b.chart({
    id: 'trend',
    title: ctx.days <= 62 ? 'Daily invoiced sales' : 'Monthly invoiced sales',
    chart: 'bar',
    x: 'period',
    series: [{ key: 'value', label: 'Invoiced', unit: 'INR' }],
    data: [...groupBy(items, (x) => bucket(x.date))]
      .sort(([a], [z]) => a.localeCompare(z))
      .map(([period, l]) => ({ period, value: round(sum(l.map((x) => x.value)), 0) })),
  });
  const table = (key: 'customerId' | 'productId', title: string, label: (k: string) => string) => {
    const groups = [...groupBy(items, (x) => x[key])].map(([k, l]) => ({ k, l, value: sum(l.map((x) => x.value)) }));
    const par = pareto(
      groups,
      (g) => g.k,
      (g) => g.value,
    );
    b.table(
      key,
      title,
      [
        { key: 'name', label: key === 'customerId' ? 'Customer' : 'Product' },
        { key: 'value', label: 'Invoiced', unit: 'INR' },
        { key: 'share', label: 'Share', unit: '%' },
        { key: 'abc', label: 'Class' },
        { key: 'qty', label: 'Units', unit: 'units' },
        { key: 'asp', label: 'Avg price', unit: 'INR/unit' },
        { key: 'invoices', label: 'Invoice lines', unit: 'count' },
      ],
      par.map((x) => {
        const q = sum(x.item.l.map((i) => i.qty));
        return {
          name: label(x.key),
          value: round(x.value, 0),
          share: x.share,
          abc: x.abcClass,
          qty: q,
          asp: q ? round(x.value / q, 4) : null,
          invoices: x.item.l.length,
        };
      }),
    );
  };
  table('customerId', 'Sales by customer', L.customerName);
  table('productId', 'Sales by product', L.productName);
  b.table(
    'orders',
    'Orders received in the period by status',
    [
      { key: 'status', label: 'Status' },
      { key: 'orders', label: 'Orders', unit: 'count' },
      { key: 'value', label: 'Order value excl. GST', unit: 'INR' },
    ],
    [
      ...groupBy(
        orders(ds, ctx).filter((o) => inPeriod(o.orderDate, ctx)),
        (o) => o.status,
      ),
    ].map(([status, l]) => ({
      status,
      orders: l.length,
      value: round(sum(l.map((o) => o.qty * o.price)), 0),
    })),
  );
  b.method(
    'Invoiced sales = Σ invoice item values excluding GST and delivery charges; cancelled invoices excluded.',
    'Order intake = Σ quantity × price of orders dated in the period (fully cancelled excluded).',
  );
}

/** I2 + I3 — Order fulfilment and demand versus supply. */
export function orderFulfilment(ds: Dataset, b: ReportBuilder): void {
  const { ctx } = b;
  const L = lookups(ds);
  const today = startOfDay(ds.today);
  const all = orders(ds, ctx).filter((o) => o.status !== 'Fully Cancelled');
  b.used('orders', all.length);

  const effective = (o: OrderRec) => o.delivered + o.remaining;
  const deliveredBy = (o: OrderRec, date: Date) => sum(o.deliveries.filter((d) => d.date < date).map((d) => d.qty));
  const evaluate = (inRange: (d: Date) => boolean) => {
    const due = all.filter((o) => inRange(o.dueDate) && effective(o) > 0);
    const judged = due.filter((o) => o.dueDate < today || o.remaining <= 0);
    let onTime = 0;
    let qtyDue = 0;
    let qtyOnTime = 0;
    for (const o of judged) {
      const by = Math.min(deliveredBy(o, addDays(startOfDay(o.dueDate), 1)), effective(o));
      qtyDue += effective(o);
      qtyOnTime += by;
      if (by >= effective(o) - 1e-9) onTime += 1;
    }
    return {
      judged: judged.length,
      pending: due.length - judged.length,
      onTime,
      otd: pctOf(onTime, judged.length),
      otdQty: pctOf(qtyOnTime, qtyDue),
    };
  };
  const cur = evaluate((d) => inPeriod(d, ctx));
  const prev = ctx.prevFrom ? evaluate((d) => inPrevious(d, ctx)) : null;
  if (!cur.judged)
    b.note(
      'No orders fell due in the period (or all are still within their promised date), so on-time delivery cannot be measured.',
    );

  const open = all.filter((o) => o.status === 'In Progress' && o.remaining > 0);
  const late = open.filter((o) => o.dueDate < today);

  // Coverage: finished stock plus recent good output, served in due-date order per product.
  const canProduction = ctx.can('production.view');
  const dailyGood = new Map<string, number>();
  if (canProduction) {
    for (const [id, l] of groupBy(productEntries(ds, { ...ctx, filters: {} }), (e) => e.productId))
      dailyGood.set(id, sum(l.map((e) => e.good)) / ctx.days);
  } else {
    b.note('Recent output is not used for coverage: your role cannot view production.');
  }
  const atRisk: Array<{ o: OrderRec; shortBy: number }> = [];
  const supply: Row[] = [];
  for (const [productId, list] of groupBy(open, (o) => o.productId)) {
    const p = L.products.get(productId);
    const stock = Math.max(p?.stock ?? 0, 0);
    const rate = dailyGood.get(productId) ?? 0;
    let cumulative = 0;
    for (const o of [...list].sort((a, z) => a.dueDate.getTime() - z.dueDate.getTime())) {
      cumulative += o.remaining;
      const days = Math.max(Math.ceil((startOfDay(o.dueDate).getTime() - today.getTime()) / DAY_MS), 0);
      const available = stock + rate * days;
      if (o.dueDate >= today && cumulative > available + 1e-9) atRisk.push({ o, shortBy: cumulative - available });
    }
    const shortfall = Math.max(cumulative - stock, 0);
    const daysToCover = shortfall > 0 ? (rate > 0 ? Math.ceil(shortfall / rate) : null) : 0;
    const earliest = list.reduce((d, o) => (o.dueDate < d ? o.dueDate : d), list[0].dueDate);
    supply.push({
      product: L.productName(productId),
      openOrders: list.length,
      openQty: cumulative,
      stock,
      shortfall,
      dailyOutput: round(rate, 0),
      coveredBy: daysToCover === null ? 'No recent output' : dayKey(addDays(today, daysToCover)),
      earliestDue: dayKey(earliest),
      status:
        shortfall <= 0
          ? 'Covered by stock'
          : daysToCover === null
            ? 'Not covered — no recent output'
            : addDays(today, daysToCover) > earliest
              ? 'Behind earliest due date'
              : 'Covered by expected output',
    });
  }

  b.kpi(
    kpi('fulfil.otd_orders', cur.otd, prev?.otd ?? null),
    kpi('fulfil.otd_qty', cur.otdQty, prev?.otdQty ?? null),
    kpi('fulfil.backlog_units', sum(open.map((o) => o.remaining)), null, { decimals: 0, note: 'Today' }),
    kpi('fulfil.delayed_orders', late.length, null, { decimals: 0, note: 'Today' }),
    kpi('fulfil.at_risk_orders', atRisk.length, null, { decimals: 0, note: 'Today' }),
  );
  b.table(
    'supply',
    'Open demand versus supply by product',
    [
      { key: 'product', label: 'Product' },
      { key: 'openOrders', label: 'Open orders', unit: 'count' },
      { key: 'openQty', label: 'Open quantity', unit: 'units' },
      { key: 'stock', label: 'Finished stock', unit: 'units' },
      { key: 'shortfall', label: 'Shortfall', unit: 'units' },
      { key: 'dailyOutput', label: 'Recent good output / day', unit: 'units' },
      { key: 'coveredBy', label: 'Shortfall covered by (estimate)', unit: 'date', basis: 'estimate' },
      { key: 'earliestDue', label: 'Earliest due', unit: 'date' },
      { key: 'status', label: 'Status' },
    ],
    supply,
    'Recent output = good units per day over the report period. There is no production schedule, so dates assume that rate continues.',
  );
  const orderRow = (o: OrderRec, extra: Row = {}): Row => ({
    order: o.number,
    customer: L.customerName(o.customerId),
    product: L.productName(o.productId),
    ordered: o.qty,
    delivered: o.delivered,
    remaining: o.remaining,
    due: dayKey(o.dueDate),
    ...extra,
  });
  const orderCols = [
    { key: 'order', label: 'Order' },
    { key: 'customer', label: 'Customer' },
    { key: 'product', label: 'Product' },
    { key: 'ordered', label: 'Ordered', unit: 'units' as const },
    { key: 'delivered', label: 'Delivered', unit: 'units' as const },
    { key: 'remaining', label: 'Remaining', unit: 'units' as const },
    { key: 'due', label: 'Promised', unit: 'date' as const },
  ];
  b.table(
    'late',
    'Orders past promised date',
    [...orderCols, { key: 'daysLate', label: 'Days late', unit: 'days' }],
    late
      .sort((a, z) => a.dueDate.getTime() - z.dueDate.getTime())
      .map((o) => orderRow(o, { daysLate: Math.floor((today.getTime() - startOfDay(o.dueDate).getTime()) / DAY_MS) })),
  );
  b.table(
    'at-risk',
    'Orders at risk',
    [...orderCols, { key: 'shortBy', label: 'Not covered (estimate)', unit: 'units', basis: 'estimate' }],
    atRisk.map(({ o, shortBy }) => orderRow(o, { shortBy: Math.ceil(shortBy) })),
  );

  if (late.length) {
    b.finding({
      severity: 'critical',
      title: `${late.length} order(s) past promised date`,
      observation: `${fmt.n(sum(late.map((o) => o.remaining)))} units are overdue.`,
      evidence: late
        .slice(0, 6)
        .map(
          (o) =>
            `${o.number}: ${L.customerName(o.customerId)}, ${fmt.n(o.remaining)} ${L.productName(o.productId)}, due ${dayKey(o.dueDate)}`,
        ),
      nature: 'fact',
      basis: 'actual',
      recommendation: 'Agree revised dates with the customers and prioritise these products on the machines.',
    });
  }
  if (atRisk.length) {
    b.finding({
      severity: 'warning',
      title: `${atRisk.length} open order(s) at risk`,
      observation:
        'Finished stock plus recent output will not cover these orders by their promised date if the current rate continues.',
      evidence: atRisk
        .slice(0, 6)
        .map(
          ({ o, shortBy }) =>
            `${o.number} (${L.productName(o.productId)}), due ${dayKey(o.dueDate)}: ~${fmt.n(Math.ceil(shortBy))} short`,
        ),
      nature: 'fact',
      basis: 'estimate',
      recommendation:
        'Check component and material availability (replenishment report) and machine capacity for these products.',
    });
  }
  b.method(
    'An order is on time when deliveries dated on or before the promised date cover its quantity (delivered + remaining). Orders not yet due and still open are excluded.',
    'At risk: open, not yet late, and the cumulative open quantity by due date exceeds finished stock + recent daily good output × days until due.',
  );
}
