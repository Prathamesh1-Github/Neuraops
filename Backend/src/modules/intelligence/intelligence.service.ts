import { Injectable } from '@nestjs/common';
import { CreditNoteReasons, InvoiceStatuses, MachineStatuses, OrderStatuses, Shifts, Uoms } from '../../common/enums';
import { ForbiddenError, NotFoundError } from '../../common/errors/app-errors';
import { addDays, startOfDay } from '../../common/utils/dates';
import { PrismaService } from '../../database/prisma.service';
import { KPIS } from './catalog/kpi-registry';
import { REPORT_BY_KEY, REPORTS, SECTIONS } from './catalog/report-catalog';
import { DATA_QUALITY_SAMPLES, ledgerItems, runDataQuality } from './data-quality';
import { balanceDiscrepancies, type LedgerTotals, type StockLedgerFacts } from '../inventory/ledger-reconciliation';
import { ITEM_TYPE_LABEL } from '../inventory/stock-ledger';
import { FILTER_KEYS, resolvePeriod, type Dataset, type Filters, type ReportContext } from './engine/dataset';
import type { ReportResult } from './engine/types';
import { canOpen, runReport } from './reports';
import { ACTIVE } from '../production/active-records';
import { orderRunTotals } from '../production-orders/order-runs';
import { orderProgress } from '../production-orders/production-order.rules';

export interface Caller {
  can: (permission: string) => boolean;
  companyName: string;
}

export type ReportQuery = Record<string, string | undefined>;

/** Longest look-back loaded for history-based figures (non-moving stock, sole-source suppliers). */
const MAX_HISTORY_DAYS = 400;

@Injectable()
export class IntelligenceService {
  constructor(private readonly prisma: PrismaService) {}

  /** The catalogue with, per report, whether this caller can open it (and why not). */
  catalog(caller: Caller) {
    const financial = caller.can('reports.financial');
    return {
      sections: SECTIONS.map((s) => ({
        ...s,
        reports: REPORTS.filter((r) => r.section === s.key).map((r) => {
          const missing = r.requires.filter((p) => !caller.can(p));
          return {
            ...r,
            canOpen: canOpen(r, { can: caller.can, financial }),
            blockedBy: [...missing, ...(r.financial && !financial ? ['reports.financial'] : [])],
          };
        }),
      })),
      summary: {
        total: REPORTS.length,
        implemented: REPORTS.filter((r) => r.implemented).length,
        byAvailability: REPORTS.reduce<Record<string, number>>(
          (acc, r) => ({ ...acc, [r.availability]: (acc[r.availability] ?? 0) + 1 }),
          {},
        ),
      },
    };
  }

  kpis() {
    return { kpis: KPIS };
  }

  async report(key: string, q: ReportQuery, caller: Caller): Promise<ReportResult> {
    const def = REPORT_BY_KEY.get(key);
    if (!def) throw new NotFoundError('Report not found');
    if (!def.implemented) throw new NotFoundError(`${def.title} is not available yet`);
    const financial = caller.can('reports.financial');
    if (!canOpen(def, { can: caller.can, financial })) {
      throw new ForbiddenError(
        'Your role cannot open this report: it uses data from modules you cannot view.',
        'PERMISSION_DENIED',
      );
    }
    const today = new Date();
    const period = resolvePeriod(q, today);
    const filters: Filters = {};
    for (const k of FILTER_KEYS) {
      const v = q[k]?.trim();
      if (v && def.filters.includes(k)) filters[k] = k === 'machine' || k === 'material' ? v.toUpperCase() : v;
    }
    const options: Record<string, number> = {};
    for (const o of def.options ?? []) {
      const n = Number(q[o.key]);
      options[o.key] = q[o.key] !== undefined && Number.isFinite(n) ? Math.min(Math.max(n, o.min), o.max) : o.default;
    }
    const ctx: ReportContext = {
      ...period,
      compareLabel: period.compareLabel,
      filters,
      options,
      financial,
      can: caller.can,
    };
    const since = new Date(
      Math.min((period.prevFrom ?? period.from).getTime(), addDays(startOfDay(today), -MAX_HISTORY_DAYS).getTime()),
    );
    const ds = await this.load(since, today);
    return runReport(def, ds, ctx);
  }

