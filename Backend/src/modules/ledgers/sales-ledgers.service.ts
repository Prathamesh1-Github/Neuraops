import { Injectable } from '@nestjs/common';
import { OrderStatuses } from '../../common/enums';
import { BadRequestError, NotFoundError } from '../../common/errors/app-errors';
import type { JsonObject } from '../../common/serialization/json';
import { round2 } from '../../common/utils/math';
import { PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { productRef } from '../products/product.serializer';
import { OrderFinanceService } from '../orders/order-finance.service';
import {
  ledgerFromRow,
  ledgerTotals,
  ORDER_INCLUDE,
  orderFromRow,
  SALES_LEDGER_INCLUDE,
  serializeOrder,
  serializeSalesLedger,
  totalsOf,
} from '../orders/order.model';
import type { PaymentDto } from '../orders/order.dto';

const VIEW_INCLUDE = {
  ...SALES_LEDGER_INCLUDE,
  customer: true,
  order: { include: { ...ORDER_INCLUDE, customer: true, product: true } },
} as const;

type ViewRow = Prisma.SalesLedgerGetPayload<{ include: typeof VIEW_INCLUDE }>;

/**
 * Sales ledger with its order populated plus the legacy `orderInfo` summary.
 * totalIngoOutgo > 0: the customer owes for goods already delivered; < 0: paid ahead of delivery.
 */
function ledgerView(row: ViewRow): JsonObject {
  const l = ledgerFromRow(row);
  const o = orderFromRow(row.order);
  const nameOnly = (c: { id: string; customerName: string } | null) =>
    c ? { _id: c.id, customerName: c.customerName } : null;
  const orderJson = serializeOrder(o, {
    customer: nameOnly(row.order.customer),
    product: productRef(row.order.product, ['productName', 'productId']),
  });
  const t = ledgerTotals(l);
  const ov = totalsOf(o);
  return {
    ...serializeSalesLedger(l, { order: orderJson, customer: nameOnly(row.customer) }),
    customerName: row.customer?.customerName || row.order.customer?.customerName,
    orderInfo: {
      orderNumber: o.orderNumber,
      productName: row.order.product?.productName,
      quantityOrdered: o.quantityOrdered,
      quantityDelivered: o.quantityDelivered,
      status: OrderStatuses.toApi(o.status),
      deliveredValue: ov.deliveredValue,
      advance: o.advance.amount || 0,
      totalReceived: t.totalReceived,
      totalOrderValue: ov.totalOrderValue,
      creditNotes: t.totalAdjusted,
      overallBalance: t.balance,
      totalIngoOutgo: round2(ov.deliveredValue - t.totalReceived - t.totalAdjusted),
    },
  };
}

@Injectable()
export class SalesLedgersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly finance: OrderFinanceService,
  ) {}

  async list(): Promise<JsonObject> {
    const rows = await this.prisma.salesLedger.findMany({
      include: VIEW_INCLUDE,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return { success: true, ledgers: rows.map(ledgerView) };
  }

  /** Ledgers with an outstanding balance, earliest due first. */
  async active(): Promise<JsonObject> {
    const rows = await this.prisma.salesLedger.findMany({
      include: VIEW_INCLUDE,
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    return { success: true, ledgers: rows.filter((r) => ledgerTotals(ledgerFromRow(r)).balance > 0.5).map(ledgerView) };
  }

  async get(id: string): Promise<JsonObject> {
    const row = await this.prisma.salesLedger.findUnique({ where: { id }, include: VIEW_INCLUDE });
    if (!row) throw new NotFoundError('Sales ledger not found');
    return { success: true, ledger: ledgerView(row) };
  }

  /** Records the payment on the order and the ledger together. */
  async addPayment(id: string, payment: PaymentDto): Promise<JsonObject> {
    const ledger = await this.prisma.salesLedger.findUnique({ where: { id }, select: { orderId: true } });
    if (!ledger) throw new NotFoundError('Sales ledger not found');
    const { order, ledger: updated } = await this.prisma.transaction((tx) =>
      this.finance.recordPayment(tx, ledger.orderId, payment),
    );
    return {
      success: true,
      message: `Payment recorded on ${order.orderNumber}`,
      ledger: updated ? serializeSalesLedger(updated) : null,
      order: serializeOrder(order),
    };
  }

  create(): never {
    throw new BadRequestError('Sales ledgers are created automatically with each order');
  }
}
