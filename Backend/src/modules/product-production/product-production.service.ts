import {
  lockRecordingMode,
  machineMadeProductEntryClosed,
  machineMadeProductEntryReadOnly,
  machineMadeProducts,
} from '../production/recording-mode';
import { Injectable, Optional } from '@nestjs/common';
import { currentCompanyId } from '../../common/context/request-context';
import { Shifts, Uoms } from '../../common/enums';
import { BadRequestError, NotFoundError } from '../../common/errors/app-errors';
import { assertObjectId } from '../../common/pipes/object-id.pipe';
import type { JsonObject } from '../../common/serialization/json';
import { addDays, dayKey, startOfDay } from '../../common/utils/dates';
import { round2, round4 } from '../../common/utils/math';
import { newObjectId } from '../../common/utils/object-id';
import { isValidDate } from '../../common/validation/cast';
import { RecordValidator } from '../../common/validation/record-validator';
import { lockProductEntry, lockProducts, lockRawMaterialsByCode } from '../../database/locks';
import { PrismaService, type Tx } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { recordMovements, type MovementInput } from '../inventory/stock-ledger';
import { ACTIVE, activeUnless, INCLUDING_CORRECTED } from '../production/active-records';
import {
  correctedRunNotDeletable,
  dateRange,
  unifiedRunNotDeletable,
  windowDays,
} from '../production/production.rules';
import type { DateRangeQueryDto } from '../production/production.dto';
import type { ProductProductionDto } from './product-production.dto';
import {
  estimateUsage,
  PRODUCT_PRODUCTION_INCLUDE,
  serializeProductProduction,
  type ProductProductionRow,
} from './product-production.rules';

const NATURAL = [{ createdAt: 'asc' as const }, { id: 'asc' as const }];

@Injectable()
export class ProductProductionService {
  constructor(
    private readonly prisma: PrismaService,
    /** Optional so scripts (seed) can construct the service without an audit trail. */
    @Optional() private readonly audit?: AuditService,
  ) {}

