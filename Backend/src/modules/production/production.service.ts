import { Injectable, Optional } from '@nestjs/common';
import { currentCompanyId } from '../../common/context/request-context';
import { MachineStatuses, Shifts } from '../../common/enums';
import { BadRequestError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import type { JsonObject } from '../../common/serialization/json';
import { addDays, dayKey, startOfDay } from '../../common/utils/dates';
import { mergeDefined } from '../../common/serialization/json';
import { advisoryLock } from '../../database/locks';
import { PrismaService, type Db, type Tx } from '../../database/prisma.service';
import type { Machine, Prisma, Production } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { aggregateOee, groupBy } from './oee';
import type { ProductionDto, ProductionQueryDto } from './production.dto';
import { dateRange, productionToDraft, serializeProduction, validateProduction, windowDays } from './production.rules';

/** Insertion order — the order MongoDB returned unsorted queries in. */
const NATURAL = [{ createdAt: 'asc' as const }, { id: 'asc' as const }];
const MINUTES_PER_DAY = 1440;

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

  /** GET /production?from&to&machineId */
  async list(q: ProductionQueryDto): Promise<JsonObject> {
    const rows = await this.prisma.production.findMany({
      where: {
        machineId: q.machineId ? String(q.machineId).toUpperCase() : undefined,
        productionDate: dateRange(q.from, q.to),
      },
      include: { product: true },
      orderBy: [{ productionDate: 'desc' }, { createdAt: 'desc' }],
    });
    return { productions: rows.map((r) => serializeProduction(r, r.product)) };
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
    const data = validateProduction(mergeDefined({}, body));
    await this.assertProduct(data.productId);
    const row = await this.prisma.transaction(async (tx) => {
      await this.assertNoOverlap(tx, await this.assertMachine(data.machineId, tx), data);
      return tx.production.create({ data });
    });
    return { message: 'Production entry saved', productionData: serializeProduction(row) };
  }

  /** POST /production/batch — all machines for a shift, saved together or not at all. */
  async createBatch(entries: ProductionDto[] | null | undefined): Promise<JsonObject> {
    const list = Array.isArray(entries) ? entries : [];
    if (!list.length) throw new BadRequestError('Enter data for at least one machine');
    const saved = await this.prisma.transaction(async (tx) => {
      // Validate every line first, so field errors are reported before any overlap check.
      const valid: Array<{ m: Machine; data: Prisma.ProductionUncheckedCreateInput }> = [];
      for (const e of list) {
        const m = await this.assertMachine(e.machineId, tx);
        try {
          valid.push({ m, data: validateProduction(mergeDefined({}, e)) });
        } catch (err) {
          if (err instanceof ValidationFailedError) {
            throw new BadRequestError(`${m.machineName}: ${(err.getResponse() as { message: string }).message}`);
          }
          throw err;
        }
      }
      const rows: Production[] = [];
      for (const { m, data } of valid) {
        await this.assertProduct(data.productId, tx);
        await this.assertNoOverlap(tx, m, data); // also sees lines saved earlier in this batch
        rows.push(await tx.production.create({ data }));
      }
      return rows;
    });
    return {
      message: `Saved ${saved.length} machine entr${saved.length === 1 ? 'y' : 'ies'}`,
      productions: saved.map((r) => serializeProduction(r)),
    };
  }

  async update(id: string, body: ProductionDto): Promise<JsonObject> {
    const existing = await this.prisma.production.findUnique({ where: { id } });
    if (!existing) throw new NotFoundError('Production entry not found');
    if (body.machineId) await this.assertMachine(body.machineId);
    const data = validateProduction(mergeDefined(productionToDraft(existing), body));
    await this.assertProduct(data.productId);
    const row = await this.prisma.transaction(async (tx) => {
      await this.assertNoOverlap(tx, await this.assertMachine(data.machineId, tx), data, id);
      return tx.production.update({ where: { id }, data });
    });
    return { message: 'Production entry updated', productionData: serializeProduction(row) };
  }

  async remove(id: string): Promise<JsonObject> {
    await this.prisma.transaction(async (tx) => {
      const entry = await tx.production.findUnique({ where: { id } });
      if (!entry) throw new NotFoundError('Production entry not found');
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
      this.prisma.production.findMany({ where: { productionDate: { gte: from } }, orderBy: NATURAL }),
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
    const last = await this.prisma.production.findFirst({ orderBy: [{ productionDate: 'desc' }, ...NATURAL] });
    if (!last) return { latestProductions: [] };
    const day = startOfDay(last.productionDate);
    const rows = await this.prisma.production.findMany({
      where: { productionDate: { gte: day, lt: addDays(day, 1) } },
      orderBy: NATURAL,
    });
    return { latestProductions: rows.map((r) => serializeProduction(r)) };
  }

  /** GET /production/machineaverage — aggregated metrics per machine (all time). */
  async machineAverage(): Promise<JsonObject[]> {
    const entries = await this.prisma.production.findMany({ orderBy: NATURAL });
    return [...groupBy(entries, (e) => e.machineId)].map(([machineId, list]) => ({ machineId, ...aggregateOee(list) }));
  }
}
