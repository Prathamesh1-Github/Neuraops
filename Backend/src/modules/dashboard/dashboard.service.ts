import { Injectable } from '@nestjs/common';
import { currentCompanyId } from '../../common/context/request-context';
import { MachineStatuses, Uoms } from '../../common/enums';
import type { JsonObject } from '../../common/serialization/json';
import { addDays, DAY_MS, dayKey, startOfDay } from '../../common/utils/dates';
import { round2 } from '../../common/utils/math';
import { PrismaService } from '../../database/prisma.service';
import { ledgerFromRow, ledgerTotals, SALES_LEDGER_INCLUDE } from '../orders/order.model';
import { purchaseLedgerTotals } from '../ledgers/purchase-ledger.rules';
import { oldestOverdue, overdueAmount, RECEIVABLE_INCLUDE, receivableOf } from '../ledgers/receivables';
import { aggregateOee, groupBy } from '../production/oee';
import { ACTIVE } from '../production/active-records';
import { orderRunTotals } from '../production-orders/order-runs';
import { isOverdue, orderProgress, type OrderStatus } from '../production-orders/production-order.rules';

const NATURAL = [{ createdAt: 'asc' as const }, { id: 'asc' as const }];
export const INVENTORY_DEFAULTS = { orderingCost: 2000, setupCost: 5000, holdingRate: 20, windowDays: 30 };

export interface InventoryQuery {
  orderingCost?: string;
  setupCost?: string;
  holdingRate?: string;
  days?: string;
}

type StockStatus = 'Healthy' | 'Reorder' | 'Critical';

export interface InventoryRow {
  _id: string;
  type: 'raw' | 'packaging' | 'product';
  code: string;
  name: string;
  category: string;
  uom: string;
  currentStock: number;
  reorderPoint: number;
  safetyStock: number;
  unitCost: number;
  stockValue: number;
  leadTime: number;
  minimumOrderQuantity?: number;
  avgDailyUsage: number;
  daysOfCover: number | null;
  suggestedReorderPoint: number | null;
  eoq: number | null;
  batchSize?: number;
  status: StockStatus;
}

export interface InventoryOverview {
  assumptions: { orderingCost: number; setupCost: number; holdingRate: number; windowDays: number };
  materials: InventoryRow[];
  products: InventoryRow[];
  totals: {
    items: number;
    healthy: number;
    reorder: number;
    critical: number;
    materialValue: number;
    finishedGoodsValue: number;
  };
}

/** Economic order quantity √(2DS/H), H = holding rate × unit cost. Null when there is no demand or cost. */
export function eoq(annualDemand: number, perOrder: number, unitCost: number, holdingRate: number): number | null {
  const H = (holdingRate / 100) * unitCost;
  return annualDemand > 0 && H > 0 ? Math.round(Math.sqrt((2 * annualDemand * perOrder) / H)) : null;
}

