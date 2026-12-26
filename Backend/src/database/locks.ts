import type { Prisma } from '../generated/prisma/client';
import { currentCompanyId } from '../common/context/request-context';
import { RetryTransactionError } from './errors';
import type { Tx } from './guarded-client';

/**
 * Row and named locks used inside transactions so concurrent requests cannot interleave read-modify-write stock
 * movements or hand out the same document number.
 *
 * MongoDB has no lock statements, but two transactions that write the same document conflict: the second one is
 * aborted and runs again after the first (runTransaction). So taking a lock is writing to a document — the record
 * itself for a row lock (`_lock`, a counter only this file knows), or a document in `locks` for a named lock.
 */
const LOCKS = 'locks';
/** A named shared lock writes one of these slots, an exclusive one writes all of them. */
const SHARED_SLOTS = 16;

const DUPLICATE_KEY = 11000;

async function updateRaw(tx: Tx, collection: string, updates: Prisma.InputJsonObject[]): Promise<void> {
  const result = (await tx.$runCommandRaw({ update: collection, updates })) as {
    writeErrors?: Array<{ code: number; errmsg: string }>;
  };
  const error = result.writeErrors?.[0];
  if (!error) return;
  // Two transactions created the same lock document: the loser runs again and finds it.
  if (error.code === DUPLICATE_KEY) throw new RetryTransactionError();
  throw new Error(`Could not lock ${collection}: ${error.errmsg}`);
}

const touchLock = (id: string): Prisma.InputJsonObject => ({
  q: { _id: id },
  u: { $inc: { n: 1 }, $currentDate: { at: true } },
  upsert: true,
});

/** Lock the documents that match, limited to the request's company. */
async function lockDocuments(tx: Tx, collection: string, filter: Prisma.InputJsonObject): Promise<void> {
  const companyId = currentCompanyId();
  const q = companyId ? { ...filter, company_id: { $oid: companyId } } : filter;
  await updateRaw(tx, collection, [{ q, u: { $inc: { _lock: 1 } }, multi: true }]);
}

const idIn = (ids: readonly string[]): Prisma.InputJsonObject => ({
  _id: { $in: [...new Set(ids)].sort().map((id) => ({ $oid: id })) },
});

/** Serialise everything that uses `key` until the current transaction ends. */
export async function advisoryLock(tx: Tx, key: string): Promise<void> {
  await updateRaw(tx, LOCKS, [touchLock(key)]);
}

/**
 * D8 slice 7: the company's production recording mode. Every write whose permission depends on the mode (machine and
 * product daily entries, production runs) holds it in shared mode, taken first in its transaction; a mode change
 * holds it exclusively while it re-runs the pilot checks. So no write slips in between the check and the switch.
 */
export async function recordingModeLock(tx: Tx, companyId: string, exclusive = false): Promise<void> {
  const slot = (i: number) => touchLock(`production-recording-mode:${companyId}:${i}`);
  const slots = exclusive
    ? Array.from({ length: SHARED_SLOTS }, (_, i) => slot(i))
    : [slot(Math.floor(Math.random() * SHARED_SLOTS))];
  await updateRaw(tx, LOCKS, slots);
}

export async function lockProducts(tx: Tx, ids: readonly string[]): Promise<void> {
  if (ids.length) await lockDocuments(tx, 'products', idIn(ids));
}

export async function lockRawMaterialsByCode(tx: Tx, codes: readonly string[]): Promise<void> {
  if (codes.length) await lockDocuments(tx, 'raw_materials', { raw_material_code: { $in: [...codes] } });
}

export async function lockRawMaterials(tx: Tx, ids: readonly string[]): Promise<void> {
  if (ids.length) await lockDocuments(tx, 'raw_materials', idIn(ids));
}

export async function lockPackagingMaterials(tx: Tx, ids: readonly string[]): Promise<void> {
  if (ids.length) await lockDocuments(tx, 'packaging_materials', idIn(ids));
}

/** D8: lock a run's machine entry and its linked stock record (by the machine entry's id). */
export async function lockProductionRun(tx: Tx, productionId: string): Promise<void> {
  await lockDocuments(tx, 'productions', idIn([productionId]));
  await lockDocuments(tx, 'product_productions', { production_id: { $oid: productionId } });
}

/** D8: lock one stock record (product daily entry) before deleting or replacing it. */
export async function lockProductEntry(tx: Tx, id: string): Promise<void> {
  await lockDocuments(tx, 'product_productions', idIn([id]));
}

/**
 * D8 slice 5: lock production orders. Taken by the run save and corrections, and alone by order edits and status
 * changes, so the over-order check and quantity edits see each other's results.
 */
export async function lockProductionOrders(tx: Tx, ids: readonly string[]): Promise<void> {
  if (ids.length) await lockDocuments(tx, 'production_orders', idIn(ids));
}

export async function lockOrder(tx: Tx, id: string): Promise<void> {
  await lockDocuments(tx, 'orders', idIn([id]));
}

export async function lockPurchaseLedger(tx: Tx, id: string): Promise<void> {
  await lockDocuments(tx, 'purchase_ledgers', idIn([id]));
}

/**
 * Lock a machine (by id or by code). Maintenance approval and release change machine dates and status, and the
 * machine master's update writes every field back, so both lock it first.
 */
export async function lockMachine(tx: Tx, by: { id?: string; code?: string }): Promise<void> {
  if (by.id) await lockDocuments(tx, 'machines', idIn([by.id]));
  else if (by.code) await lockDocuments(tx, 'machines', { machine_id: by.code });
}
