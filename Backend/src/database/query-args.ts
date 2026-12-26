import { MODELS, type ModelMeta } from '../generated/prisma-metadata';
import { isObjectId } from '../common/utils/object-id';

/**
 * Keeps SQL semantics for query filters on MongoDB, so the services' queries mean what they always meant:
 *
 * - Text that is not a valid id matches nothing (MongoDB's connector raises an error instead).
 * - Searched text is literal. The connector turns `contains`, `startsWith` and `endsWith` into a regular expression
 *   without escaping it, so "PRB.1" would match "PRBX1" and "(" would be an error.
 * - A comparison (`lt`, `lte`, `not`, `notIn`) never matches a null. In MongoDB null sorts before every value,
 *   so `{ lockedUntil: { lt: now } }` would match users who were never locked.
 */
export type Args = Record<string, unknown>;

/** A well-formed id that no record has. */
const NO_MATCH = 'f'.repeat(24);

export const isRecord = (v: unknown): v is Args =>
  typeof v === 'object' &&
  v !== null &&
  !Array.isArray(v) &&
  !(v instanceof Date) &&
  !(v instanceof Uint8Array) &&
  (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);

const validId = (v: unknown): unknown => (typeof v === 'string' && !isObjectId(v) ? NO_MATCH : v);

function idFilter(filter: unknown): unknown {
  if (!isRecord(filter)) return validId(filter);
  const out: Args = {};
  for (const [op, v] of Object.entries(filter)) {
    if ((op === 'in' || op === 'notIn') && Array.isArray(v)) out[op] = v.filter((x) => validId(x) === x);
    else out[op] = op === 'not' ? idFilter(v) : validId(v);
  }
  return out;
}

const TEXT_SEARCH = ['contains', 'startsWith', 'endsWith'] as const;

function literalText(filter: unknown): unknown {
  if (!isRecord(filter)) return filter;
  const out = { ...filter };
  for (const op of TEXT_SEARCH) {
    const text = out[op];
    if (typeof text === 'string') out[op] = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  if (out.not !== undefined) out.not = literalText(out.not);
  return out;
}

const excludesNull = (filter: Args): boolean =>
  filter.lt !== undefined ||
  filter.lte !== undefined ||
  filter.notIn !== undefined ||
  (filter.not !== undefined && filter.not !== null);

const each = (v: unknown, fn: (x: unknown) => unknown): unknown => (Array.isArray(v) ? v.map(fn) : fn(v));

export function normalizeWhere(model: string, where: unknown): unknown {
  if (!isRecord(where)) return where;
  const meta: ModelMeta = MODELS[model];
  const out: Args = {};
  const notNull: Args[] = [];
  for (const [key, v] of Object.entries(where)) {
    const field = meta.fields[key];
    const relation = meta.relations[key];
    if (field) {
      out[key] = field.objectId ? idFilter(v) : literalText(v);
      if (field.nullable && !field.list && isRecord(v) && excludesNull(v)) notNull.push({ [key]: { not: null } });
    } else if (relation) {
      out[key] = relationFilter(relation.model, v);
    } else if (key === 'AND' || key === 'OR' || key === 'NOT') {
      out[key] = each(v, (x) => normalizeWhere(model, x));
    } else {
      // Compound unique key, e.g. companyId_moduleKey: { companyId, moduleKey }.
      out[key] = normalizeWhere(model, v);
    }
  }
  if (notNull.length) out.AND = [...(out.AND === undefined ? [] : [out.AND].flat()), ...notNull];
  return out;
}

function relationFilter(model: string, filter: unknown): unknown {
  if (!isRecord(filter)) return filter;
  const ops = ['is', 'isNot', 'some', 'every', 'none'];
  if (!Object.keys(filter).some((k) => ops.includes(k))) return normalizeWhere(model, filter);
  return Object.fromEntries(Object.entries(filter).map(([op, v]) => [op, normalizeWhere(model, v)]));
}

/** `include` / `select`: normalise the filters of nested relations and relation counts. */
function normalizeSelection(model: string, selection: unknown): unknown {
  if (!isRecord(selection)) return selection;
  const meta = MODELS[model];
  return Object.fromEntries(
    Object.entries(selection).map(([key, v]) => {
      if (key === '_count' && isRecord(v)) return [key, { ...v, select: normalizeSelection(model, v.select) }];
      const relation = meta.relations[key];
      return [key, relation && isRecord(v) ? normalizeArgs(relation.model, v) : v];
    }),
  );
}

export function normalizeArgs(model: string, args: Args): Args {
  const out = { ...args };
  if (out.where !== undefined) out.where = normalizeWhere(model, out.where);
  if (out.include !== undefined) out.include = normalizeSelection(model, out.include);
  if (out.select !== undefined) out.select = normalizeSelection(model, out.select);
  return out;
}
