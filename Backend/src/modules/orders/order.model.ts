import {
  CreditNoteReasons,
  CreditNoteStatuses,
  FinancialStatuses,
  InvoiceStatuses,
  InvoiceTypes,
  LedgerStatuses,
  OrderStatuses,
  PaymentModes,
} from '../../common/enums';
import { compact, pick, withVirtualId, type JsonObject } from '../../common/serialization/json';
import { startOfDay } from '../../common/utils/dates';
import { round2 } from '../../common/utils/math';
import { RecordValidator } from '../../common/validation/record-validator';
import type {
  CreditNoteReason,
  CreditNoteStatus,
  FinancialStatus,
  Invoice,
  InvoiceItem,
  LedgerStatus,
  Order,
  OrderCreditNote,
  OrderDelivery,
  OrderPayment,
  OrderStatus,
  PaymentMode,
  Product,
  SalesLedger,
  SalesLedgerAdjustment,
  SalesLedgerPayment,
} from '../../generated/prisma/client';
import { productRef } from '../products/product.serializer';

// ───────────────────────────── Order domain object ─────────────────────────────

/** New child rows are flagged so saving only inserts what was added. */
type Child<T> = T & { isNew?: boolean };

export interface OrderDoc {
  id: string;
  orderNumber: string | null;
  customerId: string;
  productId: string;
  quantityOrdered: number;
  quantityDelivered: number;
  remainingQuantity: number;
  orderDate: Date;
  deliveryDate: Date;
  sellingPrice: number;
  gstRate: number;
  deliveryCost: number;
  orderCompletionDate: Date | null;
  status: OrderStatus;
  financialStatus: FinancialStatus;
  advance: { amount: number; date: Date | null; transactionId: string | null; mode: PaymentMode | null };
  paymentTerms: { creditPeriod: number; advanceRequired: boolean; advancePercentage: number };
  notes: string | null;
  salesLedgerId: string | null;
  createdAt: Date;
  updatedAt: Date;
  deliveries: Array<Child<{ id: string; date: Date; quantity: number; invoiceId: string | null }>>;
  payments: Array<
    Child<{
      id: string;
      amount: number;
      date: Date;
      transactionId: string | null;
      mode: PaymentMode;
      notes: string | null;
    }>
  >;
  creditNotes: Array<
    Child<{
      id: string;
      amount: number;
      reason: CreditNoteReason;
      adjustmentOrderId: string | null;
      date: Date;
      status: CreditNoteStatus;
      notes: string | null;
    }>
  >;
}

export type OrderRow = Order & {
  deliveries: OrderDelivery[];
  payments: OrderPayment[];
  creditNotes: OrderCreditNote[];
  salesLedger: { id: string } | null;
};

export const ORDER_INCLUDE = {
  deliveries: { orderBy: { position: 'asc' } },
  payments: { orderBy: { position: 'asc' } },
  creditNotes: { orderBy: { position: 'asc' } },
  salesLedger: { select: { id: true } },
} as const;

export function orderFromRow(o: OrderRow): OrderDoc {
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    customerId: o.customerId,
    productId: o.productId,
    quantityOrdered: o.quantityOrdered,
    quantityDelivered: o.quantityDelivered,
    remainingQuantity: o.remainingQuantity,
    orderDate: o.orderDate,
    deliveryDate: o.deliveryDate,
    sellingPrice: o.sellingPrice,
    gstRate: o.gstRate,
    deliveryCost: o.deliveryCost,
    orderCompletionDate: o.orderCompletionDate,
    status: o.status,
    financialStatus: o.financialStatus,
    advance: {
      amount: o.advanceAmount,
      date: o.advanceDate,
      transactionId: o.advanceTransactionId,
      mode: o.advanceMode,
    },
    paymentTerms: {
      creditPeriod: o.creditPeriod,
      advanceRequired: o.advanceRequired,
      advancePercentage: o.advancePercentage,
    },
    notes: o.notes,
    salesLedgerId: o.salesLedger?.id ?? null,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
    deliveries: o.deliveries.map((d) => ({ id: d.id, date: d.date, quantity: d.quantity, invoiceId: d.invoiceId })),
    payments: o.payments.map((p) => ({
      id: p.id,
      amount: p.amount,
      date: p.date,
      transactionId: p.transactionId,
      mode: p.mode,
      notes: p.notes,
    })),
    creditNotes: o.creditNotes.map((n) => ({
      id: n.id,
      amount: n.amount,
      reason: n.reason,
      adjustmentOrderId: n.adjustmentOrderId,
      date: n.date,
      status: n.status,
      notes: n.notes,
    })),
  };
}

