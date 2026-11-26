import { HttpStatus } from '@nestjs/common';
import { currentCompanyId } from '../../common/context/request-context';
import { CodedError } from '../../common/errors/app-errors';
import { recordingModeLock } from '../../database/locks';
import type { Db, Tx } from '../../database/prisma.service';
import { INCLUDING_CORRECTED } from './active-records';

/**
 * D8 slice 7 (owner decision 2026-11-25): what the company's production recording mode allows.
 *
 * - `legacy`: machine and product daily entries only.
 * - `pilot`: the production run entry alongside the daily entries.
 * - `unified`: the run entry is the only way to record machine-made production. The legacy machine entry is
 *   closed, legacy machine entries and machine-made product entries are history (not edited or deleted), and
 *   corrections go through the authorised correction workflow. Product entries of products that are not
 *   machine-made (manual or assembly work) stay open.
 *
 * Database triggers (migration `d8_unified_mode`) refuse the same writes as the last line of defence.
 */
export type RecordingMode = 'legacy' | 'pilot' | 'unified';

export const UNIFIED_RECORDING = 'UNIFIED_RECORDING';

function companyId(): string {
  const id = currentCompanyId();
  if (!id) throw new Error('No company in the request context');
  return id;
}

/** The company's mode, read under the shared recording-mode lock (take it first in the transaction). */
export async function lockRecordingMode(tx: Tx): Promise<RecordingMode> {
  const id = companyId();
  await recordingModeLock(tx, id);
  const c = await tx.company.findUniqueOrThrow({ where: { id }, select: { productionRecordingMode: true } });
  return c.productionRecordingMode.toLowerCase() as RecordingMode;
}

/** The company's mode without a lock (pre-checks and screens). */
export async function readRecordingMode(db: Db): Promise<RecordingMode> {
  const c = await db.company.findUniqueOrThrow({
    where: { id: companyId() },
    select: { productionRecordingMode: true },
  });
  return c.productionRecordingMode.toLowerCase() as RecordingMode;
}

/**
 * Machine-made products among `productIds` (every product when omitted): a machine routing, or ever recorded on a
 * machine (corrected originals included: they were made on a machine too). Same rule as the database function
 * `is_machine_made_product`.
 */
export async function machineMadeProducts(db: Db, productIds?: readonly string[]): Promise<Set<string>> {
  const only = productIds ? { productId: { in: [...new Set(productIds)] } } : {};
  const [routed, made] = await Promise.all([
    db.productMachine.findMany({ where: only, select: { productId: true }, distinct: ['productId'] }),
    db.production.groupBy({ by: ['productId'], where: { ...only, ...INCLUDING_CORRECTED } }),
  ]);
  return new Set([...routed.map((r) => r.productId), ...made.flatMap((m) => (m.productId ? [m.productId] : []))]);
}

export const machineEntryClosed = () =>
  new CodedError(
    HttpStatus.CONFLICT,
    'This company records machine production with the production run entry only (unified). The machine daily entry is closed; record the run on the production run entry.',
    UNIFIED_RECORDING,
  );

export const legacyMachineEntryReadOnly = () =>
  new CodedError(
    HttpStatus.CONFLICT,
    'This company records production with the production run entry only (unified). Machine daily entries are kept as history and cannot be edited or deleted; correct a linked run with an authorised correction.',
    UNIFIED_RECORDING,
  );

export const machineMadeProductEntryClosed = (names: string[]) =>
  new CodedError(
    HttpStatus.CONFLICT,
    `This company records production of machine-made products with the production run entry only (unified): ${names.join(', ')}. The product daily entry stays open for products that are not made on a machine.`,
    UNIFIED_RECORDING,
    { productId: 'Machine-made: use the production run entry' },
  );

export const machineMadeProductEntryReadOnly = () =>
  new CodedError(
    HttpStatus.CONFLICT,
    'This company records production with the production run entry only (unified). Product entries of machine-made products are kept as history and cannot be deleted; correct a linked run with an authorised correction.',
    UNIFIED_RECORDING,
  );
