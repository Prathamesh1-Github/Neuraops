import { LedgerStatuses, MaterialTypes, PaymentModes, Uoms } from '../../common/enums';
import { compact, withVirtualId, type JsonObject } from '../../common/serialization/json';
import { round2 } from '../../common/utils/math';
import type {
  LedgerStatus,
  PurchaseLedger,
  PurchaseLedgerItem,
  PurchasePayment,
  StockIntake,
} from '../../generated/prisma/client';

export type StockIntakeRow = StockIntake & { purchaseLedger?: { id: string } | null };
export type PurchaseLedgerRow = PurchaseLedger & {
  paidPayments: PurchasePayment[];
  items: PurchaseLedgerItem[];
  grn?: StockIntakeRow | null;
};

export const PURCHASE_LEDGER_INCLUDE = {
  paidPayments: { orderBy: { position: 'asc' } },
  items: { orderBy: { position: 'asc' } },
} as const;

/** Legacy virtuals: totalPaid, balance, paymentStatus. */
export function purchaseLedgerTotals(totalAmount: number, payments: ReadonlyArray<{ amount: number }>) {
  const totalPaid = round2(payments.reduce((s, p) => s + p.amount, 0));
  const balance = round2(totalAmount - totalPaid);
  const status: LedgerStatus = balance <= 0.5 ? 'PAID' : totalPaid > 0 ? 'PARTIALLY_PAID' : 'PENDING';
  return { totalPaid, balance, status };
}

export function serializeStockIntake(g: StockIntakeRow): JsonObject {
  return compact({
    _id: g.id,
    grnNumber: g.grnNumber,
    materialType: MaterialTypes.toApi(g.materialType),
    rawMaterialId: g.rawMaterialId,
    materialName: g.materialName,
    batchNumber: g.batchNumber,
    dateReceived: g.dateReceived,
    expiryDate: g.expiryDate,
    quantityReceived: g.quantityReceived,
    unitOfMeasurement: Uoms.toApi(g.unitOfMeasurement),
    pricePerUnit: g.pricePerUnit,
    gstRate: g.gstRate,
    totalCost: g.totalCost,
    taxAmount: g.taxAmount,
    grandTotal: g.grandTotal,
    stockLocation: g.stockLocation,
    supplierName: g.supplierName,
    supplierInvoiceNumber: g.supplierInvoiceNumber,
    purchaseLedger: g.purchaseLedger?.id,
    createdAt: g.createdAt,
    updatedAt: g.updatedAt,
  });
}

/** Purchase ledger JSON with virtuals. `grn` is populated when the row includes it. */
export function serializePurchaseLedger(l: PurchaseLedgerRow): JsonObject {
  const { totalPaid, balance, status } = purchaseLedgerTotals(l.totalAmount, l.paidPayments);
  const body = compact({
    supplier: compact({
      name: l.supplierName,
      contactPerson: l.supplierContactPerson,
      phone: l.supplierPhone,
      email: l.supplierEmail,
      gstNumber: l.supplierGstNumber,
    }),
    _id: l.id,
    purchaseRef: l.purchaseRef,
    supplierId: l.supplierId,
    grn: l.grn !== undefined ? (l.grn ? serializeStockIntake(l.grn) : null) : l.grnId,
    supplierInvoiceNumber: l.supplierInvoiceNumber,
    totalAmount: l.totalAmount,
    status: LedgerStatuses.toApi(l.status),
    purchaseDate: l.purchaseDate,
    dueDate: l.dueDate,
    items: l.items.map((i) =>
      withVirtualId(
        compact({
          materialCode: i.materialCode,
          materialName: i.materialName,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
          totalPrice: i.totalPrice,
          _id: i.id,
        }),
      ),
    ),
    paidPayments: l.paidPayments.map((p) =>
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
    createdAt: l.createdAt,
    updatedAt: l.updatedAt,
  });
  return { ...body, totalPaid, balance, paymentStatus: LedgerStatuses.toApi(status), id: l.id };
}
