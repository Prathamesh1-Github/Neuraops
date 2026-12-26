import type { Prisma, PrismaClient } from '../generated/prisma/client';
import { MODELS } from '../generated/prisma-metadata';
import { COLLECTION_CHECKS } from './collection-checks';
import {
  DataIntegrityError,
  foreignKeyError,
  isRequiredRelationViolation,
  isUniqueViolation,
  isValidationFailure,
  isWriteConflict,
  RetryTransactionError,
  TenantContextMissingError,
} from './errors';
import { assertOperationAllowed, RULES, type Row, type RuleContext } from './integrity-rules';
import { isRecord, normalizeArgs, type Args } from './query-args';
import { isTenantModel } from './tenant-models';
import { prepareCreate, prepareUpdate, WritePlan, type Reference } from './write-data';

/**
 * The write path of the database layer. Every model operation of the API goes through here:
 *
 * - reads get the company filter and SQL null semantics (query-args.ts);
 * - writes get complete data (write-data.ts), reference checks and integrity rules (integrity-rules.ts), all in one
 *   transaction with the write itself;
 * - transactions that lose a write conflict run again (runTransaction).
 */
export type Tx = Prisma.TransactionClient;
type Operation = (args?: Args) => Promise<unknown>;
type Delegate = Record<string, Operation>;

/** Who is asking: a request (ERP models need its company), or the owner (scripts and tests, no company filter). */
export type Access = { kind: 'request'; companyId: string | undefined } | { kind: 'owner' };

const companyOf = (access: Access): string | undefined => (access.kind === 'request' ? access.companyId : undefined);

/** `stockIntake` → `StockIntake`, for the client's model properties only. */
const MODEL_BY_PROPERTY = new Map(Object.keys(MODELS).map((m) => [m[0].toLowerCase() + m.slice(1), m]));
const propertyOf = (model: string) => model[0].toLowerCase() + model.slice(1);
export const modelOf = (property: string | symbol): string | undefined =>
  typeof property === 'string' ? MODEL_BY_PROPERTY.get(property) : undefined;

const delegateOf = (client: object, model: string) => Reflect.get(client, propertyOf(model)) as Delegate;

const WRITES = new Set(['create', 'createMany', 'update', 'updateMany', 'upsert', 'delete', 'deleteMany']);

/** State of one attempt of a transaction. */
class Attempt {
  /** MongoDB has aborted the transaction: whatever happens next, it has to run again. */
  conflicted = false;
  readonly atCommit: Array<() => Promise<void>> = [];

  constructor(
    readonly tx: Tx,
    readonly access: Access,
  ) {}

  async watch<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (e) {
      if (isWriteConflict(e)) this.conflicted = true;
      throw e;
    }
  }
}

// ───────────── Reads ─────────────

/** Add the company to the filter, and refuse ERP models without one. */
function scoped(model: string, args: Args | undefined, access: Access): Args {
  const out = normalizeArgs(model, args ?? {});
  if (access.kind === 'owner' || !isTenantModel(model)) return out;
  if (!access.companyId) throw new TenantContextMissingError(model);
  return { ...out, where: { ...(isRecord(out.where) ? out.where : {}), companyId: access.companyId } };
}

// ───────────── Writes ─────────────

/** Every referenced record exists, and belongs to the same company. */
async function checkReferences(tx: Tx, references: Reference[]): Promise<void> {
  const groups = new Map<string, { ref: Reference; field: string; values: Set<string>; rest: Args }>();
  for (const ref of references) {
    const field = Object.keys(ref.key).find((k) => k !== 'companyId')!;
    const { [field]: value, ...rest } = ref.key;
    const groupKey = JSON.stringify([ref.model, ref.relation, field, rest]);
    const group = groups.get(groupKey) ?? { ref, field, values: new Set<string>(), rest };
    group.values.add(MODELS[ref.target].fields[field].objectId ? value.toLowerCase() : value);
    groups.set(groupKey, group);
  }
  for (const { ref, field, values, rest } of groups.values()) {
    const where = normalizeArgs(ref.target, { where: { ...rest, [field]: { in: [...values] } } }).where;
    const found = (await delegateOf(tx, ref.target).findMany({ where, select: { [field]: true } })) as Args[];
    const have = new Set(found.map((r) => r[field]));
    const missing = [...values].find((v) => !have.has(v));
    if (missing !== undefined)
      throw foreignKeyError(
        `${MODELS[ref.model].collection}.${ref.relation} references a ${MODELS[ref.target].collection} row ` +
          `(${missing}) that does not exist or belongs to another company`,
      );
  }
}

