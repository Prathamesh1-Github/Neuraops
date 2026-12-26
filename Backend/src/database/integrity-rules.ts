import type { Prisma } from '../generated/prisma/client';
import { MODELS } from '../generated/prisma-metadata';
import { DataIntegrityError } from './errors';

/**
 * Rules of the data model that involve more than one document, or a document's previous state. MongoDB has no
 * triggers, so every write made through the database layer runs them in its own transaction: a broken rule rolls the
 * whole transaction back. (Rules about one document alone are collection validators: collection-checks.ts.)
 *
 * The services check the same rules first and answer with a clear message. These are the last line of defence.
 */
type RawTx = Prisma.TransactionClient;
export type Row = Record<string, unknown> & { id: string };

export interface RuleContext {
  tx: RawTx;
  /** Check at the end of the transaction, when the records written later exist. */
  atCommit: (check: () => Promise<void>) => void;
}

interface ModelRules {
  created?: (row: Row, ctx: RuleContext) => Promise<void> | void;
  updated?: (before: Row, after: Row, ctx: RuleContext) => Promise<void> | void;
  /** Runs before the record is deleted. */
  deleting?: (row: Row, ctx: RuleContext) => Promise<void> | void;
}

// ───────────── History that is never changed ─────────────

/** Records that are only ever added. */
const APPEND_ONLY = new Set([
  'AuditLog',
  'ModuleEntitlementEvent',
  'StockMovement',
  'OiProjectMeasurement',
  'OiProjectEvent',
  'OiKpiTarget',
  'OiFmeaRating',
  'FiveSAudit',
  'FiveSAuditScore',
  'ProductionRunSubmission',
  'ProductionCorrection',
  'ProductionOrderEvent',
  'ProductionOrderOverrun',
  'ProductionPilotSignoff',
]);

/** Records that change but are never deleted (they are cancelled, dismissed or deactivated instead). */
const NEVER_DELETED = new Set([
  'OiProblem',
  'OiProject',
  'OiProjectAction',
  'OiProjectCause',
  'OiFmeaItem',
  'OiPokaYoke',
  'MaintenanceJob',
  'FiveSItem',
  'ProductionOrder',
]);

export function assertOperationAllowed(model: string, kind: 'update' | 'delete'): void {
  const { collection } = MODELS[model];
  if (APPEND_ONLY.has(model)) throw new DataIntegrityError(`${collection} is append-only: ${kind} is not permitted`);
  if (kind === 'update' && model === 'OiProjectMember')
    throw new DataIntegrityError(`${collection}: update is not permitted; remove the member and add it again`);
  if (kind === 'delete' && NEVER_DELETED.has(model))
    throw new DataIntegrityError(`${collection}: delete is not permitted`);
}

// ───────────── Helpers ─────────────

const refuse = (message: string): never => {
  throw new DataIntegrityError(message);
};

const comparable = (v: unknown): unknown => (v instanceof Date ? v.getTime() : (v ?? null));
const same = (a: Row, b: Row, fields: readonly string[]): boolean =>
  fields.every((f) => comparable(a[f]) === comparable(b[f]));

const id = (row: Row, field: string) => row[field] as string;
const optionalId = (row: Row, field: string) => (row[field] ?? null) as string | null;
const companyOf = (row: Row) => row.companyId as string;

async function recordingMode(tx: RawTx, companyId: string) {
  const c = await tx.company.findUnique({ where: { id: companyId }, select: { productionRecordingMode: true } });
  return c?.productionRecordingMode;
}
const isUnified = async (tx: RawTx, companyId: string) => (await recordingMode(tx, companyId)) === 'UNIFIED';

/** It has a machine routing, or it was ever recorded on a machine. */
async function isMachineMade(tx: RawTx, companyId: string, productId: string): Promise<boolean> {
  const where = { companyId, productId };
  return (
    (await tx.productMachine.findFirst({ where, select: { id: true } })) !== null ||
    (await tx.production.findFirst({ where, select: { id: true } })) !== null
  );
}

