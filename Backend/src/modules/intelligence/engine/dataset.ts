import { addDays, dayKey, startOfDay } from '../../../common/utils/dates';
import { BadRequestError } from '../../../common/errors/app-errors';
import type { StockLedgerFacts } from '../../inventory/ledger-reconciliation';

/**
 * Plain records the report builders work on. The service loads them once per request (tenant-scoped
 * through PrismaService); builders are pure functions of (Dataset, ReportContext), so every
 * calculation is unit-tested without a database.
 */
export interface MachineRec {
  code: string;
  name: string;
  type: string;
  status: string;
  cavities: number;
  idealCycleTime: number | null;
  availableHoursPerDay: number | null;
  powerKw: number | null;
  energyPerUnitKwh: number | null;
  energyCostPerMonth: number | null;
  purchaseCost: number | null;
  annualMaintenanceCost: number | null;
  mtbf: number | null;
  mttr: number | null;
  lastMaintenance: Date | null;
  nextMaintenance: Date | null;
}

export interface ProductRec {
  id: string;
  code: string;
  name: string;
  category: string;
  sellingPrice: number;
  materialCost: number;
  laborCost: number;
  machineCost: number;
  overheadCost: number;
  standardCost: number;
  /** Seconds per unit from the routing (machines + manual jobs). */
  cycleTime: number;
  weightGrams: number;
  stock: number;
  reorderPoint: number;
  minimumStock: number;
  leadTimeDays: number;
  defectTolerance: number;
  bom: Array<{ materialCode: string; qty: number }>;
  components: Array<{ productId: string; qty: number }>;
  /** Machine routing in position order: machine code and cycle time in seconds per unit. */
  routing: Array<{ machine: string; cycleTime: number }>;
}

export interface MaterialRec {
  id: string;
  type: 'raw' | 'packaging';
  code: string;
  name: string;
  category: string;
  uom: string;
  price: number;
  lastPurchasePrice: number;
  stock: number;
  reorderPoint: number;
  safetyStock: number;
  moq: number;
  leadTimeDays: number;
  wastageRate: number;
  location: string | null;
  preferredSuppliers: string[];
  /** Packaging only: product id → units per package. */
  packs: Array<{ productId: string; unitsPerPackage: number }>;
}

export interface MachineEntry {
  id: string;
  date: Date;
  shift: string;
  machine: string;
  productId: string | null;
  operator: string | null;
  available: number;
  planned: number;
  downtime: number;
  changeover: number;
  idealCycle: number;
  total: number;
  scrap: number;
  rework: number;
  run: number;
  good: number;
  capacity: number;
  performance: number;
  /** Optional defect lines classifying some of `scrap` (disposition scrap) and `rework` (rework). */
  defects: Array<{ typeId: string; disposition: 'scrap' | 'rework'; qty: number }>;
  /** Optional downtime reason lines: minutes of `downtime` + `changeover` by reason (owner decision D9). */
  stops: Array<{ reasonId: string; minutes: number }>;
  /** Linked to the product entry of the same run (D8). */
  linked: boolean;
  /** Optional changeover detail (owner decision D11). */
  changeoverLines: Array<{ fromProductId: string; toProductId: string; internal: number; external: number }>;
  /** D8 slice 5: production order the run was saved against. */
  orderId?: string | null;
}

export interface DowntimeReasonRec {
  id: string;
  code: string;
  name: string;
  planned: boolean;
  active: boolean;
}

export interface DefectTypeRec {
  id: string;
  code: string;
  name: string;
  category: string | null;
  active: boolean;
}

export interface ProductEntry {
  id: string;
  date: Date;
  shift: string;
  productId: string;
  machine: string | null;
  total: number;
  scrap: number;
  rework: number;
  good: number;
  materialCost: number;
  /** Machine entry of the same run (D8), when linked. */
  productionId: string | null;
  /** D8 slice 5: production order the run was saved against. */
  orderId?: string | null;
  materials: Array<{ code: string; estimated: number | null; actual: number | null }>;
  components: Array<{ productId: string; qty: number }>;
}

export interface ReceiptRec {
  id: string;
  grn: string | null;
  type: 'raw' | 'packaging';
  materialCode: string;
  materialName: string | null;
  batch: string;
  date: Date;
  expiry: Date | null;
  qty: number;
  price: number;
  value: number;
  tax: number;
  supplier: string;
  location: string;
}

export interface OrderRec {
  id: string;
  number: string | null;
  customerId: string;
  productId: string;
  qty: number;
  delivered: number;
  remaining: number;
  orderDate: Date;
  dueDate: Date;
  completedAt: Date | null;
  price: number;
  status: 'In Progress' | 'Completed' | 'Partially Cancelled' | 'Fully Cancelled';
  deliveries: Array<{ date: Date; qty: number }>;
  creditNotes: Array<{ date: Date; amount: number; reason: string }>;
}

/** D8 slice 5: a production order with its progress (all-time active runs, the orders pages' rule). */
export interface ProductionOrderRec {
  id: string;
  number: string;
  productId: string;
  customerId: string | null;
  status: string;
  priority: string;
  quantity: number;
  plannedQuantity: number;
  plannedStart: Date | null;
  plannedEnd: Date | null;
  createdAt: Date;
  closedAt: Date | null;
  progress: {
    produced: number;
    good: number;
    scrap: number;
    rework: number;
    remaining: number;
    overproduction: number;
    completion: number;
    runs: number;
  };
}

