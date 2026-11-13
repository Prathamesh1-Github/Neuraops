import { MaterialTypes, Uoms } from '../../common/enums';
import { DateField, EnumField, NumberField, StringField } from '../../common/validation/fields';

/** Goods received note. Totals (totalCost, taxAmount, grandTotal) and grnNumber are calculated. */
export class StockIntakeDto {
  @EnumField(MaterialTypes, { description: 'raw (default) or packaging' }) materialType?: string | null;
  @StringField({ trim: true, upper: true }, { description: 'Material CODE', example: 'RM-PET-001' }) rawMaterialId?:
    string | null;
  @StringField() batchNumber?: string | null;
  @DateField() dateReceived?: Date | null;
  @DateField() expiryDate?: Date | null;
  @NumberField() quantityReceived?: number | null;
  @EnumField(Uoms, { description: 'Defaults to the material purchase UOM' }) unitOfMeasurement?: string | null;
  @NumberField({ description: '₹ per unit, ex-GST' }) pricePerUnit?: number | null;
  @NumberField({ description: '% (0–28), default 18' }) gstRate?: number | null;
  @StringField() stockLocation?: string | null;
  @StringField({}, { description: 'Supplier name (must match a supplier)' }) supplierName?: string | null;
  @StringField() supplierInvoiceNumber?: string | null;
}
