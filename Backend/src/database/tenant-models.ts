import type { Prisma } from '../generated/prisma/client';

/**
 * Prisma models owned by a company: they have company_id, row-level security, and can only be
 * queried with a company in the request context. Everything else is a platform table.
 */
export const TENANT_MODELS = [
  'Supplier',
  'RawMaterial',
  'PackagingMaterial',
  'PackagingProductUsage',
  'Machine',
  'ManualJob',
  'ManualJobRawMaterial',
  'Product',
  'ProductRawMaterial',
  'ProductComponent',
  'ProductMachine',
  'ProductManualJob',
  'ProductWorkflowStep',
  'BusinessCustomer',
  'CustomerProduct',
  'Production',
  'DefectType',
  'ProductionDefect',
  'ProductProduction',
  'ProductProductionMaterial',
  'ProductProductionComponent',
  'StockIntake',
  'PurchaseLedger',
  'PurchasePayment',
  'PurchaseLedgerItem',
  'Order',
  'OrderDelivery',
  'OrderPayment',
  'OrderCreditNote',
  'SalesLedger',
  'SalesLedgerPayment',
  'SalesLedgerAdjustment',
  'Invoice',
  'InvoiceItem',
  'Finance',
  'FinanceUpcomingPayment',
  'FinanceCostReduction',
  'StockMovement',
  'OiProblem',
  'OiProject',
  'OiProjectMeasurement',
  'OiProjectAction',
  'OiProjectCause',
  'OiProjectMember',
  'OiProjectEvent',
  'OiSetting',
  'OiKpiTarget',
  'OiWhyChain',
] as const satisfies ReadonlyArray<Prisma.ModelName>;

/** Property names on the client, e.g. `stockIntake`. */
export const TENANT_MODEL_DELEGATES = new Set<string>(TENANT_MODELS.map((m) => m[0].toLowerCase() + m.slice(1)));
