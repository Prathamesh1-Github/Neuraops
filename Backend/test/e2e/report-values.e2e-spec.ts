import { dayKey } from '../../src/common/utils/dates';
import { createCompany, createTestApp, resetDatabase, url, type TestApp } from './app';
import { buildPlant, day, type Plant } from './fixtures';

/**
 * Calculated values of the 15 implemented reports that had no value check on PostgreSQL (audit 2026-11-26).
 * One small plant is recorded through the API; every expected figure below is worked out by hand from
 * those inputs (the working is in the comments), never by calling the report code. Each report is also
 * checked for its period/filter behaviour, an empty period and tenant isolation where it applies.
 *
 * Corrections and superseded production records: `production-corrections-reconciliation.e2e-spec.ts`
 * runs every implemented report on a corrected plant and a plant saved directly with the same final
 * figures and requires identical results, so superseded records are never counted.
 *
 * Period P = the 11 days from day −10 to today. Materials (price ₹/unit, stock at the end):
 *   RM-PET 100: 1,000 opening + GRNs 500 (d−15) + 2,000 (d−6) + 1,000 (d−3) + 1,000 (d−1) − 1,020 used = 4,480
 *   RM-PP 90: GRNs 300 (d−200) + 200 (d−50, expired d−1) + 100 (d−20) = 600, never used
 *   RM-HDPE 80: 500 opening, never used (caps come from stock)
 *   PK-CTN 50: 10 opening + 200 (d−2) − 20 packed with 2,000 bottles = 190
 * Standard cost: preform 0.025 kg × ₹100 + labour 0.1 = 2.60; cap 0.002 × ₹80 = 0.16; bottle 2.60 + 0.16 + 0.2 = 2.96.
 * Machine entries (IMM-1, preform, ideal 0.25 s/unit, available 720, planned 600 min):
 *   d−5 Day: down 60, changeover 30 → run 510; 100,000 made, 1,500 scrap, 400 rework
 *   d−5 Night: down 90, changeover 30 → run 480; 90,000 made, 2,100 scrap
 *   d−4 Day: down 30, changeover 30 → run 540; 110,000 made, 900 scrap, 300 rework
 *   Σ available 2,160, planned 1,800, down 180, changeover 90, run 1,530 min; 300,000 made, 4,500 scrap;
 *   ideal time 75,000 s; speed loss Σ max(run − ideal, 0) = 93.33 + 105 + 81.67 = 280 min; quality loss 18.75 min.
 */
