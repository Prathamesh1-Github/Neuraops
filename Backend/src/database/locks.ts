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

/**
 * D8 slice 7: the company's production recording mode. Every write whose permission depends on the mode (machine and
 * product daily entries, production runs) holds it in shared mode, taken first in its transaction; a mode change
 * holds it exclusively while it re-runs the pilot checks. So no write slips in between the check and the switch.
 */
export async function recordingModeLock(tx: Tx, companyId: string, exclusive = false): Promise<void> {
  const key = `production-recording-mode:${companyId}`;
  if (exclusive) await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))::text`;
  else await tx.$queryRaw`SELECT pg_advisory_xact_lock_shared(hashtext(${key}))::text`;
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

/**
 * D8: lock a run's machine entry and its linked stock record (by the machine entry's id), always in this order.
 * Every path that changes or replaces an existing run takes these row locks first, then machine-day advisory locks,
 * then product and raw-material rows (sorted), so corrections, time edits and saves cannot deadlock.
 */
export async function lockProductionRun(tx: Tx, productionId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "productions" WHERE id = ${productionId}::char(24) FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM "product_productions" WHERE production_id = ${productionId}::char(24) FOR UPDATE`;
}

/** D8: lock one stock record (product daily entry) row before deleting or replacing it. */
export async function lockProductEntry(tx: Tx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "product_productions" WHERE id = ${id}::char(24) FOR UPDATE`;
}

/**
 * D8 slice 5: lock production order rows (sorted). Taken after the machine-day advisory locks and before product
 * rows by the run save and corrections, and alone by order edits and status changes, so the over-order check
 * and quantity edits see each other's results.
 */
export async function lockProductionOrders(tx: Tx, ids: readonly string[]): Promise<void> {
  if (!ids.length) return;
  await tx.$queryRaw`SELECT id FROM "production_orders" WHERE id = ANY(${[...new Set(ids)].sort()}::char(24)[]) ORDER BY id FOR UPDATE`;
}

export async function lockOrder(tx: Tx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "orders" WHERE id = ${id}::char(24) FOR UPDATE`;
}

export async function lockPurchaseLedger(tx: Tx, id: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM "purchase_ledgers" WHERE id = ${id}::char(24) FOR UPDATE`;
}

/**
 * Lock a machine row (by id or by code). Maintenance approval and release change machine dates and status,
 * and the machine master's update writes every field back, so both lock the row first. RLS already limits
 * the rows to the request's company.
 */
export async function lockMachine(tx: Tx, by: { id?: string; code?: string }): Promise<void> {
  if (by.id) await tx.$queryRaw`SELECT id FROM "machines" WHERE id = ${by.id}::char(24) FOR UPDATE`;
  else if (by.code) await tx.$queryRaw`SELECT id FROM "machines" WHERE machine_id = ${by.code} FOR UPDATE`;
}
