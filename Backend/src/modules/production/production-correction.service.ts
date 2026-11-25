import { HttpStatus, Injectable } from '@nestjs/common';
import { currentCompanyId } from '../../common/context/request-context';
import { Shifts, Uoms } from '../../common/enums';
import {
  AppException,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  type ApiErrorBody,
} from '../../common/errors/app-errors';
import type { JsonObject } from '../../common/serialization/json';
import { addDays, dayKey, startOfDay } from '../../common/utils/dates';
import { round4 } from '../../common/utils/math';
import {
  advisoryLock,
  lockProductionOrders,
  lockProductionRun,
  lockProducts,
  lockRawMaterialsByCode,
} from '../../database/locks';
import { PrismaService, type Tx } from '../../database/prisma.service';
import type { Prisma, Production, ProductionCorrection, ProductProduction } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { recordMovements, type MovementInput } from '../inventory/stock-ledger';
import { ProductProductionService } from '../product-production/product-production.service';
import { estimateUsage } from '../product-production/product-production.rules';
import { orderRunTotals } from '../production-orders/order-runs';
import { overrunOf, type Overrun } from '../production-orders/production-order.rules';
import { ACTIVE, INCLUDING_CORRECTED } from './active-records';
import type { ProductionCorrectionDto } from './production-correction.dto';
import {
  changedFields,
  correctionPeriods,
  financeFiguresToReview,
  previousPeriodMessage,
  stockEffect,
  type RunSnapshot,
  type StockLevel,
} from './production-correction.rules';
import type { ProductionDto } from './production.dto';
import { productionToDraft } from './production.rules';
import { ProductionService } from './production.service';

export interface CorrectionCaller {
  userId: string;
  email: string;
  /** Permission check of the signed-in user (production.override for an over-order correction). */
  can: (permission: string) => boolean;
}

const STOCK_TOLERANCE = 1e-9;

/** Carries a dry run's result out of the transaction that is then rolled back. */
class DryRun extends Error {
  constructor(readonly result: JsonObject) {
    super('dry run');
  }
}

type PairRow = ProductProduction & {
  materials: Array<{ materialCode: string; actualQuantity: number | null }>;
  components: Array<{ componentProductId: string; quantity: number }>;
};

function snapshot(m: Production, pp: PairRow, product: { productId: string; productName: string } | null): RunSnapshot {
  return {
    productionId: m.id,
    productEntryId: pp.id,
    productId: pp.productId,
    productCode: product?.productId ?? null,
    productName: product?.productName ?? null,
    machineId: m.machineId,
    productionDate: dayKey(m.productionDate),
    shift: Shifts.toApi(m.shift),
    totalUnitsProduced: m.totalUnitsProduced,
    scrapUnits: m.scrapUnits,
    reworkUnits: m.reworkUnits,
    goodUnitsProduced: pp.goodUnitsProduced,
    idealCycleTime: m.idealCycleTime,
    availability: m.availability,
    performance: m.performance,
    quality: m.quality,
    oee: m.oee,
    materialCost: pp.materialCost,
    materials: Object.fromEntries(
      pp.materials.filter((x) => x.actualQuantity !== null).map((x) => [x.materialCode, x.actualQuantity as number]),
    ),
    components: Object.fromEntries(pp.components.map((c) => [c.componentProductId, c.quantity])),
  };
}

/**
 * Authorised correction of a linked run (D8 slice 4; owner decisions Q1/Q2 and slice 4 decisions 1–7).
 *
 * One transaction. The original machine entry and stock record are kept, marked superseded and frozen; a new
 * linked pair holds the corrected figures (same recording source); a `production_corrections` row links both and
 * holds the reason, before/after, the net stock effect and the periods; the action is audited.
 *
 * Lock order (shared with time edits, product-entry deletes and the run save):
 *   1. the original's rows (machine entry, then stock record) — a second correction of the same run waits here,
 *      then sees it superseded and gets 409;
 *   2. machine-day advisory locks of the original and the corrected run, sorted;
 *   2b. the run's production order row, if any (D8 slice 5);
 *   3. product rows (both products and their components), then raw-material rows (both BOMs), sorted.
 *
 * Stock is checked on the net effect (decision 4): the original's materials and components are given back, the
 * corrected run is posted by `record()` (which refuses any shortage against the restored levels), and only then is
 * the original's output taken back — refused if that product would end below zero. Any refusal rolls back
 * everything: no partial writes, no stock movements.
 */
