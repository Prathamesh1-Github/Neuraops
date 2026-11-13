import { PaymentTerms, TERM_DAYS } from '../../common/enums';
import { compact, type JsonObject } from '../../common/serialization/json';
import { RecordValidator } from '../../common/validation/record-validator';
import type { Prisma, Supplier } from '../../generated/prisma/client';
import { toList } from '../masters/master-crud.service';
import type { SupplierDto } from './supplier.dto';

export function validateSupplier(d: SupplierDto): Prisma.SupplierUncheckedCreateInput {
  const v = new RecordValidator(d);
  const data = {
    supplierName: v.requiredString('supplierName', 'Supplier name is required'),
    contactPerson: v.requiredString('contactPerson', 'Contact person is required'),
    phoneNumber: v.requiredString('phoneNumber', 'Phone number is required'),
    email: v.requiredString('email', 'Email is required'),
    address: v.requiredString('address', 'Address is required'),
    gstNumber: v.requiredString('gstNumber', 'GST number is required'),
    paymentTerms: v.requiredEnum('paymentTerms', PaymentTerms, 'Payment terms are required'),
    creditDays: v.number('creditDays', 30, { min: 0 }),
    materialsSupplied: toList(d.materialsSupplied),
  };
  // Credit days follow the payment terms (used for purchase-ledger due dates).
  if (PaymentTerms.isLabel(d.paymentTerms)) data.creditDays = TERM_DAYS[data.paymentTerms];
  v.finish();
  return data;
}

export const supplierToDraft = (s: Supplier): SupplierDto => ({
  supplierName: s.supplierName,
  contactPerson: s.contactPerson,
  phoneNumber: s.phoneNumber,
  email: s.email,
  address: s.address,
  gstNumber: s.gstNumber,
  paymentTerms: PaymentTerms.toApi(s.paymentTerms),
  creditDays: s.creditDays,
  materialsSupplied: s.materialsSupplied,
});

export const serializeSupplier = (s: Supplier): JsonObject =>
  compact({ _id: s.id, ...supplierToDraft(s), createdAt: s.createdAt, updatedAt: s.updatedAt });