  /**
   * Save one product-production entry and move stock:
   *   raw material stock −= actual usage (defaults to the BOM estimate)
   *   component stock    −= component qty × total units
   *   product stock      += good units
   * Throws (and the transaction rolls back) if any stock would go negative.
   */
  async record(
    tx: Tx,
    input: ProductProductionDto,
    /** D8: the machine entry of the same run (unified save). Unset for the legacy product entry. */
    opts: { productionId?: string; productionOrderId?: string | null } = {},
  ): Promise<ProductProductionRow> {
    const productId = assertObjectId(input.productId ?? '', '_id');
    // D8 slice 7: in unified mode the product daily entry is open only for products not made on a machine. The mode
    // lock comes first in the transaction (a run's own stock record, `opts.productionId`, is checked by the run save).
    if (!opts.productionId && (await lockRecordingMode(tx)) === 'unified') {
      const machine = input.machineId ? String(input.machineId).toUpperCase() : null;
      if (machine || (await machineMadeProducts(tx, [productId])).has(productId)) {
        const p = await tx.product.findUnique({ where: { id: productId }, select: { productName: true } });
        throw machineMadeProductEntryClosed([p?.productName ?? productId]);
      }
    }
    const bom = await tx.product.findUnique({
      where: { id: productId },
      include: { rawMaterials: { orderBy: { position: 'asc' } }, components: { orderBy: { position: 'asc' } } },
    });
    if (!bom) throw new BadRequestError('Selected product does not exist');
    const machineCode = input.machineId ? String(input.machineId).toUpperCase() : null;
    if (machineCode && !(await tx.machine.count({ where: { machineId: machineCode } })))
      throw new BadRequestError(`Machine ${machineCode} does not exist`);
    if (!opts.productionId) await this.assertNoUnifiedRun(tx, productId, machineCode, input);

    const total = Number(input.totalUnitsProduced) || 0;
    const { materials: estimated, components } = estimateUsage(bom, total);

    const actual: Record<string, number> = {};
    const given = input.actualMaterialUsed ?? {};
    for (const code of Object.keys(estimated)) {
      const v = given[code];
      actual[code] = round4(v === undefined || v === null || v === '' ? estimated[code] : Number(v));
      if (actual[code] < 0) throw new BadRequestError(`Actual usage for ${code} cannot be negative`);
    }

    // Lock every stock row this entry moves, then read current levels.
    await lockProducts(tx, [productId, ...Object.keys(components)].sort());
    await lockRawMaterialsByCode(tx, Object.keys(actual).sort());
    const product = await tx.product.findUniqueOrThrow({ where: { id: productId } });
    const raws = await tx.rawMaterial.findMany({
      where: { rawMaterialCode: { in: Object.keys(actual) } },
      orderBy: NATURAL,
    });
    const comps = await tx.product.findMany({ where: { id: { in: Object.keys(components) } }, orderBy: NATURAL });

    let materialCost = 0;
    const shortages: string[] = [];
    const rawUpdates = raws.map((rm) => {
      const used = actual[rm.rawMaterialCode];
      if (rm.currentStockLevel + 1e-9 < used) {
        shortages.push(
          `${rm.rawMaterialName}: need ${used} ${Uoms.toApi(rm.purchaseUOM)}, have ${round2(rm.currentStockLevel)}`,
        );
      }
      materialCost += used * rm.pricePerUnit;
      return {
        id: rm.id,
        code: rm.rawMaterialCode,
        name: rm.rawMaterialName,
        used,
        price: rm.pricePerUnit,
        currentStockLevel: round4(rm.currentStockLevel - used),
      };
    });
    const compUpdates = comps.map((c) => {
      const used = components[c.id];
      if (c.currentStock < used) shortages.push(`${c.productName}: need ${used}, have ${c.currentStock}`);
      materialCost += used * (c.totalProductionCost || 0);
      return {
        id: c.id,
        code: c.productId,
        name: c.productName,
        used,
        cost: c.totalProductionCost,
        currentStock: c.currentStock - used,
      };
    });
    if (shortages.length)
      throw new BadRequestError(`${product.productName} — not enough stock. ${shortages.join('; ')}`);

    // Entry rules (legacy model validation).
    const draft = {
      totalUnitsProduced: total,
      scrapUnits: Number(input.scrapUnits) || 0,
      reworkUnits: Number(input.reworkUnits) || 0,
      shift: input.shift || 'General',
      productionDate: input.productionDate || new Date(),
    };
    const v = new RecordValidator(draft);
    const totalUnits = v.requiredNumber('totalUnitsProduced', 'Total units is required', {
      min: [1, 'Enter at least 1 unit'],
    });
    const scrapUnits = v.requiredNumber('scrapUnits', undefined, { min: 0 });
    const reworkUnits = v.number('reworkUnits', 0, { min: 0 });
    const shift = v.requiredEnum('shift', Shifts);
    if (!isValidDate(draft.productionDate)) v.invalidate('productionDate', 'Invalid value for productionDate');
    if (scrapUnits > totalUnits) v.invalidate('scrapUnits', 'Scrap cannot exceed total units produced');
    const good = Math.max(totalUnits - scrapUnits, 0);
    if (reworkUnits > good) v.invalidate('reworkUnits', 'Rework cannot exceed good units');
    v.finish();

    for (const u of rawUpdates)
      await tx.rawMaterial.update({ where: { id: u.id }, data: { currentStockLevel: u.currentStockLevel } });
    for (const u of compUpdates)
      await tx.product.update({ where: { id: u.id }, data: { currentStock: u.currentStock } });
    await tx.product.update({ where: { id: productId }, data: { currentStock: product.currentStock + good } });

    const id = newObjectId();
    await tx.productProduction.create({
      data: {
        id,
        productId,
        machineId: machineCode,
        productionDate: draft.productionDate,
        shift,
        totalUnitsProduced: totalUnits,
        scrapUnits,
        reworkUnits,
        goodUnitsProduced: good,
        goodUnitsWithoutRework: Math.max(good - reworkUnits, 0),
        materialCost: round2(materialCost),
        productionId: opts.productionId ?? null,
        productionOrderId: opts.productionOrderId ?? null,
        notes: input.notes ?? null,
        materials: {
          create: Object.keys(estimated).map((code, position) => ({
            materialCode: code,
            estimatedQuantity: estimated[code],
            actualQuantity: actual[code],
            position,
          })),
        },
        components: {
          create: Object.entries(components).map(([componentProductId, quantity], position) => ({
            componentProductId,
            quantity,
            position,
          })),
        },
      },
    });
    const ref = {
      referenceType: 'ProductProduction',
      referenceId: id,
      referenceNumber: `${product.productId} ${dayKey(draft.productionDate)}`,
      occurredAt: new Date(draft.productionDate),
    };
    await recordMovements(tx, [
      ...rawUpdates.map((u) => ({
        ...ref,
        itemType: 'RAW_MATERIAL' as const,
        itemId: u.id,
        itemCode: u.code,
        itemName: u.name,
        movementType: 'PRODUCTION_ISSUE' as const,
        quantity: -u.used,
        balanceAfter: u.currentStockLevel,
        unitValue: u.price,
        reason: `For ${totalUnits} ${product.productName}`,
      })),
      ...compUpdates.map((u) => ({
        ...ref,
        itemType: 'PRODUCT' as const,
        itemId: u.id,
        itemCode: u.code,
        itemName: u.name,
        movementType: 'PRODUCTION_ISSUE' as const,
        quantity: -u.used,
        balanceAfter: u.currentStock,
        unitValue: u.cost,
        reason: `Component of ${totalUnits} ${product.productName}`,
      })),
      {
        ...ref,
        itemType: 'PRODUCT',
        itemId: productId,
        itemCode: product.productId,
        itemName: product.productName,
        movementType: 'PRODUCTION_OUTPUT',
        quantity: good,
        balanceAfter: product.currentStock + good,
        unitValue: product.totalProductionCost,
        reason: `${good} good of ${totalUnits} (${scrapUnits} scrap)`,
      },
    ]);
    return tx.productProduction.findUniqueOrThrow({
      where: { id, ...INCLUDING_CORRECTED },
      include: PRODUCT_PRODUCTION_INCLUDE,
    });
  }

