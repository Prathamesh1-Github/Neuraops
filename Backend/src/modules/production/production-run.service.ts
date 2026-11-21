import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsObject, IsOptional, IsString, Matches, ValidateNested } from 'class-validator';
import { currentCompanyId } from '../../common/context/request-context';
import { Shifts } from '../../common/enums';
import { BadRequestError, ConflictError } from '../../common/errors/app-errors';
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
import { ProductionDto } from './production.dto';
import { ProductionService } from './production.service';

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
 * Depth of each product in the batch's component tree: 0 for products that use no other product of the batch,
 * otherwise 1 + the deepest component in the batch. Making products in ascending depth makes components first.
 * Memoised per product (siblings never hide each other's depth); a cycle counts as depth 0 rather than looping.
 */
export function componentLevels(products: Array<{ id: string; components: string[] }>): Map<string, number> {
  const byId = new Map(products.map((p) => [p.id, p]));
  const memo = new Map<string, number>();
  const visit = (id: string, path: Set<string>): number => {
    const known = memo.get(id);
    if (known !== undefined) return known;
    const p = byId.get(id);
    if (!p || path.has(id)) return 0;
    path.add(id);
    const inBatch = p.components.filter((c) => byId.has(c) && c !== id);
    const depth = inBatch.length ? 1 + Math.max(...inBatch.map((c) => visit(c, path))) : 0;
    path.delete(id);
    memo.set(id, depth);
    return depth;
  };
  for (const p of products) visit(p.id, new Set());
  return memo;
}

/**
 * Unified production run save (D8 slice 2). One transaction per batch writes, for each run, the machine entry
 * (time, OEE) and the stock record (materials, finished goods) with the same quantities, linked 1:1.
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

  private static hash(entries: ProductionRunDto[]): string {
    return createHash('sha256').update(JSON.stringify(entries)).digest('hex');
  }

  private replay(result: Prisma.JsonValue) {
    const runs = result as unknown as RunResult[];
    return { message: `Already saved: ${runs.length} run${runs.length === 1 ? '' : 's'}`, replayed: true, runs };
  }

  /** POST /production/runs */
  async create(dto: ProductionRunBatchDto, caller: RunCaller): Promise<JsonObject> {
    const { mode } = await this.mode();
    if (mode === 'legacy')
      throw new ConflictError(
        'The production run entry is not enabled for this company yet; keep using the machine and product daily entries.',
        { mode: 'legacy' },
      );
    const entries = Array.isArray(dto.entries) ? dto.entries : [];
    if (!entries.length) throw new BadRequestError('Enter at least one run', { entries: 'Required' });
    const missing = entries.findIndex((e) => !e.productId || !e.machineId);
    if (missing >= 0)
      throw new BadRequestError('Every run needs a machine and a product', {
        [`entries.${missing}.${entries[missing].machineId ? 'productId' : 'machineId'}`]: 'Required',
      });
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
    const prepared = await this.machineEntries.prepareEntries(tx, entries);

    // Products the batch makes, in an order where components are made before the products that use them.
    const productIds = [...new Set(entries.map((e) => e.productId!))];
    const boms = await tx.product.findMany({
      where: { id: { in: productIds } },
      include: { rawMaterials: true, components: true },
    });
    const levels = componentLevels(
      boms.map((b) => ({ id: b.id, components: b.components.map((c) => c.componentProductId) })),
    );
    const order = entries
      .map((_e, i) => i)
      .sort((a, b) => levels.get(entries[a].productId!)! - levels.get(entries[b].productId!)! || a - b);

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

    const byIndex: RunResult[] = [];
    for (const i of order) {
      const e = entries[i];
      const p = prepared[i];
      const shift = p.data.shift ?? 'GENERAL';
      const day = startOfDay(p.data.productionDate);
      // No double posting: refuse when a product entry for the same run already exists (either path).
      const clash = await tx.productProduction.findFirst({
        where: {
          productId: e.productId!,
          shift,
          productionDate: { gte: day, lt: addDays(day, 1) },
          OR: [{ machineId: p.m.machineId }, { machineId: null }],
        },
        select: { productionId: true },
      });
      if (clash)
        throw new BadRequestError(
          `${p.m.machineName}: this run's stock was already recorded ${clash.productionId ? 'as a production run' : 'with the product daily entry'} for ${dayKey(day)} (${Shifts.toApi(shift)} shift).`,
        );
      const machineEntry = await this.machineEntries.insertEntry(tx, p);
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
      byIndex[i] = {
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
    // In the order the runs were submitted.
    const results = byIndex;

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
}