// ───────────── Production runs ─────────────

const RUN_QUANTITIES = ['totalUnitsProduced', 'scrapUnits', 'reworkUnits'] as const;
const DAY_MS = 86_400_000;
const HISTORY = 'a corrected production record is kept as history and cannot change';

/** A linked pair is one run: same product, machine, shift, day, quantities and production order. */
async function assertRunPair(entry: Row, { tx }: RuleContext): Promise<void> {
  const productionId = optionalId(entry, 'productionId');
  if (!productionId) return;
  const machine = await tx.production.findUnique({ where: { id: productionId } });
  if (!machine) return refuse(`linked machine entry ${productionId} does not exist`);
  if (machine.companyId !== entry.companyId) refuse('production link crosses companies');
  if (
    !same(machine, entry, ['productId', 'machineId', 'shift']) ||
    Math.abs(machine.productionDate.getTime() - (entry.productionDate as Date).getTime()) >= DAY_MS
  )
    refuse('production link: machine and product entries are not the same run');
  if (!same(machine, entry, RUN_QUANTITIES)) refuse('production link: quantities differ');
  if (!same(machine, entry, ['productionOrderId']))
    refuse('production link: the machine and product entries belong to different production orders');
}

/** The order makes the run's product and is open (a correction may carry the order of a closed one). */
async function assertOrderTakesRun(run: Row, { tx }: RuleContext): Promise<void> {
  const orderId = optionalId(run, 'productionOrderId');
  if (!orderId) return;
  const order = await tx.productionOrder.findFirst({ where: { id: orderId, companyId: companyOf(run) } });
  if (!order) return refuse(`production order ${orderId} does not exist`);
  if (order.productId !== run.productId) refuse('a run can only be saved against an order for the same product');
  if (['DRAFT', 'PLANNED', 'CANCELLED'].includes(order.status))
    refuse(`a ${order.status.toLowerCase()} production order takes no runs`);
}

function assertOrderUnchanged(before: Row, after: Row): void {
  if (!same(before, after, ['productionOrderId']))
    refuse('the production order of a run is set when the run is saved and never changed');
}

/** A record is marked superseded only by its correction, and a superseded record never changes again. */
async function assertSupersede(model: 'machine' | 'stock', before: Row, after: Row, { tx }: RuleContext) {
  if (before.supersededAt) refuse(HISTORY);
  if (!after.supersededAt) return;
  const companyId = companyOf(after);
  const by = optionalId(after, 'supersededById') ?? undefined;
  const correction =
    by &&
    (await tx.productionCorrection.findFirst({
      where:
        model === 'machine'
          ? { companyId, originalProductionId: after.id, replacementProductionId: by }
          : { companyId, originalProductEntryId: after.id, replacementProductEntryId: by },
      select: { id: true },
    }));
  if (!correction) refuse('a production record is superseded only by its correction');
}

const linkedEntry = (tx: RawTx, productionId: string) =>
  tx.productProduction.findFirst({ where: { productionId }, select: { id: true } });

const UNIFIED_FROZEN = [
  'productId',
  'productionDate',
  'shift',
  'operatorName',
  'availableMachineTime',
  'plannedProductionTime',
  'totalDowntime',
  'changeoverTime',
  'idealCycleTime',
  ...RUN_QUANTITIES,
] as const;