  /**
   * D8 pilot guard (legacy path): refuse a product entry when the same run — same day, shift and product, and
   * the same machine (or no machine on either side) — was already recorded as a linked run, so stock is never
   * posted twice. Companies that have never used the unified save have no linked runs, so nothing changes.
   */
  private async assertNoUnifiedRun(tx: Tx, productId: string, machineCode: string | null, input: ProductProductionDto) {
    const day = startOfDay(input.productionDate ?? new Date());
    const shift = Shifts.fromApi(String(input.shift ?? 'General')) ?? 'GENERAL';
    const clash = await tx.productProduction.findFirst({
      where: {
        productId,
        shift,
        productionId: { not: null },
        productionDate: { gte: day, lt: addDays(day, 1) },
        ...ACTIVE,
        ...(machineCode ? { OR: [{ machineId: machineCode }, { machineId: null }] } : {}),
      },
      select: { machineId: true },
    });
    if (clash)
      throw new BadRequestError(
        `This run was already recorded with the production run entry (${clash.machineId ?? 'no machine'}, ${dayKey(day)}). Correct that run instead of entering it again.`,
      );
  }

  /** GET /productproduction?from&to&productId */
  async list(q: DateRangeQueryDto & { productId?: string; includeCorrected?: string }): Promise<JsonObject> {
    const productId = q.productId ? assertObjectId(q.productId, 'productId') : undefined;
    const rows = await this.prisma.productProduction.findMany({
      where: { productId, productionDate: dateRange(q.from, q.to), ...activeUnless(q.includeCorrected === 'true') },
      include: { ...PRODUCT_PRODUCTION_INCLUDE, product: true, production: { select: { recordedVia: true } } },
      orderBy: [{ productionDate: 'desc' }, { createdAt: 'desc' }],
    });
    // D8 slice 4: which entries replaced an earlier record through a correction (kept as correction history).
    const replaced = await this.prisma.productionCorrection.findMany({
      where: { replacementProductEntryId: { in: rows.map((r) => r.id) } },
      select: { originalProductEntryId: true, replacementProductEntryId: true },
    });
    const from = new Map(replaced.map((c) => [c.replacementProductEntryId, c.originalProductEntryId]));
    // D8: say which entries belong to a unified run, so screens don't offer to delete them (the API refuses).
    return {
      productions: rows.map((r) => ({
        ...serializeProductProduction(r, r.product),
        ...(r.productionId ? { productionId: r.productionId } : {}),
        ...(r.production ? { recordedVia: r.production.recordedVia.toLowerCase() } : {}),
        ...(from.has(r.id) ? { correctedFromId: from.get(r.id) } : {}),
      })),
    };
  }

