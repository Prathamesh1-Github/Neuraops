import { newObjectId } from '../common/utils/object-id';
import { MODELS, type ModelMeta, type RelationMeta } from '../generated/prisma-metadata';
import { DataIntegrityError, TenantContextMissingError } from './errors';
import { isRecord, type Args } from './query-args';
import { isTenantModel } from './tenant-models';

/** A foreign key written by an operation, checked before the write (see reference-checks.ts). */
export interface Reference {
  model: string;
  relation: string;
  target: string;
  /** Target field → value it must have. */
  key: Record<string, string>;
}

/** What a write is about to store, collected while its data is prepared. */
export class WritePlan {
  readonly now = new Date();
  readonly created: Array<{ model: string; id: string }> = [];
  readonly references: Reference[] = [];

  constructor(
    /** Company every ERP document of this write belongs to; undefined for platform and owner access. */
    readonly companyId: string | undefined,
  ) {}
}

const isTenantRow = (model: string, field: string) => field === 'companyId' && isTenantModel(model);

export const otherCompanyError = (model: string) =>
  new DataIntegrityError(`Tenant isolation: ${MODELS[model].collection} row belongs to another company`);

/** The value an update writes: `{ field: value }` or `{ field: { set: value } }`. */
const written = (v: unknown): unknown => (isRecord(v) && 'set' in v ? v.set : v);

function addReferences(
  model: string,
  meta: ModelMeta,
  data: Args,
  plan: WritePlan,
  companyId: unknown,
  parent?: RelationMeta,
): void {
  for (const [name, relation] of Object.entries(meta.relations)) {
    if (!relation.from.length || relation === parent) continue;
    // The company alone is no reason to check a composite key: only its other field says what is referenced.
    const own = relation.from.filter((f) => f !== 'companyId' || relation.from.length === 1);
    if (!own.some((f) => written(data[f]) !== undefined)) continue;
    const key: Record<string, string> = {};
    relation.from.forEach((from, i) => {
      const v = from === 'companyId' ? (written(data[from]) ?? companyId) : written(data[from]);
      if (typeof v === 'string') key[relation.to[i]] = v;
    });
    // A null in any part means "no reference", as in SQL.
    if (relation.from.some((_, i) => key[relation.to[i]] === undefined)) continue;
    if (relation.model === 'Company' && key.id === plan.companyId) continue;
    // Optional references carry only the id; the referenced record must still be of the same company.
    if (isTenantModel(relation.model) && !key.companyId && typeof companyId === 'string') key.companyId = companyId;
    plan.references.push({ model, relation: name, target: relation.model, key });
  }
}

/**
 * Complete the data of a new document: id, company, timestamps, and an explicit null for every optional field not
 * given. MongoDB does not store missing fields, and `where: { field: null }` does not match a missing field.
 */
export function prepareCreate(
  model: string,
  input: unknown,
  plan: WritePlan,
  parent?: { relation: RelationMeta; companyId: unknown },
): Args {
  const meta = MODELS[model];
  const data: Args = { ...(input as Args) };
  // Fields of the back-reference are set by the parent.
  const fromParent = new Set(parent?.relation.from);

  for (const [name, f] of Object.entries(meta.fields)) {
    if (fromParent.has(name)) continue;
    const given = data[name];
    if (isTenantRow(model, name)) {
      if (given === undefined) {
        if (!plan.companyId) throw new TenantContextMissingError(model);
        data[name] = plan.companyId;
      } else if (plan.companyId && given !== plan.companyId) throw otherCompanyError(model);
      continue;
    }
    if (given !== undefined) continue;
    if (f.id && f.objectId) data[name] = newObjectId();
    else if (f.timestamp) data[name] = plan.now;
    else if (f.list && !f.hasDefault) data[name] = [];
    else if (f.nullable && f.type !== 'Json') data[name] = null;
  }

  if (typeof data.id === 'string') plan.created.push({ model, id: data.id });
  const companyId = fromParent.has('companyId') ? parent?.companyId : data.companyId;
  addReferences(model, meta, data, plan, companyId, parent?.relation);
  prepareNested(model, data, plan, model === 'Company' ? data.id : companyId);
  return data;
}

/** Nested writes: only new children (`create`, `createMany`) are supported, which is all the services use. */
function prepareNested(model: string, data: Args, plan: WritePlan, companyId: unknown): void {
  for (const [name, relation] of Object.entries(MODELS[model].relations)) {
    const nested = data[name];
    if (nested === undefined) continue;
    if (
      !isRecord(nested) ||
      relation.from.length ||
      Object.keys(nested).some((k) => !['create', 'createMany'].includes(k))
    )
      throw new DataIntegrityError(
        `${model}.${name}: write the reference field, or change the related records with their own query`,
      );
    const back = Object.values(MODELS[relation.model].relations).find(
      (r) => r.name === relation.name && r.model === model && r.from.length > 0,
    );
    if (!back) throw new DataIntegrityError(`${model}.${name}: no reference back from ${relation.model}`);
    const child = (x: unknown) => prepareCreate(relation.model, x, plan, { relation: back, companyId });
    const out: Args = {};
    if (nested.create !== undefined) out.create = [nested.create].flat().map(child);
    if (isRecord(nested.createMany)) out.createMany = { data: [nested.createMany.data].flat().map(child) };
    data[name] = out;
  }
}

/** Complete the data of a change: the update time, and the references it sets. */
export function prepareUpdate(model: string, input: unknown, plan: WritePlan, companyId: unknown): Args {
  const meta = MODELS[model];
  const data: Args = { ...(input as Args) };
  if (isTenantRow(model, 'companyId') && plan.companyId) {
    const moved = written(data.companyId);
    if (moved !== undefined && moved !== plan.companyId) throw otherCompanyError(model);
  }
  for (const [name, f] of Object.entries(meta.fields)) {
    if (f.timestamp === 'updated' && data[name] === undefined) data[name] = plan.now;
  }
  addReferences(model, meta, data, plan, written(data.companyId) ?? companyId);
  prepareNested(model, data, plan, companyId);
  return data;
}