// ───────────────────────────── Virtuals ─────────────────────────────

/**
 * The order shape the legacy virtuals read (API field names). Any field may be missing: the legacy
 * API computed virtuals on partially populated orders too, so missing values must behave exactly as
 * they did there (e.g. NaN → 0 after rounding).
 */
export interface OrderJsonish {
  quantityOrdered?: number;
  quantityDelivered?: number;
  sellingPrice?: number;
  gstRate?: number;
  deliveryCost?: number;
  status?: string;
  deliveryDate?: Date | string | null;
  orderCompletionDate?: Date | string | null;
  advancePayment?: { amount?: number } | null;
  payments?: ReadonlyArray<{ amount: number }> | null;
  creditNotes?: ReadonlyArray<{ amount: number; status?: string }> | null;
  paymentTerms?: { creditPeriod?: number } | null;
}

export interface OrderVirtuals {
  subtotal: number;
  taxAmount: number;
  totalOrderValue: number;
  totalPaidAmount: number;
  totalCredits: number;
  pendingAmount: number;
  deliveredValue: number;
  paymentDueDate: Date | null;
  isDeliveryOverdue: boolean | undefined;
}

/**
 *   subtotal        = quantityOrdered × sellingPrice
 *   taxAmount       = subtotal × gstRate%
 *   totalOrderValue = subtotal + taxAmount + deliveryCost   (what the customer owes)
 *   totalPaidAmount = advance + all later payments
 *   totalCredits    = credit notes (refunded ones excluded)
 *   pendingAmount   = totalOrderValue − totalPaidAmount − totalCredits
 *   paymentDueDate  = (completion date or promised delivery date) + credit period
 */
export function orderVirtuals(o: OrderJsonish, now = new Date()): OrderVirtuals {
  const subtotal = round2((o.quantityOrdered as number) * (o.sellingPrice as number));
  const taxAmount = round2((subtotal * (o.gstRate || 0)) / 100);
  const totalOrderValue = round2(subtotal + taxAmount + (o.deliveryCost || 0));
  const regular = (o.payments ?? []).reduce((s, p) => s + p.amount, 0);
  const totalPaidAmount = round2((o.advancePayment?.amount || 0) + regular);
  const totalCredits = round2((o.creditNotes ?? []).reduce((s, n) => s + (n.status === 'Refunded' ? 0 : n.amount), 0));
  const base = o.orderCompletionDate || o.deliveryDate;
  let paymentDueDate: Date | null = null;
  if (base) {
    paymentDueDate = new Date(base);
    paymentDueDate.setDate(paymentDueDate.getDate() + (o.paymentTerms?.creditPeriod || 0));
  }
  // Same short-circuit result as the legacy getter (false, or undefined when there is no delivery date).
  const isDeliveryOverdue =
    o.status === 'In Progress' ? (o.deliveryDate ? new Date(o.deliveryDate) < startOfDay(now) : undefined) : false;
  return {
    subtotal,
    taxAmount,
    totalOrderValue,
    totalPaidAmount,
    totalCredits,
    pendingAmount: round2(totalOrderValue - totalPaidAmount - totalCredits),
    deliveredValue: round2((o.quantityDelivered as number) * (o.sellingPrice as number) * (1 + (o.gstRate || 0) / 100)),
    paymentDueDate,
    isDeliveryOverdue,
  };
}

/** Virtuals of a domain order. */
export function totalsOf(o: OrderDoc, now = new Date()): OrderVirtuals {
  return orderVirtuals(
    {
      quantityOrdered: o.quantityOrdered,
      quantityDelivered: o.quantityDelivered,
      sellingPrice: o.sellingPrice,
      gstRate: o.gstRate,
      deliveryCost: o.deliveryCost,
      status: OrderStatuses.toApi(o.status),
      deliveryDate: o.deliveryDate,
      orderCompletionDate: o.orderCompletionDate,
      advancePayment: { amount: o.advance.amount },
      payments: o.payments,
      creditNotes: o.creditNotes.map((n) => ({ amount: n.amount, status: CreditNoteStatuses.toApi(n.status) })),
      paymentTerms: o.paymentTerms,
    },
    now,
  );
}