  /** POST /productproduction — one entry. */
  async create(input: ProductProductionDto): Promise<JsonObject> {
    const entry = await this.prisma.transaction((tx) => this.record(tx, input));
    return { message: 'Production saved and stock updated', productionData: serializeProductProduction(entry) };
  }

  /** POST /productproduction/batch — the whole day's entry, all-or-nothing. */
  async createBatch(entries: ProductProductionDto[] | null | undefined): Promise<JsonObject> {
    const list = (Array.isArray(entries) ? entries : []).filter((e) => Number(e.totalUnitsProduced) > 0);
    if (!list.length) throw new BadRequestError('Enter units produced for at least one product');
    const saved = await this.prisma.transaction(async (tx) => {
      const out: ProductProductionRow[] = [];
      for (const e of list) out.push(await this.record(tx, e));
      return out;
    });
    return {
      message: `Saved production for ${saved.length} product${saved.length === 1 ? '' : 's'}`,
      productions: saved.map((r) => serializeProductProduction(r)),
    };
  }

  /** POST /productproduction/estimated — material needs per product + totals, for the entry form. */
  async estimated(body: unknown): Promise<JsonObject> {
    const raw = Array.isArray(body) ? body : ((body as { entries?: unknown } | null)?.entries ?? []);
    const entries = (Array.isArray(raw) ? raw : []) as Array<Record<string, unknown>>;
    const ids = entries
      .map((e) => e?.productId)
      .filter(Boolean)
      .map((id) => assertObjectId(id, '_id'));
    const [products, raws] = await Promise.all([
      this.prisma.product.findMany({
        where: { id: { in: ids } },
        include: {
          rawMaterials: { orderBy: { position: 'asc' } },
          components: { orderBy: { position: 'asc' }, include: { component: true } },
        },
      }),
      this.prisma.rawMaterial.findMany({ orderBy: NATURAL }),
    ]);
    const byId = new Map(products.map((p) => [p.id, p]));
    const rawByCode = new Map(raws.map((r) => [r.rawMaterialCode, r]));

    const perProduct: Record<string, JsonObject> = {};
    const totals: Record<string, number> = {};
    for (const e of entries) {
      const p = typeof e?.productId === 'string' ? byId.get(e.productId.toLowerCase()) : undefined;
      const units =
        Number(e?.totalUnitsProduced ?? Number(e?.goodUnitsProduced || 0) + Number(e?.scrapUnits || 0)) || 0;
      if (!p || units <= 0) continue;
      const { materials, components } = estimateUsage(p, units);
      perProduct[p.id] = {
        materials: Object.entries(materials).map(([code, qty]) => {
          const rm = rawByCode.get(code);
          return {
            code,
            qty,
            name: rm?.rawMaterialName || code,
            uom: Uoms.toApi(rm?.purchaseUOM),
            inStock: rm?.currentStockLevel ?? 0,
          };
        }),
        components: p.components.map((c) => ({
          productId: c.componentProductId,
          name: c.component?.productName,
          qty: components[c.componentProductId],
          inStock: c.component?.currentStock ?? 0,
        })),
      };
      for (const [code, qty] of Object.entries(materials)) totals[code] = round2((totals[code] || 0) + qty);
    }
    return { perProduct, estimatedMaterialUsage: totals };
  }

