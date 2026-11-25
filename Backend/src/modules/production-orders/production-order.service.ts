import { Injectable } from '@nestjs/common';
import { currentCompanyId } from '../../common/context/request-context';
import { Shifts } from '../../common/enums';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../common/errors/app-errors';
import type { JsonObject } from '../../common/serialization/json';
import { dayKey, startOfDay } from '../../common/utils/dates';
import { round2, round4 } from '../../common/utils/math';
import { lockProductionOrders } from '../../database/locks';
import { nextNumber } from '../../database/numbering';
import { PrismaService, type Tx } from '../../database/prisma.service';
import type {
  Prisma,
  ProductionOrder,
  ProductionOrderPriority,
  ProductionOrderStatus,
} from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { estimateUsage } from '../product-production/product-production.rules';
import { ACTIVE } from '../production/active-records';
import { aggregateOee } from '../production/oee';
import { orderRunTotals, zeroTotals } from './order-runs';
import type {
  ProductionOrderActionDto,
  ProductionOrderDto,
  ProductionOrderQueryDto,
  OpenOrdersQueryDto,
} from './production-order.dto';
import {
  actionProblem,
  editableFields,
  isOverdue,
  OPEN_FOR_RUNS,
  ORDER_ACTIONS,
  ORDER_STATUSES,
  orderProgress,
  type OrderAction,
  type OrderPriority,
  type OrderStatus,
} from './production-order.rules';

export interface OrderCaller {
  can: (permission: string) => boolean;
  userId: string;
  email: string;
}

const lower = <T extends string>(s: string) => s.toLowerCase() as T;
const upper = <T extends string>(s: string) => s.toUpperCase() as T;
const dateOf = (k: string | null | undefined) => (k ? new Date(`${k}T00:00:00`) : null);
const text = (v: string | null | undefined) => (v === undefined ? undefined : v?.trim() || null);
const PRIORITY_RANK: Record<OrderPriority, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

type OrderRow = ProductionOrder & {
  product: { id: string; productId: string; productName: string };
  customer: { id: string; customerName: string } | null;
  salesOrder: { id: string; orderNumber: string | null } | null;
};
const ORDER_INCLUDE = {
  product: { select: { id: true, productId: true, productName: true } },
  customer: { select: { id: true, customerName: true } },
  salesOrder: { select: { id: true, orderNumber: true } },
} as const;

