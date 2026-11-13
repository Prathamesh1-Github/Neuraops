import { Injectable } from '@nestjs/common';
import { InvoiceStatuses } from '../../common/enums';
import { BadRequestError, NotFoundError } from '../../common/errors/app-errors';
import { assertObjectId } from '../../common/pipes/object-id.pipe';
import type { JsonObject } from '../../common/serialization/json';
import { DAY_MS, startOfDay } from '../../common/utils/dates';
import { round2 } from '../../common/utils/math';
import { PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { serializeCustomer } from '../customers/customer.rules';
import {
  ledgerFromRow,
  ledgerTotals,
  ORDER_INCLUDE,
  orderFromRow,
  orderRef,
  orderVirtuals,
  SALES_LEDGER_INCLUDE,
  serializeInvoice,
  serializeSalesLedger,
} from '../orders/order.model';
import { PURCHASE_LEDGER_INCLUDE, purchaseLedgerTotals } from './purchase-ledger.rules';

const NATURAL = [{ createdAt: 'asc' as const }, { id: 'asc' as const }];
const ORDER_FIELDS = [
  'orderNumber',
  'quantityOrdered',
  'quantityDelivered',
  'status',
  'paymentTerms',
  'gstRate',
] as const;

const LIST_INCLUDE = {
  items: { orderBy: { position: 'asc' }, include: { product: true } },
  order: { include: ORDER_INCLUDE },
  customer: { include: { productsOrdered: { orderBy: { position: 'asc' } } } },
} as const;

type InvoiceView = Prisma.InvoiceGetPayload<{ include: typeof LIST_INCLUDE }>;

/** Invoice with order (selected fields), customer and products populated, as the legacy list did. */
function invoiceView(i: InvoiceView, salesLedger?: JsonObject | null): JsonObject {
  return serializeInvoice(i, {
    order: orderRef(orderFromRow(i.order), ORDER_FIELDS),
    customer: serializeCustomer(i.customer),
    populateProducts: true,
    ...(salesLedger !== undefined ? { salesLedger } : {}),
  });
}

@Injectable()
export class InvoicesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<JsonObject> {
    const rows = await this.prisma.invoice.findMany({
      include: LIST_INCLUDE,
      orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
    });
    return { success: true, invoices: rows.map((r) => invoiceView(r)) };
  }

  async get(id: string): Promise<JsonObject> {
    const row = await this.prisma.invoice.findUnique({
      where: { id },
      include: { ...LIST_INCLUDE, salesLedger: { include: SALES_LEDGER_INCLUDE } },
    });
    if (!row) throw new NotFoundError('Invoice not found');
    return { success: true, invoice: invoiceView(row, serializeSalesLedger(ledgerFromRow(row.salesLedger))) };
  }

  async byOrder(rawOrderId: string): Promise<JsonObject> {
    const orderId = assertObjectId(rawOrderId, 'order');
    const rows = await this.prisma.invoice.findMany({
      where: { orderId },
      include: LIST_INCLUDE,
      orderBy: [{ issueDate: 'asc' }, ...NATURAL],
    });
    return { success: true, invoices: rows.map((r) => invoiceView(r)) };
  }

  async updateStatus(id: string, label: string | null | undefined): Promise<JsonObject> {
    const existing = await this.prisma.invoice.findUnique({ where: { id }, select: { id: true } });
    if (!existing) throw new NotFoundError('Invoice not found');
    const status = label ? InvoiceStatuses.fromApi(label) : undefined;
    if (!status) throw new BadRequestError(InvoiceStatuses.choiceMessage, { status: InvoiceStatuses.choiceMessage });
    const row = await this.prisma.invoice.update({
      where: { id },
      data: { status },
      include: { items: { orderBy: { position: 'asc' } } },
    });
    return { success: true, invoice: serializeInvoice(row) };
  }

  create(): never {
    throw new BadRequestError('Invoices are raised automatically when a delivery is recorded');
  }

  /** GET /financial/overview — receivables/payables, aging, last 6 months, top debtors. */
  async overview(): Promise<JsonObject> {
    const [sales, purchases, invoices, orders] = await Promise.all([
      this.prisma.salesLedger.findMany({ include: { ...SALES_LEDGER_INCLUDE, customer: true }, orderBy: NATURAL }),
      this.prisma.purchaseLedger.findMany({ include: PURCHASE_LEDGER_INCLUDE, orderBy: NATURAL }),
      this.prisma.invoice.findMany({ orderBy: NATURAL }),
      this.prisma.order.findMany({ where: { status: { not: 'FULLY_CANCELLED' } }, orderBy: NATURAL }),
    ]);
    const today = startOfDay();
    const s = sales.map((l) => ({ row: l, ...ledgerTotals(ledgerFromRow(l)) }));
    const p = purchases.map((l) => ({ row: l, ...purchaseLedgerTotals(l.totalAmount, l.paidPayments) }));

    const ageBucket = (due: Date) => {
      const days = Math.floor((today.getTime() - startOfDay(due).getTime()) / DAY_MS);
      if (days <= 0) return 'current';
      if (days <= 30) return '1-30';
      if (days <= 60) return '31-60';
      return '60+';
    };
    const aging = (list: Array<{ balance: number; row: { dueDate: Date } }>) =>
      list
        .filter((l) => l.balance > 0.5)
        .reduce<Record<string, number>>(
          (a, l) => {
            const b = ageBucket(l.row.dueDate);
            a[b] = round2((a[b] || 0) + l.balance);
            return a;
          },
          { current: 0, '1-30': 0, '31-60': 0, '60+': 0 },
        );

    // Monthly invoiced revenue (ex-GST), receipts and supplier payments for the last 6 months.
    const months = Array.from({ length: 6 }, (_, k) => {
      const d = new Date(today.getFullYear(), today.getMonth() - (5 - k), 1);
      return {
        key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
        start: d,
        end: new Date(d.getFullYear(), d.getMonth() + 1, 1),
      };
    });
    const inRange = (d: Date, m: { start: Date; end: Date }) => d >= m.start && d < m.end;
    const received = sales.flatMap((l) => l.receivedPayments);
    const paid = purchases.flatMap((l) => l.paidPayments);
    const monthly = months.map((m) => ({
      period: m.key,
      invoiced: round2(invoices.filter((i) => inRange(i.issueDate, m)).reduce((t, i) => t + i.subtotal, 0)),
      received: round2(received.filter((x) => inRange(x.date, m)).reduce((t, x) => t + x.amount, 0)),
      paid: round2(paid.filter((x) => inRange(x.date, m)).reduce((t, x) => t + x.amount, 0)),
      purchased: round2(purchases.filter((l) => inRange(l.purchaseDate, m)).reduce((t, l) => t + l.totalAmount, 0)),
    }));

    const receivable = round2(s.reduce((t, l) => t + Math.max(l.balance, 0), 0));
    const payable = round2(p.reduce((t, l) => t + Math.max(l.balance, 0), 0));
    const overdue = (list: Array<{ balance: number; row: { dueDate: Date } }>) =>
      round2(list.filter((l) => l.balance > 0.5 && l.row.dueDate < today).reduce((t, l) => t + l.balance, 0));
    return {
      receivable,
      payable,
      netPosition: round2(receivable - payable),
      overdueReceivable: overdue(s),
      overduePayable: overdue(p),
      totalInvoiced: round2(invoices.reduce((t, i) => t + i.totalAmount, 0)),
      invoiceCount: invoices.length,
      openOrderValue: round2(
        orders
          .filter((o) => o.status === 'IN_PROGRESS')
          .reduce(
            (t, o) =>
              t +
              orderVirtuals({
                quantityOrdered: o.quantityOrdered,
                sellingPrice: o.sellingPrice,
                gstRate: o.gstRate,
                deliveryCost: o.deliveryCost,
              }).totalOrderValue,
            0,
          ),
      ),
      receivableAging: aging(s),
      payableAging: aging(p),
      monthly,
      topDebtors: s
        .filter((l) => l.balance > 0.5)
        .sort((a, b) => b.balance - a.balance)
        .slice(0, 5)
        .map((l) => ({
          ledgerId: l.row.id,
          customerName: l.row.customer?.customerName,
          balance: l.balance,
          dueDate: l.row.dueDate,
        })),
    };
  }
}
