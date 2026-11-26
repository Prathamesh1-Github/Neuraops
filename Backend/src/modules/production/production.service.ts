import { Injectable, Optional } from '@nestjs/common';
import { currentCompanyId } from '../../common/context/request-context';
import { MachineStatuses, Shifts } from '../../common/enums';
import { BadRequestError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import type { JsonObject } from '../../common/serialization/json';
import { addDays, dayKey, startOfDay } from '../../common/utils/dates';
import { mergeDefined } from '../../common/serialization/json';
import { advisoryLock, lockProductionRun } from '../../database/locks';
import { PrismaService, type Db, type Tx } from '../../database/prisma.service';
import type { Machine, Prisma, Production, ProductionRecordedVia } from '../../generated/prisma/client';
import { changedFields } from '../audit/changes';
import { AuditService } from '../audit/audit.service';
import { aggregateOee, groupBy } from './oee';
import type { ProductionDto, ProductionQueryDto, UpdateProductionDto } from './production.dto';
import {
  dateRange,
  productionToDraft,
  serializeProduction,
  validateDefects,
  validateDowntimes,
  validateProduction,
  windowDays,
  type DefectLineData,
  type DefectTypeRef,
  type DowntimeLineData,
  type DowntimeReasonRef,
  unifiedRunNotDeletable,
  supersededRecord,
  correctedRunNotDeletable,
} from './production.rules';
import { validateChangeovers, type ChangeoverLineData } from './changeovers';
import { ACTIVE, activeUnless, INCLUDING_CORRECTED } from './active-records';
import { legacyMachineEntryReadOnly, lockRecordingMode, machineEntryClosed, readRecordingMode } from './recording-mode';

/**
 * What a unified run's machine entry may change in place (owner decision D8 Q6, approved list for slice 3): operator,
 * the four time fields and the defect, stop-reason and changeover lines. Quantities, identity and the ideal cycle
 * time (it sets OEE performance) change only through an authorised correction.
 */
const RUN_EDITABLE = [
  'operatorName',
  'availableMachineTime',
  'plannedProductionTime',
  'totalDowntime',
  'changeoverTime',
  'defects',
  'downtimes',
  'changeovers',
] as const;
type RunEditable = (typeof RUN_EDITABLE)[number];

/** The editable part of a run, in a stable shape for before/after comparison and the audit record. */
function runEditableSnapshot(row: Parameters<typeof productionToDraft>[0]): Record<RunEditable, unknown> {
  const d = productionToDraft(row);
  return {
    operatorName: d.operatorName ?? null,
    availableMachineTime: d.availableMachineTime,
    plannedProductionTime: d.plannedProductionTime,
    totalDowntime: d.totalDowntime,
    changeoverTime: d.changeoverTime,
    defects: d.defects ?? [],
    downtimes: d.downtimes ?? [],
    changeovers: d.changeovers ?? [],
  };
}

/** Insertion order — the order MongoDB returned unsorted queries in. */
const NATURAL = [{ createdAt: 'asc' as const }, { id: 'asc' as const }];
const MINUTES_PER_DAY = 1440;

export interface PreparedEntry {
  m: Machine;
  data: Prisma.ProductionUncheckedCreateInput;
  lines: DefectLineData[];
  stops: DowntimeLineData[];
  changes: ChangeoverLineData[];
}
/** Defect lines with their type's code and name, for responses. */
const WITH_DEFECTS = {
  defects: { include: { defectType: { select: { code: true, name: true } } } },
  downtimes: { include: { reason: { select: { code: true, name: true, planned: true } } } },
  changeovers: {
    include: {
      fromProduct: { select: { productId: true, productName: true } },
      toProduct: { select: { productId: true, productName: true } },
    },
  },
} as const;

@Injectable()
export class ProductionService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly audit?: AuditService,
  ) {}

  private async assertMachine(machineId: string | null | undefined, db: Db = this.prisma): Promise<Machine> {
    const code = (machineId || '').toUpperCase();
    const m = await db.machine.findFirst({ where: { machineId: code } });
    if (!m) throw new BadRequestError(`Machine ${machineId || ''} does not exist`);
    return m;
  }

  private async assertProduct(productId: string | null | undefined, db: Db = this.prisma): Promise<void> {
    if (productId && !(await db.product.count({ where: { id: productId } }))) {
      throw new BadRequestError('Selected product does not exist');
    }
  }

  /** Defect types referenced by the given drafts (unknown ids are simply absent from the map). */
  private async defectTypes(drafts: ProductionDto[], db: Db): Promise<Map<string, DefectTypeRef>> {
    const ids = [
      ...new Set(
        drafts.flatMap((d) =>
          (d.defects ?? []).map((l) => l?.defectTypeId).filter((x): x is string => typeof x === 'string' && !!x),
        ),
      ),
    ];
    if (!ids.length) return new Map();
    const rows = await db.defectType.findMany({
      where: { id: { in: ids } },
      select: { id: true, code: true, name: true, active: true },
    });
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** Downtime reasons referenced by the given drafts. */
  private async downtimeReasons(drafts: ProductionDto[], db: Db): Promise<Map<string, DowntimeReasonRef>> {
    const ids = [
      ...new Set(
        drafts.flatMap((d) =>
          (d.downtimes ?? []).map((l) => l?.reasonId).filter((x): x is string => typeof x === 'string' && !!x),
        ),
      ),
    ];
    if (!ids.length) return new Map();
    const rows = await db.downtimeReason.findMany({
      where: { id: { in: ids } },
      select: { id: true, code: true, name: true, active: true },
    });
    return new Map(rows.map((r) => [r.id, r]));
  }

  private async writeDowntimes(tx: Tx, productionId: string, lines: DowntimeLineData[], replace: boolean) {
    if (replace) await tx.productionDowntime.deleteMany({ where: { productionId } });
    if (lines.length) await tx.productionDowntime.createMany({ data: lines.map((l) => ({ ...l, productionId })) });
  }

  /** Ids of the products named in changeover lines that exist in this company (RLS hides others). */
  private async changeoverProducts(drafts: ProductionDto[], db: Db): Promise<(id: string) => boolean> {
    const ids = [
      ...new Set(
        drafts.flatMap((d) =>
          (d.changeovers ?? [])
            .flatMap((l) => [l?.fromProductId, l?.toProductId])
            .filter((x): x is string => typeof x === 'string' && !!x),
        ),
      ),
    ];
    if (!ids.length) return () => false;
    const found = new Set(
      (await db.product.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((p) => p.id),
    );
    return (id) => found.has(id);
  }

  private async writeChangeovers(tx: Tx, productionId: string, lines: ChangeoverLineData[], replace: boolean) {
    if (replace) await tx.productionChangeover.deleteMany({ where: { productionId } });
    if (lines.length)
      await tx.productionChangeover.createMany({
        data: lines.map((l) => ({ ...l, activities: l.activities as unknown as Prisma.InputJsonValue, productionId })),
      });
  }

  private async writeDefects(tx: Tx, productionId: string, lines: DefectLineData[], replace: boolean): Promise<void> {
    if (replace) await tx.productionDefect.deleteMany({ where: { productionId } });
    if (lines.length) await tx.productionDefect.createMany({ data: lines.map((l) => ({ ...l, productionId })) });
  }

  /** GET /production?from&to&machineId */
  async list(q: ProductionQueryDto): Promise<JsonObject> {
    const rows = await this.prisma.production.findMany({
      where: {
        machineId: q.machineId ? String(q.machineId).toUpperCase() : undefined,
        productionDate: dateRange(q.from, q.to),
        // D8 slice 4: corrected originals only on request ("Show corrected originals").
        ...activeUnless(q.includeCorrected === 'true'),
      },
      include: {
        product: true,
        ...WITH_DEFECTS,
        productEntry: { select: { id: true } },
        productionOrder: { select: { number: true } },
      },
      orderBy: [{ productionDate: 'desc' }, { createdAt: 'desc' }],
    });
    // D8 slice 4: which entries are linked (correctable) and which replaced an earlier record (correction history).
    const replaced = await this.prisma.productionCorrection.findMany({
      where: { replacementProductionId: { in: rows.map((r) => r.id) } },
      select: { originalProductionId: true, replacementProductionId: true },
    });
    const from = new Map(replaced.map((c) => [c.replacementProductionId, c.originalProductionId]));
    return {
      productions: rows.map(({ productEntry, productionOrder, ...r }) => ({
        ...serializeProduction(r, r.product),
        ...(productEntry ? { productEntryId: productEntry.id } : {}),
        ...(productionOrder ? { productionOrderNumber: productionOrder.number } : {}),
        ...(from.has(r.id) ? { correctedFromId: from.get(r.id) } : {}),
      })),
    };
  }

  /**
   * One machine can't be booked twice for the same shift and product, nor for more than 24 hours of
   * planned time in a day — either would double-count units, downtime and OEE. Serialised per
   * machine-day so two concurrent saves can't both pass the check.
   */
  private async assertNoOverlap(
    tx: Tx,
    m: Machine,
    data: Prisma.ProductionUncheckedCreateInput,
    selfId?: string,
  ): Promise<void> {
    const day = startOfDay(data.productionDate);
    await advisoryLock(tx, `production:${m.machineId}:${dayKey(day)}`);
    const sameDay = await tx.production.findMany({
      where: {
        machineId: m.machineId,
        productionDate: { gte: day, lt: addDays(day, 1) },
        ...ACTIVE,
        ...(selfId ? { id: { not: selfId } } : {}),
      },
      select: { shift: true, productId: true, plannedProductionTime: true },
    });
    const shift = data.shift ?? 'GENERAL';
    if (sameDay.some((e) => e.shift === shift && (e.productId ?? null) === (data.productId ?? null))) {
      throw new BadRequestError(
        `${m.machineName} already has a ${Shifts.toApi(shift)} shift entry for this product on ${dayKey(day)}. Edit that entry instead.`,
      );
    }
    const planned = sameDay.reduce((s, e) => s + e.plannedProductionTime, 0) + Number(data.plannedProductionTime);
    if (planned > MINUTES_PER_DAY) {
      throw new BadRequestError(
        `${m.machineName} would have ${planned} minutes of planned production on ${dayKey(day)}; a day has ${MINUTES_PER_DAY}.`,
      );
    }
  }

  /** POST /production — one entry. */
  async create(body: ProductionDto): Promise<JsonObject> {
    await this.assertMachine(body.machineId);
    const draft = mergeDefined({}, body);
    const data = validateProduction(draft);
    await this.assertProduct(data.productId);
    const row = await this.prisma.transaction(async (tx) => {
      // D8 slice 7: closed in unified mode (the mode lock comes first in the transaction).
      if ((await lockRecordingMode(tx)) === 'unified') throw machineEntryClosed();
      const lines = validateDefects(draft, data, await this.defectTypes([draft], tx));
      const stops = validateDowntimes(draft, data, await this.downtimeReasons([draft], tx));
      const changes = validateChangeovers(draft, data, await this.changeoverProducts([draft], tx));
      await this.assertNoOverlap(tx, await this.assertMachine(data.machineId, tx), data);
      const created = await tx.production.create({ data });
      await this.writeDefects(tx, created.id, lines, false);
      await this.writeDowntimes(tx, created.id, stops, false);
      await this.writeChangeovers(tx, created.id, changes, false);
      return tx.production.findUniqueOrThrow({
        where: { id: created.id, ...INCLUDING_CORRECTED },
        include: WITH_DEFECTS,
      });
    });
    return { message: 'Production entry saved', productionData: serializeProduction(row) };
  }

  /**
   * Validate machine entries (fields, defect, downtime and changeover lines) without writing. Errors name the
   * machine. Shared by the machine-entry batch and the unified run save (D8), so both apply the same rules.
   */
  async prepareEntries(tx: Tx, list: ProductionDto[]): Promise<PreparedEntry[]> {
    const valid: PreparedEntry[] = [];
    const types = await this.defectTypes(list, tx);
    const reasons = await this.downtimeReasons(list, tx);
    const products = await this.changeoverProducts(list, tx);
    for (const e of list) {
      const m = await this.assertMachine(e.machineId, tx);
      try {
        const draft = mergeDefined({}, e);
        const data = validateProduction(draft);
        valid.push({
          m,
          data,
          lines: validateDefects(draft, data, types),
          stops: validateDowntimes(draft, data, reasons),
          changes: validateChangeovers(draft, data, products),
        });
      } catch (err) {
        if (err instanceof ValidationFailedError) {
          throw new BadRequestError(`${m.machineName}: ${(err.getResponse() as { message: string }).message}`);
        }
        throw err;
      }
    }
    return valid;
  }

  /**
   * Insert one prepared machine entry (overlap check under the machine-day lock, then its lines). `recordedVia`
   * is RUN_ENTRY only for the unified run save (D8); it can never change afterwards (database trigger).
   */
  async insertEntry(
    tx: Tx,
    { m, data, lines, stops, changes }: PreparedEntry,
    recordedVia: ProductionRecordedVia = 'MACHINE_ENTRY',
    /** D8 slice 4: the machine entry this one replaces (a correction); left out of the overlap check. */
    replacing?: string,
    /** D8 slice 5: the production order of the run (set at insert only). */
    productionOrderId?: string | null,
  ): Promise<Production> {
    await this.assertProduct(data.productId, tx);
    await this.assertNoOverlap(tx, m, data, replacing); // also sees entries saved earlier in the same batch
    const row = await tx.production.create({
      data: { ...data, recordedVia, productionOrderId: productionOrderId ?? null },
    });
    await this.writeDefects(tx, row.id, lines, false);
    await this.writeDowntimes(tx, row.id, stops, false);
    await this.writeChangeovers(tx, row.id, changes, false);
    return row;
  }

  /** POST /production/batch — all machines for a shift, saved together or not at all. */
  async createBatch(entries: ProductionDto[] | null | undefined): Promise<JsonObject> {
    const list = Array.isArray(entries) ? entries : [];
    if (!list.length) throw new BadRequestError('Enter data for at least one machine');
    const saved = await this.prisma.transaction(async (tx) => {
      // D8 slice 7: closed in unified mode (the mode lock comes first in the transaction).
      if ((await lockRecordingMode(tx)) === 'unified') throw machineEntryClosed();
      // Validate every line first, so field errors are reported before any overlap check.
      const valid = await this.prepareEntries(tx, list);
      const rows: Production[] = [];
      for (const v of valid) rows.push(await this.insertEntry(tx, v));
      return rows;
    });
    return {
      message: `Saved ${saved.length} machine entr${saved.length === 1 ? 'y' : 'ies'}`,
      productions: saved.map((r) => serializeProduction(r)),
    };
  }

  async update(id: string, body: UpdateProductionDto): Promise<JsonObject> {
    const existing = await this.prisma.production.findUnique({
      where: { id, ...INCLUDING_CORRECTED },
      include: { defects: true, downtimes: true, changeovers: true, productEntry: { select: { id: true } } },
    });
    if (!existing) throw new NotFoundError('Production entry not found');
    if (existing.supersededAt) throw supersededRecord();
    // D8 slice 7: in unified mode a legacy machine entry is history (checked again under the lock below).
    if (existing.recordedVia === 'MACHINE_ENTRY' && (await readRecordingMode(this.prisma)) === 'unified')
      throw legacyMachineEntryReadOnly();
    // D8: a linked run's quantities and identity are shared with its stock record; only a correction changes them.
    if (existing.productEntry) {
      const changed: string[] = (
        ['machineId', 'productId', 'shift', 'totalUnitsProduced', 'scrapUnits', 'reworkUnits'] as const
      ).filter(
        (k) =>
          body[k] !== undefined &&
          String(body[k]).toUpperCase() !== String(productionToDraft(existing)[k]).toUpperCase(),
      );
      if (
        body.productionDate !== undefined &&
        body.productionDate !== null &&
        dayKey(new Date(body.productionDate)) !== dayKey(existing.productionDate)
      )
        changed.push('productionDate');
      if (changed.length)
        throw new BadRequestError(
          `This run is linked to its stock record, so ${changed.join(', ')} can only be changed by an authorised correction.`,
          Object.fromEntries(changed.map((k) => [k, 'Linked run: use a correction'])),
        );
    }
    // D8 Q6: a unified run's times are edited in place only with a reason; the change is audited below.
    const unified = existing.recordedVia === 'RUN_ENTRY';
    const reason = unified ? (body.reason ?? '').trim() : '';
    if (unified) {
      if (
        body.idealCycleTime !== undefined &&
        body.idealCycleTime !== null &&
        Number(body.idealCycleTime) !== existing.idealCycleTime
      )
        throw new BadRequestError(
          'The ideal cycle time of a production run sets its OEE performance, so it can only be changed by an authorised correction.',
          { idealCycleTime: 'Production run: use a correction' },
        );
      if (!reason)
        throw new BadRequestError('Give the reason for changing this production run', {
          reason: 'Required for a production run',
        });
      if (reason.length > 500)
        throw new BadRequestError('Keep the reason under 500 characters', { reason: 'Too long' });
    }
    if (body.machineId) await this.assertMachine(body.machineId);
    // Saved defect lines are part of the merged record, so lowering scrap below them is refused.
    const draft = mergeDefined(productionToDraft(existing), body);
    const data = validateProduction(draft);
    await this.assertProduct(data.productId);
    const row = await this.prisma.transaction(async (tx) => {
      // Lock order: the recording mode (D8 slice 7), then, as for corrections (D8 slice 4), the run's rows, then the
      // machine-day lock below.
      if ((await lockRecordingMode(tx)) === 'unified' && existing.recordedVia === 'MACHINE_ENTRY')
        throw legacyMachineEntryReadOnly();
      await lockProductionRun(tx, id);
      const now = await tx.production.findUnique({
        where: { id, ...INCLUDING_CORRECTED },
        select: { supersededAt: true },
      });
      if (!now) throw new NotFoundError('Production entry not found');
      if (now.supersededAt) throw supersededRecord();
      const onEntry = new Set(existing.defects.map((l) => l.defectTypeId));
      const lines = validateDefects(draft, data, await this.defectTypes([draft], tx), onEntry);
      const stops = validateDowntimes(
        draft,
        data,
        await this.downtimeReasons([draft], tx),
        new Set(existing.downtimes.map((l) => l.reasonId)),
      );
      const changes = validateChangeovers(draft, data, await this.changeoverProducts([draft], tx));
      await this.assertNoOverlap(tx, await this.assertMachine(data.machineId, tx), data, id);
      await tx.production.update({ where: { id }, data });
      if (body.defects !== undefined) await this.writeDefects(tx, id, lines, true);
      if (body.downtimes !== undefined) await this.writeDowntimes(tx, id, stops, true);
      if (body.changeovers !== undefined) await this.writeChangeovers(tx, id, changes, true);
      const saved = await tx.production.findUniqueOrThrow({
        where: { id, ...INCLUDING_CORRECTED },
        include: WITH_DEFECTS,
      });
      if (unified) {
        const before = runEditableSnapshot(existing);
        const after = runEditableSnapshot(saved);
        const fields = RUN_EDITABLE.filter((k) => JSON.stringify(before[k]) !== JSON.stringify(after[k]));
        if (!fields.length) throw new BadRequestError('Nothing on this production run changed');
        if (!this.audit) throw new Error('Audit service unavailable: a production run edit must be audited');
        await this.audit.record(
          {
            action: 'production.run_times_edited',
            entityType: 'Production',
            entityId: id,
            companyId: currentCompanyId() ?? null,
            metadata: {
              reason,
              fields,
              before: Object.fromEntries(fields.map((k) => [k, before[k]])),
              after: Object.fromEntries(fields.map((k) => [k, after[k]])),
              availability: { before: existing.availability, after: saved.availability },
              oee: { before: existing.oee, after: saved.oee },
              machineId: existing.machineId,
              productId: existing.productId,
              productionDate: dayKey(existing.productionDate),
              shift: Shifts.toApi(existing.shift),
            },
          },
          tx,
        );
      } else {
        // A daily machine entry edit changes production and OEE history: audited with old and new values (A5).
        const changes = changedFields(
          productionToDraft(existing) as unknown as Record<string, unknown>,
          productionToDraft(saved) as unknown as Record<string, unknown>,
        );
        delete changes.updatedAt;
        if (Object.keys(changes).length) {
          await this.audit?.record(
            {
              action: 'production.machine_entry_updated',
              entityType: 'Production',
              entityId: id,
              companyId: currentCompanyId() ?? null,
              metadata: {
                machineId: existing.machineId,
                productionDate: dayKey(existing.productionDate),
                shift: Shifts.toApi(existing.shift),
                changes,
                oee: { before: existing.oee, after: saved.oee },
              },
            },
            tx,
          );
        }
      }
      return saved;
    });
    return {
      message: unified ? 'Production run times updated' : 'Production entry updated',
      productionData: serializeProduction(row),
    };
  }

  async remove(id: string): Promise<JsonObject> {
    await this.prisma.transaction(async (tx) => {
      const mode = await lockRecordingMode(tx); // D8 slice 7: first in the transaction
      const entry = await tx.production.findUnique({
        where: { id, ...INCLUDING_CORRECTED },
        include: { productEntry: { select: { id: true } } },
      });
      if (!entry) throw new NotFoundError('Production entry not found');
      // D8 slice 4: a corrected original or a replacement is correction history.
      if (
        entry.supersededAt ||
        (await tx.productionCorrection.count({
          where: { OR: [{ originalProductionId: id }, { replacementProductionId: id }] },
        }))
      )
        throw correctedRunNotDeletable();
      // D8: a unified run is never deleted; it is corrected, which keeps the original (Q1).
      if (entry.recordedVia === 'RUN_ENTRY') throw unifiedRunNotDeletable();
      if (mode === 'unified') throw legacyMachineEntryReadOnly();
      if (entry.productEntry)
        throw new BadRequestError(
          'This machine entry is linked to the product entry that moved stock for the same run. Delete the product entry first (it reverses the stock), then this entry.',
        );
      await tx.production.delete({ where: { id } });
      await this.audit?.record(
        {
          action: 'production.machine_entry_deleted',
          entityType: 'Production',
          entityId: id,
          companyId: currentCompanyId() ?? null,
          metadata: {
            machineId: entry.machineId,
            productionDate: entry.productionDate,
            shift: Shifts.toApi(entry.shift),
            totalUnitsProduced: entry.totalUnitsProduced,
          },
        },
        tx,
      );
    });
    return { message: 'Production entry deleted' };
  }

  /** GET /production/summary?days=14 — daily trend, per machine, latest vs previous day. */
  async summary(daysParam?: string): Promise<JsonObject> {
    const days = windowDays(daysParam, 14);
    const from = addDays(startOfDay(), -(days - 1));
    const [entries, machines] = await Promise.all([
      this.prisma.production.findMany({ where: { productionDate: { gte: from }, ...ACTIVE }, orderBy: NATURAL }),
      this.prisma.machine.findMany({ orderBy: NATURAL }),
    ]);
    const byDay = groupBy(entries, (e) => dayKey(e.productionDate));
    const byMachine = groupBy(entries, (e) => e.machineId);
    const trend = [...byDay.keys()].sort().map((date) => ({ date, ...aggregateOee(byDay.get(date)!) }));
    const known = new Set(machines.map((m) => m.machineId));
    const perMachine: JsonObject[] = machines.map((m) => {
      const list = byMachine.get(m.machineId) ?? [];
      return {
        machineId: m.machineId,
        machineName: m.machineName,
        status: MachineStatuses.toApi(m.status),
        ...aggregateOee(list),
        lastEntry: list.reduce<Date | null>((d, e) => (!d || e.productionDate > d ? e.productionDate : d), null),
      };
    });
    for (const [machineId, list] of byMachine) {
      if (!known.has(machineId)) perMachine.push({ machineId, machineName: machineId, ...aggregateOee(list) });
    }
    return {
      days,
      overall: aggregateOee(entries),
      trend,
      perMachine,
      latest: trend[trend.length - 1] ?? null,
      previous: trend[trend.length - 2] ?? null,
    };
  }

  /** GET /production/latest — every entry from the most recent production day. */
  async latest(): Promise<JsonObject> {
    const last = await this.prisma.production.findFirst({
      where: ACTIVE,
      orderBy: [{ productionDate: 'desc' }, ...NATURAL],
    });
    if (!last) return { latestProductions: [] };
    const day = startOfDay(last.productionDate);
    const rows = await this.prisma.production.findMany({
      where: { productionDate: { gte: day, lt: addDays(day, 1) }, ...ACTIVE },
      include: WITH_DEFECTS,
      orderBy: NATURAL,
    });
    return { latestProductions: rows.map((r) => serializeProduction(r)) };
  }

  /** GET /production/machineaverage — aggregated metrics per machine (all time). */
  async machineAverage(): Promise<JsonObject[]> {
    const entries = await this.prisma.production.findMany({ where: ACTIVE, orderBy: NATURAL });
    return [...groupBy(entries, (e) => e.machineId)].map(([machineId, list]) => ({ machineId, ...aggregateOee(list) }));
  }
}
