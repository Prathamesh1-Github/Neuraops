import { Injectable, Optional } from '@nestjs/common';
import { CreditNoteReasons, CreditNoteStatuses, OrderStatuses, PaymentModes } from '../../common/enums';
import { BadRequestError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import { currentCompanyId } from '../../common/context/request-context';
import { assertObjectId } from '../../common/pipes/object-id.pipe';
import { addDays, startOfDay } from '../../common/utils/dates';
import { round2 } from '../../common/utils/math';
import { newObjectId } from '../../common/utils/object-id';
import { lockOrder, lockPackagingMaterials, lockProducts } from '../../database/locks';
import { nextInvoiceNumber, nextNumber } from '../../database/numbering';
import type { Tx } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { recordMovements, type MovementInput } from '../inventory/stock-ledger';
import type { CreateOrderDto, CreditNoteDto, PaymentDto } from './order.dto';
import {
  applyOrderRules,
  INVOICE_ITEMS,
  invoiceTotals,
  ledgerFromRow,
  ledgerTotals,
  ORDER_INCLUDE,
  orderFromRow,
  SALES_LEDGER_INCLUDE,
  totalsOf,
  type InvoiceRow,
  type OrderDoc,
  type SalesLedgerDoc,
} from './order.model';

const blank = (v: unknown) => v === undefined || v === null || v === '';

/**
 * Order lifecycle with its financial side effects (port of the legacy services/orderFinance.js).
 * Every method runs inside the caller's transaction and locks the order row it changes.
 */
@Injectable()
export class OrderFinanceService {
  /** Optional so scripts (seed) can construct the service without an audit trail. */
  constructor(@Optional() private readonly audit?: AuditService) {}

  // ── persistence ──

  async loadOrder(tx: Tx, id: string): Promise<OrderDoc | null> {
    await lockOrder(tx, id);
    const row = await tx.order.findUnique({ where: { id }, include: ORDER_INCLUDE });
    return row ? orderFromRow(row) : null;
  }

  /** Validate with the order rules, then write scalars and any newly added lines. */
  async saveOrder(tx: Tx, o: OrderDoc, isNew = false): Promise<void> {
    applyOrderRules(o);
    const data = {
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
      advanceAmount: o.advance.amount,
      advanceDate: o.advance.date,
      advanceTransactionId: o.advance.transactionId,
      advanceMode: o.advance.mode,
      creditPeriod: o.paymentTerms.creditPeriod,
      advanceRequired: o.paymentTerms.advanceRequired,
      advancePercentage: o.paymentTerms.advancePercentage,
      notes: o.notes,
    };
    const saved = isNew
      ? await tx.order.create({ data: { id: o.id, ...data } })
      : await tx.order.update({ where: { id: o.id }, data });
    o.createdAt = saved.createdAt;
    o.updatedAt = saved.updatedAt;

    const added = <T extends { isNew?: boolean }>(list: T[]) =>
      list.map((x, position) => ({ x, position })).filter(({ x }) => x.isNew);
    const deliveries = added(o.deliveries);
    const payments = added(o.payments);
    const notes = added(o.creditNotes);
    if (deliveries.length) {
      await tx.orderDelivery.createMany({
        data: deliveries.map(({ x, position }) => ({
          id: x.id,
          orderId: o.id,
          date: x.date,
          quantity: x.quantity,
          invoiceId: x.invoiceId,
          position,
        })),
      });
    }
    if (payments.length) {
      await tx.orderPayment.createMany({
        data: payments.map(({ x, position }) => ({
          id: x.id,
          orderId: o.id,
          amount: x.amount,
          date: x.date,
          transactionId: x.transactionId,
          mode: x.mode,
          notes: x.notes,
          position,
        })),
      });
    }
    if (notes.length) {
      await tx.orderCreditNote.createMany({
        data: notes.map(({ x, position }) => ({
          id: x.id,
          orderId: o.id,
          amount: x.amount,
          reason: x.reason,
          adjustmentOrderId: x.adjustmentOrderId,
          date: x.date,
          status: x.status,
          notes: x.notes,
          position,
        })),
      });
    }
    for (const list of [o.deliveries, o.payments, o.creditNotes] as Array<Array<{ isNew?: boolean }>>)
      for (const x of list) delete x.isNew;
  }

  async loadLedger(tx: Tx, id: string | null): Promise<SalesLedgerDoc | null> {
    if (!id) return null;
    const row = await tx.salesLedger.findUnique({ where: { id }, include: SALES_LEDGER_INCLUDE });
    return row ? ledgerFromRow(row) : null;
  }

  /** Ledger status always reflects its balance (legacy pre-save hook). */
  async saveLedger(tx: Tx, l: SalesLedgerDoc, isNew = false): Promise<void> {
    l.status = ledgerTotals(l).paymentStatus;
    const data = {
      orderId: l.orderId,
      customerId: l.customerId,
      totalAmount: l.totalAmount,
      status: l.status,
      dueDate: l.dueDate,
    };
    const saved = isNew
      ? await tx.salesLedger.create({ data: { id: l.id, ...data } })
      : await tx.salesLedger.update({ where: { id: l.id }, data });
    l.createdAt = saved.createdAt;
    l.updatedAt = saved.updatedAt;
    const payments = l.receivedPayments.map((x, position) => ({ x, position })).filter(({ x }) => x.isNew);
    const adjustments = l.adjustments.map((x, position) => ({ x, position })).filter(({ x }) => x.isNew);
    if (payments.length) {
      await tx.salesLedgerPayment.createMany({
        data: payments.map(({ x, position }) => ({
          id: x.id,
          salesLedgerId: l.id,
          amount: x.amount,
          transactionId: x.transactionId,
          date: x.date,
          mode: x.mode,
          notes: x.notes,
          position,
        })),
      });
    }
    if (adjustments.length) {
      await tx.salesLedgerAdjustment.createMany({
        data: adjustments.map(({ x, position }) => ({
          id: x.id,
          salesLedgerId: l.id,
          amount: x.amount,
          reason: x.reason,
          date: x.date,
          notes: x.notes,
          position,
        })),
      });
    }
    for (const x of [...l.receivedPayments, ...l.adjustments]) delete x.isNew;
  }

  /** Keep ledger totals equal to the order's value. */
  private async syncLedger(tx: Tx, o: OrderDoc): Promise<void> {
    const ledger = await this.loadLedger(tx, o.salesLedgerId);
    if (!ledger) return;
    const t = totalsOf(o);
    ledger.totalAmount = t.totalOrderValue;
    ledger.dueDate = t.paymentDueDate ?? ledger.dueDate;
    await this.saveLedger(tx, ledger);
  }

  private async markInvoicesPaidIfSettled(tx: Tx, o: OrderDoc): Promise<void> {
    if (totalsOf(o).pendingAmount <= 0.5) {
      await tx.invoice.updateMany({ where: { orderId: o.id, status: 'ISSUED' }, data: { status: 'PAID' } });
    }
  }

  private async requireOrder(tx: Tx, id: string): Promise<OrderDoc> {
    const order = await this.loadOrder(tx, assertObjectId(id));
    if (!order) throw new NotFoundError('Order not found');
    return order;
  }

  // ── operations ──

  async createOrder(tx: Tx, data: CreateOrderDto): Promise<{ order: OrderDoc; ledger: SalesLedgerDoc }> {
    const customerId = assertObjectId(data.customerId ?? '', '_id');
    const productId = assertObjectId(data.productId ?? '', '_id');
    const customer = await tx.businessCustomer.findUnique({ where: { id: customerId } });
    const product = await tx.product.findUnique({ where: { id: productId } });
    if (!customer) throw new BadRequestError('Selected customer does not exist');
    if (!product) throw new BadRequestError('Selected product does not exist');

    const year = new Date(data.orderDate || Date.now()).getFullYear();
    const orderNumber = await nextNumber(tx, 'order', `SO-${year}-`, 4);
    const adv = data.advancePayment && Number(data.advancePayment.amount) > 0 ? data.advancePayment : undefined;
    const advanceMode = (adv?.mode ? PaymentModes.fromApi(adv.mode) : null) ?? null;
    if (adv?.mode && !advanceMode)
      throw new ValidationFailedError({ 'advancePayment.mode': PaymentModes.choiceMessage });

    const now = new Date();
    const terms = data.paymentTerms ?? {};
    const order: OrderDoc = {
      id: newObjectId(),
      orderNumber,
      customerId,
      productId,
      quantityOrdered: data.quantityOrdered ?? NaN,
      quantityDelivered: 0,
      remainingQuantity: 0,
      orderDate: data.orderDate ?? now,
      deliveryDate: data.deliveryDate ?? new Date(NaN),
      sellingPrice: data.sellingPrice ?? NaN,
      gstRate: data.gstRate ?? 18,
      deliveryCost: data.deliveryCost ?? 0,
      orderCompletionDate: data.orderCompletionDate ?? null,
      status: 'IN_PROGRESS',
      financialStatus: 'PENDING',
      advance: adv
        ? {
            amount: adv.amount ?? 0,
            date: adv.date || now,
            transactionId: adv.transactionId ?? null,
            mode: advanceMode,
          }
        : { amount: 0, date: null, transactionId: null, mode: null },
      paymentTerms: {
        // Default the credit period to the customer's agreed terms when the form didn't set one.
        creditPeriod: blank(terms.creditPeriod) ? customer.creditDays || 0 : terms.creditPeriod,
        advanceRequired: terms.advanceRequired ?? false,
        advancePercentage: terms.advancePercentage ?? 0,
      },
      notes: data.notes ?? null,
      salesLedgerId: null,
      createdAt: now,
      updatedAt: now,
      deliveries: [],
      payments: [],
      creditNotes: [],
    };
    // Checked on creation only, so older records are never blocked from being delivered.
    if (startOfDay(order.deliveryDate) < startOfDay(order.orderDate))
      throw new ValidationFailedError({ deliveryDate: 'Delivery date cannot be before the order date' });
    applyOrderRules(order); // validate before anything is written (legacy order.validate())

    const t = totalsOf(order);
    if (adv && !advanceMode) throw new ValidationFailedError({ 'receivedPayments.0.mode': 'Path `mode` is required.' });
    const ledger: SalesLedgerDoc = {
      id: newObjectId(),
      orderId: order.id,
      customerId,
      totalAmount: t.totalOrderValue,
      status: 'PENDING',
      dueDate: t.paymentDueDate ?? now,
      createdAt: now,
      updatedAt: now,
      receivedPayments: adv
        ? [
            {
              id: newObjectId(),
              amount: adv.amount ?? 0,
              transactionId: adv.transactionId || '',
              date: adv.date || new Date(),
              mode: advanceMode!,
              notes: 'Advance payment',
              isNew: true,
            },
          ]
        : [],
      adjustments: [],
    };
    order.salesLedgerId = ledger.id;
    await this.saveOrder(tx, order, true);
    await this.saveLedger(tx, ledger, true);
    await this.log(tx, 'order.created', order, {
      customerId,
      productId,
      quantityOrdered: order.quantityOrdered,
      sellingPrice: order.sellingPrice,
      gstRate: order.gstRate,
      deliveryCost: order.deliveryCost,
      totalOrderValue: t.totalOrderValue,
      advance: order.advance.amount,
    });
    return { order, ledger };
  }

  async recordPayment(
    tx: Tx,
    orderId: string,
    payment: PaymentDto,
  ): Promise<{ order: OrderDoc; ledger: SalesLedgerDoc | null }> {
    const order = await this.requireOrder(tx, orderId);
    const amount = round2(payment.amount);
    if (!(amount > 0)) throw new BadRequestError('Payment amount must be greater than 0');
    if (!payment.mode) throw new BadRequestError('Payment mode is required');
    const pending = totalsOf(order).pendingAmount;
    if (amount > pending + 0.5) {
      throw new BadRequestError(
        `Payment ₹${amount} is more than the pending amount ₹${pending} on ${order.orderNumber}`,
      );
    }
    const mode = PaymentModes.fromApi(payment.mode);
    if (!mode)
      throw new ValidationFailedError({ [`payments.${order.payments.length}.mode`]: PaymentModes.choiceMessage });
    const date = payment.date || new Date();
    const transactionId = payment.transactionId || '';
    const notes = payment.notes || '';

    order.payments.push({ id: newObjectId(), amount, date, transactionId, mode, notes, isNew: true });
    await this.saveOrder(tx, order);
    const ledger = await this.loadLedger(tx, order.salesLedgerId);
    if (ledger) {
      ledger.receivedPayments.push({ id: newObjectId(), amount, date, transactionId, mode, notes, isNew: true });
      await this.saveLedger(tx, ledger);
    }
    await this.markInvoicesPaidIfSettled(tx, order);
    await this.log(tx, 'order.payment_recorded', order, {
      amount,
      mode: payment.mode,
      date,
      transactionId,
      pendingBefore: pending,
      pendingAfter: totalsOf(order).pendingAmount,
    });
    return { order, ledger };
  }

  /** Audit an order event in the same transaction as the change. */
  private async log(tx: Tx, action: string, order: OrderDoc, metadata: Record<string, unknown>): Promise<void> {
    await this.audit?.record(
      {
        action,
        entityType: 'Order',
        entityId: order.id,
        companyId: currentCompanyId() ?? null,
        metadata: { orderNumber: order.orderNumber, ...metadata },
      },
      tx,
    );
  }

  async addCreditNote(
    tx: Tx,
    orderId: string,
    note: CreditNoteDto,
  ): Promise<{ order: OrderDoc; ledger: SalesLedgerDoc | null }> {
    const order = await this.requireOrder(tx, orderId);
    const amount = round2(note.amount);
    if (!(amount > 0)) throw new BadRequestError('Credit note amount must be greater than 0');
    if (!note.reason) throw new BadRequestError('Credit note reason is required');
    const index = order.creditNotes.length;
    const reason = CreditNoteReasons.fromApi(note.reason);
    const status = note.status ? CreditNoteStatuses.fromApi(note.status) : 'ADJUSTED';
    if (!reason) throw new ValidationFailedError({ [`creditNotes.${index}.reason`]: CreditNoteReasons.choiceMessage });
    if (!status) throw new ValidationFailedError({ [`creditNotes.${index}.status`]: CreditNoteStatuses.choiceMessage });
    // A refunded credit note is money paid back: it reduces what was received, not what is owed,
    // so it is limited by the payments not yet refunded (and works on a fully paid order).
    // Any other credit note reduces what is owed and is limited by the pending amount.
    const refunded = status === 'REFUNDED';
    const t = totalsOf(order);
    if (refunded) {
      const alreadyRefunded = order.creditNotes
        .filter((n) => n.status === 'REFUNDED')
        .reduce((s, n) => s + n.amount, 0);
      const refundable = round2(t.totalPaidAmount - alreadyRefunded);
      if (amount > refundable + 0.5)
        throw new BadRequestError(`Refund ₹${amount} is more than the ₹${refundable} received and not yet refunded`);
    } else if (amount > t.pendingAmount + 0.5) {
      throw new BadRequestError(`Credit note ₹${amount} is more than the pending amount ₹${t.pendingAmount}`);
    }
    const date = note.date || new Date();

    order.creditNotes.push({
      id: newObjectId(),
      amount,
      reason,
      adjustmentOrderId: null,
      date,
      status,
      notes: note.notes || '',
      isNew: true,
    });
    await this.saveOrder(tx, order);
    const ledger = await this.loadLedger(tx, order.salesLedgerId);
    // Keep the ledger balance equal to the order's pending amount: the order leaves refunded notes out
    // of its credits, so the ledger must not book them as an adjustment either.
    if (ledger && !refunded) {
      ledger.adjustments.push({
        id: newObjectId(),
        amount,
        reason: note.reason,
        date: note.date || new Date(),
        notes: note.notes || '',
        isNew: true,
      });
      await this.saveLedger(tx, ledger);
    }
    await this.markInvoicesPaidIfSettled(tx, order);
    await this.audit?.record(
      {
        action: 'order.credit_note_added',
        entityType: 'Order',
        entityId: order.id,
        companyId: currentCompanyId() ?? null,
        metadata: {
          orderNumber: order.orderNumber,
          amount,
          reason: note.reason,
          status: CreditNoteStatuses.toApi(status),
        },
      },
      tx,
    );
    return { order, ledger };
  }

  /**
   * Deliver `quantity` units: check stock, reduce finished goods and packaging (whole packages),
   * raise a tax invoice (delivery charge on the final one), update the order and its ledger.
   */
  async deliver(
    tx: Tx,
    orderId: string,
    quantity: unknown,
    date: Date = new Date(),
  ): Promise<{ order: OrderDoc; invoice: InvoiceRow }> {
    const qty = Number(quantity);
    // Finished goods are counted in whole units; a fractional quantity used to be floored silently.
    if (Number.isFinite(qty) && !Number.isInteger(qty))
      throw new BadRequestError('Delivery quantity must be a whole number of units');
    const order = await this.requireOrder(tx, orderId);
    if (order.status !== 'IN_PROGRESS') {
      throw new BadRequestError(
        `${order.orderNumber} is ${OrderStatuses.toApi(order.status).toLowerCase()} and cannot be delivered`,
      );
    }
    if (!(qty > 0)) throw new BadRequestError('Delivery quantity must be at least 1');
    if (qty > order.remainingQuantity) {
      throw new BadRequestError(`${order.orderNumber}: only ${order.remainingQuantity} units remain to deliver`);
    }

    await lockProducts(tx, [order.productId]);
    const product = await tx.product.findUnique({ where: { id: order.productId } });
    if (!product) throw new BadRequestError('The product on this order no longer exists');
    if (product.currentStock < qty) {
      throw new BadRequestError(
        `${order.orderNumber}: not enough ${product.productName} in stock (${product.currentStock} available, ${qty} needed)`,
      );
    }

    // Packaging: whole packages per delivery (e.g. 2,000 preforms per carton → 5,000 units uses 3 cartons).
    const packaging = await tx.packagingMaterial.findMany({
      where: { productsUsedFor: { some: { productId: order.productId } } },
      include: { productsUsedFor: { where: { productId: order.productId }, orderBy: { position: 'asc' }, take: 1 } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    await lockPackagingMaterials(tx, packaging.map((p) => p.id).sort());
    const movements: MovementInput[] = [];
    for (const mat of packaging) {
      const fresh = await tx.packagingMaterial.findUniqueOrThrow({ where: { id: mat.id } });
      const needed = Math.ceil(qty / mat.productsUsedFor[0].unitsPerPackage);
      if (fresh.currentStockLevel < needed) {
        throw new BadRequestError(
          `${order.orderNumber}: not enough ${fresh.rawMaterialName} (${fresh.currentStockLevel} available, ${needed} needed). Record a stock intake first.`,
        );
      }
      await tx.packagingMaterial.update({
        where: { id: mat.id },
        data: { currentStockLevel: round2(fresh.currentStockLevel - needed) },
      });
      movements.push({
        itemType: 'PACKAGING',
        itemId: fresh.id,
        itemCode: fresh.rawMaterialCode,
        itemName: fresh.rawMaterialName,
        movementType: 'DELIVERY',
        quantity: -needed,
        balanceAfter: round2(fresh.currentStockLevel - needed),
        unitValue: fresh.pricePerUnit,
        reason: `Packing ${qty} ${product.productName}`,
      });
    }
    await tx.product.update({ where: { id: product.id }, data: { currentStock: product.currentStock - qty } });
    movements.push({
      itemType: 'PRODUCT',
      itemId: product.id,
      itemCode: product.productId,
      itemName: product.productName,
      movementType: 'DELIVERY',
      quantity: -qty,
      balanceAfter: product.currentStock - qty,
      unitValue: product.totalProductionCost,
      reason: `${order.orderNumber}`,
    });

    if (!order.salesLedgerId) throw new ValidationFailedError({ salesLedger: 'Path `salesLedger` is required.' });
    const isFinal = qty === order.remainingQuantity;
    const invoiceNumber = await nextInvoiceNumber(tx, new Date(date));
    const deliveryCost = isFinal ? order.deliveryCost : 0;
    const totals = invoiceTotals([{ quantity: qty, unitPrice: order.sellingPrice }], order.gstRate, deliveryCost);
    const invoice = await tx.invoice.create({
      data: {
        id: newObjectId(),
        invoiceNumber,
        orderId: order.id,
        salesLedgerId: order.salesLedgerId,
        customerId: order.customerId,
        type: isFinal ? 'FINAL' : 'PARTIAL',
        subtotal: totals.subtotal,
        taxRate: order.gstRate,
        tax: totals.tax,
        deliveryCost,
        totalAmount: totals.totalAmount,
        issueDate: date,
        dueDate: addDays(date, order.paymentTerms.creditPeriod || 0),
        items: {
          create: [
            {
              productId: order.productId,
              quantity: qty,
              unitPrice: order.sellingPrice,
              totalPrice: totals.lines[0],
              position: 0,
            },
          ],
        },
      },
      include: INVOICE_ITEMS,
    });

    await recordMovements(
      tx,
      movements.map((m) => ({
        ...m,
        referenceType: 'Invoice',
        referenceId: invoice.id,
        referenceNumber: invoiceNumber,
        occurredAt: date,
      })),
    );
    order.quantityDelivered += qty;
    order.deliveries.push({ id: newObjectId(), date, quantity: qty, invoiceId: invoice.id, isNew: true });
    if (isFinal) order.orderCompletionDate = date;
    await this.saveOrder(tx, order);
    await this.syncLedger(tx, order);
    await this.markInvoicesPaidIfSettled(tx, order);
    await this.log(tx, 'order.delivered', order, {
      quantity: qty,
      final: isFinal,
      invoiceId: invoice.id,
      invoiceNumber,
      subtotal: totals.subtotal,
      tax: totals.tax,
      deliveryCost,
      invoiceTotal: totals.totalAmount,
    });
    const fresh = await tx.invoice.findUniqueOrThrow({ where: { id: invoice.id }, include: INVOICE_ITEMS });
    return { order, invoice: fresh };
  }

  /** Cancel the undelivered part of an order and credit its value back to the customer. */
  async cancel(tx: Tx, orderId: string, notes?: string | null): Promise<{ order: OrderDoc }> {
    const order = await this.requireOrder(tx, orderId);
    if (order.status !== 'IN_PROGRESS') {
      throw new BadRequestError(`${order.orderNumber} is already ${OrderStatuses.toApi(order.status).toLowerCase()}`);
    }
    const undelivered = order.remainingQuantity;
    const credit = round2(
      undelivered * order.sellingPrice * (1 + (order.gstRate || 0) / 100) + (order.deliveryCost || 0),
    );
    order.status = order.quantityDelivered > 0 ? 'PARTIALLY_CANCELLED' : 'FULLY_CANCELLED';
    order.remainingQuantity = 0;
    order.orderCompletionDate = new Date();
    if (credit > 0) {
      order.creditNotes.push({
        id: newObjectId(),
        amount: credit,
        reason: 'CANCELLATION',
        adjustmentOrderId: null,
        date: new Date(),
        status: 'ADJUSTED',
        notes: notes || `Cancelled ${undelivered} undelivered units`,
        isNew: true,
      });
    }
    await this.saveOrder(tx, order);
    const ledger = await this.loadLedger(tx, order.salesLedgerId);
    if (ledger && credit > 0) {
      ledger.adjustments.push({
        id: newObjectId(),
        amount: credit,
        reason: 'Cancellation',
        date: new Date(),
        notes: notes || '',
        isNew: true,
      });
      await this.saveLedger(tx, ledger);
    }
    await this.audit?.record(
      {
        action: 'order.cancelled',
        entityType: 'Order',
        entityId: order.id,
        companyId: currentCompanyId() ?? null,
        metadata: {
          orderNumber: order.orderNumber,
          status: OrderStatuses.toApi(order.status),
          undeliveredUnits: undelivered,
          credit,
          notes: notes || null,
        },
      },
      tx,
    );
    return { order };
  }
}
