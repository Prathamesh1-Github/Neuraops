import { PaymentTerms } from '../../common/enums';
import { EnumField, LooseListField, NumberField, StringField } from '../../common/validation/fields';

export class SupplierDto {
  @StringField() supplierName?: string | null;
  @StringField() contactPerson?: string | null;
  @StringField() phoneNumber?: string | null;
  @StringField({ trim: true, lower: true }) email?: string | null;
  @StringField() address?: string | null;
  @StringField({ trim: true, upper: true }) gstNumber?: string | null;
  @EnumField(PaymentTerms) paymentTerms?: string | null;
  @NumberField({ description: 'Derived from paymentTerms' }) creditDays?: number | null;
  @LooseListField({ description: 'List, or comma/semicolon separated text' }) materialsSupplied?: unknown;
}
