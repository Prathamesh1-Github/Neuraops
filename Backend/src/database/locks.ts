import type { Tx } from './prisma.service';

/**
 * Row and advisory locks used inside transactions so concurrent requests cannot interleave
 * read-modify-write stock movements or hand out the same document number. (The legacy API had
 * no protection here — and on a standalone MongoDB it did not even use transactions.)
 */

/** Serialise everything that uses `key` until the current transaction ends. */
export async function advisoryLock(tx: Tx, key: string): Promise<void> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))::text`;
}

export async function lockProducts(tx: Tx, ids: readonly string[]): Promise<void> {
  if (!ids.length) return;
  await tx.$queryRaw`SELECT id FROM "products" WHERE id = ANY(${[...ids]}::char(24)[]) ORDER BY id FOR UPDATE`;
}

export async function lockRawMaterialsByCode(tx: Tx, codes: readonly string[]): Promise<void> {
  if (!codes.length) return;
  await tx.$queryRaw`SELECT id FROM "raw_materials" WHERE raw_material_code = ANY(${[...codes]}::text[]) ORDER BY id FOR UPDATE`;
}

export async function lockRawMaterials(tx: Tx, ids: readonly string[]): Promise<void> {
  if (!ids.length) return;
  await tx.$queryRaw`SELECT id FROM "raw_materials" WHERE id = ANY(${[...ids]}::char(24)[]) ORDER BY id FOR UPDATE`;
}

export async function lockPackagingMaterials(tx: Tx, ids: readonly string[]): Promise<void> {
  if (!ids.length) return;
  await tx.$queryRaw`SELECT id FROM "packaging_materials" WHERE id = ANY(${[...ids]}::char(24)[]) ORDER BY id FOR UPDATE`;
}

export async function lockOrder(tx: Tx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "orders" WHERE id = ${id}::char(24) FOR UPDATE`;
}

export async function lockPurchaseLedger(tx: Tx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "purchase_ledgers" WHERE id = ${id}::char(24) FOR UPDATE`;
}