const production: ModelRules = {
  async created(run, ctx) {
    await assertOrderTakesRun(run, ctx);
    if (run.recordedVia !== 'MACHINE_ENTRY') return;
    // A correction's replacement of a legacy run is the one exception, and its record is written after the run.
    ctx.atCommit(async () => {
      const { tx } = ctx;
      const companyId = companyOf(run);
      if (!(await isUnified(tx, companyId))) return;
      const correction = await tx.productionCorrection.findFirst({
        where: { companyId, replacementProductionId: run.id },
        select: { id: true },
      });
      if (!correction) refuse('this company records machine production with the production run entry only (unified)');
    });
  },
  async updated(before, after, ctx) {
    const { tx } = ctx;
    if (!same(before, after, ['recordedVia'])) refuse('how a production entry was recorded cannot change');
    assertOrderUnchanged(before, after);
    if (
      !same(before, after, [...RUN_QUANTITIES, 'productId', 'machineId', 'shift']) &&
      (await linkedEntry(tx, before.id))
    )
      refuse("a linked run's quantities and identity change only through a correction");
    await assertSupersede('machine', before, after, ctx);
    if (
      before.recordedVia === 'MACHINE_ENTRY' &&
      !same(before, after, UNIFIED_FROZEN) &&
      (await isUnified(tx, companyOf(before)))
    )
      refuse('unified: machine daily entries are kept as history; correct a linked run instead');
  },
  async deleting(run, { tx }) {
    if (run.recordedVia === 'RUN_ENTRY') refuse('a unified production run cannot be deleted; correct it instead');
    if (await isUnified(tx, companyOf(run)))
      refuse('unified: machine daily entries are kept as history and cannot be deleted');
  },
};

const productProduction: ModelRules = {
  async created(entry, ctx) {
    const { tx } = ctx;
    await assertRunPair(entry, ctx);
    await assertOrderTakesRun(entry, ctx);
    if (entry.productionId) return;
    const companyId = companyOf(entry);
    if (
      (await isUnified(tx, companyId)) &&
      (entry.machineId || (await isMachineMade(tx, companyId, id(entry, 'productId'))))
    )
      refuse('unified: production of a machine-made product is recorded with the production run entry');
  },
  async updated(before, after, ctx) {
    assertOrderUnchanged(before, after);
    await assertSupersede('stock', before, after, ctx);
    await assertRunPair(after, ctx);
  },
  async deleting(entry, { tx }) {
    const companyId = companyOf(entry);
    const productionId = optionalId(entry, 'productionId');
    if (productionId) {
      const run = await tx.production.findUnique({ where: { id: productionId }, select: { recordedVia: true } });
      if (run?.recordedVia === 'RUN_ENTRY') refuse('a unified production run cannot be deleted; correct it instead');
    }
    if (
      (await isUnified(tx, companyId)) &&
      (productionId || entry.machineId || (await isMachineMade(tx, companyId, id(entry, 'productId'))))
    )
      refuse('unified: product entries of machine-made products are kept as history and cannot be deleted');
  },
};

/** The detail lines of a superseded record are history too. */
const machineLine = async (line: Row, { tx }: RuleContext): Promise<void> => {
  const run = await tx.production.findUnique({
    where: { id: id(line, 'productionId') },
    select: { supersededAt: true },
  });
  if (run?.supersededAt) refuse(HISTORY);
};
const stockLine = async (line: Row, { tx }: RuleContext): Promise<void> => {
  const entry = await tx.productProduction.findUnique({
    where: { id: id(line, 'productProductionId') },
    select: { supersededAt: true },
  });
  if (entry?.supersededAt) refuse(HISTORY);
};
const linesOf = (check: typeof machineLine): ModelRules => ({
  created: check,
  async updated(before, after, ctx) {
    await check(before, ctx);
    await check(after, ctx);
  },
  deleting: check,
});

/** A correction links an original run to a different replacement run, and keeps its production order and product. */
const productionCorrection: ModelRules = {
  async created(c, { tx }) {
    const companyId = companyOf(c);
    if (
      c.originalProductionId === c.replacementProductionId ||
      c.originalProductEntryId === c.replacementProductEntryId
    )
      refuse('a correction must replace the run with a new one');
    for (const side of ['original', 'replacement'] as const) {
      const pair = await tx.productProduction.findFirst({
        where: { id: id(c, `${side}ProductEntryId`), companyId, productionId: id(c, `${side}ProductionId`) },
        select: { id: true },
      });
      if (!pair) refuse('a correction links a machine entry to its own stock record on each side');
    }
    const select = { productionOrderId: true, productId: true } as const;
    const original = await tx.production.findFirst({ where: { id: id(c, 'originalProductionId'), companyId }, select });
    const replacement = await tx.production.findFirst({
      where: { id: id(c, 'replacementProductionId'), companyId },
      select,
    });
    if ((original?.productionOrderId ?? null) !== (replacement?.productionOrderId ?? null))
      refuse("a correction keeps the run's production order");
    if (original?.productionOrderId && original.productId !== replacement?.productId)
      refuse('a run saved against a production order keeps its product');
  },
};