  /** POST /productproduction/actual — sums actualMaterialUsed over the posted entries (legacy helper). */
  actual(body: unknown): JsonObject {
    const usage: Record<string, number> = {};
    for (const d of Array.isArray(body) ? (body as Array<Record<string, unknown>>) : []) {
      for (const [k, v] of Object.entries((d?.actualMaterialUsed as Record<string, unknown> | undefined) ?? {})) {
        usage[k] = (usage[k] || 0) + Number(v);
      }
    }
    return { actualMaterialUsage: usage };
  }

  /** GET /productproduction/productproductionusage?days=30 — consumption per day and daily average. */
  async usage(daysParam?: string): Promise<JsonObject> {
    const days = windowDays(daysParam, 30);
    const from = addDays(startOfDay(), -(days - 1));
    const [productions, raws] = await Promise.all([
      this.prisma.productProduction.findMany({
        where: { productionDate: { gte: from }, ...ACTIVE },
        include: { materials: { orderBy: { position: 'asc' } } },
        orderBy: NATURAL,
      }),
      this.prisma.rawMaterial.findMany({ orderBy: NATURAL }),
    ]);
    const nameOf = new Map(raws.map((r) => [r.rawMaterialCode, r]));
    const rawMaterialUsage: Record<string, Record<string, { totalUsed: number; rawMaterialName: string }>> = {};
    const totals = new Map<string, number>();
    for (const p of productions) {
      const date = dayKey(p.productionDate);
      rawMaterialUsage[date] ??= {};
      for (const m of p.materials) {
        if (m.actualQuantity === null) continue;
        const day = (rawMaterialUsage[date][m.materialCode] ??= {
          totalUsed: 0,
          rawMaterialName: nameOf.get(m.materialCode)?.rawMaterialName || m.materialCode,
        });
        day.totalUsed = round2(day.totalUsed + m.actualQuantity);
        totals.set(m.materialCode, (totals.get(m.materialCode) || 0) + m.actualQuantity);
      }
    }
    const dailyRawMaterialUsage = Object.fromEntries(
      [...totals].map(([code, total]) => [
        code,
        {
          rawMaterialName: nameOf.get(code)?.rawMaterialName || code,
          uom: Uoms.toApi(nameOf.get(code)?.purchaseUOM),
          totalUsed: round2(total),
          averageUsed: round2(total / days),
        },
      ]),
    );
    return { days, rawMaterialUsage, dailyRawMaterialUsage };
  }

