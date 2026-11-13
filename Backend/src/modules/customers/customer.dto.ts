import { CreditOfPayments, OrderFrequencies, PaymentTerms } from '../../common/enums';
import { EnumField, IdField, NestedArrayField, NumberField, StringField } from '../../common/validation/fields';

export class CustomerProductDto {
  @IdField({ description: 'Existing line id (kept when re-sent)' }) _id?: string | null;
  @IdField() productId?: string | null;
  @StringField({}) productName?: string | null;
  @NumberField() averageQuantity?: number | null;
}

export class CustomerDto {
  @StringField() customerName?: string | null;
  @StringField() contactPerson?: string | null;
  @StringField() phoneNumber?: string | null;
  @StringField({ trim: true, lower: true }) email?: string | null;
  @StringField() companyAddress?: string | null;
  @StringField({ trim: true, upper: true }) gstNumber?: string | null;
  @StringField({ trim: true }, { description: 'Optional; unique when set' }) fssaiNumber?: string | null;
  @StringField({ trim: true, upper: true }, { description: 'Optional; unique when set' }) cinNumber?: string | null;
  @EnumField(PaymentTerms) preferredPaymentTerms?: string | null;
  @EnumField(CreditOfPayments) creditOfPayment?: string | null;
  @NumberField({ description: 'Derived from preferredPaymentTerms; default credit period for new orders' })
  creditDays?: number | null;
  @EnumField(OrderFrequencies) orderFrequency?: string | null;
  @NestedArrayField(() => CustomerProductDto) productsOrdered?: CustomerProductDto[] | null;
}