export function computeFinancialStatus(o: OrderDoc, now = new Date()): FinancialStatus {
  const t = totalsOf(o, now);
  const regularPaid = o.payments.reduce((s, p) => s + p.amount, 0);
  if (t.pendingAmount <= 0.5) return 'FULLY_PAID';
  if (o.quantityDelivered > 0 && t.paymentDueDate && now > t.paymentDueDate) return 'OVERDUE';
  if (o.creditNotes.some((n) => n.status === 'PENDING')) return 'CREDIT_NOTE_PENDING';
  if (regularPaid > 0) return 'PARTIALLY_PAID';
  if ((o.advance.amount || 0) > 0) return 'ADVANCE_RECEIVED';
  return 'PENDING';
}

const isCancelled = (s: OrderStatus) => s === 'PARTIALLY_CANCELLED' || s === 'FULLY_CANCELLED';

/**
 * Rules applied every time an order is saved (legacy pre-validate hook + schema validators):
 * remaining quantity and status follow deliveries; advance ≤ order value; financial status derived.
 */
export function applyOrderRules(o: OrderDoc): void {
  const v = new RecordValidator(o as unknown as Record<string, unknown>);
  const range = (path: string, n: number, min: number, max?: number) => {
    const leaf = path.split('.').pop();
    if (n < min) v.fail(path, `Path \`${leaf}\` (${n}) is less than minimum allowed value (${min}).`, 'value');
    else if (max !== undefined && n > max)
      v.fail(path, `Path \`${leaf}\` (${n}) is more than maximum allowed value (${max}).`, 'value');
  };
  if (!o.customerId) v.fail('customerId', 'Customer is required', 'required');
  if (!o.productId) v.fail('productId', 'Product is required', 'required');
  if (!Number.isFinite(o.quantityOrdered)) v.fail('quantityOrdered', 'Quantity is required', 'required');
  else if (o.quantityOrdered < 1) v.fail('quantityOrdered', 'Quantity must be at least 1', 'value');
  if (!(o.deliveryDate instanceof Date) || Number.isNaN(o.deliveryDate.getTime()))
    v.fail('deliveryDate', 'Delivery date is required', 'required');
  if (!Number.isFinite(o.sellingPrice)) v.fail('sellingPrice', 'Selling price is required', 'required');
  else if (o.sellingPrice < 0.01) v.fail('sellingPrice', 'Selling price must be greater than 0', 'value');
  range('gstRate', o.gstRate, 0, 28);
  range('deliveryCost', o.deliveryCost, 0);
  range('advancePayment.amount', o.advance.amount, 0);
  range('paymentTerms.creditPeriod', o.paymentTerms.creditPeriod, 0);
  range('paymentTerms.advancePercentage', o.paymentTerms.advancePercentage, 0, 100);
  o.payments.forEach((p, i) => {
    if (!(p.amount >= 0.01)) v.fail(`payments.${i}.amount`, 'Payment must be greater than 0', 'value');
  });
  o.creditNotes.forEach((n, i) => {
    if (!(n.amount >= 0.01)) v.fail(`creditNotes.${i}.amount`, 'Credit note must be greater than 0', 'value');
  });

  if (o.quantityDelivered > o.quantityOrdered)
    v.invalidate('quantityDelivered', 'Delivered quantity cannot exceed ordered quantity');
  if (!isCancelled(o.status)) {
    o.remainingQuantity = Math.max(o.quantityOrdered - o.quantityDelivered, 0);
    if (o.remainingQuantity === 0) {
      o.status = 'COMPLETED';
      if (!o.orderCompletionDate) o.orderCompletionDate = new Date();
    } else {
      o.status = 'IN_PROGRESS';
    }
  }
  if (o.advance.amount > totalsOf(o).totalOrderValue)
    v.invalidate('advancePayment.amount', 'Advance cannot exceed the order value');
  o.financialStatus = computeFinancialStatus(o);
  v.finish();
}

// ───────────────────────────── Sales ledger ─────────────────────────────

export interface SalesLedgerDoc {
  id: string;
  orderId: string;
  customerId: string;
  totalAmount: number;
  status: LedgerStatus;
  dueDate: Date;
  createdAt: Date;
  updatedAt: Date;
  receivedPayments: Array<
    Child<{ id: string; amount: number; transactionId: string; date: Date; mode: PaymentMode; notes: string | null }>
  >;
  adjustments: Array<Child<{ id: string; amount: number; reason: string | null; date: Date; notes: string | null }>>;
}