// ───────────── Companies and masters ─────────────

const MODE_MOVES: Record<string, string[]> = { LEGACY: ['PILOT'], PILOT: ['LEGACY', 'UNIFIED'], UNIFIED: ['PILOT'] };

const company: ModelRules = {
  async updated(before, after, { tx }) {
    const from = before.productionRecordingMode as string;
    const to = after.productionRecordingMode as string;
    if (from === to) return;
    if (!MODE_MOVES[from]?.includes(to))
      refuse(
        `production recording moves only legacy ⇄ pilot ⇄ unified (not ${from.toLowerCase()} to ${to.toLowerCase()})`,
      );
    if (to !== 'UNIFIED') return;
    const since = before.productionModeChangedAt as Date | null;
    const signoff = await tx.productionPilotSignoff.findFirst({
      where: {
        companyId: after.id,
        operationalReadiness: true,
        noCriticalDefects: true,
        ...(since ? { createdAt: { gte: since } } : {}),
      },
      select: { id: true },
    });
    if (!signoff) refuse("unified needs a Production Manager's pilot sign-off made during the current pilot");
  },
  async deleting(row, { tx }) {
    if (await tx.moduleEntitlementEvent.findFirst({ where: { companyId: row.id }, select: { id: true } }))
      refuse('module_entitlement_events is append-only: a company with entitlement history cannot be deleted');
  },
};

/** Renaming a machine renames it in its production records, which linked and corrected runs do not allow. */
const machine: ModelRules = {
  async updated(before, after, { tx }) {
    if (same(before, after, ['machineId'])) return;
    // The rename has already reached the production records: look them up by the new code.
    const runs = { companyId: companyOf(after), machineId: id(after, 'machineId') };
    if (await tx.production.findFirst({ where: { ...runs, productEntry: { isNot: null } }, select: { id: true } }))
      refuse("a linked run's quantities and identity change only through a correction");
    if (await tx.production.findFirst({ where: { ...runs, supersededAt: { not: null } }, select: { id: true } }))
      refuse(HISTORY);
  },
};

/** Deleting a product clears it from its machine entries, which are frozen in unified mode. */
const product: ModelRules = {
  async deleting(row, { tx }) {
    const companyId = companyOf(row);
    const entry = await tx.production.findFirst({
      where: { companyId, productId: row.id, recordedVia: 'MACHINE_ENTRY' },
      select: { id: true },
    });
    if (entry && (await isUnified(tx, companyId)))
      refuse('unified: machine daily entries are kept as history; correct a linked run instead');
  },
};

const productionOrder: ModelRules = {
  async created(order, { tx }) {
    if ((await recordingMode(tx, companyOf(order))) === 'LEGACY')
      refuse('production orders are available only to companies in pilot or unified production recording');
  },
};

export const RULES: Partial<Record<Prisma.ModelName, ModelRules>> = {
  Production: production,
  ProductProduction: productProduction,
  ProductionDefect: linesOf(machineLine),
  ProductionDowntime: linesOf(machineLine),
  ProductionChangeover: linesOf(machineLine),
  ProductProductionMaterial: linesOf(stockLine),
  ProductProductionComponent: linesOf(stockLine),
  ProductionCorrection: productionCorrection,
  Company: company,
  Machine: machine,
  Product: product,
  ProductionOrder: productionOrder,
};
