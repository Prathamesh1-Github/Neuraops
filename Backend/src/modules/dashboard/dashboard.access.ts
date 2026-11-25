import type { JsonObject } from '../../common/serialization/json';

/** Which permission each dashboard section and alert type needs. */
const ALERT_PERMISSION: Record<string, string> = {
  stock: 'inventory.view',
  delivery: 'sales.view',
  payment: 'ledgers.view',
  maintenance: 'machines.view',
  production_order: 'production.view',
};

/**
 * The dashboard aggregates several modules. Each section is returned only when the company has the
 * module and the user may view it; otherwise it is `null` (and its alerts are dropped), so the
 * dashboard never becomes a side door to a module the company does not have.
 */
export function filterDashboard(summary: JsonObject, permissions: ReadonlySet<string>): JsonObject {
  const can = (p: string) => permissions.has(p);
  const sales = summary.sales as JsonObject | undefined;
  const cost = summary.cost as JsonObject | undefined;
  return {
    production: can('production.view') ? summary.production : null,
    inventory: can('inventory.view') ? summary.inventory : null,
    cost:
      can('finance.view') || can('products.view')
        ? {
            ...cost,
            ...(can('finance.view')
              ? {}
              : { period: null, costPerUnit: null, previousCostPerUnit: null, change: null }),
            ...(can('products.view') ? {} : { weightedProductCost: null }),
          }
        : null,
    sales:
      can('sales.view') || can('ledgers.view')
        ? {
            ...(can('sales.view')
              ? {
                  openOrders: sales?.openOrders,
                  delayedOrders: sales?.delayedOrders,
                  openOrderValue: sales?.openOrderValue,
                  monthRevenue: sales?.monthRevenue,
                }
              : { openOrders: null, delayedOrders: null, openOrderValue: null, monthRevenue: null }),
            ...(can('ledgers.view')
              ? { receivable: sales?.receivable, payable: sales?.payable }
              : { receivable: null, payable: null }),
          }
        : null,
    productionOrders: can('production.view') ? (summary.productionOrders ?? null) : null,
    machines: can('machines.view') ? summary.machines : [],
    alerts: ((summary.alerts as Array<{ type: string }> | undefined) ?? []).filter((a) => {
      const p = ALERT_PERMISSION[a.type];
      return p ? can(p) : false;
    }),
  };
}