export type SalesLedgerRow = SalesLedger & {
  receivedPayments: SalesLedgerPayment[];
  adjustments: SalesLedgerAdjustment[];
};

export const SALES_LEDGER_INCLUDE = {
  receivedPayments: { orderBy: { position: 'asc' } },
  adjustments: { orderBy: { position: 'asc' } },
} as const;

export function ledgerFromRow(l: SalesLedgerRow): SalesLedgerDoc {
  return {
    id: l.id,
    orderId: l.orderId,
    customerId: l.customerId,
    totalAmount: l.totalAmount,
    status: l.status,
    dueDate: l.dueDate,
    createdAt: l.createdAt,
    updatedAt: l.updatedAt,
    receivedPayments: l.receivedPayments.map((p) => ({
      id: p.id,
      amount: p.amount,
      transactionId: p.transactionId,
      date: p.date,
      mode: p.mode,
      notes: p.notes,
    })),
    adjustments: l.adjustments.map((a) => ({
      id: a.id,
      amount: a.amount,
      reason: a.reason,
      date: a.date,
      notes: a.notes,
    })),
  };
}

/** Legacy virtuals: totalReceived, totalAdjusted, balance, paymentStatus. */
export function ledgerTotals(l: {
  totalAmount: number;
  receivedPayments: ReadonlyArray<{ amount: number }>;
  adjustments: ReadonlyArray<{ amount: number }>;
}) {
  const totalReceived = round2(l.receivedPayments.reduce((s, p) => s + p.amount, 0));
  const totalAdjusted = round2(l.adjustments.reduce((s, a) => s + a.amount, 0));
  const balance = round2(l.totalAmount - totalReceived - totalAdjusted);
  const paymentStatus: LedgerStatus =
    balance <= 0.5 ? 'PAID' : totalReceived + totalAdjusted > 0 ? 'PARTIALLY_PAID' : 'PENDING';
  return { totalReceived, totalAdjusted, balance, paymentStatus };
}

export function serializeSalesLedger(
  l: SalesLedgerDoc,
  refs: { order?: unknown; customer?: unknown } = {},
): JsonObject {
  const t = ledgerTotals(l);
  const body = compact({
    _id: l.id,
    order: refs.order !== undefined ? refs.order : l.orderId,
    customer: refs.customer !== undefined ? refs.customer : l.customerId,
    totalAmount: l.totalAmount,
    receivedPayments: l.receivedPayments.map((p) =>
      withVirtualId(
        compact({
          amount: p.amount,
          transactionId: p.transactionId,
          date: p.date,
          mode: PaymentModes.toApi(p.mode),
          notes: p.notes,
          _id: p.id,
        }),
      ),
    ),
    status: LedgerStatuses.toApi(l.status),
    dueDate: l.dueDate,
    adjustments: l.adjustments.map((a) =>
      withVirtualId(compact({ amount: a.amount, reason: a.reason, date: a.date, notes: a.notes, _id: a.id })),
    ),
    createdAt: l.createdAt,
    updatedAt: l.updatedAt,
  });
  return {
    ...body,
    totalReceived: t.totalReceived,
    totalAdjusted: t.totalAdjusted,
    balance: t.balance,
    paymentStatus: LedgerStatuses.toApi(t.paymentStatus),
    id: l.id,
  };
}

// ───────────────────────────── Order JSON ─────────────────────────────

export interface OrderRefs {
  customer?: JsonObject | null;
  product?: JsonObject | null;
  salesLedger?: JsonObject | null;
}