/** Production orders (D8 slice 5): see production-order.rules.ts for the lifecycle and the quantity rules. */
@Injectable()
export class ProductionOrderService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private companyId(): string {
    const id = currentCompanyId();
    if (!id) throw new Error('No company in the request context');
    return id;
  }

  /** Orders belong to the unified run workflow: pilot and unified companies only (legacy unchanged). */
  private async assertEnabled(): Promise<void> {
    const c = await this.prisma.company.findUniqueOrThrow({
      where: { id: this.companyId() },
      select: { productionRecordingMode: true },
    });
    if (c.productionRecordingMode === 'LEGACY')
      throw new ConflictError(
        'Production orders come with the production run entry, which is not enabled for this company yet.',
        { mode: 'legacy' },
      );
  }

  private view(o: OrderRow, totals = zeroTotals(), today = startOfDay(new Date())) {
    const status = lower<OrderStatus>(o.status);
    return {
      id: o.id,
      number: o.number,
      productId: o.productId,
      productCode: o.product.productId,
      productName: o.product.productName,
      customerId: o.customerId,
      customerName: o.customer?.customerName ?? null,
      salesOrderId: o.salesOrderId,
      salesOrderNumber: o.salesOrder?.orderNumber ?? null,
      customerReference: o.customerReference,
      priority: lower<OrderPriority>(o.priority),
      status,
      plannedStartDate: o.plannedStartDate ? dayKey(o.plannedStartDate) : null,
      plannedEndDate: o.plannedEndDate ? dayKey(o.plannedEndDate) : null,
      notes: o.notes,
      overdue: isOverdue(status, o.plannedEndDate, today),
      progress: orderProgress(o, totals),
      createdBy: o.createdByEmail,
      createdAt: o.createdAt,
      releasedAt: o.releasedAt,
      releasedBy: o.releasedByEmail,
      startedAt: o.startedAt,
      closedAt: o.closedAt,
      closedBy: o.closedByEmail,
      closeReason: o.closeReason,
      cancelledAt: o.cancelledAt,
      cancelledBy: o.cancelledByEmail,
      cancelReason: o.cancelReason,
      updatedAt: o.updatedAt,
    };
  }

  private async load(id: string, db: Tx | PrismaService = this.prisma): Promise<OrderRow> {
    const o = await db.productionOrder.findFirst({ where: { id }, include: ORDER_INCLUDE });
    if (!o) throw new NotFoundError('Production order not found');
    return o;
  }

  private event(
    tx: Tx,
    o: Pick<ProductionOrder, 'id' | 'number'>,
    caller: { userId: string | null; email: string | null },
    e: {
      action: string;
      from?: OrderStatus;
      to?: OrderStatus;
      note?: string | null;
      changes?: Record<string, unknown>;
    },
    audit = true,
  ) {
    const row = tx.productionOrderEvent.create({
      data: {
        orderId: o.id,
        action: e.action,
        fromStatus: e.from ? upper<ProductionOrderStatus>(e.from) : null,
        toStatus: e.to ? upper<ProductionOrderStatus>(e.to) : null,
        note: e.note ?? null,
        changes: (e.changes ?? undefined) as Prisma.InputJsonValue | undefined,
        byId: caller.userId,
        byEmail: caller.email,
      },
    });
    if (!audit) return row;
    return row.then(() =>
      this.audit.record(
        {
          action: `production_order.${e.action}`,
          entityType: 'production_order',
          entityId: o.id,
          companyId: this.companyId(),
          metadata: {
            number: o.number,
            ...(e.from ? { from: e.from } : {}),
            ...(e.to ? { to: e.to } : {}),
            ...(e.note ? { note: e.note } : {}),
            ...(e.changes ? { changes: e.changes } : {}),
          },
        },
        tx,
      ),
    );
  }

  private static assertPlan(caller: OrderCaller) {
    if (!caller.can('production.plan'))
      throw new ForbiddenError(
        'Production orders are planned by users with Production: Plan orders.',
        'PERMISSION_DENIED',
      );
  }

  /** GET /production-orders: filters, search, sort and paging on the server; progress on every row. */
  async list(q: ProductionOrderQueryDto): Promise<JsonObject> {
    await this.assertEnabled();
    const statuses = (q.status ?? '')
      .split(',')
      .map((x) => x.trim())
      .filter((x): x is OrderStatus => (ORDER_STATUSES as readonly string[]).includes(x));
    const search = q.q?.trim();
    const rows = await this.prisma.productionOrder.findMany({
      where: {
        status: statuses.length ? { in: statuses.map((s) => upper<ProductionOrderStatus>(s)) } : undefined,
        productId: q.productId,
        customerId: q.customerId,
        ...(search
          ? {
              OR: [
                { number: { contains: search, mode: 'insensitive' } },
                { customerReference: { contains: search, mode: 'insensitive' } },
                { product: { productName: { contains: search, mode: 'insensitive' } } },
                { product: { productId: { contains: search, mode: 'insensitive' } } },
                { customer: { customerName: { contains: search, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: ORDER_INCLUDE,
    });
    const totals = await orderRunTotals(
      this.prisma,
      rows.map((r) => r.id),
    );
    const today = startOfDay(new Date());
    let items = rows.map((r) => this.view(r, totals.get(r.id), today));
    if (q.overdue === 'true') items = items.filter((i) => i.overdue);

    const dir = q.dir === 'asc' ? 1 : -1;
    const key = q.sort ?? 'createdAt';
    const value = (i: (typeof items)[number]): string | number => {
      if (key === 'number') return i.number;
      if (key === 'plannedEndDate') return i.plannedEndDate ?? '9999-12-31';
      if (key === 'priority') return PRIORITY_RANK[i.priority];
      if (key === 'status') return ORDER_STATUSES.indexOf(i.status);
      if (key === 'completion') return i.progress.completion;
      return i.createdAt.getTime();
    };
    items.sort((a, b) => {
      const x = value(a);
      const y = value(b);
      return (x < y ? -1 : x > y ? 1 : 0) * dir || b.number.localeCompare(a.number);
    });

    const pageSize = Math.min(Math.max(Number(q.pageSize ?? 50) || 50, 1), 200);
    const page = Math.max(Number(q.page ?? 1) || 1, 1);
    const byStatus = Object.fromEntries(ORDER_STATUSES.map((s) => [s, items.filter((i) => i.status === s).length]));
    return {
      items: items.slice((page - 1) * pageSize, page * pageSize),
      total: items.length,
      page,
      pageSize,
      summary: {
        byStatus,
        overdue: items.filter((i) => i.overdue).length,
        overproduced: items.filter((i) => i.progress.overproduction > 0).length,
      },
    };
  }

  /** GET /production-orders/open: released and in-progress orders (the run entry screen's choices). */
  async open(q: OpenOrdersQueryDto): Promise<JsonObject> {
    await this.assertEnabled();
    const rows = await this.prisma.productionOrder.findMany({
      where: {
        status: { in: OPEN_FOR_RUNS.map((s) => upper<ProductionOrderStatus>(s)) },
        productId: q.productId,
      },
      include: ORDER_INCLUDE,
      orderBy: [{ plannedEndDate: 'asc' }, { number: 'asc' }],
    });
    const totals = await orderRunTotals(
      this.prisma,
      rows.map((r) => r.id),
    );
    return { items: rows.map((r) => this.view(r, totals.get(r.id))) };
  }

  /** GET /production-orders/:id: the order, its progress, runs, OEE, material use, overruns and history. */
  async get(id: string): Promise<JsonObject> {
    await this.assertEnabled();
    const o = await this.load(id);
    const [totals, machineEntries, stockRecords, events, overruns, bom, corrected] = await Promise.all([
      orderRunTotals(this.prisma, [id]),
      this.prisma.production.findMany({
        where: { productionOrderId: id, ...ACTIVE },
        orderBy: [{ productionDate: 'asc' }, { createdAt: 'asc' }],
      }),
      this.prisma.productProduction.findMany({
        where: { productionOrderId: id, ...ACTIVE },
        include: { materials: true, components: true },
      }),
      this.prisma.productionOrderEvent.findMany({ where: { orderId: id }, orderBy: { createdAt: 'asc' } }),
      this.prisma.productionOrderOverrun.findMany({ where: { orderId: id }, orderBy: { createdAt: 'asc' } }),
      this.prisma.product.findUnique({ where: { id: o.productId }, include: { rawMaterials: true, components: true } }),
      this.prisma.productionCorrection.count({ where: { originalProduction: { productionOrderId: id } } }),
    ]);
    const byRun = new Map(stockRecords.map((s) => [s.productionId, s]));
    const oee = aggregateOee(machineEntries);

    // Material: actual use of the active runs vs the BOM for the planned and ordered quantities.
    const codes = new Set<string>();
    const used: Record<string, number> = {};
    for (const s of stockRecords)
      for (const m of s.materials) {
        codes.add(m.materialCode);
        used[m.materialCode] = round4((used[m.materialCode] ?? 0) + (m.actualQuantity ?? m.estimatedQuantity ?? 0));
      }
    const forPlanned = bom ? estimateUsage(bom, o.plannedQuantity).materials : {};
    const forProduced = bom ? estimateUsage(bom, totals.get(id)?.total ?? 0).materials : {};
    Object.keys(forPlanned).forEach((c) => codes.add(c));
    const raws = await this.prisma.rawMaterial.findMany({
      where: { rawMaterialCode: { in: [...codes] } },
      select: { rawMaterialCode: true, rawMaterialName: true, purchaseUOM: true },
    });
    const rawName = new Map(raws.map((r) => [r.rawMaterialCode, r]));
    const materials = [...codes].sort().map((code) => ({
      code,
      name: rawName.get(code)?.rawMaterialName ?? code,
      uom: rawName.get(code)?.purchaseUOM?.toLowerCase() ?? null,
      bomForPlanned: forPlanned[code] ?? 0,
      bomForProduced: forProduced[code] ?? 0,
      used: used[code] ?? 0,
      variance: round4((used[code] ?? 0) - (forProduced[code] ?? 0)),
    }));

    return {
      ...this.view(o, totals.get(id)),
      oee: {
        entries: oee.entries,
        availability: oee.availability,
        performance: oee.performance,
        quality: oee.quality,
        oee: oee.oee,
        runMinutes: oee.runMinutes,
        downtimeMinutes: oee.downtimeMinutes,
        changeoverMinutes: oee.changeoverMinutes,
        unitsPerHour: oee.unitsPerHour,
      },
      materialCost: round2(stockRecords.reduce((s, r) => s + r.materialCost, 0)),
      materials,
      correctedRuns: corrected,
      runs: machineEntries.map((m) => {
        const s = byRun.get(m.id);
        return {
          productionId: m.id,
          productEntryId: s?.id ?? null,
          productionDate: dayKey(m.productionDate),
          shift: Shifts.toApi(m.shift),
          machineId: m.machineId,
          operatorName: m.operatorName,
          totalUnitsProduced: m.totalUnitsProduced,
          scrapUnits: m.scrapUnits,
          reworkUnits: m.reworkUnits,
          goodUnitsProduced: s?.goodUnitsProduced ?? m.goodUnitsProduced,
          oee: m.oee,
          materialCost: s ? round2(s.materialCost) : null,
          overrun: overruns.some((x) => x.productionId === m.id),
        };
      }),
      overruns: overruns.map((x) => ({
        id: x.id,
        productionId: x.productionId,
        ordered: x.orderedQuantity,
        goodBefore: x.goodBefore,
        goodAfter: x.goodAfter,
        excess: x.excess,
        reason: x.reason,
        source: x.source,
        authorisedBy: x.authorisedByEmail,
        authorisedAt: x.createdAt,
      })),
      history: events.map((e) => ({
        id: e.id,
        action: e.action,
        from: e.fromStatus ? lower<OrderStatus>(e.fromStatus) : null,
        to: e.toStatus ? lower<OrderStatus>(e.toStatus) : null,
        note: e.note,
        changes: e.changes,
        by: e.byEmail,
        at: e.createdAt,
      })),
      actions: (Object.keys(ORDER_ACTIONS) as OrderAction[]).filter((a) =>
        ORDER_ACTIONS[a].from.includes(lower<OrderStatus>(o.status)),
      ),
      editable: editableFields(lower<OrderStatus>(o.status)),
    };
  }

  /** Product, customer and sales order of an order exist and agree. */
  private async resolveParties(
    tx: Tx,
    v: { productId: string; customerId: string | null; salesOrderId: string | null },
  ): Promise<{ customerId: string | null }> {
    const fields: Record<string, string> = {};
    if (!(await tx.product.count({ where: { id: v.productId } }))) fields.productId = 'Product not found';
    let customerId = v.customerId;
    if (v.customerId && !(await tx.businessCustomer.count({ where: { id: v.customerId } })))
      fields.customerId = 'Customer not found';
    if (v.salesOrderId) {
      const so = await tx.order.findFirst({
        where: { id: v.salesOrderId },
        select: { productId: true, customerId: true, orderNumber: true },
      });
      if (!so) fields.salesOrderId = 'Sales order not found';
      else {
        if (so.productId !== v.productId)
          fields.salesOrderId = `Sales order ${so.orderNumber ?? ''} is for another product`.replace('  ', ' ');
        if (customerId && customerId !== so.customerId)
          fields.customerId = 'The sales order belongs to another customer';
        customerId = so.customerId;
      }
    }
    if (Object.keys(fields).length) throw new BadRequestError('Check the product, customer and sales order', fields);
    return { customerId };
  }

  private static checkQuantities(quantity: number, planned: number, start: Date | null, end: Date | null) {
    const fields: Record<string, string> = {};
    if (!Number.isInteger(quantity) || quantity < 1) fields.quantity = 'Enter the ordered quantity (whole units, ≥ 1)';
    if (!Number.isInteger(planned) || planned < quantity)
      fields.plannedQuantity = 'The planned quantity cannot be less than the ordered quantity';
    if (start && end && end < start) fields.plannedEndDate = 'The end date cannot be before the start date';
    if (Object.keys(fields).length) throw new BadRequestError('Check the quantities and dates', fields);
  }

  /** POST /production-orders: a draft order, numbered PO-<year>-0001. */
  async create(dto: ProductionOrderDto, caller: OrderCaller): Promise<JsonObject> {
    ProductionOrderService.assertPlan(caller);
    await this.assertEnabled();
    const missing: Record<string, string> = {};
    if (!dto.productId) missing.productId = 'Required';
    if (dto.quantity === undefined || dto.quantity === null) missing.quantity = 'Required';
    if (Object.keys(missing).length) throw new BadRequestError('Choose the product and the quantity', missing);
    const quantity = Number(dto.quantity);
    const planned = dto.plannedQuantity ?? quantity;
    const start = dateOf(dto.plannedStartDate);
    const end = dateOf(dto.plannedEndDate);
    ProductionOrderService.checkQuantities(quantity, planned, start, end);
    const id = await this.prisma.transaction(async (tx) => {
      const { customerId } = await this.resolveParties(tx, {
        productId: dto.productId!,
        customerId: dto.customerId ?? null,
        salesOrderId: dto.salesOrderId ?? null,
      });
      const number = await nextNumber(tx, 'productionOrder', `PO-${new Date().getFullYear()}-`);
      const o = await tx.productionOrder.create({
        data: {
          number,
          productId: dto.productId!,
          customerId,
          salesOrderId: dto.salesOrderId ?? null,
          customerReference: text(dto.customerReference) ?? null,
          quantity,
          plannedQuantity: planned,
          priority: upper<ProductionOrderPriority>(dto.priority ?? 'normal'),
          plannedStartDate: start,
          plannedEndDate: end,
          notes: text(dto.notes) ?? null,
          createdById: caller.userId,
          createdByEmail: caller.email,
        },
      });
      await this.event(tx, o, caller, {
        action: 'created',
        to: 'draft',
        changes: { quantity, plannedQuantity: planned },
      });
      return o.id;
    });
    return this.get(id);
  }

  /** PATCH /production-orders/:id: only the fields the status allows; quantity never below the good units made. */
  async update(id: string, dto: ProductionOrderDto, caller: OrderCaller): Promise<JsonObject> {
    ProductionOrderService.assertPlan(caller);
    await this.assertEnabled();
    await this.prisma.transaction(async (tx) => {
      await lockProductionOrders(tx, [id]);
      const o = await this.load(id, tx);
      const status = lower<OrderStatus>(o.status);
      const allowed = editableFields(status);
      const sent = (Object.keys(dto) as Array<keyof ProductionOrderDto>).filter((k) => dto[k] !== undefined);
      const refused = sent.filter((k) => !allowed.includes(k));
      if (refused.length)
        throw new BadRequestError(
          allowed.length
            ? `A ${status.replace('_', ' ')} order can no longer change: ${refused.join(', ')}.`
            : `A ${status.replace('_', ' ')} order cannot be edited. Add a note instead.`,
          Object.fromEntries(refused.map((k) => [k, 'Cannot change in this status'])),
        );
      const next = {
        productId: dto.productId ?? o.productId,
        customerId: dto.customerId === undefined ? o.customerId : dto.customerId,
        salesOrderId: dto.salesOrderId === undefined ? o.salesOrderId : dto.salesOrderId,
        customerReference: dto.customerReference === undefined ? o.customerReference : text(dto.customerReference),
        quantity: dto.quantity ?? o.quantity,
        plannedQuantity:
          dto.plannedQuantity ??
          (dto.quantity !== undefined && o.plannedQuantity < dto.quantity ? dto.quantity : o.plannedQuantity),
        priority: dto.priority ? upper<ProductionOrderPriority>(dto.priority) : o.priority,
        plannedStartDate: dto.plannedStartDate === undefined ? o.plannedStartDate : dateOf(dto.plannedStartDate),
        plannedEndDate: dto.plannedEndDate === undefined ? o.plannedEndDate : dateOf(dto.plannedEndDate),
        notes: dto.notes === undefined ? o.notes : text(dto.notes),
      };
      ProductionOrderService.checkQuantities(
        next.quantity,
        next.plannedQuantity,
        next.plannedStartDate,
        next.plannedEndDate,
      );
      if (status !== 'draft' && (!next.plannedStartDate || !next.plannedEndDate))
        throw new BadRequestError('A planned order keeps its planned dates', {
          [next.plannedStartDate ? 'plannedEndDate' : 'plannedStartDate']: 'Required',
        });
      if (status === 'draft' || status === 'planned') {
        const { customerId } = await this.resolveParties(tx, next);
        next.customerId = customerId;
      }
      const good = (await orderRunTotals(tx, [id])).get(id)!.good;
      if (next.quantity + 1e-9 < good)
        throw new BadRequestError(
          `${round4(good)} good units are already made for this order; the ordered quantity cannot be less.`,
          { quantity: `At least ${round4(good)}` },
        );
      const show = (v: unknown) => (v instanceof Date ? dayKey(v) : (v ?? null));
      const changes: Record<string, { from: unknown; to: unknown }> = {};
      for (const [k, v] of Object.entries(next)) {
        const before = show((o as unknown as Record<string, unknown>)[k]);
        const after = show(v);
        if (before !== after) changes[k] = { from: before, to: after };
      }
      if (!Object.keys(changes).length) throw new BadRequestError('Nothing to change');
      await tx.productionOrder.update({ where: { id }, data: next });
      await this.event(tx, o, caller, { action: 'edited', changes });
    });
    return this.get(id);
  }

  /** POST /production-orders/:id/:action: plan, release, unrelease, complete, close (short), cancel. */
  async act(id: string, action: OrderAction, dto: ProductionOrderActionDto, caller: OrderCaller): Promise<JsonObject> {
    ProductionOrderService.assertPlan(caller);
    await this.assertEnabled();
    await this.prisma.transaction(async (tx) => {
      await lockProductionOrders(tx, [id]);
      const o = await this.load(id, tx);
      const status = lower<OrderStatus>(o.status);
      const totals = (await orderRunTotals(tx, [id])).get(id)!;
      const reason = dto.reason?.trim() || null;
      const problem = actionProblem(
        action,
        {
          status,
          quantity: o.quantity,
          plannedStartDate: o.plannedStartDate,
          plannedEndDate: o.plannedEndDate,
          runs: totals.runs,
          good: totals.good,
        },
        reason,
      );
      if (problem) {
        const fields = { [problem.field ?? 'status']: problem.message };
        // A step that does not fit the order's state is a conflict; a missing date or reason is a field error.
        throw problem.field === 'status'
          ? new ConflictError(problem.message, fields)
          : new BadRequestError(problem.message, fields);
      }
      const to = ORDER_ACTIONS[action].to;
      const at = new Date();
      const data: Prisma.ProductionOrderUpdateInput = { status: upper<ProductionOrderStatus>(to) };
      if (action === 'release') Object.assign(data, { releasedAt: at, releasedByEmail: caller.email });
      if (action === 'unrelease') Object.assign(data, { releasedAt: null, releasedByEmail: null });
      if (action === 'complete' || action === 'close')
        Object.assign(data, { closedAt: at, closedByEmail: caller.email, closeReason: reason });
      if (action === 'cancel')
        Object.assign(data, { cancelledAt: at, cancelledByEmail: caller.email, cancelReason: reason });
      await tx.productionOrder.update({ where: { id }, data });
      await this.event(tx, o, caller, {
        action,
        from: status,
        to,
        note: reason,
        changes:
          action === 'complete' || action === 'close' ? { good: round4(totals.good), ordered: o.quantity } : undefined,
      });
    });
    return this.get(id);
  }

  /** POST /production-orders/:id/notes: a note in the order's history (any status). */
  async addNote(id: string, note: string, caller: OrderCaller): Promise<JsonObject> {
    ProductionOrderService.assertPlan(caller);
    await this.assertEnabled();
    const n = note?.trim();
    if (!n) throw new BadRequestError('Write the note', { note: 'Required' });
    await this.prisma.transaction(async (tx) => {
      const o = await this.load(id, tx);
      await this.event(tx, o, caller, { action: 'note', note: n }, false);
    });
    return this.get(id);
  }
}