describe('Report values on PostgreSQL (15 reports, hand-calculated)', () => {
  let t: TestApp;
  let p: Plant;
  let adminA: string;
  let adminB: string;
  const P = `from=${dayKey(day(-10))}&to=${dayKey(day(0))}`;

  type Kpi = { id: string; value: number | null };
  type Report = {
    kpis: Kpi[];
    sections: Array<{ kind: string; id: string; rows?: Array<Record<string, unknown>> }>;
    completeness: { status: string; notes: string[] };
  };
  const report = async (key: string, query = P, token?: string): Promise<Report> =>
    (
      await t
        .api(token)
        .get(url(`/intelligence/reports/${key}?${query}`))
        .expect(200)
    ).body as Report;
  const kpis = (r: Report) => Object.fromEntries(r.kpis.map((k) => [k.id, k.value]));
  const rows = (r: Report, id: string) => {
    const s = r.sections.find((x) => x.kind === 'table' && x.id === id);
    if (!s?.rows) throw new Error(`no table ${id}: ${r.sections.map((x) => x.id).join(', ')}`);
    return s.rows;
  };
  const row = (r: Report, id: string, key: string, startsWith: string) => {
    const found = rows(r, id).find((x) => String(x[key]).startsWith(startsWith));
    if (!found) throw new Error(`no row ${key}=${startsWith} in ${id}`);
    return found;
  };

  beforeAll(async () => {
    t = await createTestApp();
    adminA = (await resetDatabase(t)).adminToken;
    p = await buildPlant(t);
    const api = () => t.api(adminA);
    const created = (path: string, body: object) => api().post(url(path)).send(body).expect(201);

    await created('/suppliers', {
      supplierName: 'Polymer Traders',
      contactPerson: 'T',
      phoneNumber: '3',
      email: 't@polymer.example',
      address: 'C',
      gstNumber: 'G3',
      paymentTerms: 'Net 30',
    });
    await created('/rawmaterial', {
      rawMaterialName: 'PP resin',
      rawMaterialCode: 'RM-PP',
      category: 'Resin',
      purchaseUOM: 'Kg',
      leadTime: 10,
      minimumOrderQuantity: 100,
      pricePerUnit: 90,
      currentStockLevel: 0,
      reorderPoint: 700,
      safetyStockLevel: 50,
    });
    const grn = (
      code: string,
      qty: number,
      price: number,
      supplier: string,
      d: number,
      batch: string,
      expiry?: number,
    ) =>
      created('/rawmaterialstock', {
        materialType: code.startsWith('PK') ? 'packaging' : 'raw',
        rawMaterialId: code,
        batchNumber: batch,
        dateReceived: day(d),
        ...(expiry !== undefined ? { expiryDate: day(expiry) } : {}),
        quantityReceived: qty,
        pricePerUnit: price,
        stockLocation: 'Store',
        supplierName: supplier,
      });
    await grn('RM-PP', 300, 90, 'Polymer Traders', -200, 'PP-A');
    await grn('RM-PP', 200, 92, 'Polymer Traders', -50, 'PP-B', -1);
    await grn('RM-PP', 100, 95, 'Polymer Traders', -20, 'PP-C', 300);
    await grn('RM-PET', 500, 100, 'Resin Co', -15, 'PET-1');
    await grn('RM-PET', 2000, 105, 'Resin Co', -6, 'PET-2');
    await grn('RM-PET', 1000, 110, 'Resin Co', -3, 'PET-3');
    await grn('PK-CTN', 200, 48, 'Box Co', -2, 'CTN-1');
    await grn('RM-PET', 1000, 99, 'Polymer Traders', -1, 'PET-4');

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
      await created('/production', {
        ...entry,
        productionDate: day(d, shift === 'Day' ? 9 : 21),
        shift,
        totalDowntime: down,
        totalUnitsProduced: total,
        scrapUnits: scrap,
        reworkUnits: rework,
      });
    }
    // 1,020 kg of resin used against a BOM of 1,000 kg: 20 kg above the recipe.
    await created('/productproduction', {
      productId: p.preformId,
      productionDate: day(-5, 12),
      totalUnitsProduced: 40000,
      scrapUnits: 400,
      actualMaterialUsed: { 'RM-PET': 1020 },
    });
    await created('/productproduction', {
      productId: p.bottleId,
      productionDate: day(-4, 12),
      totalUnitsProduced: 5000,
      scrapUnits: 50,
    });

    const order = async (customerId: string, productId: string, qty: number, price: number, o: number, due: number) =>
      (
        await created('/orders', {
          customerId,
          productId,
          quantityOrdered: qty,
          sellingPrice: price,
          orderDate: day(o),
          deliveryDate: day(due),
        })
      ).body.order._id as string;
    const o1 = await order(p.customerId, p.bottleId, 3000, 7, -3, -1);
    await api()
      .put(url(`/orders/deliver/${o1}`))
      .send({ quantityDelivered: 2000 })
      .expect(200);
    await created(`/orders/${o1}/credit-notes`, { amount: 700, reason: 'Quality Issue' });
    const o2 = await order(p.advanceCustomerId, p.preformId, 8000, 4.2, -2, 6);
    await api()
      .put(url(`/orders/deliver/${o2}`))
      .send({ quantityDelivered: 5000 })
      .expect(200);
    await order(p.customerId, p.preformId, 250000, 4, 0, 1);

    // A second company with its own plant and one large machine entry: never visible to company A.
    adminB = (await createCompany(t, { name: 'Other Plant' })).adminToken;
    const tokenA = t.token;
    t.token = adminB;
    const plantB = await buildPlant(t);
    t.token = tokenA;
    await t
      .api(adminB)
      .post(url('/production'))
      .send({
        ...entry,
        productId: plantB.preformId,
        productionDate: day(-5, 9),
        shift: 'Day',
        totalDowntime: 0,
        totalUnitsProduced: 50000,
        scrapUnits: 5000,
        reworkUnits: 0,
      })
      .expect(201);
  });
  afterAll(() => t.close());

  it('production-efficiency: performance, cycle deviation, rate and time buckets; period and shift filters', async () => {
    const r = await report('production-efficiency');
    // Performance = 75,000 ideal s ÷ (1,530 × 60) = 81.70%; slower than ideal = 91,800 ÷ 75,000 − 1 = 22.4%.
    // Rate = 300,000 ÷ 25.5 h = 11,764.7/h; planned stops = (2,160 − 1,800) ÷ 60 = 6 h.
    expect(kpis(r)).toMatchObject({
      'oee.performance': 81.7,
      'cycle.deviation': 22.4,
      'prod.units_per_hour': 11764.7,
      'time.run_hours': 25.5,
      'time.changeover_hours': 1.5,
      'time.planned_stop_hours': 6,
    });
    expect(row(r, 'cycle', 'machine', 'IMM-1')).toMatchObject({
      entries: 3,
      idealCycle: 0.25,
      effectiveCycle: 0.306, // 91,800 s ÷ 300,000
      targetRate: 14400,
      actualRate: 11764.7,
      speedLossHours: 4.7, // 280 min
      changeovers: 3,
    });
    // Night only: 22,500 ÷ (480 × 60) = 78.125%; day −4 only: 27,500 ÷ 32,400 = 84.88%.
    expect(kpis(await report('production-efficiency', `${P}&shift=Night`))['oee.performance']).toBe(78.13);
    const d4 = dayKey(day(-4));
    expect(kpis(await report('production-efficiency', `from=${d4}&to=${d4}`))['oee.performance']).toBe(84.88);
  });

  it('production-losses: the loss tree in hours, units not made and contribution at risk', async () => {
    const r = await report('production-losses');
    expect(kpis(r)).toMatchObject({
      'time.planned_stop_hours': 6,
      'time.downtime_hours': 3, // 180 min
      'time.changeover_hours': 1.5,
      'loss.speed_hours': 4.7, // 280 min
      'loss.quality_hours': 0.3, // 4,500 × 0.25 s = 18.75 min
    });
    // Speed loss: 280 min × 60 ÷ 0.25 s = 67,200 units; contribution ₹4 − ₹2.60 = ₹1.40 per preform.
    expect(row(r, 'categories', 'category', 'Speed loss')).toMatchObject({
      unitsLost: 67200,
      contributionAtRisk: 94080,
      entries: 3,
    });
    expect(row(r, 'categories', 'category', 'Quality loss')).toMatchObject({
      unitsLost: 4500,
      contributionAtRisk: 6300,
    });
    expect(row(r, 'categories', 'category', 'Downtime')).toMatchObject({ hours: 3, shareOfAvailable: 8.33 });
  });

  it('shift-performance: OEE from sums, per shift, and isolated from another company', async () => {
    const r = await report('shift-performance');
    // OEE = 0.85 × 0.81699 × 0.985 = 68.40%; rejection 4,500 ÷ 300,000.
    expect(kpis(r)).toMatchObject({
      'oee.oee': 68.4,
      'prod.total_units': 300000,
      'quality.scrap_rate': 1.5,
      'time.downtime_hours': 3,
    });
    // Day: A 1,050/1,200, P 52,500/63,000, Q 207,600/210,000 → 72.08%; Night: 0.8 × 0.78125 × 0.97667 → 61.04%.
    expect(row(r, 'shifts', 'shift', 'Day')).toMatchObject({
      entries: 2,
      total: 210000,
      good: 207600,
      availability: 87.5,
      performance: 83.33,
      quality: 98.86,
      oee: 72.08,
    });
    expect(row(r, 'shifts', 'shift', 'Night')).toMatchObject({
      entries: 1,
      availability: 80,
      performance: 78.13,
      quality: 97.67,
      oee: 61.04,
    });
    // Company B's 50,000-unit entry is only in its own report.
    expect(kpis(await report('shift-performance', P, adminB))).toMatchObject({
      'prod.total_units': 50000,
      'quality.scrap_rate': 10,
    });
  });

  it('capacity-analysis: demonstrated hours for open orders, utilisation and the order at risk', async () => {
    const r = await report('capacity-analysis');
    // Orders by due date: bottles (1,000 from 2,950 in stock), 250,000 preforms due tomorrow (29,600 in
    // stock → make 220,400), 3,000 preforms (make 3,000). Demonstrated rate on IMM-1 = 295,500 good ÷ 30 planned h
    // = 9,850/h → 223,400 ÷ 9,850 = 22.7 h. Available = 22 h × 28 days × 6/7 = 528 h → 4.3%.
    expect(kpis(r)).toMatchObject({
      'cap.available_hours': 528,
      'cap.required_hours': 23,
      'cap.peak_utilisation': 4.3,
      'cap.overloaded_machines': 0,
      'cap.orders_at_risk': 1, // 22.4 h needed by tomorrow, 22 × 6/7 = 18.9 h available
    });
    expect(row(r, 'machines', 'machine', 'IMM-1')).toMatchObject({
      required: 22.7,
      available: 528,
      theoretical: 15.5, // 223,400 × 0.25 s ÷ 3,600
      utilisation: 4.3,
      basis: 'demonstrated',
      oee: 68.4, // the same OEE as the shift report
    });
    // 22.4 h of preforms needed tomorrow (18.9 h available): at risk; the 3,000 after it fit by day 6.
    const orders = rows(r, 'orders').map((o) => [o.toMake, o.fromStock, o.state]);
    expect(orders).toEqual([
      [0, 1000, 'From stock'],
      [220400, 29600, 'At risk'],
      [3000, 0, 'Feasible'],
    ]);
  });

  it('material-requirements: the shortage from the open orders, net requirement and its value', async () => {
    const r = await report('material-requirements');
    // Resin for 220,400 + 3,000 preforms = 223,400 × 0.025 = 5,585 kg; stock 4,480 → short.
    // Net = 5,585 + safety 100 − 4,480 = 1,205 kg × ₹100. Cartons: 10 for the 1,000 open bottles, 190 in stock.
    expect(kpis(r)).toMatchObject({
      'mrp.materials_short': 1,
      'mrp.below_safety': 0,
      'mrp.requirement_value': 120500,
    });
    expect(row(r, 'requirements', 'material', 'RM-PET')).toMatchObject({ gross: 5585, net: 1205 });
    expect(row(r, 'requirements', 'material', 'PK-CTN')).toMatchObject({ gross: 10, net: 0 });
  });

  it('inventory-optimisation: stock, excess and slow-moving value against the stock policy', async () => {
    const r = await report('inventory-optimisation');
    // Stock value 448,000 + 54,000 + 40,000 + 9,500. Excess over (reorder point + max(EOQ, MOQ)) for unused
    // materials: PP 600 − 100 = 500 × ₹90; HDPE 500 − 100 = 400 × ₹80 (resin and cartons are within policy).
    // Not used in 60 days: PP and HDPE.
    expect(kpis(r)).toMatchObject({
      'invopt.stock_value': 551500,
      'invopt.excess_value': 77000,
      'invopt.slow_value': 94000,
      'invopt.at_risk': 0,
    });
  });

  it('cost-leakage: material above BOM, scrapped material, price variance, claims and unvalued hours', async () => {
    const r = await report('cost-leakage');
    // Above BOM 20 kg × ₹100; scrap 400 preforms × ₹2.50 BOM material; price paid above master on
    // 2,000 × ₹5 + 1,000 × ₹10; quality claim ₹700; lost hours (180 + 90 + 280) ÷ 60.
    expect(kpis(r)).toMatchObject({
      'leak.excess_material': 2000,
      'leak.scrap_material': 1000,
      'leak.price_variance': 20000,
      'leak.quality_claims': 700,
      'leak.valued_total': 23700,
      'leak.unvalued_hours': 9.2,
    });
  });

  it('inventory-ageing: FIFO layers by receipt age, aged and expired value', async () => {
    const r = await report('inventory-ageing');
    // PP 600 = 100 (20 days) + 200 (50 days, expired yesterday) + 300 (200 days, older than 180).
    expect(kpis(r)).toMatchObject({ 'inv.expired_value': 18000, 'inv.aged_value': 27000 });
    const batches = rows(r, 'batches').filter((b) => String(b.material).startsWith('RM-PP'));
    expect(batches.map((b) => [b.batch, b.ageDays, b.qty, b.expiryStatus])).toEqual([
      ['PP-A', 200, 300, 'No expiry recorded'],
      ['PP-B', 50, 200, 'Expired'],
      ['PP-C', 20, 100, 'OK'],
    ]);
    // Resin 4,480 = 1,000 + 1,000 + 2,000 + 480 of the 500 received 15 days ago; HDPE has no receipt.
    const pet = rows(r, 'batches').filter((b) => String(b.material).startsWith('RM-PET'));
    expect(pet.map((b) => [b.batch, b.qty])).toEqual([
      ['PET-1', 480],
      ['PET-2', 2000],
      ['PET-3', 1000],
      ['PET-4', 1000],
    ]);
    expect(row(r, 'ageing', 'material', 'RM-HDPE')).toMatchObject({ stock: 500, unknown: 500 });
  });

  it('replenishment: reorder point from use and open orders, order quantity and status', async () => {
    const r = await report('replenishment');
    // Resin: 1,020 kg used in 11 days = 92.73/day; open orders need 5,585 kg → reorder point
    // max(92.73 × 7, 5,585) + 100 = 5,685; 4,480 − 5,585 < safety → order now. EOQ = √(2 × 92.73 × 365 × 2,000 ÷ 20).
    expect(kpis(r)).toMatchObject({ 'inv.needs_order': 1, 'inv.below_reorder': 1 });
    expect(row(r, 'materials', 'material', 'RM-PET')).toMatchObject({
      stock: 4480,
      dailyUse: 92.73,
      openOrderNeed: 5585,
      calcReorderPoint: 5685,
      daysOfCover: 48,
      eoq: 2602,
      recommendedQty: 2602,
      status: 'Order now — below safety stock',
    });
    // PP: below its configured reorder point (600 ≤ 700) but not needed: no use, no demand.
    expect(row(r, 'materials', 'material', 'RM-PP')).toMatchObject({
      calcReorderPoint: 50,
      recommendedQty: 0,
      status: 'OK',
    });
    expect(kpis(await report('replenishment', `${P}&material=RM-PP`))).toMatchObject({
      'inv.needs_order': 0,
      'inv.below_reorder': 1,
    });
  });

  it('supplier-scorecard: spend, share, price index against other suppliers and sole sources', async () => {
    const r = await report('supplier-scorecard');
    // In P: 210,000 + 110,000 (Resin Co) + 9,600 (Box Co) + 99,000 (Polymer Traders) = 428,600.
    // Resin market average = 419,000 ÷ 4,000 = 104.75; Resin Co 106.67 → 101.8; Polymer Traders 99 → 94.5.
    expect(kpis(r)).toMatchObject({ 'proc.spend': 428600, 'proc.receipts': 4 });
    expect(row(r, 'suppliers', 'supplier', 'Resin Co')).toMatchObject({
      spend: 320000,
      share: 74.66,
      receipts: 2,
      priceIndex: 101.8,
      priceVariability: 3.29, // CV of 105 and 110
      singleSource: '—',
    });
    expect(row(r, 'suppliers', 'supplier', 'Polymer Traders')).toMatchObject({
      spend: 99000,
      share: 23.1,
      priceIndex: 94.5,
    });
    expect(row(r, 'suppliers', 'supplier', 'Box Co')).toMatchObject({
      spend: 9600,
      priceIndex: 100,
      singleSource: 'PK-CTN',
    });
    expect(kpis(await report('supplier-scorecard', `${P}&supplier=Box Co`))['proc.spend']).toBe(9600);
  });

  it('purchase-price-variance: against the master price and against the previous receipt', async () => {
    const r = await report('purchase-price-variance');
    // vs master (PET ₹100, carton ₹50): +10,000 + 10,000 − 1,000 − 400.
    // vs previous receipt: d−6 105 vs 100 → +10,000; d−3 110 vs 105 → +5,000; d−1 99 vs 110 → −11,000.
    expect(kpis(r)).toMatchObject({ 'proc.ppv_standard': 18600, 'proc.ppv_previous': 4000 });
    const lines = rows(r, 'receipts').map((x) => [x.supplier, x.price, x.ppvStandard, x.previousPrice, x.ppvPrevious]);
    expect(lines).toEqual([
      ['Polymer Traders', 99, -1000, 110, -11000],
      ['Box Co', 48, -400, null, null],
      ['Resin Co', 110, 10000, 105, 5000],
      ['Resin Co', 105, 10000, 100, 10000],
    ]);
  });

  it('product-cost-sheet: standard cost roll-up, cost of output, material variance and cost per good part', async () => {
    const r = await report('product-cost-sheet');
    // Output at standard: 39,600 × 2.60 + 4,950 × 2.96; material above standard and usage: 20 kg × ₹100.
    expect(kpis(r)).toMatchObject({
      'cost.standard_cost_of_output': 117612,
      'cost.material_cost_variance': 2000,
      'mat.variance_value': 2000,
    });
    // Preform: (102,000 material + 0.10 × 40,000) ÷ 39,600; run time 22.4% over ideal.
    expect(row(r, 'cost-sheet', 'product', 'Preform')).toMatchObject({
      good: 39600,
      stdCost: 2.6,
      actualMaterialPerGood: 2.5758, // 102,000 ÷ 39,600
      materialVariance: 2000,
      usageVariance: 2000,
      cycleRatio: 22.4,
      costPerGood: 2.6768,
    });
    // Bottle: components at standard (13,800) + machine 0.20 × 5,000, over 4,950 good.
    expect(row(r, 'cost-sheet', 'product', 'Bottle')).toMatchObject({
      good: 4950,
      stdCost: 2.96,
      materialVariance: 0,
      costPerGood: 2.9899,
    });
  });

  it('product-profitability: net revenue after credits, standard cost and contribution per product', async () => {
    const r = await report('product-profitability');
    // Invoiced 2,000 bottles × ₹7 + 5,000 preforms × ₹4.20 = 35,000, less the ₹700 quality credit;
    // cost 2,000 × 2.96 + 5,000 × 2.60 = 18,920.
    expect(kpis(r)).toMatchObject({
      'profit.net_revenue': 34300,
      'profit.contribution': 15380,
      'profit.margin': 44.84,
      'sales.units': 7000,
    });
    expect(row(r, 'product', 'name', 'Preform')).toMatchObject({ qty: 5000, net: 21000, contribution: 8000 });
    expect(row(r, 'product', 'name', 'Bottle')).toMatchObject({
      qty: 2000,
      credits: 700,
      net: 13300,
      contribution: 7380,
    });
  });

  it('customer-profitability: the same totals per customer, with claims', async () => {
    const r = await report('customer-profitability');
    expect(kpis(r)).toMatchObject({
      'profit.net_revenue': 34300,
      'profit.contribution': 15380,
      'quality.claims_value': 700,
    });
    expect(row(r, 'customer', 'name', 'Prepay')).toMatchObject({ net: 21000, contribution: 8000 });
    expect(row(r, 'customer', 'name', 'Bottler')).toMatchObject({ net: 13300, contribution: 7380, claims: 700 });
    expect(kpis(await report('customer-profitability', `${P}&customer=${p.customerId}`))).toMatchObject({
      'profit.net_revenue': 13300,
    });
  });

  it('executive-overview: carries the same figures as the reports it is composed from', async () => {
    const k = kpis(await report('executive-overview'));
    expect(k).toMatchObject({
      'prod.total_units': 300000,
      'prod.good_units': 295500,
      'oee.oee': 68.4,
      'time.downtime_hours': 3,
      'proc.spend': 428600,
      'sales.revenue': 35000,
      'profit.contribution': 15380,
      'inv.needs_order': 1,
    });
  });

  it('an empty period reports no data instead of zeros', async () => {
    const empty = `from=${dayKey(day(-400))}&to=${dayKey(day(-390))}`;
    for (const key of ['production-efficiency', 'production-losses', 'shift-performance', 'product-cost-sheet']) {
      const r = await report(key, empty);
      expect(r.completeness.status).toBe('insufficient');
    }
    expect(kpis(await report('production-efficiency', empty))['oee.performance']).toBeNull();
    expect(kpis(await report('supplier-scorecard', empty))).toMatchObject({ 'proc.spend': 0, 'proc.receipts': 0 });
    expect(kpis(await report('product-profitability', empty))).toMatchObject({
      'profit.net_revenue': 0,
      'profit.margin': null,
    });
    expect(kpis(await report('cost-leakage', empty))).toMatchObject({ 'leak.valued_total': 0 });
  });
});
