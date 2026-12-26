import { BSON, type Db as MongoDb } from 'mongodb';
import type { PrismaClient } from '../../src/generated/prisma/client';
import type { Doc } from './convert';
import { APP_COLLECTIONS, STEPS, type RefIndex, type StepContext } from './steps';

export interface Failure {
  step: string;
  collection: string;
  legacyId: string;
  reason: string;
}

export interface Warning {
  collection: string;
  legacyId: string;
  message: string;
  data?: unknown;
}

export interface StepStats {
  step: string;
  collection: string;
  target: string;
  discovered: number;
  migrated: number;
  failed: number;
}

export interface MigrationResult {
  runId: string | null;
  steps: StepStats[];
  failures: Failure[];
  warnings: Warning[];
  archived: Array<{ collection: string; discovered: number; archived: number }>;
}

export interface MigrateOptions {
  batchSize: number;
  dryRun: boolean;
  log: (line: string) => void;
}

const idOf = (doc: Doc): string => {
  const id = doc._id;
  return id instanceof BSON.ObjectId ? id.toHexString() : String(id);
};

const reasonOf = (e: unknown): string => {
  const msg = e instanceof Error ? e.message : String(e);
  // Prisma messages include the whole query; keep the meaningful last line.
  const lines = msg
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  return (lines[lines.length - 1] ?? msg).slice(0, 500);
};

/** Ids/codes present in the new database (or, for a dry run, in the source) used to resolve references. */
async function loadRefs(prisma: PrismaClient): Promise<RefIndex> {
  const ids = async (rows: Promise<Array<{ id: string }>>) => new Set((await rows).map((r) => r.id));
  const [rawMaterials, machines] = await Promise.all([
    prisma.rawMaterial.findMany({ select: { id: true, rawMaterialCode: true } }),
    prisma.machine.findMany({ select: { machineId: true } }),
  ]);
  return {
    products: await ids(prisma.product.findMany({ select: { id: true } })),
    rawMaterialIds: new Set(rawMaterials.map((r) => r.id)),
    rawMaterialCodes: new Set(rawMaterials.map((r) => r.rawMaterialCode)),
    machineCodes: new Set(machines.map((m) => m.machineId)),
    manualJobs: await ids(prisma.manualJob.findMany({ select: { id: true } })),
    suppliers: await ids(prisma.supplier.findMany({ select: { id: true } })),
    grns: await ids(prisma.stockIntake.findMany({ select: { id: true } })),
    orders: await ids(prisma.order.findMany({ select: { id: true } })),
    invoices: await ids(prisma.invoice.findMany({ select: { id: true } })),
    customers: await ids(prisma.businessCustomer.findMany({ select: { id: true } })),
    salesLedgers: await ids(prisma.salesLedger.findMany({ select: { id: true } })),
  };
}

async function loadSourceRefs(mongo: MongoDb): Promise<RefIndex> {
  const ids = async (c: string) =>
    new Set(
      (
        await mongo
          .collection(c)
          .find({}, { projection: { _id: 1 } })
          .toArray()
      ).map(idOf),
    );
  const field = async (c: string, f: string) =>
    new Set(
      (
        await mongo
          .collection(c)
          .find({}, { projection: { [f]: 1 } })
          .toArray()
      ).map((d) => String(d[f]).toUpperCase()),
    );
  return {
    products: await ids('products'),
    rawMaterialIds: await ids('rawmaterials'),
    rawMaterialCodes: await field('rawmaterials', 'rawMaterialCode'),
    machineCodes: await field('machines', 'machineId'),
    manualJobs: await ids('manualjobs'),
    suppliers: await ids('suppliers'),
    grns: await ids('rawmaterialstocks'),
    orders: await ids('orders'),
    invoices: await ids('invoices'),
    customers: await ids('businesscustomers'),
    salesLedgers: await ids('salesledgers'),
  };
}

