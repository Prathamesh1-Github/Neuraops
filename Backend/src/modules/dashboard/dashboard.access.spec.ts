import { filterDashboard } from './dashboard.access';

const summary = {
  production: { latest: { oee: 80 } },
  inventory: { healthPct: 90 },
  cost: { period: '2026-10', costPerUnit: 2, previousCostPerUnit: 1.9, change: 5, weightedProductCost: 1.8 },
  sales: { openOrders: 3, delayedOrders: 1, openOrderValue: 1000, monthRevenue: 500, receivable: 700, payable: 200 },
  machines: [{ machineId: 'IMM-01' }],
  alerts: [{ type: 'stock' }, { type: 'delivery' }, { type: 'payment' }, { type: 'maintenance' }],
};

describe('filterDashboard', () => {
  it('returns everything to a user who can see every module', () => {
    const all = new Set([
      'production.view',
      'inventory.view',
      'finance.view',
      'products.view',
      'sales.view',
      'ledgers.view',
      'machines.view',
    ]);
    const out = filterDashboard(summary, all);
    expect(out.production).toEqual(summary.production);
    expect(out.sales).toEqual(summary.sales);
    expect((out.alerts as unknown[]).length).toBe(4);
  });

  it('hides finance and sales figures from a production operator', () => {
    const out = filterDashboard(
      summary,
      new Set(['production.view', 'machines.view', 'inventory.view', 'products.view']),
    );
    expect(out.sales).toBeNull();
    expect(out.cost).toMatchObject({ costPerUnit: null, period: null, weightedProductCost: 1.8 });
    expect((out.alerts as Array<{ type: string }>).map((a) => a.type)).toEqual(['stock', 'maintenance']);
  });

  it('a company without production sees no production section or machines', () => {
    const out = filterDashboard(summary, new Set(['sales.view']));
    expect(out.production).toBeNull();
    expect(out.machines).toEqual([]);
    expect(out.sales).toMatchObject({ openOrders: 3, receivable: null, payable: null });
  });
});