  async dataQuality(daysParam: string | undefined, caller: Caller) {
    const days = Math.min(Math.max(parseInt(daysParam ?? '', 10) || 90, 7), 365);
    const today = new Date();
    const from = addDays(startOfDay(today), -(days - 1));
    const ds = await this.load(addDays(startOfDay(today), -MAX_HISTORY_DAYS), today);
    if (caller.can('inventory.view')) ds.stockLedger = await this.stockLedgerFacts(ds);
    const issues = runDataQuality(ds, from, caller.can);
    return {
      days,
      from,
      checks: issues.length,
      failing: issues.filter((i) => i.count > 0).length,
      issues: issues.sort(
        (a, z) =>
          (z.count > 0 ? 1 : 0) - (a.count > 0 ? 1 : 0) ||
          ['high', 'medium', 'low'].indexOf(a.severity) - ['high', 'medium', 'low'].indexOf(z.severity),
      ),
    };
  }

  /**
   * A11: what the stock data-quality checks need from the stock movement ledger, scoped to the caller's
   * company by PrismaService (and RLS). All time, not the report period: a balance is the sum of every
   * movement. The latest movement is looked up only for the items shown as samples.
   */
  async stockLedgerFacts(ds: Dataset): Promise<StockLedgerFacts> {
    const [groups, repeated] = await Promise.all([
      this.prisma.stockMovement.groupBy({
        by: ['itemType', 'itemId', 'movementType'],
        _sum: { quantity: true },
        _count: { _all: true },
      }),
      this.prisma.stockMovement.groupBy({
        by: ['itemType', 'itemId', 'movementType', 'referenceType', 'referenceId'],
        where: { referenceId: { not: null } },
        _sum: { quantity: true },
        _count: { _all: true },
        _min: { referenceNumber: true },
        having: { id: { _count: { gt: 1 } } },
      }),
    ]);
    const totals = new Map<string, LedgerTotals>();
    for (const g of groups) {
      const type = ITEM_TYPE_LABEL[g.itemType];
      const k = `${type}:${g.itemId}`;
      const t = totals.get(k) ?? { type, id: g.itemId, movements: 0, sum: 0, openings: 0 };
      t.movements += g._count._all;
      t.sum += g._sum.quantity ?? 0;
      if (g.movementType === 'OPENING') t.openings += g._count._all;
      totals.set(k, t);
    }
    const facts: StockLedgerFacts = {
      totals: [...totals.values()],
      last: [],
      duplicates: repeated.map((r) => ({
        type: ITEM_TYPE_LABEL[r.itemType],
        id: r.itemId,
        movementType: r.movementType,
        referenceType: r.referenceType,
        referenceId: r.referenceId,
        referenceNumber: r._min.referenceNumber,
        times: r._count._all,
        quantity: r._sum.quantity ?? 0,
      })),
    };
    const shown = balanceDiscrepancies(ledgerItems(ds), facts).slice(0, DATA_QUALITY_SAMPLES);
    const latest = await Promise.all(
      shown.map(({ item }) =>
        this.prisma.stockMovement.findFirst({
          where: { itemType: ITEM_TYPE_OF[item.type], itemId: item.id },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { createdAt: true, movementType: true, referenceNumber: true, balanceAfter: true },
        }),
      ),
    );
    facts.last = shown.flatMap(({ item }, i) => {
      const m = latest[i];
      return m
        ? [
            {
              type: item.type,
              id: item.id,
              at: m.createdAt,
              movementType: m.movementType,
              reference: m.referenceNumber,
              balanceAfter: m.balanceAfter,
            },
          ]
        : [];
    });
    return facts;
  }

