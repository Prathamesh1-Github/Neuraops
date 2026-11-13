import { CreditNoteReasons, CreditNoteStatuses, PaymentModes } from '../../common/enums';
import {
  BooleanField,
  DateField,
  EnumField,
  IdField,
  NestedArrayField,
  NestedField,
  NumberField,
  StringField,
} from '../../common/validation/fields';

export class AdvancePaymentDto {
  @NumberField() amount?: number | null;
  @DateField() date?: Date | null;
  @StringField({}) transactionId?: string | null;
  @EnumField(PaymentModes) mode?: string | null;
}

export class PaymentTermsDto {
  @NumberField({ description: 'Days after delivery; defaults to the customer’s credit days' }) creditPeriod?:
    number | null;
  @BooleanField() advanceRequired?: boolean | null;
  @NumberField({ description: '%' }) advancePercentage?: number | null;
}

/** POST /orders. Order number, totals, ledger and financial status are calculated. */
export class CreateOrderDto {
  @IdField() customerId?: string | null;
  @IdField() productId?: string | null;
  @NumberField() quantityOrdered?: number | null;
  @DateField() orderDate?: Date | null;
  @DateField() deliveryDate?: Date | null;
  @NumberField({ description: '₹ per unit, ex-GST' }) sellingPrice?: number | null;
  @NumberField({ description: '% (0–28), default 18' }) gstRate?: number | null;
  @NumberField() deliveryCost?: number | null;
  @DateField() orderCompletionDate?: Date | null;
  @NestedField(() => AdvancePaymentDto) advancePayment?: AdvancePaymentDto | null;
  @NestedField(() => PaymentTermsDto) paymentTerms?: PaymentTermsDto | null;
  @StringField() notes?: string | null;
}

export class PaymentDto {
  @NumberField() amount?: number | null;
  @EnumField(PaymentModes) mode?: string | null;
  @StringField({}) transactionId?: string | null;
  @DateField() date?: Date | null;
  @StringField({}) notes?: string | null;
}

export class CreditNoteDto {
  @NumberField() amount?: number | null;
  @EnumField(CreditNoteReasons) reason?: string | null;
  @EnumField(CreditNoteStatuses, { description: 'Default Adjusted' }) status?: string | null;
  @DateField() date?: Date | null;
  @StringField({}) notes?: string | null;
}

export class DeliverDto {
  @NumberField({ description: 'Units to deliver now' }) quantityDelivered?: number | null;
  @NumberField({ description: 'Alias of quantityDelivered' }) quantity?: number | null;
}

export class CancelOrderDto {
  @StringField({}) notes?: string | null;
}

export class BulkUpdateLineDto {
  @IdField({ description: 'Order id' }) id?: string | null;
  @NumberField() quantityDelivered?: number | null;
  @NestedField(() => PaymentDto) payment?: PaymentDto | null;
  @NestedField(() => CreditNoteDto) creditNote?: CreditNoteDto | null;
}

export class BulkDeliverDto {
  @NestedArrayField(() => BulkUpdateLineDto, {
    description: 'Applied in one transaction: if any line fails, nothing is saved',
  })
  updates?: BulkUpdateLineDto[] | null;
}
