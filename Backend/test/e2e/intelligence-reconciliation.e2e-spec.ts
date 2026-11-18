import { createTestApp, resetDatabase, url, type TestApp } from './app';
import { buildPlant, day, type Plant } from './fixtures';

/**
 * Reports must agree with the operational screens. Real transactions go through the API, then each
 * report's headline KPI is compared with the same figure computed independently from the operational
 * endpoints (production lists, invoices, GRNs, dashboard) — not from the report engine.
 */
describe('Intelligence reports reconcile with operational data (e2e)', () => {
  let t: TestApp;
  let p: Plant;
  const get = async (path: string) => (await t.api().get(url(path)).expect(200)).body;
  const kpi = async (report: string, id: string, query = '') => {
    const body = await get(`/intelligence/reports/${report}${query}`);
    const k = (body.kpis as Array<{ id: string; value: number | null }>).find((x) => x.id === id);
    if (!k) throw new Error(`${report} has no KPI ${id}: ${body.kpis.map((x: { id: string }) => x.id).join(', ')}`);
    return k.value;
  };
  const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

  beforeAll(async () => {
    t = await createTestApp();
    await resetDatabase(t);
    p = await buildPlant(t);
    const api = () => t.api();
    // Receipts: resin and cartons.
    for (const [code, qty, price, type, supplier, d] of [
      ['RM-PET', 2000, 105, 'raw', 'Resin Co', -6],
      ['RM-PET', 1000, 110, 'raw', 'Resin Co', -3],
      ['PK-CTN', 200, 48, 'packaging', 'Box Co', -2],
    ] as const) {
      await api()
        .post(url('/rawmaterialstock'))
        .send({
          materialType: type,
          rawMaterialId: code,
          batchNumber: `${code}-${d}`,
          dateReceived: day(d),
          quantityReceived: qty,
          pricePerUnit: price,
          stockLocation: 'Store',
          supplierName: supplier,
        })
        .expect(201);
    }
    // Machine entries on two days, two shifts.
    const entry = {
      machineId: 'IMM-1',
      productId: p.preformId,
      availableMachineTime: 720,
      plannedProductionTime: 600,
      changeoverTime: 30,
      idealCycleTime: 0.25,
    };
    for (const [d, shift, down, total, scrap, rework] of [
      [-5, 'Day', 60, 100000, 1500, 400],
      [-5, 'Night', 90, 90000, 2100, 0],
      [-4, 'Day', 30, 110000, 900, 300],
    ] as const) {
      await api()
        .post(url('/production'))
        .send({
          ...entry,
          productionDate: day(d, shift === 'Day' ? 9 : 21),
          shift,
          totalDowntime: down,
          totalUnitsProduced: total,
          scrapUnits: scrap,
          reworkUnits: rework,
        })
        .expect(201);
    }
    // Product entries that move stock: preforms, then bottles from preforms + caps.
    await api()
      .post(url('/productproduction'))
      .send({ productId: p.preformId, productionDate: day(-5, 12), totalUnitsProduced: 40000, scrapUnits: 400 })
      .expect(201);
    await api()
      .post(url('/productproduction'))
      .send({ productId: p.bottleId, productionDate: day(-4, 12), totalUnitsProduced: 5000, scrapUnits: 50 })
      .expect(201);
    // Two orders: one delivered and part paid, one open.
    const o1 = (
      await api()
        .post(url('/orders'))
        .send({
          customerId: p.customerId,
          productId: p.bottleId,
          quantityOrdered: 3000,
          sellingPrice: 7,
          orderDate: day(-3),
          deliveryDate: day(-1),
        })
        .expect(201)
    ).body.order._id;
    await api()
      .put(url(`/orders/deliver/${o1}`))
      .send({ quantityDelivered: 2000 })
      .expect(200);
    await api()
      .post(url(`/orders/${o1}/payments`))
      .send({ amount: 5000, mode: 'UPI' })
      .expect(201);
    await api()
      .post(url('/orders'))
      .send({
        customerId: p.advanceCustomerId,
        productId: p.preformId,
        quantityOrdered: 8000,
        sellingPrice: 4.2,
        orderDate: day(-2),
        deliveryDate: day(6),
      })
      .expect(201);
  });
  afterAll(() => t.close());

  it('production-achievement: total, good and scrap units equal the machine entries', async () => {
    const rows = (await get('/production')).productions as Array<{
      totalUnitsProduced: number;
      goodUnitsProduced: number;
      scrapUnits: number;
    }>;
    expect(await kpi('production-achievement', 'prod.total_units')).toBe(sum(rows.map((r) => r.totalUnitsProduced)));
    expect(await kpi('production-achievement', 'prod.good_units')).toBe(sum(rows.map((r) => r.goodUnitsProduced)));
    expect(await kpi('production-achievement', 'prod.scrap_units')).toBe(sum(rows.map((r) => r.scrapUnits)));
  });

  it('machine-performance: OEE, availability and performance equal the production summary', async () => {
    const overall = (await get('/production/summary?days=30')).overall;
    expect(await kpi('machine-performance', 'oee.oee')).toBeCloseTo(overall.oee, 1);
    expect(await kpi('machine-performance', 'oee.availability')).toBeCloseTo(overall.availability, 1);
    expect(await kpi('machine-performance', 'oee.performance')).toBeCloseTo(overall.performance, 1);
  });

  it('downtime-analysis: downtime and changeover hours equal the entries', async () => {
    const rows = (await get('/production')).productions as Array<{ totalDowntime: number; changeoverTime: number }>;
    expect(await kpi('downtime-analysis', 'time.downtime_hours')).toBeCloseTo(
      sum(rows.map((r) => r.totalDowntime)) / 60,
      1,
    );
    expect(await kpi('downtime-analysis', 'time.changeover_hours')).toBeCloseTo(
      sum(rows.map((r) => r.changeoverTime)) / 60,
      1,
    );
  });

  it('quality-performance: scrap rate equals the product entries, and flags machine entries that disagree', async () => {
    const product = (await get('/productproduction')).productions as Array<{
      totalUnitsProduced: number;
      scrapUnits: number;
    }>;
    const machine = (await get('/production')).productions as Array<{ totalUnitsProduced: number; scrapUnits: number }>;
    const rate = (rows: typeof machine) =>
      (100 * sum(rows.map((r) => r.scrapUnits))) / sum(rows.map((r) => r.totalUnitsProduced));
    expect(await kpi('quality-performance', 'quality.scrap_rate')).toBeCloseTo(rate(product), 1);
    // Product entries 1.00% vs machine entries 1.50%: the report must explain the gap, not hide it.
    const body = await get('/intelligence/reports/quality-performance');
    expect(JSON.stringify(body.notes ?? body)).toContain(`at ${rate(machine).toFixed(2)}% rejection`);
  });

  it('inventory-valuation: today’s material and finished-goods value equal the dashboard', async () => {
    const totals = (await get('/dashboard/inventory')).totals;
    expect(await kpi('inventory-valuation', 'inv.material_value')).toBe(Math.round(totals.materialValue));
    expect(await kpi('inventory-valuation', 'inv.fg_value')).toBe(Math.round(totals.finishedGoodsValue));
  });

  it('procurement-spend: spend equals the GRN values (ex-GST) and the receipt count', async () => {
    const grns = (await get('/rawmaterialstock')).stockEntries as Array<{ totalCost: number }>;
    expect(await kpi('procurement-spend', 'proc.spend')).toBe(Math.round(sum(grns.map((g) => g.totalCost))));
    expect(await kpi('procurement-spend', 'proc.receipts')).toBe(grns.length);
  });

  it('sales-performance: revenue and units equal the invoices (ex-GST)', async () => {
    const invoices = (await get('/financial/invoice')).invoices as Array<{
      subtotal: number;
      items: Array<{ quantity: number }>;
    }>;
    expect(await kpi('sales-performance', 'sales.revenue')).toBe(Math.round(sum(invoices.map((i) => i.subtotal))));
    expect(await kpi('sales-performance', 'sales.units')).toBe(
      sum(invoices.flatMap((i) => i.items.map((x) => x.quantity))),
    );
  });

  it('order-fulfilment: backlog equals the remaining quantity of open orders', async () => {
    const open = (await get('/orders/in-progress')).orders as Array<{ remainingQuantity: number }>;
    expect(await kpi('order-fulfilment', 'fulfil.backlog_units')).toBe(sum(open.map((o) => o.remainingQuantity)));
  });

  it('material-consumption agrees with the stock moved by product entries', async () => {
    const entries = (await get('/productproduction')).productions as Array<{
      actualMaterialUsed: Record<string, number>;
    }>;
    const used = sum(entries.map((e) => sum(Object.values(e.actualMaterialUsed ?? {}))));
    const body = await get('/intelligence/reports/material-consumption');
    expect(JSON.stringify(body)).toContain(String(Math.round(used)));
  });

  it('a period with no transactions says so instead of reporting zeros', async () => {
    const body = await get('/intelligence/reports/sales-performance?from=2020-01-01&to=2020-01-31&compare=none');
    expect(body.completeness.status).not.toBe('complete');
  });
});