  /** Load the records reports work on, scoped to the caller's company by PrismaService. */
  async load(since: Date, today: Date): Promise<Dataset> {
    const [
      machines,
      products,
      raws,
      packaging,
      suppliers,
      customers,
      defectTypes,
      downtimeReasons,
      productions,
      productProductions,
      receipts,
      orders,
      invoices,
      finances,
    ] = await Promise.all([
      this.prisma.machine.findMany({ orderBy: { machineId: 'asc' } }),
      this.prisma.product.findMany({
        include: {
          rawMaterials: { orderBy: { position: 'asc' } },
          components: { orderBy: { position: 'asc' } },
          machines: { orderBy: { position: 'asc' } },
        },
        orderBy: { productId: 'asc' },
      }),
      this.prisma.rawMaterial.findMany({ orderBy: { rawMaterialCode: 'asc' } }),
      this.prisma.packagingMaterial.findMany({
        include: { productsUsedFor: { orderBy: { position: 'asc' } } },
        orderBy: { rawMaterialCode: 'asc' },
      }),
      this.prisma.supplier.findMany({ select: { id: true, supplierName: true, creditDays: true } }),
      this.prisma.businessCustomer.findMany({ select: { id: true, customerName: true } }),
      this.prisma.defectType.findMany({ orderBy: { code: 'asc' } }),
      this.prisma.downtimeReason.findMany({ orderBy: { code: 'asc' } }),
      this.prisma.production.findMany({
        where: { productionDate: { gte: since }, ...ACTIVE },
        include: {
          defects: { orderBy: { position: 'asc' } },
          downtimes: { orderBy: { position: 'asc' } },
          changeovers: { orderBy: { position: 'asc' } },
          productEntry: { select: { id: true } },
        },
        orderBy: [{ productionDate: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.productProduction.findMany({
        where: { productionDate: { gte: since }, ...ACTIVE },
        include: { materials: { orderBy: { position: 'asc' } }, components: { orderBy: { position: 'asc' } } },
        orderBy: [{ productionDate: 'asc' }, { id: 'asc' }],
      }),
      this.prisma.stockIntake.findMany({ orderBy: [{ dateReceived: 'asc' }, { id: 'asc' }] }),
      this.prisma.order.findMany({
        where: {
          OR: [
            { orderDate: { gte: since } },
            { deliveryDate: { gte: since } },
            { status: 'IN_PROGRESS' },
            { deliveries: { some: { date: { gte: since } } } },
            { creditNotes: { some: { date: { gte: since } } } },
          ],
        },
        include: { deliveries: { orderBy: { position: 'asc' } }, creditNotes: { orderBy: { position: 'asc' } } },
      }),
      this.prisma.invoice.findMany({
        where: { issueDate: { gte: since } },
        include: { items: { orderBy: { position: 'asc' } } },
      }),
      this.prisma.finance.findMany({ orderBy: { period: 'asc' } }),
    ]);
    // D8 slice 5: production orders with their all-time progress (the orders pages' rule).
    const productionOrders = await this.prisma.productionOrder.findMany({ orderBy: { number: 'asc' } });
    const orderTotals = await orderRunTotals(
      this.prisma,
      productionOrders.map((o) => o.id),
    );

    return {
      today,
      productionOrders: productionOrders.map((o) => ({
        id: o.id,
        number: o.number,
        productId: o.productId,
        customerId: o.customerId,
        status: o.status.toLowerCase(),
        priority: o.priority.toLowerCase(),
        quantity: o.quantity,
        plannedQuantity: o.plannedQuantity,
        plannedStart: o.plannedStartDate,
        plannedEnd: o.plannedEndDate,
        createdAt: o.createdAt,
        closedAt: o.closedAt,
        progress: orderProgress(o, orderTotals.get(o.id)!),
      })),
      machines: machines.map((m) => ({
        code: m.machineId,
        name: m.machineName,
        type: m.machineType,
        status: MachineStatuses.toApi(m.status),
        cavities: m.numberOfCavities,
        idealCycleTime: m.idealCycleTime,
        availableHoursPerDay: m.availableMachineTime,
        powerKw: m.powerRequirement,
        energyPerUnitKwh: m.energyConsumptionPerUnit,
        energyCostPerMonth: m.totalEnergyCostPerMonth,
        purchaseCost: m.initialMachineCost,
        annualMaintenanceCost: m.annualMaintenanceCost,
        mtbf: m.mtbf,
        mttr: m.mttr,
        lastMaintenance: m.lastMaintenanceDate,
        nextMaintenance: m.nextScheduledMaintenanceDate,
      })),
      products: products.map((p) => ({
        id: p.id,
        code: p.productId,
        name: p.productName,
        category: p.productCategory,
        sellingPrice: p.sellingPrice,
        materialCost: p.totalMaterialCost,
        laborCost: p.laborCost,
        machineCost: p.machineCost,
        overheadCost: p.overheadCost,
        standardCost: p.totalProductionCost,
        cycleTime: p.cycleTime,
        weightGrams: p.productWeight,
        stock: p.currentStock,
        reorderPoint: p.reorderPoint,
        minimumStock: p.minimumStockLevel,
        leadTimeDays: p.leadTime,
        defectTolerance: p.defectTolerance,
        bom: p.rawMaterials.map((l) => ({ materialCode: l.rawMaterialId, qty: l.quantity })),
        components: p.components.map((c) => ({ productId: c.componentProductId, qty: c.quantity })),
        routing: p.machines.map((m) => ({ machine: m.machineId, cycleTime: m.cycleTime })),
      })),
      materials: [
        ...raws.map((m) => ({ ...materialFields(m), id: m.id, type: 'raw' as const, packs: [] })),
        ...packaging.map((m) => ({
          ...materialFields(m),
          id: m.id,
          type: 'packaging' as const,
          packs: m.productsUsedFor.map((u) => ({ productId: u.productId, unitsPerPackage: u.unitsPerPackage })),
        })),
      ],
      suppliers: suppliers.map((s) => ({ id: s.id, name: s.supplierName, creditDays: s.creditDays })),
      customers: customers.map((c) => ({ id: c.id, name: c.customerName })),
      downtimeReasons: downtimeReasons.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        planned: r.planned,
        active: r.active,
      })),
      defectTypes: defectTypes.map((t) => ({
        id: t.id,
        code: t.code,
        name: t.name,
        category: t.category,
        active: t.active,
      })),
      machineEntries: productions.map((e) => ({
        id: e.id,
        date: e.productionDate,
        shift: Shifts.toApi(e.shift),
        machine: e.machineId,
        productId: e.productId,
        operator: e.operatorName,
        available: e.availableMachineTime,
        planned: e.plannedProductionTime,
        downtime: e.totalDowntime,
        changeover: e.changeoverTime,
        idealCycle: e.idealCycleTime,
        total: e.totalUnitsProduced,
        scrap: e.scrapUnits,
        rework: e.reworkUnits,
        run: e.actualMachineRunTime,
        good: e.goodUnitsProduced,
        capacity: e.maxProductionCapacity,
        performance: e.performance,
        defects: e.defects.map((l) => ({
          typeId: l.defectTypeId,
          disposition: l.disposition === 'SCRAP' ? ('scrap' as const) : ('rework' as const),
          qty: l.quantity,
        })),
        stops: e.downtimes.map((l) => ({ reasonId: l.reasonId, minutes: l.minutes })),
        linked: !!e.productEntry,
        orderId: e.productionOrderId,
        changeoverLines: e.changeovers.map((l) => ({
          fromProductId: l.fromProductId,
          toProductId: l.toProductId,
          internal: l.internalMinutes,
          external: l.externalMinutes,
        })),
      })),
      productEntries: productProductions.map((e) => ({
        id: e.id,
        date: e.productionDate,
        shift: Shifts.toApi(e.shift),
        productId: e.productId,
        machine: e.machineId,
        total: e.totalUnitsProduced,
        scrap: e.scrapUnits,
        rework: e.reworkUnits,
        good: e.goodUnitsProduced,
        materialCost: e.materialCost,
        productionId: e.productionId,
        orderId: e.productionOrderId,
        materials: e.materials.map((m) => ({
          code: m.materialCode,
          estimated: m.estimatedQuantity,
          actual: m.actualQuantity,
        })),
        components: e.components.map((c) => ({ productId: c.componentProductId, qty: c.quantity })),
      })),
      receipts: receipts.map((r) => ({
        id: r.id,
        grn: r.grnNumber,
        type: r.materialType === 'PACKAGING' ? ('packaging' as const) : ('raw' as const),
        materialCode: r.rawMaterialId,
        materialName: r.materialName,
        batch: r.batchNumber,
        date: r.dateReceived,
        expiry: r.expiryDate,
        qty: r.quantityReceived,
        price: r.pricePerUnit,
        value: r.totalCost,
        tax: r.taxAmount,
        supplier: r.supplierName,
        location: r.stockLocation,
      })),
      orders: orders.map((o) => ({
        id: o.id,
        number: o.orderNumber,
        customerId: o.customerId,
        productId: o.productId,
        qty: o.quantityOrdered,
        delivered: o.quantityDelivered,
        remaining: o.remainingQuantity,
        orderDate: o.orderDate,
        dueDate: o.deliveryDate,
        completedAt: o.orderCompletionDate,
        price: o.sellingPrice,
        status: OrderStatuses.toApi(o.status),
        deliveries: o.deliveries.map((d) => ({ date: d.date, qty: d.quantity })),
        creditNotes: o.creditNotes.map((c) => ({
          date: c.date,
          amount: c.amount,
          reason: CreditNoteReasons.toApi(c.reason),
        })),
      })),
      invoices: invoices.map((i) => ({
        id: i.id,
        number: i.invoiceNumber,
        orderId: i.orderId,
        customerId: i.customerId,
        date: i.issueDate,
        subtotal: i.subtotal,
        status: InvoiceStatuses.toApi(i.status),
        items: i.items.map((it) => ({ productId: it.productId, qty: it.quantity, value: it.totalPrice })),
      })),
      finances: finances.map((f) => ({
        period: f.period,
        grossProfit: f.grossProfit,
        revenue: f.totalRevenue,
        costOfGoodsSold: f.costOfGoodsSold,
        laborCost: f.laborCost,
        utilityCost: f.utilityCost,
      })),
    };
  }
}

function materialFields(m: {
  rawMaterialCode: string;
  rawMaterialName: string;
  category: string;
  purchaseUOM: Parameters<typeof Uoms.toApi>[0];
  pricePerUnit: number;
  lastPurchasePrice: number;
  currentStockLevel: number;
  reorderPoint: number;
  safetyStockLevel: number;
  minimumOrderQuantity: number;
  leadTime: number;
  scrapWastageRate: number;
  stockLocation: string | null;
  preferredSuppliers: string[];
}) {
  return {
    code: m.rawMaterialCode,
    name: m.rawMaterialName,
    category: m.category,
    uom: Uoms.toApi(m.purchaseUOM) ?? '—',
    price: m.pricePerUnit,
    lastPurchasePrice: m.lastPurchasePrice,
    stock: m.currentStockLevel,
    reorderPoint: m.reorderPoint,
    safetyStock: m.safetyStockLevel,
    moq: m.minimumOrderQuantity,
    leadTimeDays: m.leadTime,
    wastageRate: m.scrapWastageRate,
    location: m.stockLocation,
    preferredSuppliers: m.preferredSuppliers,
  };
}

const ITEM_TYPE_OF = { raw: 'RAW_MATERIAL', packaging: 'PACKAGING', product: 'PRODUCT' } as const;
