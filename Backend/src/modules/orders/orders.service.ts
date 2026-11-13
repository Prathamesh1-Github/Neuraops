import { Injectable } from '@nestjs/common';
import { OrderStatuses } from '../../common/enums';
import { BadRequestError, NotFoundError } from '../../common/errors/app-errors';
import { assertObjectId } from '../../common/pipes/object-id.pipe';
import { pick, type JsonObject } from '../../common/serialization/json';
import { addDays, currentMonthRange, startOfDay } from '../../common/utils/dates';
import { round2 } from '../../common/utils/math';
import { PrismaService } from '../../database/prisma.service';
import type { BusinessCustomer, OrderStatus, Prisma, Product } from '../../generated/prisma/client';
import { CUSTOMER_SUMMARY_FIELDS, serializeCustomer } from '../customers/customer.rules';
import { productRef } from '../products/product.serializer';
import type { BulkUpdateLineDto, CreateOrderDto, CreditNoteDto, PaymentDto } from './order.dto';
import { OrderFinanceService } from './order-finance.service';
import {
  INVOICE_ITEMS,
  ledgerFromRow,
  ORDER_INCLUDE,
  orderFromRow,
  SALES_LEDGER_INCLUDE,
  serializeInvoice,
  serializeOrder,
  serializeSalesLedger,
  totalsOf,
  type OrderDoc,
} from './order.model';

const NATURAL = [{ createdAt: 'asc' as const }, { id: 'asc' as const }];
const NEWEST = [{ orderDate: 'desc' as const }, { createdAt: 'desc' as const }];
const CLOSED: OrderStatus[] = ['COMPLETED', 'PARTIALLY_CANCELLED', 'FULLY_CANCELLED'];
const ORDER_PRODUCT_FIELDS = ['productName', 'productId', 'productSKU', 'currentStock', 'totalProductionCost'] as const;

/** MongoDB `$round` semantics (round half to even), used by the two legacy aggregation pipelines. */
export function roundHalfEven(x: number, places: number): number {
  const f = 10 ** places;
  const scaled = x * f;
  const floor = Math.floor(scaled);
  const diff = scaled - floor;
  const r = diff === 0.5 ? (floor % 2 === 0 ? floor : floor + 1) : Math.round(scaled);
  return r / f;
}

