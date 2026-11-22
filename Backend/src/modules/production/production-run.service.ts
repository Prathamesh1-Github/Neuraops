import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsObject, IsOptional, IsString, Matches, ValidateNested } from 'class-validator';
import { currentCompanyId } from '../../common/context/request-context';
import { Shifts, Uoms } from '../../common/enums';
import {
  AppException,
  BadRequestError,
  ConflictError,
  type ApiErrorBody,
  type FieldErrors,
} from '../../common/errors/app-errors';
import { isPrismaError } from '../../common/errors/prisma-errors';
import type { JsonObject } from '../../common/serialization/json';
import { addDays, dayKey, startOfDay } from '../../common/utils/dates';
import { StringField } from '../../common/validation/fields';
import { advisoryLock, lockProducts, lockRawMaterialsByCode } from '../../database/locks';
import { PrismaService, type Tx } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { ProductProductionService } from '../product-production/product-production.service';
import { estimateUsage } from '../product-production/product-production.rules';
import {
  makeOrder,
  simulateRuns,
  type PreviewIssue,
  type PreviewMaterial,
  type PreviewProduct,
} from './production-run.rules';
import { ACTIVE } from './active-records';
import { ProductionDto } from './production.dto';
import { ProductionService, type PreparedEntry } from './production.service';

export { componentLevels } from './production-run.rules';

const MINUTES_PER_DAY = 1440;

/** One run: the machine entry fields plus what the stock record needs (owner decision D8). */
export class ProductionRunDto extends ProductionDto {
  @ApiPropertyOptional({ description: 'Actual raw material used, by material code (defaults to the BOM estimate)' })
  @IsOptional()
  @IsObject()
  actualMaterialUsed?: Record<string, unknown> | null;
  @StringField() notes?: string | null;
}

export class ProductionRunBatchDto {
  @ApiPropertyOptional({
    description:
      'Unique per submission (e.g. a UUID made by the form). A retry with the same key returns the saved result.',
  })
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{8,100}$/, { message: 'Use 8–100 letters, digits, - or _' })
  idempotencyKey!: string;

  @ApiPropertyOptional({ type: [ProductionRunDto], description: 'Runs of a shift, saved together or not at all' })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ProductionRunDto)
  entries!: ProductionRunDto[];
}

export class ProductionRunPreviewDto {
  @ApiPropertyOptional({ type: [ProductionRunDto], description: 'The runs as they would be submitted' })
  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ProductionRunDto)
  entries!: ProductionRunDto[];
}

export interface RunCaller {
  userId: string;
  email: string;
}

interface RunResult {
  productionId: string;
  productEntryId: string;
  machineId: string;
  productId: string;
  productionDate: string;
  shift: string;
  totalUnitsProduced: number;
  scrapUnits: number;
  reworkUnits: number;
  goodUnitsProduced: number;
}

/**
 * The same error, also naming the run it belongs to (`entries.<i>`), so the run entry screen can show it on that
 * run. Status, message and code are unchanged.
 */
function forRun(err: unknown, i: number): unknown {
  if (!(err instanceof AppException)) return err;
  const body = err.getResponse() as ApiErrorBody;
  const fields: FieldErrors = {};
  for (const [k, v] of Object.entries(body.fields ?? {}))
    fields[k.startsWith('entries.') ? k : `entries.${i}.${k}`] = v;
  fields[`entries.${i}`] ??= body.message;
  return new AppException(err.getStatus(), body.message, fields, body.code);
}

/**
 * Unified production run save (D8 slice 2). One transaction per batch writes, for each run, the machine entry
 * (time, OEE) and the stock record (materials, finished goods) with the same quantities, linked 1:1. The machine
 * entry is marked `recorded_via = run_entry` (slice 3): it can't be deleted, only corrected.
 *
 * Lock order (the same everywhere, so concurrent saves cannot deadlock):
 *   1. idempotency key (advisory) — a retry waits for the first attempt, then gets its result;
 *   2. machine-day advisory locks, sorted;
 *   3. product rows, then raw-material rows, sorted, for the whole batch.
 * Any failure (validation, overlap, shortage, duplicate) rolls back everything: no partial writes.
 */