  /** DELETE /productproduction/:id — reverses the stock movements of that entry. */
  async remove(id: string): Promise<JsonObject> {
    await this.prisma.transaction(async (tx) => {
      // Lock order: the recording mode (D8 slice 7), then, as for corrections (D8 slice 4), the record's row, then the
      // stock rows.
      const mode = await lockRecordingMode(tx);
      await lockProductEntry(tx, id);
      const entry = await tx.productProduction.findUnique({
        where: { id, ...INCLUDING_CORRECTED },
        include: { ...PRODUCT_PRODUCTION_INCLUDE, production: { select: { recordedVia: true } } },
      });
      if (!entry) throw new NotFoundError('Production entry not found');
      // D8 slice 4: a corrected original or a replacement is correction history.
      if (
        entry.supersededAt ||
        (await tx.productionCorrection.count({
          where: { OR: [{ originalProductEntryId: id }, { replacementProductEntryId: id }] },
        }))
      )
        throw correctedRunNotDeletable();
      // D8: the stock record of a unified run is never deleted; the run is corrected instead (Q1).
      if (entry.production?.recordedVia === 'RUN_ENTRY') throw unifiedRunNotDeletable();
      // D8 slice 7: in unified mode a machine-made product's entry is history.
      if (
        mode === 'unified' &&
        (entry.productionId ||
          entry.machineId ||
          (await machineMadeProducts(tx, [entry.productId])).has(entry.productId))
      )
        throw machineMadeProductEntryReadOnly();
      await lockProducts(tx, [entry.productId, ...entry.components.map((c) => c.componentProductId)].sort());
      const codes = entry.materials.filter((m) => m.actualQuantity !== null).map((m) => m.materialCode);
      await lockRawMaterialsByCode(tx, [...codes].sort());
      const product = await tx.product.findUnique({ where: { id: entry.productId } });
      const ref = {
        movementType: 'PRODUCTION_REVERSAL' as const,
        referenceType: 'ProductProduction',
        referenceId: id,
        referenceNumber: `${product?.productId ?? ''} ${dayKey(entry.productionDate)}`.trim(),
        reason: 'Production entry deleted',
      };
      const movements: MovementInput[] = [];
      if (product) {
        if (product.currentStock < entry.goodUnitsProduced) {
          throw new BadRequestError(
            `Cannot undo: ${entry.goodUnitsProduced} units of ${product.productName} were produced but only ${product.currentStock} remain in stock`,
          );
        }
        await tx.product.update({
          where: { id: product.id },
          data: { currentStock: product.currentStock - entry.goodUnitsProduced },
        });
        movements.push({
          ...ref,
          itemType: 'PRODUCT',
          itemId: product.id,
          itemCode: product.productId,
          itemName: product.productName,
          quantity: -entry.goodUnitsProduced,
          balanceAfter: product.currentStock - entry.goodUnitsProduced,
          unitValue: product.totalProductionCost,
        });
      }
      for (const m of entry.materials) {
        if (m.actualQuantity === null) continue;
        await tx.rawMaterial.updateMany({
          where: { rawMaterialCode: m.materialCode },
          data: { currentStockLevel: { increment: m.actualQuantity } },
        });
        const rm = await tx.rawMaterial.findFirst({ where: { rawMaterialCode: m.materialCode } });
        if (rm)
          movements.push({
            ...ref,
            itemType: 'RAW_MATERIAL',
            itemId: rm.id,
            itemCode: rm.rawMaterialCode,
            itemName: rm.rawMaterialName,
            quantity: m.actualQuantity,
            balanceAfter: rm.currentStockLevel,
            unitValue: rm.pricePerUnit,
          });
      }
      for (const c of entry.components) {
        await tx.product.updateMany({
          where: { id: c.componentProductId },
          data: { currentStock: { increment: c.quantity } },
        });
        const comp = await tx.product.findUnique({ where: { id: c.componentProductId } });
        if (comp)
          movements.push({
            ...ref,
            itemType: 'PRODUCT',
            itemId: comp.id,
            itemCode: comp.productId,
            itemName: comp.productName,
            quantity: c.quantity,
            balanceAfter: comp.currentStock,
            unitValue: comp.totalProductionCost,
          });
      }
      await recordMovements(tx, movements);
      await tx.productProduction.delete({ where: { id } });
      await this.audit?.record(
        {
          action: 'production.product_entry_deleted',
          entityType: 'ProductProduction',
          entityId: id,
          companyId: currentCompanyId() ?? null,
          metadata: {
            productId: entry.productId,
            productionDate: entry.productionDate,
            goodUnitsReversed: entry.goodUnitsProduced,
            materialsRestored: Object.fromEntries(entry.materials.map((m) => [m.materialCode, m.actualQuantity])),
          },
        },
        tx,
      );
    });
    return { message: 'Production entry deleted and stock restored' };
  }
}
