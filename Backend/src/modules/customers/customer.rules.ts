import { CreditOfPayments, OrderFrequencies, PaymentTerms, TERM_DAYS } from '../../common/enums';
import { compact, type JsonObject } from '../../common/serialization/json';
import { newObjectId } from '../../common/utils/object-id';
import { RecordValidator, validateList } from '../../common/validation/record-validator';
import type { BusinessCustomer, CustomerProduct, Prisma } from '../../generated/prisma/client';
import type { CustomerDto, CustomerProductDto } from './customer.dto';

export type CustomerRow = BusinessCustomer & { productsOrdered: CustomerProduct[] };

export interface ValidCustomer {
  data: Omit<Prisma.BusinessCustomerUncheckedCreateInput, 'productsOrdered'>;
  products: Array<Omit<Prisma.CustomerProductCreateManyInput, 'customerId'>>;
}

/** Empty optional identifiers are stored as "not set" so the unique constraint ignores them. */
const blankToNull = (s: string | null): string | null => (s ? s : null);

export function validateCustomer(d: CustomerDto): ValidCustomer {
  const v = new RecordValidator(d);
  const data = {
    customerName: v.requiredString('customerName', 'Customer name is required'),
    contactPerson: v.requiredString('contactPerson', 'Contact person is required'),
    phoneNumber: v.requiredString('phoneNumber', 'Phone number is required'),
    email: v.requiredString('email', 'Email is required'),
    companyAddress: v.requiredString('companyAddress', 'Company address is required'),
    gstNumber: v.requiredString('gstNumber', 'GST number is required'),
    fssaiNumber: blankToNull(v.optionalString('fssaiNumber')),
    cinNumber: blankToNull(v.optionalString('cinNumber')),
    preferredPaymentTerms: v.requiredEnum('preferredPaymentTerms', PaymentTerms, 'Payment terms are required'),
    creditOfPayment: v.requiredEnum('creditOfPayment', CreditOfPayments, 'Credit of payment is required'),
    creditDays: v.number('creditDays', 30, { min: 0 }),
    orderFrequency: v.requiredEnum('orderFrequency', OrderFrequencies, 'Order frequency is required'),
  };
  const products = validateList(
    v,
    'productsOrdered',
    d.productsOrdered,
    (lv: RecordValidator<CustomerProductDto>, line, position) => ({
      id: line._id ?? newObjectId(),
      productId: lv.optionalId('productId'),
      productName: lv.optionalString('productName'),
      averageQuantity: lv.optionalNumber('averageQuantity', { min: 0 }),
      position,
    }),
  );
  // The credit period follows the agreed payment terms and is the default for new orders.
  if (PaymentTerms.isLabel(d.preferredPaymentTerms)) data.creditDays = TERM_DAYS[data.preferredPaymentTerms];
  v.finish();
  return { data, products };
}

export function customerToDraft(c: CustomerRow): CustomerDto {
  return {
    customerName: c.customerName,
    contactPerson: c.contactPerson,
    phoneNumber: c.phoneNumber,
    email: c.email,
    companyAddress: c.companyAddress,
    gstNumber: c.gstNumber,
    fssaiNumber: c.fssaiNumber,
    cinNumber: c.cinNumber,
    preferredPaymentTerms: PaymentTerms.toApi(c.preferredPaymentTerms),
    creditOfPayment: CreditOfPayments.toApi(c.creditOfPayment),
    creditDays: c.creditDays,
    orderFrequency: OrderFrequencies.toApi(c.orderFrequency),
    productsOrdered: [...c.productsOrdered]
      .sort((a, b) => a.position - b.position)
      .map((p) => ({
        _id: p.id,
        productId: p.productId,
        productName: p.productName,
        averageQuantity: p.averageQuantity,
      })),
  };
}

/** Customer JSON as the legacy API returned it (no `id` virtual on this model). */
export function serializeCustomer(c: CustomerRow): JsonObject {
  const draft = customerToDraft(c);
  return compact({
    _id: c.id,
    ...draft,
    productsOrdered: (draft.productsOrdered ?? []).map((p) =>
      compact({ productId: p.productId, productName: p.productName, averageQuantity: p.averageQuantity, _id: p._id }),
    ),
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
  });
}

/** Legacy populate selections of a customer. */
export const CUSTOMER_SUMMARY_FIELDS = [
  'customerName',
  'contactPerson',
  'phoneNumber',
  'email',
  'gstNumber',
  'companyAddress',
] as const;