@Injectable()
export class ProductionRunService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly machineEntries: ProductionService,
    private readonly stock: ProductProductionService,
    private readonly audit: AuditService,
  ) {}

  private companyId(): string {
    const id = currentCompanyId();
    if (!id) throw new Error('No company in the request context');
    return id;
  }

  async mode() {
    const c = await this.prisma.company.findUniqueOrThrow({
      where: { id: this.companyId() },
      select: { productionRecordingMode: true, productionModeChangedAt: true },
    });
    return { mode: c.productionRecordingMode.toLowerCase(), changedAt: c.productionModeChangedAt };
  }

  private async assertEnabled(): Promise<void> {
    const { mode } = await this.mode();
    if (mode === 'legacy')
      throw new ConflictError(
        'The production run entry is not enabled for this company yet; keep using the machine and product daily entries.',
        { mode: 'legacy' },
      );
  }

  private static checkEntries(list: ProductionRunDto[] | undefined): ProductionRunDto[] {
    const entries = Array.isArray(list) ? list : [];
    if (!entries.length) throw new BadRequestError('Enter at least one run', { entries: 'Required' });
    const missing = entries.findIndex((e) => !e.productId || !e.machineId);
    if (missing >= 0)
      throw new BadRequestError('Every run needs a machine and a product', {
        [`entries.${missing}.${entries[missing].machineId ? 'productId' : 'machineId'}`]: 'Required',
        [`entries.${missing}`]: 'Every run needs a machine and a product',
      });
    return entries;
  }

  /** Field validation of every run's machine-entry side (the machine daily entry's rules), naming the run. */
  private async prepareAll(tx: Tx, entries: ProductionRunDto[]): Promise<PreparedEntry[]> {
    const prepared: PreparedEntry[] = [];
    for (const [i, e] of entries.entries()) {
      try {
        prepared.push(...(await this.machineEntries.prepareEntries(tx, [e])));
      } catch (err) {
        throw forRun(err, i);
      }
    }
    return prepared;
  }

  private static hash(entries: ProductionRunDto[]): string {
    return createHash('sha256').update(JSON.stringify(entries)).digest('hex');
  }

  private replay(result: Prisma.JsonValue) {
    const runs = result as unknown as RunResult[];
    return { message: `Already saved: ${runs.length} run${runs.length === 1 ? '' : 's'}`, replayed: true, runs };
  }

  /** POST /production/runs */
  async create(dto: ProductionRunBatchDto, caller: RunCaller): Promise<JsonObject> {
    await this.assertEnabled();
    const entries = ProductionRunService.checkEntries(dto.entries);
    const key = dto.idempotencyKey;
    const requestHash = ProductionRunService.hash(entries);
    try {
      return await this.prisma.transaction((tx) => this.save(tx, key, requestHash, entries, caller));
    } catch (e) {
      // Two identical submissions raced past the advisory lock's first check: return the stored result.
      if (isPrismaError(e, 'P2002')) {
        const prior = await this.prisma.productionRunSubmission.findFirst({ where: { idempotencyKey: key } });
        if (prior && prior.requestHash === requestHash) return this.replay(prior.result);
      }
      throw e;
    }
  }

  private async save(tx: Tx, key: string, requestHash: string, entries: ProductionRunDto[], caller: RunCaller) {
    // 1. Idempotency: serialise on the key, then return the stored result of an earlier identical submission.
    await advisoryLock(tx, `production-run:${this.companyId()}:${key}`);
    const prior = await tx.productionRunSubmission.findFirst({ where: { idempotencyKey: key } });
    if (prior) {
      if (prior.requestHash !== requestHash)
        throw new ConflictError('This submission key was already used for different runs.', {
          idempotencyKey: 'Already used for different runs',
        });
      return this.replay(prior.result);
    }

    // Validate every run's machine-entry side first (field errors before anything else).
    const prepared = await this.prepareAll(tx, entries);

    // Products the batch makes, in an order where components are made before the products that use them.
    const productIds = [...new Set(entries.map((e) => e.productId!))];
    const boms = await tx.product.findMany({
      where: { id: { in: productIds } },
      include: { rawMaterials: true, components: true },
    });
    const order = makeOrder(
      entries.map((e) => e.productId!),
      boms.map((b) => ({ id: b.id, components: b.components.map((c) => c.componentProductId) })),
    );

    // 2. Machine-day locks, sorted.
    const dayKeys = [
      ...new Set(prepared.map((p) => `production:${p.m.machineId}:${dayKey(startOfDay(p.data.productionDate))}`)),
    ].sort();
    for (const k of dayKeys) await advisoryLock(tx, k);
    // 3. Stock rows of the whole batch, sorted: products (made and consumed), then raw materials.
    const lockProductIds = new Set<string>(productIds);
    const lockCodes = new Set<string>();
    for (const b of boms) {
      const usage = estimateUsage(b, 1);
      Object.keys(usage.components).forEach((c) => lockProductIds.add(c));
      Object.keys(usage.materials).forEach((c) => lockCodes.add(c));
    }
    await lockProducts(tx, [...lockProductIds].sort());
    await lockRawMaterialsByCode(tx, [...lockCodes].sort());

    // Each run's stock is recalculated and checked here, under the locks — never taken from a preview.
    const results: RunResult[] = [];
    for (const i of order) {
      try {
        results[i] = await this.saveRun(tx, entries[i], prepared[i]);
      } catch (err) {
        throw forRun(err, i);
      }
    }
    // `results` is in the order the runs were submitted.

    await tx.productionRunSubmission.create({
      data: {
        idempotencyKey: key,
        requestHash,
        result: results as unknown as Prisma.InputJsonValue,
        createdById: caller.userId,
        createdByEmail: caller.email,
      },
    });
    await this.audit.record(
      {
        action: 'production.runs_recorded',
        entityType: 'ProductionRunSubmission',
        entityId: key,
        companyId: this.companyId(),
        metadata: { runs: results.map((r) => ({ productionId: r.productionId, productEntryId: r.productEntryId })) },
      },
      tx,
    );
    return { message: `Saved ${results.length} run${results.length === 1 ? '' : 's'}`, replayed: false, runs: results };
  }

  /** One run: the double-posting guard, the machine entry, then its stock record linked to it. */
  private async saveRun(tx: Tx, e: ProductionRunDto, p: PreparedEntry): Promise<RunResult> {
    const shift = p.data.shift ?? 'GENERAL';
    const day = startOfDay(p.data.productionDate);
    // No double posting: refuse when a product entry for the same run already exists (either path).
    const clash = await tx.productProduction.findFirst({
      where: {
        productId: e.productId!,
        shift,
        productionDate: { gte: day, lt: addDays(day, 1) },
        OR: [{ machineId: p.m.machineId }, { machineId: null }],
        ...ACTIVE,
      },
      select: { productionId: true },
    });
    if (clash)
      throw new BadRequestError(
        `${p.m.machineName}: this run's stock was already recorded ${clash.productionId ? 'as a production run' : 'with the product daily entry'} for ${dayKey(day)} (${Shifts.toApi(shift)} shift).`,
      );
    const machineEntry = await this.machineEntries.insertEntry(tx, p, 'RUN_ENTRY');
    const stockEntry = await this.stock.record(
      tx,
      {
        productId: e.productId,
        machineId: p.m.machineId,
        productionDate: machineEntry.productionDate,
        shift: Shifts.toApi(machineEntry.shift),
        totalUnitsProduced: machineEntry.totalUnitsProduced,
        scrapUnits: machineEntry.scrapUnits,
        reworkUnits: machineEntry.reworkUnits,
        actualMaterialUsed: e.actualMaterialUsed ?? undefined,
        notes: e.notes ?? undefined,
      },
      { productionId: machineEntry.id },
    );
    return {
      productionId: machineEntry.id,
      productEntryId: stockEntry.id,
      machineId: p.m.machineId,
      productId: e.productId!,
      productionDate: dayKey(day),
      shift: Shifts.toApi(shift),
      totalUnitsProduced: machineEntry.totalUnitsProduced,
      scrapUnits: machineEntry.scrapUnits,
      reworkUnits: machineEntry.reworkUnits,
      goodUnitsProduced: stockEntry.goodUnitsProduced,
    };
  }

  /**
   * POST /production/runs/preview — what saving these runs would do to stock, and what would be refused, without
   * saving anything. Read-only: no locks, no writes. Informational only: the save recalculates and validates
   * everything again inside its own transaction, and stock can change in between.
   */
  async preview(dto: ProductionRunPreviewDto): Promise<JsonObject> {
    await this.assertEnabled();
    const entries = ProductionRunService.checkEntries(dto.entries);
    return this.prisma.transaction(async (tx) => {
      const prepared = await this.prepareAll(tx, entries);
      const productIds = [...new Set(entries.map((e) => e.productId!))];
      const boms = await tx.product.findMany({
        where: { id: { in: productIds } },
        include: { rawMaterials: true, components: true },
      });
      const componentIds = boms.flatMap((b) => b.components.map((c) => c.componentProductId));
      const codes = [...new Set(boms.flatMap((b) => b.rawMaterials.map((r) => r.rawMaterialId)))];
      const [stockRows, raws] = await Promise.all([
        tx.product.findMany({
          where: { id: { in: [...new Set([...productIds, ...componentIds])] } },
          select: { id: true, productId: true, productName: true, currentStock: true },
        }),
        tx.rawMaterial.findMany({ where: { rawMaterialCode: { in: codes } } }),
      ]);
      const bomById = new Map(boms.map((b) => [b.id, b]));
      const products = new Map<string, PreviewProduct>(
        stockRows.map((p) => [
          p.id,
          {
            id: p.id,
            code: p.productId,
            name: p.productName,
            currentStock: p.currentStock,
            rawMaterials: bomById.get(p.id)?.rawMaterials ?? [],
            components: bomById.get(p.id)?.components ?? [],
          },
        ]),
      );
      const materials = new Map<string, PreviewMaterial>(
        raws.map((r) => [
          r.rawMaterialCode,
          {
            code: r.rawMaterialCode,
            name: r.rawMaterialName,
            uom: Uoms.toApi(r.purchaseUOM) ?? '',
            currentStock: r.currentStockLevel,
          },
        ]),
      );
      const sim = simulateRuns(
        entries.map((e) => ({ ...e, productId: e.productId! })),
        products,
        materials,
      );
      const warnings = await this.clashWarnings(tx, entries, prepared);
      return {
        ...sim,
        warnings,
        canSave: !sim.shortages.length && !sim.problems.length && !warnings.length,
        note: 'Estimate from current stock. Nothing is saved; saving checks everything again.',
      };
    });
  }

  /**
   * What the save would refuse for overlap or double posting, read without locks: a machine entry for the same
   * machine, day, shift and product (saved or twice in this batch), a product entry already recorded for the run,
   * or more than 24 hours of planned time on a machine-day.
   */
  private async clashWarnings(tx: Tx, entries: ProductionRunDto[], prepared: PreparedEntry[]): Promise<PreviewIssue[]> {
    const warnings: PreviewIssue[] = [];
    const seen = new Map<string, number>();
    const planned = new Map<string, { name: string; day: string; minutes: number; first: number }>();
    for (const [i, p] of prepared.entries()) {
      const shift = p.data.shift ?? 'GENERAL';
      const day = startOfDay(p.data.productionDate);
      const range = { gte: day, lt: addDays(day, 1) };
      const label = `${p.m.machineName}, ${dayKey(day)}, ${Shifts.toApi(shift)} shift`;
      const runKey = `${p.m.machineId}|${dayKey(day)}|${shift}|${entries[i].productId}`;
      if (seen.has(runKey)) warnings.push({ run: i, message: `${label}: this product is entered twice in this shift` });
      else seen.set(runKey, i);

      const [machineEntry, stockEntry] = await Promise.all([
        tx.production.findFirst({
          where: {
            machineId: p.m.machineId,
            shift,
            productId: entries[i].productId!,
            productionDate: range,
            ...ACTIVE,
          },
          select: { id: true },
        }),
        tx.productProduction.findFirst({
          where: {
            productId: entries[i].productId!,
            shift,
            productionDate: range,
            OR: [{ machineId: p.m.machineId }, { machineId: null }],
            ...ACTIVE,
          },
          select: { productionId: true },
        }),
      ]);
      if (machineEntry) warnings.push({ run: i, message: `${label}: a machine entry for this product already exists` });
      else if (stockEntry)
        warnings.push({
          run: i,
          message: `${label}: this run's stock was already recorded ${stockEntry.productionId ? 'as a production run' : 'with the product daily entry'}`,
        });

      const dayId = `${p.m.machineId}|${dayKey(day)}`;
      const slot = planned.get(dayId) ?? { name: p.m.machineName, day: dayKey(day), minutes: 0, first: i };
      slot.minutes += Number(p.data.plannedProductionTime) || 0;
      planned.set(dayId, slot);
    }
    for (const [dayId, slot] of planned) {
      const [machineId] = dayId.split('|');
      const day = startOfDay(slot.day);
      const saved = await tx.production.aggregate({
        where: { machineId, productionDate: { gte: day, lt: addDays(day, 1) }, ...ACTIVE },
        _sum: { plannedProductionTime: true },
      });
      const total = (saved._sum.plannedProductionTime ?? 0) + slot.minutes;
      if (total > MINUTES_PER_DAY)
        warnings.push({
          run: slot.first,
          message: `${slot.name} would have ${total} minutes of planned production on ${slot.day}; a day has ${MINUTES_PER_DAY}.`,
        });
    }
    return warnings.sort((a, b) => a.run - b.run);
  }
}