/** The records a write is about to change. */
async function findRows(tx: Tx, model: string, where: unknown): Promise<Row[]> {
  const { fields, relations } = MODELS[model];
  const filter: Args = {};
  for (const [key, v] of Object.entries(isRecord(where) ? where : {})) {
    // findMany takes no compound unique keys (companyId_moduleKey: {…}): filter by their fields.
    const isCompound = !(key in fields) && !(key in relations) && !['AND', 'OR', 'NOT'].includes(key);
    if (isCompound) Object.assign(filter, v);
    else filter[key] = v;
  }
  return (await delegateOf(tx, model).findMany({ where: filter })) as Row[];
}

async function runCreatedRules(attempt: Attempt, plan: WritePlan): Promise<void> {
  const byModel = new Map<string, string[]>();
  for (const { model, id } of plan.created) byModel.set(model, [...(byModel.get(model) ?? []), id]);
  for (const [model, ids] of byModel) {
    const rule = RULES[model as Prisma.ModelName]?.created;
    if (!rule) continue;
    const ctx = ruleContext(attempt);
    for (const row of await findRows(attempt.tx, model, { id: { in: ids } })) await rule(row, ctx);
  }
}

const ruleContext = (attempt: Attempt): RuleContext => ({
  tx: attempt.tx,
  atCommit: (check) => attempt.atCommit.push(check),
});

async function create(attempt: Attempt, model: string, op: string, args: Args): Promise<unknown> {
  const plan = new WritePlan(companyOf(attempt.access));
  const data =
    op === 'createMany'
      ? [args.data].flat().map((d) => prepareCreate(model, d, plan))
      : prepareCreate(model, args.data ?? {}, plan);
  await checkReferences(attempt.tx, plan.references);
  const result = await delegateOf(attempt.tx, model)[op]({ ...normalizeArgs(model, args), data });
  await runCreatedRules(attempt, plan);
  return result;
}

async function update(attempt: Attempt, model: string, op: string, args: Args): Promise<unknown> {
  assertOperationAllowed(model, 'update');
  const { tx, access } = attempt;
  const target = scoped(model, args, access);
  const rule = RULES[model as Prisma.ModelName]?.updated;
  const hasCompany = MODELS[model].fields.companyId !== undefined;
  const plan = new WritePlan(companyOf(access));
  // The owner has no company in context: take it from the documents being changed.
  const needRows = !!rule || (hasCompany && !plan.companyId);
  const before = needRows ? await findRows(tx, model, target.where) : [];
  const companies = plan.companyId ? [plan.companyId] : [...new Set(before.map((r) => r.companyId))];
  let data = prepareUpdate(model, args.data ?? {}, plan, companies[0]);
  for (const other of companies.slice(1)) data = prepareUpdate(model, args.data ?? {}, plan, other);
  await checkReferences(tx, plan.references);
  const result = await delegateOf(tx, model)[op]({ ...target, data });
  await runCreatedRules(attempt, plan);
  if (rule && before.length) {
    const ctx = ruleContext(attempt);
    const after = new Map(
      (await findRows(tx, model, { id: { in: before.map((r) => r.id) } })).map((r) => [r.id, r] as const),
    );
    for (const row of before) {
      const now = after.get(row.id);
      if (now) await rule(row, now, ctx);
    }
  }
  return result;
}

async function remove(attempt: Attempt, model: string, op: string, args: Args): Promise<unknown> {
  assertOperationAllowed(model, 'delete');
  const { tx, access } = attempt;
  const target = scoped(model, args, access);
  const rule = RULES[model as Prisma.ModelName]?.deleting;
  if (rule) {
    const ctx = ruleContext(attempt);
    for (const row of await findRows(tx, model, target.where)) await rule(row, ctx);
  }
  return delegateOf(tx, model)[op](target);
}

async function upsert(attempt: Attempt, model: string, args: Args): Promise<unknown> {
  const { create: createData, update: updateData, where, ...selection } = args;
  const target = scoped(model, { where }, attempt.access);
  if (await delegateOf(attempt.tx, model).findUnique(target))
    return update(attempt, model, 'update', { ...selection, where, data: updateData });
  try {
    return await create(attempt, model, 'create', { ...selection, data: createData });
  } catch (e) {
    // Someone else may have created it since the lookup: start again and update it.
    if (isUniqueViolation(e)) throw new RetryTransactionError(e as Error);
    throw e;
  }
}

