import { Prisma } from '../../generated/prisma/client';
import { ConflictError } from './app-errors';

/** Columns with unique constraints → the API field name the legacy duplicate-key error used. */
const UNIQUE_FIELD_BY_COLUMN: Record<string, string> = {
  supplier_name: 'supplierName',
  email: 'email',
  gst_number: 'gstNumber',
  raw_material_code: 'rawMaterialCode',
  machine_id: 'machineId',
  product_id: 'productId',
  product_sku: 'productSKU',
  phone_number: 'phoneNumber',
  fssai_number: 'fssaiNumber',
  cin_number: 'cinNumber',
  grn_number: 'grnNumber',
  purchase_ref: 'purchaseRef',
  order_number: 'orderNumber',
  invoice_number: 'invoiceNumber',
  period: 'period',
};

export const isPrismaError = (e: unknown, code?: string): e is Prisma.PrismaClientKnownRequestError =>
  e instanceof Prisma.PrismaClientKnownRequestError && (code === undefined || e.code === code);

/** Field names of the violated unique constraint, from whichever shape the driver reports. */
export function uniqueViolationFields(e: Prisma.PrismaClientKnownRequestError): string[] {
  const meta = e.meta ?? {};
  const fromTarget = Array.isArray(meta.target) ? (meta.target as string[]) : [];
  const cause = (
    meta.driverAdapterError as
      { cause?: { table?: string; constraint?: { fields?: string[]; index?: string } } } | undefined
  )?.cause;
  let raw = fromTarget.length ? fromTarget : (cause?.constraint?.fields ?? []);
  // The PostgreSQL adapter reports the index name, e.g. "suppliers_email_key" → "email".
  if (!raw.length && cause?.constraint?.index) {
    const index = cause.constraint.index;
    const table = cause.table ?? '';
    const column = index.startsWith(`${table}_`) ? index.slice(table.length + 1) : index;
    raw = [column.replace(/_key$/, '')];
  }
  return raw.map((f) => UNIQUE_FIELD_BY_COLUMN[f.replace(/"/g, '')] ?? f.replace(/"/g, ''));
}

/** Legacy duplicate-key response: 409 `A record with <field> "<value>" already exists`. */
/** Show a submitted value in a message (objects as JSON rather than "[object Object]"). */
const display = (value: unknown): string => {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') return value.toString();
  return JSON.stringify(value);
};

export function duplicateError(field: string, value: unknown): ConflictError {
  return new ConflictError(`A record with ${field} "${display(value)}" already exists`, {
    [field]: 'Must be unique — this value is already used',
  });
}

/**
 * Run a write and translate a unique-constraint violation into the legacy 409 response,
 * using the value that was being written.
 */
export async function withUniqueGuard<T>(data: Record<string, unknown>, write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (e) {
    if (isPrismaError(e, 'P2002')) {
      const field = uniqueViolationFields(e)[0] ?? 'value';
      throw duplicateError(field, data[field]);
    }
    throw e;
  }
}