const customerSummary = (c: BusinessCustomer | null | undefined) =>
  c ? pick({ _id: c.id, ...c }, CUSTOMER_SUMMARY_FIELDS) : null;

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly finance: OrderFinanceService,
  ) {}

  private async findOrders(where: Prisma.OrderWhereInput): Promise<JsonObject[]> {
    const rows = await this.prisma.order.findMany({
      where,
      include: { ...ORDER_INCLUDE, customer: true, product: true },
      orderBy: NEWEST,
    });
    return rows.map((r) =>
      serializeOrder(orderFromRow(r), {
        customer: customerSummary(r.customer),
        product: productRef(r.product, ORDER_PRODUCT_FIELDS),
      }),
    );
  }

  list = async () => ({ orders: await this.findOrders({}) });
  inProgress = async () => ({ orders: await this.findOrders({ status: 'IN_PROGRESS' }) });
  completed = async () => ({ orders: await this.findOrders({ status: { in: CLOSED } }) });

  async getById(id: string): Promise<JsonObject> {
    const r = await this.prisma.order.findUnique({
      where: { id },
      include: { ...ORDER_INCLUDE, customer: true, product: true, salesLedger: { include: SALES_LEDGER_INCLUDE } },
    });
    if (!r) throw new NotFoundError('Order not found');
    const invoices = await this.prisma.invoice.findMany({
      where: { orderId: id },
      include: INVOICE_ITEMS,
      orderBy: [{ issueDate: 'asc' }, ...NATURAL],
    });
    const order = orderFromRow({ ...r, salesLedger: r.salesLedger ? { id: r.salesLedger.id } : null });
    return {
      order: serializeOrder(order, {
        customer: customerSummary(r.customer),
        product: productRef(r.product, ORDER_PRODUCT_FIELDS),
        salesLedger: r.salesLedger ? serializeSalesLedger(ledgerFromRow(r.salesLedger)) : null,
      }),
      invoices: invoices.map((i) => serializeInvoice(i)),
    };
  }

  // ── writes (each one transaction) ──

  async create(body: CreateOrderDto): Promise<JsonObject> {
    const { order, ledger } = await this.prisma.transaction((tx) => this.finance.createOrder(tx, body));
    return {
      success: true,
      message: `Order ${order.orderNumber} created`,
      order: serializeOrder(order),
      ledger: serializeSalesLedger(ledger),
    };
  }

  async deliver(id: string, quantity: number | null | undefined): Promise<JsonObject> {
    const { order, invoice } = await this.prisma.transaction((tx) => this.finance.deliver(tx, id, quantity));
    return {
      message: `Delivered ${quantity} units — invoice ${invoice.invoiceNumber} raised`,
      order: serializeOrder(order),
      invoice: serializeInvoice(invoice),
    };
  }

  async complete(id: string): Promise<JsonObject> {
    const existing = await this.prisma.order.findUnique({ where: { id }, select: { remainingQuantity: true } });
    if (!existing) throw new NotFoundError('Order not found');
    const { order, invoice } = await this.prisma.transaction((tx) =>
      this.finance.deliver(tx, id, existing.remainingQuantity),
    );
    return { message: `Order completed — invoice ${invoice.invoiceNumber} raised`, order: serializeOrder(order) };
  }

  async cancel(id: string, notes?: string | null): Promise<JsonObject> {
    const { order } = await this.prisma.transaction((tx) => this.finance.cancel(tx, id, notes));
    return {
      message: `Order ${order.orderNumber} ${OrderStatuses.toApi(order.status).toLowerCase()}`,
      order: serializeOrder(order),
    };
  }

  async addPayment(id: string, payment: PaymentDto): Promise<JsonObject> {
    const { order } = await this.prisma.transaction((tx) => this.finance.recordPayment(tx, id, payment));
    return { message: `Payment recorded on ${order.orderNumber}`, order: serializeOrder(order) };
  }

  async addCreditNote(id: string, note: CreditNoteDto): Promise<JsonObject> {
    const { order } = await this.prisma.transaction((tx) => this.finance.addCreditNote(tx, id, note));
    return { message: `Credit note added to ${order.orderNumber}`, order: serializeOrder(order) };
  }

  /** PUT /orders/bulk-deliver — deliveries, payments and credit notes in one transaction. */
  async bulkUpdate(updates: BulkUpdateLineDto[] | null | undefined): Promise<JsonObject> {
    const list = Array.isArray(updates) ? updates : [];
    if (!list.length) throw new BadRequestError('Nothing to update');
    const summary = await this.prisma.transaction(async (tx) => {
      const out = { deliveries: 0, invoices: [] as string[], payments: 0, creditNotes: 0 };
      for (const u of list) {
        const id = u.id ?? '';
        const qty = Number(u.quantityDelivered) || 0;
        if (qty > 0) {
          const { invoice } = await this.finance.deliver(tx, id, qty);
          out.deliveries += 1;
          out.invoices.push(invoice.invoiceNumber);
        }
        if (u.payment && Number(u.payment.amount) > 0) {
          await this.finance.recordPayment(tx, id, u.payment);
          out.payments += 1;
        }
        if (u.creditNote && Number(u.creditNote.amount) > 0) {
          await this.finance.addCreditNote(tx, id, u.creditNote);
          out.creditNotes += 1;
        }
      }
      return out;
    });
    const parts: string[] = [];
    if (summary.deliveries)
      parts.push(
        `${summary.deliveries} deliver${summary.deliveries === 1 ? 'y' : 'ies'} (${summary.invoices.join(', ')})`,
      );
    if (summary.payments) parts.push(`${summary.payments} payment${summary.payments === 1 ? '' : 's'}`);
    if (summary.creditNotes) parts.push(`${summary.creditNotes} credit note${summary.creditNotes === 1 ? '' : 's'}`);
    return { success: true, message: parts.length ? `Saved ${parts.join(', ')}` : 'Nothing to save', summary };
  }

  // ── analytics ──

  /** Orders this month (excluding fully cancelled), grouped by `key`, with revenue-weighted price. */
  private async monthGroups<K extends string>(key: (o: { productId: string; customerId: string }) => K) {
    const { start, end } = currentMonthRange();
    const orders = await this.prisma.order.findMany({
      where: { orderDate: { gte: start, lt: end }, status: { not: 'FULLY_CANCELLED' } },
      select: { productId: true, customerId: true, quantityOrdered: true, sellingPrice: true },
      orderBy: NATURAL,
    });
    const groups = new Map<
      K,
      { productId: string; customerId: string; totalOrders: number; totalQuantity: number; totalRevenue: number }
    >();
    for (const o of orders) {
      const g = groups.get(key(o)) ?? {
        productId: o.productId,
        customerId: o.customerId,
        totalOrders: 0,
        totalQuantity: 0,
        totalRevenue: 0,
      };
      g.totalOrders += 1;
      g.totalQuantity += o.quantityOrdered;
      g.totalRevenue += o.quantityOrdered * o.sellingPrice;
      groups.set(key(o), g);
    }
    const ids = [...groups.values()];
    const [products, customers] = await Promise.all([
      this.prisma.product.findMany({ where: { id: { in: ids.map((g) => g.productId) } } }),
      this.prisma.businessCustomer.findMany({ where: { id: { in: ids.map((g) => g.customerId) } } }),
    ]);
    return {
      groups: ids,
      productById: new Map(products.map((p) => [p.id, p])),
      customerById: new Map(customers.map((c) => [c.id, c])),
    };
  }

  async ordersByProduct(): Promise<JsonObject> {
    const { groups, productById } = await this.monthGroups((o) => o.productId);
    const orders = groups
      .filter((g) => productById.has(g.productId))
      .map((g) => {
        const p = productById.get(g.productId) as Product;
        return {
          productId: g.productId,
          productName: p.productName,
          totalOrders: g.totalOrders,
          totalQuantity: g.totalQuantity,
          totalRevenue: roundHalfEven(g.totalRevenue, 2),
          sellingPrice: roundHalfEven(g.totalRevenue / g.totalQuantity, 4),
          totalProductionCost: p.totalProductionCost,
        };
      })
      .sort((a, b) => b.totalRevenue - a.totalRevenue);
    return { orders };
  }

  async ordersByCustomer(): Promise<JsonObject> {
    const { groups, productById, customerById } = await this.monthGroups((o) => `${o.customerId}|${o.productId}`);
    const orders = groups
      .filter((g) => productById.has(g.productId) && customerById.has(g.customerId))
      .map((g) => {
        const p = productById.get(g.productId) as Product;
        return {
          customerId: g.customerId,
          customerName: customerById.get(g.customerId)!.customerName,
          productId: g.productId,
          productName: p.productName,
          totalOrders: g.totalOrders,
          totalQuantity: g.totalQuantity,
          totalRevenue: roundHalfEven(g.totalRevenue, 2),
          sellingPrice: roundHalfEven(g.totalRevenue / g.totalQuantity, 4),
          totalProductionCost: p.totalProductionCost,
        };
      })
      .sort((a, b) => b.totalRevenue - a.totalRevenue);
    return { orders };
  }

  async statusMetrics(): Promise<JsonObject> {
    const all = await this.prisma.order.findMany({ select: { status: true, orderDate: true }, orderBy: NATURAL });
    const ordersByStatus = OrderStatuses.labels.map((label) => ({
      _id: label,
      count: all.filter((o) => OrderStatuses.toApi(o.status) === label).length,
    }));
    const open = all.filter((o) => o.status === 'IN_PROGRESS');
    const avgProcessingTime = open.length
      ? open.reduce((s, o) => s + (Date.now() - o.orderDate.getTime()) / 86_400_000, 0) / open.length
      : 0;
    const today = startOfDay();
    const todayCount = all.filter((o) => o.orderDate >= today).length;
    const yesterdayCount = all.filter((o) => o.orderDate >= addDays(today, -1) && o.orderDate < today).length;
    const percentageChange = yesterdayCount ? ((todayCount - yesterdayCount) / yesterdayCount) * 100 : 0;
    return {
      ordersByStatus,
      metrics: {
        avgProcessingTime: avgProcessingTime.toFixed(1),
        percentageChange: percentageChange.toFixed(1),
        todayCount,
        yesterdayCount,
      },
    };
  }

  async inProgressMetrics(): Promise<JsonObject> {
    const open = await this.prisma.order.findMany({ where: { status: 'IN_PROGRESS' }, orderBy: NATURAL });
    const today = startOfDay();
    const totalValue = open.reduce(
      (s, o) => s + o.remainingQuantity * o.sellingPrice * (1 + (o.gstRate || 0) / 100),
      0,
    );
    const delayedOrders = open.filter((o) => o.deliveryDate < today).length;
    return {
      totalOrders: open.length,
      totalValue: round2(totalValue),
      delayedOrders,
      onTimeDeliveries: open.length - delayedOrders,
    };
  }

  private async allOrderDocs(where: Prisma.OrderWhereInput = {}) {
    const rows = await this.prisma.order.findMany({
      where,
      include: { ...ORDER_INCLUDE, customer: true },
      orderBy: NATURAL,
    });
    return rows.map((r) => ({ doc: orderFromRow(r), customer: r.customer }));
  }

  /** GET /orders/customer-insights — uses each order's own price (not the product list price). */
  async customerInsights(): Promise<JsonObject> {
    const since = addDays(new Date(), -30);
    const orders = await this.allOrderDocs({ status: { not: 'FULLY_CANCELLED' } });
    const active = new Set(orders.filter((o) => o.doc.orderDate >= since).map((o) => o.doc.customerId));
    const byCustomer = new Map<
      string,
      { _id: string; customerName: string; totalOrders: number; totalQuantity: number; totalValue: number }
    >();
    for (const { doc, customer } of orders) {
      const c = byCustomer.get(doc.customerId) ?? {
        _id: doc.customerId,
        customerName: customer.customerName,
        totalOrders: 0,
        totalQuantity: 0,
        totalValue: 0,
      };
      c.totalOrders += 1;
      c.totalQuantity += doc.quantityOrdered;
      c.totalValue = round2(c.totalValue + totalsOf(doc).totalOrderValue);
      byCustomer.set(doc.customerId, c);
    }
    const n = orders.length;
    return {
      activeCustomers: active.size,
      totalCustomers: await this.prisma.businessCustomer.count(),
      avgOrderQuantity: n ? Math.round(orders.reduce((s, o) => s + o.doc.quantityOrdered, 0) / n) : 0,
      avgOrderValue: n ? round2(orders.reduce((s, o) => s + totalsOf(o.doc).totalOrderValue, 0) / n) : 0,
      topCustomers: [...byCustomer.values()].sort((a, b) => b.totalValue - a.totalValue).slice(0, 5),
    };
  }

  /** GET /orders/sales-pipeline — value by status, using order prices incl. GST. */
  async salesPipeline(): Promise<JsonObject> {
    const orders: OrderDoc[] = (await this.allOrderDocs()).map((o) => o.doc);
    const by = new Map<string, { _id: string; count: number; totalQuantity: number; totalValue: number }>();
    for (const o of orders) {
      const label = OrderStatuses.toApi(o.status);
      const m = by.get(label) ?? { _id: label, count: 0, totalQuantity: 0, totalValue: 0 };
      m.count += 1;
      m.totalQuantity += o.quantityOrdered;
      m.totalValue = round2(m.totalValue + totalsOf(o).totalOrderValue);
      by.set(label, m);
    }
    const pipelineMetrics = [...by.values()];
    const open = orders.filter((o) => o.status === 'IN_PROGRESS');
    return {
      pipelineMetrics,
      totalPipelineValue: round2(pipelineMetrics.reduce((s, m) => s + m.totalValue, 0)),
      openValue: round2(
        open.reduce((s, o) => s + o.remainingQuantity * o.sellingPrice * (1 + (o.gstRate || 0) / 100), 0),
      ),
    };
  }

  // ── customer insights ──

  /** GET /customer-insights/churn — no order in 60 days = churning; volume trend 30 vs prior 30 days. */
  async churn(): Promise<JsonObject> {
    const now = new Date();
    const d30 = addDays(now, -30);
    const d60 = addDays(now, -60);
    const [customers, orders] = await Promise.all([
      this.prisma.businessCustomer.findMany({ orderBy: NATURAL }),
      this.prisma.order.findMany({
        where: { orderDate: { gte: d60 }, status: { not: 'FULLY_CANCELLED' } },
        select: { customerId: true, orderDate: true, quantityOrdered: true },
        orderBy: NATURAL,
      }),
    ]);
    const current = new Map<string, number>();
    const prior = new Map<string, number>();
    for (const o of orders) {
      const bucket = o.orderDate >= d30 ? current : prior;
      bucket.set(o.customerId, (bucket.get(o.customerId) || 0) + o.quantityOrdered);
    }
    const active = new Set(orders.map((o) => o.customerId));
    let increasingVolume = 0;
    let decreasingVolume = 0;
    for (const c of customers) {
      const cur = current.get(c.id) || 0;
      const pre = prior.get(c.id) || 0;
      if (cur > pre) increasingVolume++;
      else if (cur < pre) decreasingVolume++;
    }
    const churning = customers.filter((c) => !active.has(c.id));
    return {
      totalCustomers: customers.length,
      churningCustomers: churning.length,
      churningList: churning.map((c) => ({ _id: c.id, customerName: c.customerName })),
      increasingVolume,
      decreasingVolume,
      retentionRate: customers.length ? round2(((customers.length - churning.length) / customers.length) * 100) : 0,
    };
  }

  /** GET /customers/:id — the bare customer document. */
  async customerById(id: string): Promise<JsonObject> {
    const c = await this.prisma.businessCustomer.findUnique({
      where: { id },
      include: { productsOrdered: { orderBy: { position: 'asc' } } },
    });
    if (!c) throw new NotFoundError('Customer not found');
    return serializeCustomer(c);
  }

  /** GET /orders/customer/:id — bare array, newest first, product populated (productName, sellingPrice). */
  async customerOrders(rawId: string): Promise<JsonObject[]> {
    const customerId = assertObjectId(rawId, 'customerId');
    const rows = await this.prisma.order.findMany({
      where: { customerId },
      include: { ...ORDER_INCLUDE, product: true },
      orderBy: [{ orderDate: 'desc' }, ...NATURAL],
    });
    return rows.map((r) =>
      serializeOrder(orderFromRow(r), { product: productRef(r.product, ['productName', 'sellingPrice']) }),
    );
  }
}
