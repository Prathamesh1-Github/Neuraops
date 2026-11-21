import { addDays, dayKey, startOfDay } from '../../common/utils/dates';
import { REPORT_BY_KEY } from './catalog/report-catalog';
import { capacityPlan, materialPlan } from './calc/planning';
import type { Dataset, OrderRec } from './engine/dataset';
import { context, day, fixture, machineEntry, productEntry, TODAY } from './intelligence.fixture';
import { runReport } from './reports';

/** Fixture masters only: P1 preform (M1/M2 routing, 1 s/unit, stock 1,000, lead time 2 d, BOM 0.025 kg R1). */
function base(): Dataset {
  return { ...fixture(), machineEntries: [], productEntries: [], receipts: [], orders: [], invoices: [] };
}

function order(p: Partial<OrderRec> & { id: string; productId: string; remaining: number; dueDate: Date }): OrderRec {
  return {
    number: p.id,
    customerId: 'C1',
    qty: p.remaining,
    delivered: 0,
    orderDate: day(-20),
    completedAt: null,
    price: 4,
    status: 'In Progress',
    deliveries: [],
    creditNotes: [],
    ...p,
  };
}

/** 5 days on M1 making P1: 600 planned minutes, 18,000 good units → 1,800 good units per planned hour. */
const history = () =>
  Array.from({ length: 5 }, (_, k) =>
    machineEntry({ date: day(-k - 1), machine: 'M1', productId: 'P1', total: 18000 }),
  );

describe('capacity plan', () => {
  it('uses the demonstrated rate, nets finished stock and checks each order against hours before its due date', () => {
    const ds = {
      ...base(),
      machineEntries: history(),
      orders: [order({ id: 'O1', productId: 'P1', remaining: 10000, dueDate: day(10) })],
    };
    const plan = capacityPlan(ds);
    const m1 = plan.machines.find((m) => m.machine === 'M1')!;
    // 9,000 to make (1,000 from stock): 5 h at 1,800/h; 2.5 h at the 1 s ideal cycle; 12 h × 28 × 6/7 = 288 h available.
    expect(m1).toMatchObject({
      requiredHours: 5,
      theoreticalHours: 2.5,
      basis: 'demonstrated',
      availableHours: 288,
      state: 'under-used',
    });
    expect(m1.utilisation).toBe(1.7);
    expect(plan.orders[0]).toMatchObject({ fromStock: 1000, toMake: 9000, machine: 'M1', hours: 5, state: 'feasible' });
    expect(plan.orders[0].availableBeforeDue).toBeCloseTo(102.9, 1);
  });

  it('flags an overloaded machine and orders at risk or already late', () => {
    const ds = {
      ...base(),
      machineEntries: history(),
      orders: [
        order({ id: 'LATE', productId: 'P1', remaining: 5000, dueDate: day(-2) }),
        order({ id: 'BIG', productId: 'P1', remaining: 2_000_000, dueDate: day(20) }),
      ],
    };
    const plan = capacityPlan(ds);
    expect(plan.machines.find((m) => m.machine === 'M1')!.state).toBe('overloaded');
    expect(plan.orders.map((o) => [o.orderId, o.state])).toEqual([
      ['LATE', 'late'],
      ['BIG', 'at-risk'],
    ]);
  });

  it('loads components on their own machines and reports products without routing', () => {
    // Bottle P3 = P1 + P2 and has no routing of its own; P2 is routed on M2 (no history → theoretical).
    const ds = { ...base(), orders: [order({ id: 'B', productId: 'P3', remaining: 3600, dueDate: day(10) })] };
    const plan = capacityPlan(ds);
    expect(plan.unrouted).toEqual([{ productId: 'P3', qty: 3600 }]);
    const m2 = plan.machines.find((m) => m.machine === 'M2')!;
    expect(m2.products).toEqual([{ productId: 'P2', qty: 3600, hours: 1, basis: 'theoretical' }]);
    // P1 component: 3,600 − 1,000 in stock = 2,600 on M1 (first routing machine, no output history).
    expect(plan.machines.find((m) => m.machine === 'M1')!.products[0]).toMatchObject({ productId: 'P1', qty: 2600 });
    expect(plan.orders[0].state).toBe('no-routing');
  });
});

describe('material requirements', () => {
  it('times the requirement by due date minus product lead time and finds the run-out and order-by dates', () => {
    const ds = { ...base(), orders: [order({ id: 'O1', productId: 'P1', remaining: 10000, dueDate: day(10) })] };
    const r1 = materialPlan(ds).rows.find((r) => r.code === 'R1')!;
    // 9,000 × 0.025 = 225 kg needed on day 8 (due − 2 days); 50 kg in stock → runs out; order by day 3 (5-day lead time).
    const today = startOfDay(TODAY);
    expect(r1).toMatchObject({ gross: 225, net: 185, state: 'short' });
    expect(dayKey(r1.shortageDate!)).toBe(dayKey(addDays(today, 8)));
    expect(dayKey(r1.orderBy!)).toBe(dayKey(addDays(today, 3)));
  });

  it('compares planned (BOM of output) and actual consumption', () => {
    const ds = {
      ...base(),
      productEntries: [
        productEntry({
          date: day(-1),
          productId: 'P1',
          total: 1000,
          materials: [{ code: 'R1', estimated: 25, actual: 27 }],
        }),
      ],
    };
    expect(materialPlan(ds).rows.find((r) => r.code === 'R1')).toMatchObject({
      plannedUse: 25,
      actualUse: 27,
      state: 'no-demand',
    });
  });
});

describe('phase 2 reports', () => {
  it('values cost leakage once: excess over BOM, scrap at BOM value, price variance, claims', () => {
    const ds: Dataset = {
      ...base(),
      productEntries: [
        productEntry({
          date: day(-1),
          productId: 'P1',
          total: 1000,
          scrap: 50,
          materials: [{ code: 'R1', estimated: 25, actual: 27 }],
        }),
      ],
      receipts: [{ ...fixture().receipts[0], date: day(-3), price: 110, qty: 10 }],
      orders: [
        order({
          id: 'Q',
          productId: 'P1',
          remaining: 0,
          dueDate: day(-5),
          creditNotes: [{ date: day(-2), amount: 300, reason: 'Quality Issue' }],
        }),
      ],
    };
    const r = runReport(REPORT_BY_KEY.get('cost-leakage')!, ds, context());
    const v = (id: string) => r.kpis.find((k) => k.id === id)?.value;
    // Excess 2 kg × ₹100 = 200; scrap 50 × (2,500 ÷ 1,000) = 125; PPV (110 − 100) × 10 = 100; claims 300.
    expect([
      v('leak.excess_material'),
      v('leak.scrap_material'),
      v('leak.price_variance'),
      v('leak.quality_claims'),
    ]).toEqual([200, 125, 100, 300]);
    expect(v('leak.valued_total')).toBe(725);
  });

  it('hides money from roles without financial figures and still runs', () => {
    const perms = new Set(['inventory.view', 'sales.view', 'products.view']);
    const ds = { ...base(), orders: [order({ id: 'O1', productId: 'P1', remaining: 10000, dueDate: day(10) })] };
    const r = runReport(REPORT_BY_KEY.get('material-requirements')!, ds, context({ financial: false }, perms));
    expect(r.kpis.map((k) => k.id)).toEqual(['mrp.materials_short', 'mrp.below_safety']);
    const inv = runReport(REPORT_BY_KEY.get('inventory-optimisation')!, ds, context({ financial: false }, perms));
    expect(inv.kpis.map((k) => k.id)).toEqual(['invopt.at_risk']);
  });
});