@Injectable()
export class ProductionCorrectionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly machineEntries: ProductionService,
    private readonly stock: ProductProductionService,
    private readonly audit: AuditService,
  ) {}

  /** POST /production/:id/corrections */
  async correct(id: string, dto: ProductionCorrectionDto, caller: CorrectionCaller): Promise<JsonObject> {
    return this.prisma.transaction((tx) => this.apply(tx, id, dto, caller, false));
  }

  /**
   * POST /production/:id/corrections/preview — the same correction in a transaction that is always rolled back:
   * exactly what the correction would do, or why it would be refused. Writes nothing.
   */
  async preview(id: string, dto: ProductionCorrectionDto, caller: CorrectionCaller): Promise<JsonObject> {
    try {
      await this.prisma.transaction(async (tx) => {
        throw new DryRun(await this.apply(tx, id, dto, caller, true));
      });
    } catch (e) {
      if (e instanceof DryRun) return { canCorrect: true, ...e.result, note: 'Preview only: nothing was saved.' };
      // Not found and forbidden stay errors; every other refusal is the preview's answer.
      if (
        e instanceof AppException &&
        ![Number(HttpStatus.NOT_FOUND), Number(HttpStatus.FORBIDDEN)].includes(e.getStatus())
      ) {
        const body = e.getResponse() as ApiErrorBody;
        return {
          canCorrect: false,
          refusal: { status: e.getStatus(), message: body.message, fields: body.fields ?? {} },
        };
      }
      throw e;
    }
    throw new Error('unreachable');
  }

  private async apply(
    tx: Tx,
    id: string,
    dto: ProductionCorrectionDto,
    caller: CorrectionCaller,
    dryRun: boolean,
  ): Promise<JsonObject> {
    // 1. The original's rows, then re-read them under the lock.
    await lockProductionRun(tx, id);
    const original = await tx.production.findUnique({
      where: { id, ...INCLUDING_CORRECTED },
      include: { defects: true, downtimes: true, changeovers: true },
    });
    if (!original) throw new NotFoundError('Production entry not found');
    if (original.supersededAt)
      throw new ConflictError(
        `This run was already corrected; the corrected record is ${original.supersededById}. Correct that record instead.`,
        { id: 'Already corrected' },
      );
    const originalPair = await tx.productProduction.findFirst({
      where: { productionId: id, ...INCLUDING_CORRECTED },
      include: { materials: { orderBy: { position: 'asc' } }, components: { orderBy: { position: 'asc' } } },
    });
    if (!originalPair)
      throw new ConflictError(
        'This machine entry is not linked to a stock record, so it cannot be corrected. Edit or delete it with the machine and product daily entries as before.',
        { id: 'Not a linked run' },
      );

    const reason = (dto.reason ?? '').trim();
    if (!reason) throw new BadRequestError('Give the reason for the correction', { reason: 'Required' });
    if (reason.length > 500) throw new BadRequestError('Keep the reason under 500 characters', { reason: 'Too long' });

    // The corrected run: the original with the corrected fields (lines copied unless sent).
    const base = productionToDraft(original);
    const pick = <T>(v: T | null | undefined, fallback: T): T => (v === undefined || v === null ? fallback : v);
    const draft: ProductionDto = {
      ...base,
      productId: pick(dto.productId, originalPair.productId),
      machineId: pick(dto.machineId, base.machineId),
      productionDate: pick(dto.productionDate, base.productionDate),
      shift: pick(dto.shift, base.shift),
      totalUnitsProduced: pick(dto.totalUnitsProduced, base.totalUnitsProduced),
      scrapUnits: pick(dto.scrapUnits, base.scrapUnits),
      reworkUnits: pick(dto.reworkUnits, base.reworkUnits),
      idealCycleTime: pick(dto.idealCycleTime, base.idealCycleTime),
      defects: dto.defects ?? base.defects,
      downtimes: dto.downtimes ?? base.downtimes,
      changeovers: dto.changeovers ?? base.changeovers,
    };
    // Every machine-entry rule (fields, defect/stop/changeover lines), errors naming the machine.
    const [prepared] = await this.machineEntries.prepareEntries(tx, [draft]);
    const productId = draft.productId!;
    const machineId = prepared.m.machineId;
    // D8 slice 5: a run saved against an order keeps it; the order makes one product.
    const orderId = original.productionOrderId;
    if (orderId && productId !== originalPair.productId)
      throw new BadRequestError(
        'This run was saved against a production order for its product, so its product cannot be corrected. Correct the quantities, machine, date or shift instead.',
        { productId: 'Fixed by the production order' },
      );
    const shift = prepared.data.shift ?? 'GENERAL';
    const day = startOfDay(prepared.data.productionDate);

    // Previous reporting period: explicit confirmation (decision 5). The preview reports it instead.
    const periods = correctionPeriods(
      original.productionDate,
      new Date(prepared.data.productionDate ?? Date.now()),
      new Date(),
    );
    if (periods.confirmationRequired && !dto.confirmPreviousPeriod && !dryRun)
      throw new AppException(
        HttpStatus.CONFLICT,
        previousPeriodMessage(periods),
        { confirmPreviousPeriod: `Confirm the correction of ${periods.previous.join(' and ')}` },
        'PREVIOUS_PERIOD_CONFIRMATION_REQUIRED',
      );

    // 2. Machine-day locks of both runs, sorted.
    const dayKeys = [
      `production:${original.machineId}:${dayKey(startOfDay(original.productionDate))}`,
      `production:${machineId}:${dayKey(day)}`,
    ];
    for (const k of [...new Set(dayKeys)].sort()) await advisoryLock(tx, k);
    // 2b. The run's production order (D8 slice 5).
    if (orderId) await lockProductionOrders(tx, [orderId]);

    // 3. Stock rows of both runs, sorted: products (made and consumed), then raw materials.
    const bom = await tx.product.findUnique({
      where: { id: productId },
      include: { rawMaterials: true, components: true },
    });
    if (!bom) throw new BadRequestError('Selected product does not exist', { productId: 'Not found' });
    const usage = estimateUsage(bom, 1);
    const productIds = [
      ...new Set([
        originalPair.productId,
        ...originalPair.components.map((c) => c.componentProductId),
        productId,
        ...Object.keys(usage.components),
      ]),
    ].sort();
    const codes = [
      ...new Set([
        ...originalPair.materials.filter((m) => m.actualQuantity !== null).map((m) => m.materialCode),
        ...Object.keys(usage.materials),
      ]),
    ].sort();
    await lockProducts(tx, productIds);
    await lockRawMaterialsByCode(tx, codes);
    const levels = async (): Promise<StockLevel[]> => {
      const [products, raws] = await Promise.all([
        tx.product.findMany({ where: { id: { in: productIds } }, orderBy: { id: 'asc' } }),
        tx.rawMaterial.findMany({ where: { rawMaterialCode: { in: codes } }, orderBy: { rawMaterialCode: 'asc' } }),
      ]);
      return [
        ...products.map((p) => ({
          itemType: 'PRODUCT' as const,
          id: p.id,
          code: p.productId,
          name: p.productName,
          level: p.currentStock,
        })),
        ...raws.map((r) => ({
          itemType: 'RAW_MATERIAL' as const,
          id: r.id,
          code: r.rawMaterialCode,
          name: r.rawMaterialName,
          uom: Uoms.toApi(r.purchaseUOM) ?? null,
          level: r.currentStockLevel,
        })),
      ];
    };
    const before = await levels();
    const productInfo = new Map(
      before.filter((l) => l.itemType === 'PRODUCT').map((l) => [l.id, { productId: l.code, productName: l.name }]),
    );

    // Double posting: no other stock record for the corrected run (the original is being replaced).
    const clash = await tx.productProduction.findFirst({
      where: {
        productId,
        shift,
        productionDate: { gte: day, lt: addDays(day, 1) },
        OR: [{ machineId }, { machineId: null }],
        id: { not: originalPair.id },
        ...ACTIVE,
      },
      select: { productionId: true },
    });
    if (clash)
      throw new BadRequestError(
        `${prepared.m.machineName}: this run's stock was already recorded ${clash.productionId ? 'as a production run' : 'with the product daily entry'} for ${dayKey(day)} (${Shifts.toApi(shift)} shift).`,
      );

    const ref = {
      movementType: 'PRODUCTION_REVERSAL' as const,
      referenceType: 'ProductProduction',
      referenceId: originalPair.id,
      referenceNumber:
        `${productInfo.get(originalPair.productId)?.productId ?? ''} ${dayKey(original.productionDate)}`.trim(),
      reason: `Corrected: ${reason}`.slice(0, 500),
      // Dated at the original run, so the ledger's history by date shows the corrected run.
      occurredAt: original.productionDate,
    };

    // 5. Give back the original's raw materials and components.
    const movements: MovementInput[] = [];
    for (const m of originalPair.materials) {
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
    for (const c of originalPair.components) {
      await tx.product.update({
        where: { id: c.componentProductId },
        data: { currentStock: { increment: c.quantity } },
      });
      const comp = await tx.product.findUniqueOrThrow({ where: { id: c.componentProductId } });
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

    // 6. The corrected run: machine entry (same recording source; overlap checked without the original), then its
    //    stock record (every shortage checked against the restored levels).
    const sameMaterialBasis =
      productId === originalPair.productId && Number(draft.totalUnitsProduced) === originalPair.totalUnitsProduced;
    const actualMaterialUsed =
      dto.actualMaterialUsed ??
      (sameMaterialBasis
        ? Object.fromEntries(originalPair.materials.map((m) => [m.materialCode, m.actualQuantity]))
        : undefined);
    const machineEntry = await this.machineEntries.insertEntry(
      tx,
      prepared,
      original.recordedVia,
      original.id,
      orderId,
    );
    const stockEntry = await this.stock.record(
      tx,
      {
        productId,
        machineId,
        productionDate: machineEntry.productionDate,
        shift: Shifts.toApi(machineEntry.shift),
        totalUnitsProduced: machineEntry.totalUnitsProduced,
        scrapUnits: machineEntry.scrapUnits,
        reworkUnits: machineEntry.reworkUnits,
        actualMaterialUsed: actualMaterialUsed ?? undefined,
        notes: originalPair.notes ?? undefined,
      },
      { productionId: machineEntry.id, productionOrderId: orderId },
    );

    // 7. Take back the original's finished goods: refused only if the net result is below zero.
    const made = await tx.product.findUniqueOrThrow({ where: { id: originalPair.productId } });
    const left = round4(made.currentStock - originalPair.goodUnitsProduced);
    if (left < -STOCK_TOLERANCE)
      throw new BadRequestError(
        `${made.productName}: the original run produced ${originalPair.goodUnitsProduced} good units, but only ${round4(made.currentStock)} are in stock${productId === originalPair.productId ? ` including the corrected run's ${stockEntry.goodUnitsProduced}` : ''}. The correction would leave ${left}; stock cannot go below zero.`,
        { totalUnitsProduced: 'Not enough stock left to correct' },
      );
    await tx.product.update({ where: { id: made.id }, data: { currentStock: left } });
    await recordMovements(tx, [
      {
        ...ref,
        itemType: 'PRODUCT',
        itemId: made.id,
        itemCode: made.productId,
        itemName: made.productName,
        quantity: -originalPair.goodUnitsProduced,
        balanceAfter: left,
        unitValue: made.totalProductionCost,
      },
    ]);

    // 8. The correction record, then mark the original pair superseded (the database checks both).
    const replacement = await tx.production.findUniqueOrThrow({
      where: { id: machineEntry.id, ...INCLUDING_CORRECTED },
    });
    const replacementPair = await tx.productProduction.findUniqueOrThrow({
      where: { id: stockEntry.id, ...INCLUDING_CORRECTED },
      include: { materials: true, components: true },
    });
    const beforeRun = snapshot(original, originalPair, productInfo.get(originalPair.productId) ?? null);
    const afterRun = snapshot(replacement, replacementPair, productInfo.get(productId) ?? null);
    const fields = changedFields(
      beforeRun,
      afterRun,
      dto.actualMaterialUsed !== undefined && dto.actualMaterialUsed !== null,
    );
    if (!fields.length)
      throw new BadRequestError(
        'Nothing to correct: the product, machine, date, shift, quantities, ideal cycle time and material are unchanged. Defect, stop and changeover lines alone are edited on the run.',
      );
    const effect = stockEffect(before, await levels());
    const saved = await tx.finance.findMany({
      where: { period: { gte: [periods.original, periods.replacement].sort()[0] } },
      select: { period: true },
    });
    const financeReview = financeFiguresToReview(
      periods,
      saved.map((f) => f.period),
    );
    const correction = await tx.productionCorrection.create({
      data: {
        originalProductionId: original.id,
        originalProductEntryId: originalPair.id,
        replacementProductionId: replacement.id,
        replacementProductEntryId: replacementPair.id,
        reason,
        changedFields: fields,
        before: beforeRun as unknown as Prisma.InputJsonValue,
        after: afterRun as unknown as Prisma.InputJsonValue,
        stockEffect: effect,
        originalPeriod: periods.original,
        replacementPeriod: periods.replacement,
        previousPeriodConfirmed: periods.confirmationRequired && !!dto.confirmPreviousPeriod,
        correctedById: caller.userId,
        correctedByEmail: caller.email,
      },
    });
    const at = new Date();
    await tx.production.update({
      where: { id: original.id },
      data: { supersededAt: at, supersededById: replacement.id },
    });
    await tx.productProduction.update({
      where: { id: originalPair.id },
      data: { supersededAt: at, supersededById: replacementPair.id },
    });

    // 8b. D8 slice 5: the order limit. A correction that takes the order's good units above the ordered quantity
    //     (and raises them) needs production.override and a reason, like a run; the preview reports it.
    const order = orderId ? await this.orderImpact(tx, orderId, originalPair, replacementPair) : null;
    if (order?.overrun && !dryRun) {
      const reason = dto.orderOverrideReason?.trim();
      const what = `Order ${order.number}: ${order.overrun.ordered} good units ordered; the correction takes it from ${order.overrun.goodBefore} to ${order.overrun.goodAfter}, ${order.overrun.excess} over the order.`;
      if (!caller.can('production.override'))
        throw new ForbiddenError(
          `${what} Producing more than the order needs a Production Manager's authorisation (Authorise over-production).`,
          'ORDER_OVERRUN_NOT_AUTHORISED',
        );
      if (!reason)
        throw new AppException(
          HttpStatus.CONFLICT,
          `${what} Give the reason for the over-production.`,
          { orderOverrideReason: 'Give the reason for the over-production' },
          'ORDER_OVERRUN_REASON_REQUIRED',
        );
      const facts = {
        ordered: order.overrun.ordered,
        goodBefore: order.overrun.goodBefore,
        goodAfter: order.overrun.goodAfter,
        excess: order.overrun.excess,
      };
      await tx.productionOrderOverrun.create({
        data: {
          orderId: order.id,
          productionId: replacement.id,
          productEntryId: replacementPair.id,
          orderedQuantity: facts.ordered,
          goodBefore: facts.goodBefore,
          goodAfter: facts.goodAfter,
          excess: facts.excess,
          reason,
          source: 'correction',
          authorisedById: caller.userId,
          authorisedByEmail: caller.email,
        },
      });
      await tx.productionOrderEvent.create({
        data: {
          orderId: order.id,
          action: 'overrun',
          note: reason,
          changes: { ...facts, productionId: replacement.id, correctionId: correction.id },
          byId: caller.userId,
          byEmail: caller.email,
        },
      });
      await this.audit.record(
        {
          action: 'production.order_overrun',
          entityType: 'production_order',
          entityId: order.id,
          companyId: currentCompanyId() ?? null,
          metadata: { number: order.number, reason, productionId: replacement.id, source: 'correction', ...facts },
        },
        tx,
      );
    }
    if (order && !dryRun)
      await tx.productionOrderEvent.create({
        data: {
          orderId: order.id,
          action: 'run_corrected',
          note: reason,
          changes: {
            originalProductionId: original.id,
            replacementProductionId: replacement.id,
            goodBefore: order.goodBefore,
            goodAfter: order.goodAfter,
          },
          byId: caller.userId,
          byEmail: caller.email,
        },
      });

    // 9. Audit, in the same transaction.
    await this.audit.record(
      {
        action: 'production.run_corrected',
        entityType: 'Production',
        entityId: original.id,
        companyId: currentCompanyId() ?? null,
        metadata: {
          correctionId: correction.id,
          reason,
          changedFields: fields,
          before: Object.fromEntries(fields.map((k) => [k, beforeRun[k as keyof RunSnapshot]])),
          after: Object.fromEntries(fields.map((k) => [k, afterRun[k as keyof RunSnapshot]])),
          original: { productionId: original.id, productEntryId: originalPair.id },
          replacement: { productionId: replacement.id, productEntryId: replacementPair.id },
          recordedVia: original.recordedVia.toLowerCase(),
          periods: { original: periods.original, replacement: periods.replacement },
          previousPeriodConfirmed: periods.confirmationRequired && !!dto.confirmPreviousPeriod,
          stockEffect: effect,
          financeRecordsToReview: financeReview.map((r) => r.period),
          ...(order
            ? {
                productionOrder: {
                  id: order.id,
                  number: order.number,
                  goodBefore: order.goodBefore,
                  goodAfter: order.goodAfter,
                },
              }
            : {}),
        },
      },
      tx,
    );

    return {
      message: dryRun ? 'Correction checked' : 'Run corrected; the original is kept as history',
      correctionId: dryRun ? null : correction.id,
      changedFields: fields,
      before: beforeRun,
      after: afterRun,
      stockEffect: effect,
      periods: {
        original: periods.original,
        replacement: periods.replacement,
        current: periods.current,
        previous: periods.previous,
        confirmationRequired: periods.confirmationRequired,
        confirmed: periods.confirmationRequired && !!dto.confirmPreviousPeriod,
      },
      financeReview: {
        note: 'Saved month-end finance records are never changed by a correction. Review these figures in the months listed; reports, dashboard and finance suggestions already use the corrected run.',
        records: financeReview,
      },
      productionOrder: order
        ? {
            id: order.id,
            number: order.number,
            ordered: order.ordered,
            goodBefore: order.goodBefore,
            goodAfter: order.goodAfter,
            excess: order.overrun?.excess ?? 0,
            needsOverride: !!order.overrun,
            canOverride: caller.can('production.override'),
          }
        : null,
    };
  }

  /**
   * The order's good units before and after the correction (active runs; the original is already superseded
   * and the replacement saved here), and the overrun if the correction raises them above the ordered quantity.
   */
  private async orderImpact(
    tx: Tx,
    orderId: string,
    originalPair: { goodUnitsProduced: number },
    replacementPair: { goodUnitsProduced: number },
  ): Promise<{
    id: string;
    number: string;
    ordered: number;
    goodBefore: number;
    goodAfter: number;
    overrun: Overrun | null;
  }> {
    const o = await tx.productionOrder.findUniqueOrThrow({
      where: { id: orderId },
      select: { id: true, number: true, quantity: true },
    });
    const after = round4((await orderRunTotals(tx, [orderId])).get(orderId)?.good ?? 0);
    const before = round4(after - replacementPair.goodUnitsProduced + originalPair.goodUnitsProduced);
    return {
      id: o.id,
      number: o.number,
      ordered: o.quantity,
      goodBefore: before,
      goodAfter: after,
      overrun: overrunOf(o.quantity, before, after),
    };
  }

  /**
   * GET /production/:id/corrections — the whole correction chain of a run (original → corrections → current
   * record), whichever record of the chain `id` is. Explicit historical access.
   */
  async history(id: string): Promise<JsonObject> {
    const start = await this.prisma.production.findUnique({
      where: { id, ...INCLUDING_CORRECTED },
      select: { id: true },
    });
    if (!start) throw new NotFoundError('Production entry not found');
    const seen = new Set<string>([id]);
    const queue = [id];
    const corrections = new Map<string, ProductionCorrection>();
    while (queue.length) {
      const at = queue.shift()!;
      const rows = await this.prisma.productionCorrection.findMany({
        where: { OR: [{ originalProductionId: at }, { replacementProductionId: at }] },
      });
      for (const r of rows) {
        corrections.set(r.id, r);
        for (const next of [r.originalProductionId, r.replacementProductionId])
          if (!seen.has(next)) {
            seen.add(next);
            queue.push(next);
          }
      }
    }
    const records = await this.prisma.production.findMany({
      where: { id: { in: [...seen] }, ...INCLUDING_CORRECTED },
      select: { id: true, supersededAt: true, supersededById: true, recordedVia: true },
    });
    const current = records.find((r) => !r.supersededAt);
    const list = [...corrections.values()].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    return {
      productionId: id,
      currentProductionId: current?.id ?? null,
      recordedVia: (current ?? records[0])?.recordedVia.toLowerCase() ?? null,
      corrected: list.length > 0,
      corrections: list.map((c) => ({
        _id: c.id,
        originalProductionId: c.originalProductionId,
        originalProductEntryId: c.originalProductEntryId,
        replacementProductionId: c.replacementProductionId,
        replacementProductEntryId: c.replacementProductEntryId,
        reason: c.reason,
        changedFields: c.changedFields,
        before: c.before,
        after: c.after,
        stockEffect: c.stockEffect,
        originalPeriod: c.originalPeriod,
        replacementPeriod: c.replacementPeriod,
        previousPeriodConfirmed: c.previousPeriodConfirmed,
        correctedBy: c.correctedByEmail,
        correctedAt: c.createdAt,
      })),
    };
  }
}
