import { BadRequestError, NotFoundError } from '../../common/errors/app-errors';
import { mergeDefined, type JsonObject } from '../../common/serialization/json';
import { currentCompanyId } from '../../common/context/request-context';
import type { PrismaService, Tx } from '../../database/prisma.service';
import type { StockItemType } from '../../generated/prisma/client';
import type { AuditService } from '../audit/audit.service';
import { changedFields } from '../audit/changes';
import { recordMovements } from '../inventory/stock-ledger';

export interface CrudNames {
  /** Human label used in messages, e.g. "Machine". */
  label: string;
  /** Key of the list in `GET /path` responses, e.g. "machines". */
  listKey: string;
  /** Key of the record in single-item responses, e.g. "machine". */
  itemKey: string;
}

/**
 * Standard list / get / create / update / delete for master data — the typed successor of the
 * legacy `crudFactory`. Updates load the record, apply only the provided fields and validate the
 * merged result, so calculated fields and cross-field rules always hold. Every write is atomic.
 *
 * Subclasses provide data access, validation (`write`) and serialisation, plus optional hooks.
 */
export abstract class MasterCrudService<Row extends { id: string }, Draft extends object> {
  protected abstract readonly names: CrudNames;
  /**
   * Audit action prefix (e.g. `product` → `product.created` / `product.updated` / `product.deleted`).
   * Creates, edits and deletions of master data are audited in the same transaction (A5): prices, BOMs,
   * cost and credit terms feed every cost, valuation and ledger figure.
   */
  protected abstract readonly auditEntity: string;
  /** Draft fields left out of the audited changes (stock levels are audited as stock adjustments). */
  protected readonly auditIgnore: readonly string[] = [];

  constructor(
    protected readonly prisma: PrismaService,
    protected readonly auditTrail?: AuditService,
  ) {}

  /** All rows in list order, with the relations needed for the list response. */
  protected abstract findAll(): Promise<Row[]>;
  /** One row with its relations, or null. */
  protected abstract findById(id: string, db?: Tx): Promise<Row | null>;
  /** Editable representation of a stored row (API field names and labels). */
  protected abstract toDraft(row: Row): Draft;
  /** Validate the draft and insert (id = null) or update it. Returns the row id. */
  protected abstract write(tx: Tx, id: string | null, draft: Draft): Promise<string>;
  /** Response shape. `populated` = list/get (references expanded) vs create/update (raw ids). */
  protected abstract serialize(row: Row, populated: boolean): JsonObject;

  /** Compute derived values or normalise input before validation. */
  protected prepare(draft: Draft, _existing: Row | null, _tx: Tx): Promise<Draft> | Draft {
    return draft;
  }

  /** Runs after a successful write, inside the same transaction. */
  protected afterSave(_tx: Tx, _id: string): Promise<void> | void {}

  /**
   * Lock the row before an update reads it. Rows whose stock is moved by other operations (GRN,
   * production, delivery) must override this: an update writes every field back, so without the
   * lock a stock movement committed between the read and the write would be silently undone.
   */
  protected lockForUpdate(_tx: Tx, _id: string): Promise<void> | void {}

  /** Runs after a create, inside the same transaction (e.g. record an opening stock movement). */
  protected afterCreate(_tx: Tx, _id: string): Promise<void> | void {}

  /** Runs after an update, inside the same transaction, with the row as it was before. */
  protected afterUpdate(_tx: Tx, _before: Row, _id: string): Promise<void> | void {}

  /** Throw a BadRequestError to block deletion. */
  protected beforeDelete(_row: Row): Promise<void> | void {}

  async list(): Promise<JsonObject> {
    const rows = await this.findAll();
    return { [this.names.listKey]: rows.map((r) => this.serialize(r, true)), count: rows.length };
  }

  async get(id: string): Promise<JsonObject> {
    return { [this.names.itemKey]: this.serialize(await this.require(id), true) };
  }

  async create(input: Partial<Draft>): Promise<JsonObject> {
    if (!input || typeof input !== 'object') throw new BadRequestError('Request body is required');
    const id = await this.prisma.transaction(async (tx) => {
      const draft = await this.prepare(mergeDefined({} as Draft, input), null, tx);
      const newId = await this.write(tx, null, draft);
      await this.afterSave(tx, newId);
      await this.afterCreate(tx, newId);
      const created = await this.require(newId, tx);
      await this.recordAudit(tx, 'created', newId, { record: this.auditable(this.toDraft(created)) });
      return newId;
    });
    const row = await this.require(id);
    return { message: `${this.names.label} saved`, [this.names.itemKey]: this.serialize(row, false) };
  }

  async update(id: string, input: Partial<Draft>): Promise<JsonObject> {
    await this.prisma.transaction(async (tx) => {
      await this.lockForUpdate(tx, id);
      const existing = await this.findById(id, tx);
      if (!existing) throw new NotFoundError(`${this.names.label} not found`);
      const draft = await this.prepare(mergeDefined(this.toDraft(existing), input), existing, tx);
      await this.write(tx, id, draft);
      await this.afterSave(tx, id);
      await this.afterUpdate(tx, existing, id);
      const changes = changedFields(
        this.auditable(this.toDraft(existing)),
        this.auditable(this.toDraft(await this.require(id, tx))),
      );
      if (Object.keys(changes).length) await this.recordAudit(tx, 'updated', id, { changes }, existing);
    });
    const row = await this.require(id);
    return { message: `${this.names.label} updated`, [this.names.itemKey]: this.serialize(row, false) };
  }

