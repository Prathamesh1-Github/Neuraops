import { InvoiceStatuses, LedgerStatuses, PaymentModes } from '../../common/enums';
import {
  DateField,
  EnumField,
  IdField,
  NestedArrayField,
  NestedField,
  NumberField,
  StringField,
} from '../../common/validation/fields';
import { PaymentDto } from '../orders/order.dto';

/** PUT /financial/{sales,purchase}-ledger/:id — the payment may be sent as `{ payment: {...} }` or flat. */
export class LedgerPaymentDto extends PaymentDto {
  @NestedField(() => PaymentDto) payment?: PaymentDto | null;
}

export class SupplierSnapshotDto {
  @StringField({}) name?: string | null;
  @StringField({}) contactPerson?: string | null;
  @StringField({}) phone?: string | null;
  @StringField({}) email?: string | null;
  @StringField({}) gstNumber?: string | null;
}

export class PurchasePaymentDto {
  @NumberField() amount?: number | null;
  @StringField({}) transactionId?: string | null;
  @DateField() date?: Date | null;
  @EnumField(PaymentModes) mode?: string | null;
  @StringField({}) notes?: string | null;
}

export class PurchaseItemDto {
  @StringField({}) materialCode?: string | null;
  @StringField({}) materialName?: string | null;
  @NumberField() quantity?: number | null;
  @NumberField() unitPrice?: number | null;
  @NumberField() totalPrice?: number | null;
}

/** POST /financial/purchase-ledger — manual payable (e.g. services); GRNs create these automatically. */
export class CreatePurchaseLedgerDto {
  @StringField({}) purchaseRef?: string | null;
  @IdField() supplierId?: string | null;
  @NestedField(() => SupplierSnapshotDto) supplier?: SupplierSnapshotDto | null;
  @IdField({ description: 'Related GRN id' }) grn?: string | null;
  @StringField({}) supplierInvoiceNumber?: string | null;
  @NumberField() totalAmount?: number | null;
  @NestedArrayField(() => PurchasePaymentDto) paidPayments?: PurchasePaymentDto[] | null;
  @EnumField(LedgerStatuses, { description: 'Recalculated from payments' }) status?: string | null;
  @DateField() purchaseDate?: Date | null;
  @DateField() dueDate?: Date | null;
  @NestedArrayField(() => PurchaseItemDto) items?: PurchaseItemDto[] | null;
}

export class InvoiceStatusDto {
  @EnumField(InvoiceStatuses, { strict: true }) status?: string | null;
}