export interface InvoiceRec {
  id: string;
  number: string;
  orderId: string;
  customerId: string;
  date: Date;
  subtotal: number;
  status: string;
  items: Array<{ productId: string; qty: number; value: number }>;
}

export interface FinanceRec {
  period: string;
  grossProfit: number;
  revenue: number;
  costOfGoodsSold: number;
  laborCost: number;
  utilityCost: number;
}

export interface Dataset {
  today: Date;
  machines: MachineRec[];
  products: ProductRec[];
  materials: MaterialRec[];
  suppliers: Array<{ id: string; name: string; creditDays: number }>;
  customers: Array<{ id: string; name: string }>;
  defectTypes: DefectTypeRec[];
  downtimeReasons: DowntimeReasonRec[];
  /** From the comparison start onward (also later than the period end, for stock rebuilding). */
  machineEntries: MachineEntry[];
  productEntries: ProductEntry[];
  /** Every receipt (needed to age current stock). */
  receipts: ReceiptRec[];
  orders: OrderRec[];
  /** D8 slice 5 (pilot and unified companies; empty otherwise). */
  productionOrders?: ProductionOrderRec[];
  invoices: InvoiceRec[];
  finances: FinanceRec[];
  /**
   * A11: stock movement ledger facts for the stock data-quality checks. Loaded only by the data-quality
   * endpoint (`IntelligenceService.stockLedgerFacts`); without it those checks examine nothing.
   */
  stockLedger?: StockLedgerFacts;
}

export const FILTER_KEYS = ['machine', 'product', 'shift', 'customer', 'supplier', 'material'] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
export type Filters = Partial<Record<FilterKey, string>>;

export interface ReportContext {
  /** Inclusive start of day. */
  from: Date;
  /** Exclusive: the day after the last day. */
  toExcl: Date;
  prevFrom: Date | null;
  prevToExcl: Date | null;
  compareLabel: string | null;
  days: number;
  filters: Filters;
  /** Extra numeric options for specific reports (ageing limit, service level, …). */
  options: Record<string, number>;
  /** The caller may see cost, margin and valuation figures. */
  financial: boolean;
  /** Permissions of the caller (sections of the executive report depend on them). */
  can: (permission: string) => boolean;
}

export interface PeriodQuery {
  from?: string;
  to?: string;
  compare?: string;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Resolve the reporting period (default: the last 30 days including today) and its comparison. */
export function resolvePeriod(q: PeriodQuery, today = new Date()) {
  const parse = (s: string, field: string) => {
    if (!ISO_DAY.test(s))
      throw new BadRequestError(`${field} must be a date like 2026-11-01`, { [field]: 'Invalid date' });
    const d = startOfDay(`${s}T00:00:00`);
    if (Number.isNaN(d.getTime()))
      throw new BadRequestError(`${field} must be a valid date`, { [field]: 'Invalid date' });
    return d;
  };
  const to = q.to ? parse(q.to, 'to') : startOfDay(today);
  const from = q.from ? parse(q.from, 'from') : addDays(to, -29);
  if (from > to)
    throw new BadRequestError('The start date must be on or before the end date', { from: 'After end date' });
  const toExcl = addDays(to, 1);
  const days = Math.round((toExcl.getTime() - from.getTime()) / 86_400_000);
  if (days > 732) throw new BadRequestError('Choose a period of at most two years', { from: 'Period too long' });

  const compare = q.compare ?? 'previous';
  let prevFrom: Date | null = null;
  let prevToExcl: Date | null = null;
  let compareLabel: string | null = null;
  if (compare === 'previous') {
    prevToExcl = from;
    prevFrom = addDays(from, -days);
    compareLabel = 'Previous period';
  } else if (compare === 'last-year') {
    prevFrom = new Date(from.getFullYear() - 1, from.getMonth(), from.getDate());
    prevToExcl = new Date(toExcl.getFullYear() - 1, toExcl.getMonth(), toExcl.getDate());
    compareLabel = 'Same period last year';
  } else if (compare !== 'none') {
    throw new BadRequestError('compare must be previous, last-year or none', { compare: 'Invalid value' });
  }
  return { from, toExcl, days, prevFrom, prevToExcl, compareLabel };
}

export const within = (d: Date, from: Date, toExcl: Date) => d >= from && d < toExcl;
export const inPeriod = (d: Date, ctx: ReportContext) => within(d, ctx.from, ctx.toExcl);
export const inPrevious = (d: Date, ctx: ReportContext) =>
  !!ctx.prevFrom && !!ctx.prevToExcl && within(d, ctx.prevFrom, ctx.prevToExcl);

export const lastDay = (ctx: ReportContext) => dayKey(addDays(ctx.toExcl, -1));

/** Every day key of the period, for gap-free trend charts. */
export function periodDays(ctx: ReportContext): string[] {
  const out: string[] = [];
  for (let d = ctx.from; d < ctx.toExcl; d = addDays(d, 1)) out.push(dayKey(d));
  return out;
}

/** Entry-level filters common to machine and product entries. */
export function matchesEntry(
  e: { machine: string | null; productId: string | null; shift: string },
  f: Filters,
): boolean {
  if (f.machine && e.machine !== f.machine) return false;
  if (f.product && e.productId !== f.product) return false;
  if (f.shift && e.shift !== f.shift) return false;
  return true;
}
