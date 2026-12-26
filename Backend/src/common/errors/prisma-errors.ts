import { Prisma } from '../../generated/prisma/client';
import { MODELS } from '../../generated/prisma-metadata';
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

/** Field names of the violated unique index. MongoDB reports its name, e.g. "suppliers_email_key" → "email". */
export function uniqueViolationFields(e: Prisma.PrismaClientKnownRequestError): string[] {
  const { target, modelName } = e.meta ?? {};
  let raw = Array.isArray(target) ? (target as string[]) : [];
  if (typeof target === 'string') {
    const collection = typeof modelName === 'string' ? (MODELS[modelName]?.collection ?? '') : '';
    const column = target.startsWith(`${collection}_`) ? target.slice(collection.length + 1) : target;
    raw = [column.replace(/_key$/, '')];
  }
  return raw.map((f) => UNIQUE_FIELD_BY_COLUMN[f] ?? f);
}

/**
 * Wait for a write that adds a fixed set of standard records. If another request added the same set at the same
 * moment, they exist and there is nothing left to do.
 */
export async function ignoreDuplicates(write: Promise<unknown>): Promise<void> {
  try {
    await write;
  } catch (e) {
    if (!isPrismaError(e, 'P2002')) throw e;
  }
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