export async function migrate(mongo: MongoDb, prisma: PrismaClient, opts: MigrateOptions): Promise<MigrationResult> {
  const failures: Failure[] = [];
  const warnings: Warning[] = [];
  const steps: StepStats[] = [];
  const sourceRefs = opts.dryRun ? await loadSourceRefs(mongo) : null;

  const run = opts.dryRun
    ? null
    : await prisma.dataMigrationRun.create({ data: { sourceDb: mongo.databaseName, status: 'running' } });

  const recordFailure = async (stepKey: string, collection: string, doc: Doc, e: unknown) => {
    const failure = { step: stepKey, collection, legacyId: idOf(doc), reason: reasonOf(e) };
    failures.push(failure);
    opts.log(`  ✗ ${collection} ${failure.legacyId}: ${failure.reason}`);
    if (run) {
      await prisma.dataMigrationFailure.create({
        data: {
          runId: run.id,
          collection,
          legacyId: failure.legacyId,
          reason: `[${stepKey}] ${failure.reason}`,
          document: BSON.EJSON.serialize(doc, { relaxed: true }),
        },
      });
    }
  };

  for (const s of STEPS) {
    const refs = sourceRefs ?? (await loadRefs(prisma));
    const ctx: StepContext = {
      refs,
      warn: (collection, legacyId, message, data) => {
        // Line-level warnings repeat for steps that read the same collection twice; keep one.
        if (!warnings.some((w) => w.collection === collection && w.legacyId === legacyId && w.message === message)) {
          warnings.push({ collection, legacyId, message, data });
        }
      },
    };
    const stats: StepStats = {
      step: s.key,
      collection: s.collection,
      target: s.target,
      discovered: 0,
      migrated: 0,
      failed: 0,
    };
    let batch: Array<{ doc: Doc; item: unknown }> = [];

    const flush = async () => {
      if (!batch.length) return;
      const current = batch;
      batch = [];
      if (opts.dryRun) {
        stats.migrated += current.length;
        return;
      }
      try {
        await prisma.$transaction(
          async (tx) => {
            for (const b of current) await s.write(tx, b.item);
          },
          { timeout: 120_000, maxWait: 20_000 },
        );
        stats.migrated += current.length;
      } catch {
        // Isolate the failing document(s): retry one by one, each in its own transaction.
        for (const b of current) {
          try {
            await prisma.$transaction((tx) => s.write(tx, b.item), { timeout: 60_000 });
            stats.migrated += 1;
          } catch (e) {
            stats.failed += 1;
            await recordFailure(s.key, s.collection, b.doc, e);
          }
        }
      }
    };

    const cursor = mongo.collection(s.collection).find({}).sort({ _id: 1 }).batchSize(opts.batchSize);
    for await (const raw of cursor) {
      const doc = raw as Doc;
      stats.discovered += 1;
      try {
        batch.push({ doc, item: s.transform(doc, ctx) });
      } catch (e) {
        stats.failed += 1;
        await recordFailure(s.key, s.collection, doc, e);
      }
      if (batch.length >= opts.batchSize) await flush();
    }
    await flush();
    steps.push(stats);
    opts.log(
      `✓ ${s.key.padEnd(22)} discovered ${stats.discovered}, migrated ${stats.migrated}, failed ${stats.failed}`,
    );
  }

  // Collections the application no longer uses: archive every document as JSON (nothing is lost).
  const archived: MigrationResult['archived'] = [];
  const names = (await mongo.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).sort();
  for (const name of names.filter((n) => !APP_COLLECTIONS.has(n) && !n.startsWith('system.'))) {
    const docs = (await mongo.collection(name).find({}).toArray()) as Doc[];
    let count = 0;
    for (const doc of docs) {
      if (opts.dryRun) {
        count += 1;
        continue;
      }
      try {
        const document = BSON.EJSON.serialize(doc, { relaxed: true }) as object;
        await prisma.legacyDocument.upsert({
          where: { collection_legacyId: { collection: name, legacyId: idOf(doc) } },
          create: { collection: name, legacyId: idOf(doc), document },
          update: { document },
        });
        count += 1;
      } catch (e) {
        await recordFailure('archive', name, doc, e);
      }
    }
    archived.push({ collection: name, discovered: docs.length, archived: count });
    opts.log(`✓ archive ${name.padEnd(20)} ${count}/${docs.length} document(s)`);
  }

  if (run) {
    await prisma.dataMigrationRun.update({
      where: { id: run.id },
      data: {
        finishedAt: new Date(),
        status: failures.length ? 'completed_with_failures' : 'completed',
        summary: JSON.parse(JSON.stringify({ steps, archived, warnings: warnings.map(({ data: _d, ...w }) => w) })),
      },
    });
  }
  return { runId: run?.id ?? null, steps, failures, warnings, archived };
}