async function write(attempt: Attempt, model: string, op: string, args: Args): Promise<unknown> {
  try {
    if (op === 'create' || op === 'createMany') return await create(attempt, model, op, args);
    if (op === 'upsert') return await upsert(attempt, model, args);
    if (op === 'delete' || op === 'deleteMany') return await remove(attempt, model, op, args);
    return await update(attempt, model, op, args);
  } catch (e) {
    if (isRequiredRelationViolation(e))
      throw foreignKeyError(`${MODELS[model].collection} row is still referenced by other records`);
    if (isValidationFailure(e)) {
      const checks = Object.keys(COLLECTION_CHECKS[MODELS[model].collection] ?? {}).join(', ');
      throw new DataIntegrityError(`${MODELS[model].collection}: the document breaks a stored rule (${checks})`);
    }
    throw e;
  }
}

// ───────────── Transactions ─────────────

const TX_OPTIONS = { maxWait: 10_000, timeout: 60_000 } as const;
export type TransactionOptions = Partial<Record<keyof typeof TX_OPTIONS, number>>;

/** How long a transaction keeps trying when it loses write conflicts. */
const RETRY_FOR_MS = 30_000;
const MAX_PAUSE_MS = 250;

const pause = (attempt: number) =>
  new Promise((r) => setTimeout(r, Math.random() * Math.min(MAX_PAUSE_MS, 10 * 2 ** Math.min(attempt, 6)) + 2));

function guardTransaction(attempt: Attempt): Tx {
  return new Proxy(attempt.tx, {
    get(target, property) {
      const model = modelOf(property);
      const value = Reflect.get(target, property, target) as unknown;
      if (model)
        return guardDelegate(model, attempt.access, value as Delegate, (op, args) =>
          attempt.watch(() => write(attempt, model, op, args)),
        );
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) =>
        attempt.watch(() => (value as (...a: unknown[]) => Promise<unknown>).apply(target, args));
    },
  });
}

/**
 * Run `fn` in a transaction. PostgreSQL makes the second of two conflicting transactions wait; MongoDB aborts it. So
 * an aborted transaction runs again from the start and then sees what the first one committed. `fn` must therefore
 * keep its results inside: anything it changes outside the transaction would be applied twice.
 */
export async function runTransaction<T>(
  client: PrismaClient,
  access: Access,
  fn: (tx: Tx) => Promise<T>,
  options?: TransactionOptions,
): Promise<T> {
  // performance.now(): the demo environment replaces Date with a virtual clock.
  const giveUpAt = performance.now() + RETRY_FOR_MS;
  let retriedOnce = false;
  for (let n = 1; ; n++) {
    let attempt: Attempt | undefined;
    try {
      return await client.$transaction(
        async (raw) => {
          const current = (attempt = new Attempt(raw, access));
          const result = await fn(guardTransaction(current));
          for (const check of current.atCommit) await check();
          return result;
        },
        { ...TX_OPTIONS, ...options },
      );
    } catch (e) {
      if (!(attempt?.conflicted || isWriteConflict(e)) || performance.now() > giveUpAt) throw e;
      if (e instanceof RetryTransactionError && e.original) {
        if (retriedOnce) throw e.original;
        retriedOnce = true;
      }
      await pause(n);
    }
  }
}

// ───────────── Client ─────────────

function guardDelegate(
  model: string,
  access: Access,
  delegate: Delegate,
  onWrite: (op: string, args: Args) => Promise<unknown>,
): Delegate {
  return new Proxy(delegate, {
    get(target, op) {
      const fn = Reflect.get(target, op, target) as unknown;
      if (typeof op !== 'string' || typeof fn !== 'function') return fn;
      if (WRITES.has(op)) return async (args?: Args) => onWrite(op, args ?? {});
      return async (args?: Args) => (fn as Operation).call(target, scoped(model, args, access));
    },
  });
}

/** Model property of a client outside a transaction: each write runs in a transaction of its own. */
export function guardModel(client: PrismaClient, model: string, access: Access): object {
  return guardDelegate(model, access, delegateOf(client, model), (op, args) =>
    runTransaction(client, access, (tx) => delegateOf(tx, model)[op](args)),
  );
}
