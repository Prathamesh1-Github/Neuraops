import { ObjectId, type Db, type Document, type IndexDescription } from 'mongodb';
import { COLLECTION_CHECKS } from '../../src/database/collection-checks';
import { SCHEMA_VERSION } from '../../src/database/schema-version';
import { isTenantModel } from '../../src/database/tenant-models';
import { MODELS, type ModelMeta } from '../../src/generated/prisma-metadata';

/** The placeholder company id in schema.prisma: a document that still has it was written around the API. */
const NO_COMPANY = new ObjectId('0'.repeat(24));
const LOCKS = 'locks';
const LOCK_LIFETIME_SECONDS = 24 * 60 * 60;

const BSON_TYPE: Record<string, string> = { DateTime: 'date', Int: 'int', Float: 'double', Boolean: 'bool' };

export function indexesOf(meta: ModelMeta): IndexDescription[] {
  const out: IndexDescription[] = [];
  for (const index of meta.indexes) {
    // (company, id) only makes composite references possible in the schema; _id is unique already.
    if (index.unique && index.fields.some((f) => meta.fields[f.name].id)) continue;
    const columns = index.fields.map((f) => ({ ...f, meta: meta.fields[f.name] }));
    const name =
      index.name ?? `${meta.collection}_${columns.map((c) => c.meta.column).join('_')}_${index.unique ? 'key' : 'idx'}`;
    const optional = columns.filter((c) => c.meta.nullable);
    out.push({
      name,
      key: Object.fromEntries(columns.map((c) => [c.meta.column, c.desc ? -1 : 1])),
      ...(index.unique ? { unique: true } : {}),
      // As in SQL, documents without a value never clash: only documents that have one are in the unique index.
      ...(index.unique && optional.length
        ? {
            partialFilterExpression: Object.fromEntries(
              optional.map((c) => [
                c.meta.column,
                { $type: c.meta.objectId ? 'objectId' : (BSON_TYPE[c.meta.type] ?? 'string') },
              ]),
            ),
          }
        : {}),
    });
  }
  return out;
}

export function validatorOf(model: string, meta: ModelMeta): Document {
  const rules: Document[] = [];
  if (isTenantModel(model)) rules.push({ company_id: { $type: 'objectId', $ne: NO_COMPANY } });
  for (const expression of Object.values(COLLECTION_CHECKS[meta.collection] ?? {})) rules.push({ $expr: expression });
  return rules.length ? { $and: rules } : {};
}

export async function setUpDatabase(db: Db): Promise<{ collections: number; indexes: number; version: number }> {
  const hello = await db.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== 'isdbgrid')
    throw new Error('MongoDB must run as a replica set (a single node is enough): the API needs transactions');

  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
  let indexes = 0;
  const prepare = async (collection: string, validator: Document, wanted: IndexDescription[]) => {
    if (existing.has(collection))
      await db.command({ collMod: collection, validator, validationLevel: 'strict', validationAction: 'error' });
    else await db.createCollection(collection, { validator });
    if (wanted.length) await db.collection(collection).createIndexes(wanted);
    indexes += wanted.length;
  };

  for (const [model, meta] of Object.entries(MODELS))
    await prepare(meta.collection, validatorOf(model, meta), indexesOf(meta));
  await prepare(LOCKS, {}, [{ name: 'locks_expiry', key: { at: 1 }, expireAfterSeconds: LOCK_LIFETIME_SECONDS }]);

  await db
    .collection<{ _id: string }>(MODELS.DatabaseSchemaState.collection)
    .updateOne({ _id: 'schema' }, { $set: { version: SCHEMA_VERSION, applied_at: new Date() } }, { upsert: true });
  return { collections: Object.keys(MODELS).length + 1, indexes, version: SCHEMA_VERSION };
}