  async remove(id: string): Promise<JsonObject> {
    const row = await this.require(id);
    await this.beforeDelete(row);
    await this.prisma.transaction(async (tx) => {
      await this.deleteRow(id, tx);
      await this.recordAudit(tx, 'deleted', id, { record: this.auditable(this.toDraft(row)) }, row);
    });
    return { message: `${this.names.label} deleted` };
  }

  protected abstract deleteRow(id: string, tx: Tx): Promise<void>;

  /** The draft without the fields that are not audited here. */
  private auditable(draft: Draft): Record<string, unknown> {
    const skip = new Set([...ALWAYS_IGNORED, ...this.auditIgnore]);
    return Object.fromEntries(Object.entries(draft as Record<string, unknown>).filter(([k]) => !skip.has(k)));
  }

  private async recordAudit(
    tx: Tx,
    what: 'created' | 'updated' | 'deleted',
    id: string,
    metadata: Record<string, unknown>,
    before?: Row,
  ): Promise<void> {
    const ref = identify(this.toDraft(before ?? (await this.require(id, tx))) as Record<string, unknown>);
    await this.auditTrail?.record(
      {
        action: `${this.auditEntity}.${what}`,
        entityType: this.names.label,
        entityId: id,
        companyId: currentCompanyId() ?? null,
        metadata: { ...ref, ...metadata },
      },
      tx,
    );
  }

  protected async require(id: string, db?: Tx): Promise<Row> {
    const row = await this.findById(id, db);
    if (!row) throw new NotFoundError(`${this.names.label} not found`);
    return row;
  }

  /** Legacy `blockIf`: refuse an operation while dependent records exist. */
  protected static async blockIf(count: Promise<number> | number, message: string): Promise<void> {
    if ((await count) > 0) throw new BadRequestError(message);
  }
}

export interface StockItemRef {
  itemType: StockItemType;
  /** Audit entity type, e.g. "RawMaterial". */
  entityType: string;
  id: string;
  code: string;
  name: string;
  unitValue: number;
}

const ALWAYS_IGNORED = ['_id', 'id', 'createdAt', 'updatedAt', '__v'];
const CODE_FIELDS = ['rawMaterialCode', 'productId', 'machineId', 'code', 'gstNumber'];
const NAME_FIELDS = [
  'rawMaterialName',
  'productName',
  'machineName',
  'jobName',
  'supplierName',
  'customerName',
  'name',
];

/** Code and name of a master record, for the audit log. */
function identify(draft: Record<string, unknown>): { code?: unknown; name?: unknown } {
  const code = CODE_FIELDS.map((k) => draft[k]).find((v) => v !== undefined && v !== null && v !== '');
  const name = NAME_FIELDS.map((k) => draft[k]).find((v) => v !== undefined && v !== null && v !== '');
  return { ...(code !== undefined ? { code } : {}), ...(name !== undefined ? { name } : {}) };
}

/** Opening movement for an item created with stock (no-op for zero). */
export async function recordOpeningStock(tx: Tx, item: StockItemRef, quantity: number): Promise<void> {
  await recordMovements(tx, [
    {
      itemType: item.itemType,
      itemId: item.id,
      itemCode: item.code,
      itemName: item.name,
      movementType: 'OPENING',
      quantity,
      balanceAfter: quantity,
      unitValue: item.unitValue,
      reason: 'Opening stock entered with the new item',
    },
  ]);
}

/**
 * A stock level changed directly on the master record (not by a GRN, production or delivery), e.g. a
 * correction through PUT: recorded as an ADJUSTMENT movement and audited. No-op when unchanged.
 */
export async function recordStockEdit(
  audit: AuditService | undefined,
  tx: Tx,
  item: StockItemRef,
  from: number,
  to: number,
  reason = 'Changed on the master record',
): Promise<void> {
  if (Math.abs(from - to) < 1e-9) return;
  const change = Math.round((to - from) * 10000) / 10000;
  await recordMovements(tx, [
    {
      itemType: item.itemType,
      itemId: item.id,
      itemCode: item.code,
      itemName: item.name,
      movementType: 'ADJUSTMENT',
      quantity: change,
      balanceAfter: to,
      unitValue: item.unitValue,
      reason,
    },
  ]);
  await audit?.record(
    {
      action: 'inventory.stock_adjusted',
      entityType: item.entityType,
      entityId: item.id,
      companyId: currentCompanyId() ?? null,
      metadata: { code: item.code, name: item.name, from, to, change, reason },
    },
    tx,
  );
}

/** Turn "a, b; c" into ["a","b","c"] — forms may send arrays or comma-separated text. */
export function toList(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((s) => String(s).trim()).filter(Boolean);
  if (typeof v === 'string')
    return v
      .split(/[,;\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
  return [];
}
