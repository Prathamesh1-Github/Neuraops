import { at, get } from './http';

/**
 * Every GET route of the legacy API, with ids resolved from list responses. Both servers hold the
 * same data (the PostgreSQL side is migrated from the same MongoDB copy and keeps the original ids),
 * so each response must match.
 */
export async function readPaths(legacyBase: string): Promise<string[]> {
  const list = async (path: string) => (await get(legacyBase, path)).body;
  const orders = await list('/orders');
  const customers = await list('/businessCustomer');
  const ledgers = await list('/financial/sales-ledger');
  const payables = await list('/financial/purchase-ledger');
  const invoices = await list('/financial/invoice');
  const products = await list('/product');
  const packaging = await list('/packaging-materials');
  const materials = await list('/rawmaterial');
  const machines = await list('/machine');
  const suppliers = await list('/suppliers');
  const jobs = await list('/manualjob');
  const finance = await list('/finance');

  const orderId = at(orders, 'orders.0._id');
  const completedOrderId = at(orders, 'orders.10._id');
  const customerId = at(customers, 'customers.0._id');

  return [
    '/health-skip',
    '/machine',
    `/machine/${at(machines, 'machines.0._id')}`,
    '/rawmaterial',
    '/rawmaterial/low-stock',
    `/rawmaterial/${at(materials, 'rawMaterials.0._id')}`,
    '/packaging-materials',
    `/packaging-materials/${at(packaging, 'materials.0._id')}`,
    '/suppliers',
    `/suppliers/${at(suppliers, 'suppliers.0._id')}`,
    '/businessCustomer',
    `/businessCustomer/${customerId}`,
    '/manualjob',
    `/manualjob/${at(jobs, 'jobs.0._id')}`,
    '/product',
    `/product/${at(products, 'products.0._id')}`,
    `/product/${at(products, 'products.5._id')}`,
    '/production',
    '/production?from=2026-11-01',
    '/production?machineId=imm-01',
    '/production/summary',
    '/production/summary?days=60',
    '/production/latest',
    '/production/machineaverage',
    '/productproduction',
    '/productproduction?from=2026-11-01&to=2026-11-10',
    `/productproduction?productId=${at(products, 'products.0._id')}`,
    '/productproduction/productproductionusage',
    '/productproduction/productproductionusage?days=60',
    '/rawmaterialstock',
    '/orders',
    '/orders/in-progress',
    '/orders/completed',
    '/orders/orders-by-product',
    '/orders/orders-by-customer',
    '/orders/status-metrics',
    '/orders/in-progress-metrics',
    '/orders/customer-insights',
    '/orders/sales-pipeline',
    `/orders/${orderId}`,
    `/orders/${completedOrderId}`,
    `/orders/customer/${customerId}`,
    '/customer-insights/churn',
    `/customers/${customerId}`,
    '/financial/overview',
    '/financial/sales-ledger',
    '/financial/sales-ledger/active',
    `/financial/sales-ledger/${at(ledgers, 'ledgers.0._id')}`,
    `/financial/sales-ledger/${at(ledgers, 'ledgers.15._id')}`,
    '/financial/purchase-ledger',
    `/financial/purchase-ledger/${at(payables, 'ledgers.0._id')}`,
    '/financial/invoice',
    `/financial/invoice/${at(invoices, 'invoices.0._id')}`,
    `/financial/invoice/order/${completedOrderId}`,
    '/finance',
    '/finance/latest',
    `/finance/${at(finance, 'records.0._id')}`,
    `/finance/${at(finance, 'records.1._id')}`,
    '/finance/suggest',
    '/finance/suggest?period=2026-10',
    '/finance/suggest?period=2026-09',
    '/dashboard/summary',
    '/dashboard/inventory',
    '/dashboard/inventory?orderingCost=3000&setupCost=4000&holdingRate=25&days=60',
    // Error paths
    '/machine/not-an-id',
    '/machine/aaaaaaaaaaaaaaaaaaaaaaaa',
    '/orders/aaaaaaaaaaaaaaaaaaaaaaaa',
    '/finance/suggest?period=2026-1',
    '/does-not-exist',
  ].filter((p) => p !== '/health-skip');
}
