import { Injectable, Optional } from '@nestjs/common';
import { currentCompanyId } from '../../common/context/request-context';
import { PaymentModes } from '../../common/enums';
import { BadRequestError, NotFoundError } from '../../common/errors/app-errors';
import { withUniqueGuard } from '../../common/errors/prisma-errors';
import type { JsonObject } from '../../common/serialization/json';
import { round2 } from '../../common/utils/math';
import { newObjectId } from '../../common/utils/object-id';
import { RecordValidator, validateList } from '../../common/validation/record-validator';
import { lockPurchaseLedger } from '../../database/locks';
import { PrismaService, type Tx } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { PaymentDto } from '../orders/order.dto';
import type { CreatePurchaseLedgerDto, PurchaseItemDto, PurchasePaymentDto, SupplierSnapshotDto } from './ledger.dto';
import { PURCHASE_LEDGER_INCLUDE, purchaseLedgerTotals, serializePurchaseLedger } from './purchase-ledger.rules';

@Injectable()
export class PurchaseLedgersService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly audit?: AuditService,
  ) {}

  /** Audit a payable event in the same transaction as the change. */
  private async log(tx: Tx, action: string, id: string, metadata: Record<string, unknown>): Promise<void> {
    await this.audit?.record(
      { action, entityType: 'PurchaseLedger', entityId: id, companyId: currentCompanyId() ?? null, metadata },
      tx,
    );
  }

  /** Earliest due first. */
  async list(): Promise<JsonObject> {
    const rows = await this.prisma.purchaseLedger.findMany({
      include: PURCHASE_LEDGER_INCLUDE,
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });
    return { success: true, ledgers: rows.map(serializePurchaseLedger) };
  }

  /** One payable with its GRN populated. */
  async get(id: string): Promise<JsonObject> {
    const row = await this.prisma.purchaseLedger.findUnique({
      where: { id },
      include: { ...PURCHASE_LEDGER_INCLUDE, grn: { include: { purchaseLedger: { select: { id: true } } } } },
    });
    if (!row) throw new NotFoundError('Purchase ledger not found');
    return { success: true, ledger: serializePurchaseLedger(row) };
  }

  /** Pay a supplier (part or full). */
  async addPayment(id: string, p: PaymentDto): Promise<JsonObject> {
    const ledger = await this.prisma.transaction(async (tx) => {
      await lockPurchaseLedger(tx, id);
      const row = await tx.purchaseLedger.findUnique({ where: { id }, include: PURCHASE_LEDGER_INCLUDE });
      if (!row) throw new NotFoundError('Purchase ledger not found');
      const amount = round2(p.amount);
      if (!(amount > 0)) throw new BadRequestError('Payment amount must be greater than 0');
      if (!p.mode) throw new BadRequestError('Payment mode is required');
      const { balance } = purchaseLedgerTotals(row.totalAmount, row.paidPayments);
      if (amount > balance + 0.5) throw new BadRequestError(`Payment ₹${amount} is more than the balance ₹${balance}`);
      const mode = PaymentModes.fromApi(p.mode);
      if (!mode)
        throw new BadRequestError(PaymentModes.choiceMessage, {
          [`paidPayments.${row.paidPayments.length}.mode`]: PaymentModes.choiceMessage,
        });
      const payments = [...row.paidPayments, { amount }];
      const date = p.date || new Date();
      await tx.purchasePayment.create({
        data: {
          purchaseLedgerId: id,
          amount,
          mode,
          transactionId: p.transactionId || '',
          date,
          notes: p.notes || '',
          position: row.paidPayments.length,
        },
      });
      const after = purchaseLedgerTotals(row.totalAmount, payments);
      await this.log(tx, 'purchase_ledger.payment_recorded', id, {
        purchaseRef: row.purchaseRef,
        supplierName: row.supplierName,
        amount,
        mode: p.mode,
        date,
        transactionId: p.transactionId || '',
        balanceBefore: balance,
        balanceAfter: after.balance,
      });
      return tx.purchaseLedger.update({
        where: { id },
        data: { status: after.status },
        include: PURCHASE_LEDGER_INCLUDE,
      });
    });
    return {
      success: true,
      message: `Payment of ₹${round2(p.amount)} recorded for ${ledger.supplierName}`,
      ledger: serializePurchaseLedger(ledger),
    };
  }

  /** Manual payable (e.g. services). Status follows the payments, as before. */
  async create(d: CreatePurchaseLedgerDto): Promise<JsonObject> {
    const v = new RecordValidator(d);
    const supplier: SupplierSnapshotDto = d.supplier ?? {};
    const data = {
      id: newObjectId(),
      purchaseRef: v.requiredString('purchaseRef'),
      supplierId: d.supplierId ?? null,
      supplierName: supplier.name || (v.fail('supplier.name', 'Path `supplier.name` is required.', 'required'), ''),
      supplierContactPerson: supplier.contactPerson ?? null,
      supplierPhone: supplier.phone ?? null,
      supplierEmail: supplier.email ?? null,
      supplierGstNumber: supplier.gstNumber ?? null,
      grnId: d.grn ?? null,
      supplierInvoiceNumber: v.optionalString('supplierInvoiceNumber'),
      totalAmount: v.requiredNumber('totalAmount', undefined, { min: 0 }),
      purchaseDate: d.purchaseDate ?? new Date(),
      dueDate: v.requiredDate('dueDate'),
    };
    const payments = validateList(
      v,
      'paidPayments',
      d.paidPayments,
      (pv: RecordValidator<PurchasePaymentDto>, p, position) => ({
        amount: pv.requiredNumber('amount', undefined, { min: 0.01 }),
        transactionId: p.transactionId ?? '',
        date: p.date ?? new Date(),
        mode: pv.requiredEnum('mode', PaymentModes),
        notes: p.notes ?? null,
        position,
      }),
    );
    const items = validateList(v, 'items', d.items, (_iv: RecordValidator<PurchaseItemDto>, it, position) => ({
      materialCode: it.materialCode ?? null,
      materialName: it.materialName ?? null,
      quantity: it.quantity ?? null,
      unitPrice: it.unitPrice ?? null,
      totalPrice: it.totalPrice ?? null,
      position,
    }));
    v.finish();
    const row = await withUniqueGuard(data, () =>
      this.prisma.transaction(async (tx) => {
        const created = await tx.purchaseLedger.create({
          data: {
            ...data,
            status: purchaseLedgerTotals(data.totalAmount, payments).status,
            paidPayments: { create: payments },
            items: { create: items },
          },
          include: PURCHASE_LEDGER_INCLUDE,
        });
        await this.log(tx, 'purchase_ledger.created', created.id, {
          purchaseRef: data.purchaseRef,
          supplierName: data.supplierName,
          supplierInvoiceNumber: data.supplierInvoiceNumber,
          totalAmount: data.totalAmount,
          paid: round2(payments.reduce((sum, x) => sum + x.amount, 0)),
          dueDate: data.dueDate,
        });
        return created;
      }),
    );
    return { success: true, ledger: serializePurchaseLedger(row) };
  }
}