/** Order fields as stored (API names and labels), before virtuals. */
export function orderBody(o: OrderDoc, refs: OrderRefs = {}): JsonObject {
  return compact({
    advancePayment: compact({
      amount: o.advance.amount,
      date: o.advance.date,
      transactionId: o.advance.transactionId,
      mode: PaymentModes.toApi(o.advance.mode),
    }),
    paymentTerms: { ...o.paymentTerms },
    _id: o.id,
    orderNumber: o.orderNumber,
    customerId: refs.customer !== undefined ? refs.customer : o.customerId,
    productId: refs.product !== undefined ? refs.product : o.productId,
    quantityOrdered: o.quantityOrdered,
    quantityDelivered: o.quantityDelivered,
    remainingQuantity: o.remainingQuantity,
    orderDate: o.orderDate,
    deliveryDate: o.deliveryDate,
    sellingPrice: o.sellingPrice,
    gstRate: o.gstRate,
    deliveryCost: o.deliveryCost,
    orderCompletionDate: o.orderCompletionDate,
    status: OrderStatuses.toApi(o.status),
    deliveries: o.deliveries.map((d) =>
      withVirtualId(compact({ date: d.date, quantity: d.quantity, invoice: d.invoiceId, _id: d.id })),
    ),
    payments: o.payments.map((p) =>
      withVirtualId(
        compact({
          amount: p.amount,
          date: p.date,
          transactionId: p.transactionId,
          mode: PaymentModes.toApi(p.mode),
          notes: p.notes,
          _id: p.id,
        }),
      ),
    ),
    creditNotes: o.creditNotes.map((n) =>
      withVirtualId(
        compact({
          amount: n.amount,
          reason: CreditNoteReasons.toApi(n.reason),
          adjustmentOrderId: n.adjustmentOrderId,
          date: n.date,
          status: CreditNoteStatuses.toApi(n.status),
          notes: n.notes,
          _id: n.id,
        }),
      ),
    ),
    financialStatus: FinancialStatuses.toApi(o.financialStatus),
    salesLedger: refs.salesLedger !== undefined ? refs.salesLedger : o.salesLedgerId,
    notes: o.notes,
    createdAt: o.createdAt,
    updatedAt: o.updatedAt,
  });
}

/** Add the legacy virtuals (computed from whatever fields `body` has) and the `id` alias. */
export function withOrderVirtuals(body: JsonObject): JsonObject {
  const v = orderVirtuals(body);
  return { ...body, ...v, id: body._id };
}

export function serializeOrder(o: OrderDoc, refs: OrderRefs = {}): JsonObject {
  return withOrderVirtuals(orderBody(o, refs));
}

/** Legacy populate of an order with a field selection (e.g. inside an invoice). */
export function orderRef(o: OrderDoc, fields: readonly string[]): JsonObject {
  return withOrderVirtuals(pick(orderBody(o), fields));
}

// ───────────────────────────── Invoices ─────────────────────────────

export type InvoiceRow = Invoice & { items: Array<InvoiceItem & { product?: Product | null }> };

export const INVOICE_ITEMS = { items: { orderBy: { position: 'asc' } } } as const;

export interface InvoiceRefs {
  order?: JsonObject | null;
  salesLedger?: JsonObject | null;
  customer?: JsonObject | null;
  populateProducts?: boolean;
}

/** Invoice JSON (this model had no virtuals). */
export function serializeInvoice(i: InvoiceRow, refs: InvoiceRefs = {}): JsonObject {
  return compact({
    _id: i.id,
    invoiceNumber: i.invoiceNumber,
    order: refs.order !== undefined ? refs.order : i.orderId,
    salesLedger: refs.salesLedger !== undefined ? refs.salesLedger : i.salesLedgerId,
    customer: refs.customer !== undefined ? refs.customer : i.customerId,
    type: InvoiceTypes.toApi(i.type),
    items: i.items.map((it) =>
      compact({
        product: refs.populateProducts
          ? productRef(it.product, ['productName', 'productId', 'productSKU'])
          : it.productId,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        totalPrice: it.totalPrice,
        _id: it.id,
      }),
    ),
    subtotal: i.subtotal,
    taxRate: i.taxRate,
    tax: i.tax,
    deliveryCost: i.deliveryCost,
    totalAmount: i.totalAmount,
    status: InvoiceStatuses.toApi(i.status),
    issueDate: i.issueDate,
    dueDate: i.dueDate,
    notes: i.notes,
    termsAndConditions: i.termsAndConditions,
    createdAt: i.createdAt,
    updatedAt: i.updatedAt,
  });
}

/**
 * Invoice totals (legacy pre-validate): line total = qty × price; subtotal = Σ lines;
 * tax = subtotal × rate%; total = subtotal + tax + delivery cost.
 */
export function invoiceTotals(
  items: ReadonlyArray<{ quantity: number; unitPrice: number }>,
  taxRate: number,
  deliveryCost: number,
) {
  const lines = items.map((it) => round2(it.quantity * it.unitPrice));
  const subtotal = round2(lines.reduce((s, x) => s + x, 0));
  const tax = round2((subtotal * (taxRate || 0)) / 100);
  return { lines, subtotal, tax, totalAmount: round2(subtotal + tax + (deliveryCost || 0)) };
}