export const stockStatus = (stock: number, rop: number, safety: number): StockStatus =>
  stock <= safety ? 'Critical' : stock <= rop ? 'Reorder' : 'Healthy';

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * GET /dashboard/inventory — for every material and product:
   *   avgDailyUsage = consumption over the window ÷ days;  daysOfCover = stock ÷ avgDailyUsage
   *   suggestedROP  = avgDailyUsage × lead time + safety stock;  EOQ = √(2 × D × S ÷ H)
   */
  async inventory(q: InventoryQuery = {}): Promise<InventoryOverview> {
    const orderingCost = Number(q.orderingCost) || INVENTORY_DEFAULTS.orderingCost;
    const setupCost = Number(q.setupCost) || INVENTORY_DEFAULTS.setupCost;
    const holdingRate = Number(q.holdingRate) || INVENTORY_DEFAULTS.holdingRate;
    const days = Math.min(Math.max(Math.floor(Number(q.days)) || INVENTORY_DEFAULTS.windowDays, 1), 365);
    // `days` calendar days including today, so usage ÷ days is a true daily average.
    const since = addDays(startOfDay(), -(days - 1));

    const [raws, packaging, products, productions, invoices] = await Promise.all([
      this.prisma.rawMaterial.findMany({ orderBy: NATURAL }),
      this.prisma.packagingMaterial.findMany({
        include: { productsUsedFor: { orderBy: { position: 'asc' } } },
        orderBy: NATURAL,
      }),
      this.prisma.product.findMany({ orderBy: NATURAL }),
      this.prisma.productProduction.findMany({
        where: { productionDate: { gte: since }, ...ACTIVE },
        include: { materials: { orderBy: { position: 'asc' } }, components: { orderBy: { position: 'asc' } } },
        orderBy: NATURAL,
      }),
      this.prisma.invoice.findMany({
        where: { issueDate: { gte: since }, status: { not: 'CANCELLED' } },
        include: { items: { orderBy: { position: 'asc' } } },
        orderBy: NATURAL,
      }),
    ]);

    const rawUse = new Map<string, number>();
    const compUse = new Map<string, number>();
    for (const p of productions) {
      for (const m of p.materials)
        if (m.actualQuantity !== null) rawUse.set(m.materialCode, (rawUse.get(m.materialCode) || 0) + m.actualQuantity);
      for (const c of p.components)
        compUse.set(c.componentProductId, (compUse.get(c.componentProductId) || 0) + c.quantity);
    }
    const delivered = new Map<string, number>();
    for (const inv of invoices)
      for (const it of inv.items) delivered.set(it.productId, (delivered.get(it.productId) || 0) + it.quantity);

    const materialRow = (m: (typeof raws)[number], type: 'raw' | 'packaging', used: number): InventoryRow => {
      const avgDaily = used / days;
      const e = eoq(avgDaily * 365, orderingCost, m.pricePerUnit, holdingRate);
      return {
        _id: m.id,
        type,
        code: m.rawMaterialCode,
        name: m.rawMaterialName,
        category: m.category,
        uom: Uoms.toApi(m.purchaseUOM),
        currentStock: round2(m.currentStockLevel),
        reorderPoint: m.reorderPoint,
        safetyStock: m.safetyStockLevel,
        unitCost: m.pricePerUnit,
        stockValue: round2(m.currentStockLevel * m.pricePerUnit),
        leadTime: m.leadTime,
        minimumOrderQuantity: m.minimumOrderQuantity,
        avgDailyUsage: round2(avgDaily),
        daysOfCover: avgDaily > 0 ? Math.floor(m.currentStockLevel / avgDaily) : null,
        suggestedReorderPoint: avgDaily > 0 ? Math.ceil(avgDaily * m.leadTime + (m.safetyStockLevel || 0)) : null,
        eoq: e === null ? null : Math.max(e, m.minimumOrderQuantity || 0),
        status: stockStatus(m.currentStockLevel, m.reorderPoint || 0, m.safetyStockLevel || 0),
      };
    };
    // Packaging is consumed in whole packages by deliveries.
    const packagingUse = (m: (typeof packaging)[number]) =>
      m.productsUsedFor.reduce((s, u) => s + Math.ceil((delivered.get(u.productId) || 0) / u.unitsPerPackage), 0);

    const materials = [
      ...raws.map((m) => materialRow(m, 'raw', rawUse.get(m.rawMaterialCode) || 0)),
      ...packaging.map((m) => materialRow(m, 'packaging', packagingUse(m))),
    ];
    const productRows: InventoryRow[] = products.map((p) => {
      const demand = (delivered.get(p.id) || 0) + (compUse.get(p.id) || 0);
      const avgDaily = demand / days;
      return {
        _id: p.id,
        type: 'product',
        code: p.productId,
        name: p.productName,
        category: p.productCategory,
        uom: 'Pieces',
        currentStock: p.currentStock,
        reorderPoint: p.reorderPoint,
        safetyStock: p.minimumStockLevel,
        unitCost: p.totalProductionCost,
        stockValue: round2(p.currentStock * p.totalProductionCost),
        leadTime: p.leadTime,
        avgDailyUsage: round2(avgDaily),
        daysOfCover: avgDaily > 0 ? Math.floor(p.currentStock / avgDaily) : null,
        suggestedReorderPoint: avgDaily > 0 ? Math.ceil(avgDaily * p.leadTime + (p.minimumStockLevel || 0)) : null,
        eoq: eoq(avgDaily * 365, setupCost, p.totalProductionCost, holdingRate), // economic production batch
        batchSize: p.batchSize,
        status: stockStatus(p.currentStock, p.reorderPoint || 0, p.minimumStockLevel || 0),
      };
    });

    const all = [...materials, ...productRows];
    return {
      assumptions: { orderingCost, setupCost, holdingRate, windowDays: days },
      materials,
      products: productRows,
      totals: {
        items: all.length,
        healthy: all.filter((r) => r.status === 'Healthy').length,
        reorder: all.filter((r) => r.status === 'Reorder').length,
        critical: all.filter((r) => r.status === 'Critical').length,
        materialValue: round2(materials.reduce((s, r) => s + r.stockValue, 0)),
        finishedGoodsValue: round2(productRows.reduce((s, r) => s + r.stockValue, 0)),
      },
    };
  }

  /** GET /dashboard/summary — everything the overview page needs, calculated from live data. */
  async summary(q: InventoryQuery = {}): Promise<JsonObject> {
    const today = startOfDay();
    const since14 = addDays(today, -13);
    const [productions, machines, inventory, openOrders, monthInvoices, sales, purchases, finances] = await Promise.all(
      [
        this.prisma.production.findMany({ where: { productionDate: { gte: since14 }, ...ACTIVE }, orderBy: NATURAL }),
        this.prisma.machine.findMany({ orderBy: { machineId: 'asc' } }),
        this.inventory(q),
        this.prisma.order.findMany({
          where: { status: 'IN_PROGRESS' },
          include: { customer: true, product: true },
          orderBy: NATURAL,
        }),
        this.prisma.invoice.findMany({
          where: {
            issueDate: { gte: new Date(today.getFullYear(), today.getMonth(), 1) },
            status: { not: 'CANCELLED' },
          },
          orderBy: NATURAL,
        }),
        this.prisma.salesLedger.findMany({
          include: { ...SALES_LEDGER_INCLUDE, ...RECEIVABLE_INCLUDE, customer: true },
          orderBy: NATURAL,
        }),
        this.prisma.purchaseLedger.findMany({
          include: { paidPayments: { orderBy: { position: 'asc' } } },
          orderBy: NATURAL,
        }),
        this.prisma.finance.findMany({ orderBy: { period: 'desc' }, take: 2 }),
      ],
    );

    // Production: compare the latest production day with the one before it.
    const byDay = groupBy(productions, (p) => dayKey(p.productionDate));
    const trend = [...byDay.keys()].sort().map((date) => ({ date, ...aggregateOee(byDay.get(date)!) }));
    const latest = trend[trend.length - 1] ?? null;
    const previous = trend[trend.length - 2] ?? null;
    const pctChange = (a: number | undefined, b: number | undefined) =>
      a !== undefined && b ? round2(((a - b) / b) * 100) : null;

    const byMachine = groupBy(productions, (p) => p.machineId);
    const machineStatus = machines.map((m) => {
      const agg = aggregateOee(byMachine.get(m.machineId) ?? []);
      const nextMaint = m.nextScheduledMaintenanceDate ? new Date(m.nextScheduledMaintenanceDate) : null;
      return {
        machineId: m.machineId,
        machineName: m.machineName,
        machineType: m.machineType,
        status: MachineStatuses.toApi(m.status),
        oee: agg.oee,
        availability: agg.availability,
        utilization: agg.utilization,
        entries: agg.entries,
        nextMaintenance: nextMaint,
        maintenanceDueInDays: nextMaint ? Math.ceil((nextMaint.getTime() - today.getTime()) / DAY_MS) : null,
      };
    });

    const [fin, finPrev] = finances;
    // Receivable = invoiced and unpaid; goods not yet delivered are not owed (see ledgers/receivables.ts).
    const s = sales.map((l) => ({
      row: l,
      ...receivableOf(ledgerTotals(ledgerFromRow(l)).balance, l.order, l.invoices, l.dueDate),
    }));
    const receivable = round2(s.reduce((t, l) => t + l.outstanding, 0));
    const payable = round2(
      purchases.reduce((t, l) => t + Math.max(purchaseLedgerTotals(l.totalAmount, l.paidPayments).balance, 0), 0),
    );

    const alerts: Array<{
      type: string;
      severity: 'high' | 'medium' | 'low';
      title: string;
      detail: string;
      link: string;
    }> = [];
    const n = (x: number) => x.toLocaleString('en-IN');
    for (const r of [...inventory.materials, ...inventory.products].filter((x) => x.status !== 'Healthy')) {
      alerts.push({
        type: 'stock',
        severity: r.status === 'Critical' ? 'high' : 'medium',
        title: `${r.name} ${r.status === 'Critical' ? 'below safety stock' : 'at reorder point'}`,
        detail: `${n(r.currentStock)} ${r.uom} left (reorder at ${n(r.reorderPoint)})`,
        link: r.type === 'product' ? '/productproduction-entry' : '/rawmaterialstock-entry',
      });
    }
    for (const o of openOrders.filter((x) => x.deliveryDate < today)) {
      alerts.push({
        type: 'delivery',
        severity: 'high',
        title: `${o.orderNumber} delivery overdue`,
        detail: `${o.customer?.customerName || 'Customer'} · ${n(o.remainingQuantity)} ${o.product?.productName || 'units'} pending`,
        link: `/orders/${o.id}`,
      });
    }
    // Only invoiced amounts past their invoice due date — a late delivery is a delivery alert, not a payment one.
    for (const l of s) {
      const overdue = overdueAmount(l, today);
      const since = oldestOverdue(l, today);
      if (overdue <= 0.5 || !since) continue;
      alerts.push({
        type: 'payment',
        severity: 'medium',
        title: `Payment overdue from ${l.row.customer?.customerName || 'customer'}`,
        detail: `₹${n(overdue)} was due ${since.toLocaleDateString('en-IN')}`,
        link: '/ledgermanagement',
      });
    }
    for (const m of machineStatus.filter((x) => x.maintenanceDueInDays !== null && x.maintenanceDueInDays <= 7)) {
      const d = m.maintenanceDueInDays as number;
      alerts.push({
        type: 'maintenance',
        severity: d < 0 ? 'high' : 'low',
        title: `${m.machineName} maintenance ${d < 0 ? 'overdue' : 'due'}`,
        detail: d < 0 ? `${-d} days overdue` : `Due in ${d} day${d === 1 ? '' : 's'}`,
        link: '/machines',
      });
    }
    // D8 slice 5: production orders (pilot and unified companies), progress from the same rule as the orders pages.
    const productionOrders = await this.productionOrders(today);
    for (const o of productionOrders?.overdueList ?? [])
      alerts.push({
        type: 'production_order',
        severity: 'medium',
        title: `${o.number} past its planned end date`,
        detail: `${o.productName} · ${n(o.remaining)} of ${n(o.ordered)} good units still to make (due ${o.plannedEndDate})`,
        link: `/production-orders/${o.id}`,
      });
    const rank = { high: 0, medium: 1, low: 2 } as const;
    alerts.sort((a, b) => rank[a.severity] - rank[b.severity]);

    const totalItems = inventory.totals.items || 1;
    return {
      production: {
        latest,
        previous,
        oeeChange: latest && previous ? round2(latest.oee - previous.oee) : null, // percentage points
        rateChange: latest && previous ? pctChange(latest.unitsPerHour, previous.unitsPerHour) : null,
        trend,
        fourteenDay: aggregateOee(productions),
      },
      inventory: { healthPct: round2((inventory.totals.healthy / totalItems) * 100), ...inventory.totals },
      cost: {
        period: fin?.period || null,
        costPerUnit: fin?.costPerUnit ?? null,
        previousCostPerUnit: finPrev?.costPerUnit ?? null,
        change: fin && finPrev ? pctChange(fin.costPerUnit, finPrev.costPerUnit) : null,
        // Fallback when no finance record exists: average production cost across products, weighted by stock.
        weightedProductCost: round2(
          inventory.products.reduce((t, p) => t + p.unitCost * p.currentStock, 0) /
            (inventory.products.reduce((t, p) => t + p.currentStock, 0) || 1),
        ),
      },
      sales: {
        openOrders: openOrders.length,
        delayedOrders: openOrders.filter((o) => o.deliveryDate < today).length,
        openOrderValue: round2(
          openOrders.reduce((t, o) => t + o.remainingQuantity * o.sellingPrice * (1 + (o.gstRate || 0) / 100), 0),
        ),
        monthRevenue: round2(monthInvoices.reduce((t, i) => t + i.subtotal, 0)),
        receivable,
        payable,
      },
      productionOrders: productionOrders
        ? {
            open: productionOrders.open,
            planned: productionOrders.planned,
            overdue: productionOrders.overdueList.length,
            overproduced: productionOrders.overproduced,
            goodToMake: productionOrders.goodToMake,
          }
        : null,
      machines: machineStatus,
      alerts,
    };
  }

  /** Open, planned, overdue and over-produced production orders; null for legacy companies (no orders). */
  private async productionOrders(today: Date) {
    // companies is a platform collection (not scoped to the request's company): select this company explicitly.
    const companyId = currentCompanyId();
    if (!companyId) return null;
    const company = await this.prisma.company.findUnique({
      where: { id: companyId },
      select: { productionRecordingMode: true },
    });
    if (!company || company.productionRecordingMode === 'LEGACY') return null;
    const orders = await this.prisma.productionOrder.findMany({
      where: { status: { in: ['PLANNED', 'RELEASED', 'IN_PROGRESS'] } },
      include: { product: { select: { productName: true } } },
      orderBy: { plannedEndDate: 'asc' },
    });
    const totals = await orderRunTotals(
      this.prisma,
      orders.map((o) => o.id),
    );
    const rows = orders.map((o) => ({
      o,
      status: o.status.toLowerCase() as OrderStatus,
      progress: orderProgress(o, totals.get(o.id)!),
    }));
    const open = rows.filter((r) => r.status === 'released' || r.status === 'in_progress');
    return {
      open: open.length,
      planned: rows.length - open.length,
      overproduced: rows.filter((r) => r.progress.overproduction > 0).length,
      goodToMake: open.reduce((t, r) => t + r.progress.remaining, 0),
      overdueList: rows
        .filter((r) => isOverdue(r.status, r.o.plannedEndDate, today))
        .map((r) => ({
          id: r.o.id,
          number: r.o.number,
          productName: r.o.product.productName,
          ordered: r.progress.ordered,
          remaining: r.progress.remaining,
          plannedEndDate: dayKey(r.o.plannedEndDate!),
        })),
    };
  }
}
