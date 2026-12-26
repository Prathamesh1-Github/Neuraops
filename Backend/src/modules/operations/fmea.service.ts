import { Injectable } from '@nestjs/common';
import { BadRequestError, ConflictError, NotFoundError } from '../../common/errors/app-errors';
import { addDays, startOfDay } from '../../common/utils/dates';
import { PrismaService, type Tx } from '../../database/prisma.service';
import { nextNumber } from '../../database/numbering';
import type { OiFmeaItem, OiFmeaRating, OiFmeaStatus, Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import type { FmeaItemDto, FmeaQueryDto, FmeaRatingDto } from './fmea.dto';
import {
  activeFmeaMethod,
  checkRatings,
  currentRating,
  describeMethod,
  EVIDENCE_DAYS,
  FMEA_METHODS,
  FMEA_STATUSES,
  methodOf,
  occurrenceEvidence,
  rankOf,
  statusProblem,
  type FmeaStatus,
} from './fmea';
import { dateOf, requestCompanyId, toApiStatus, type Caller } from './operations.service';
import { ACTIVE } from '../production/active-records';

type Item = OiFmeaItem & {
  ratings: OiFmeaRating[];
  problem: { id: string; number: string; title: string } | null;
  project: { id: string; number: string; title: string } | null;
  defectType: { id: string; code: string; name: string } | null;
  product: { id: string; productId: string; productName: string } | null;
};

const INCLUDE = {
  ratings: { orderBy: { createdAt: 'asc' as const } },
  problem: { select: { id: true, number: true, title: true } },
  project: { select: { id: true, number: true, title: true } },
  defectType: { select: { id: true, code: true, name: true } },
  product: { select: { id: true, productId: true, productName: true } },
};

const REQUIRED = {
  processStep: 'Process step',
  failureMode: 'Failure mode',
  effect: 'Effect',
  cause: 'Cause',
} as const;
const text = (v: string | null | undefined) => (v === undefined ? undefined : v?.trim() || null);
const METHOD_SETTING = 'fmea.method';

/**
 * FMEA register (owner decision OI-9). People rate severity, occurrence and detection; each assessment is
 * stored append-only with its method, method version and result, so a method change never alters history.
 */
@Injectable()
export class FmeaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private record(tx: Tx, action: string, item: Pick<OiFmeaItem, 'id' | 'number'>, metadata: Record<string, unknown>) {
    return this.audit.record(
      {
        action,
        entityType: 'oi_fmea_item',
        entityId: item.id,
        companyId: requestCompanyId(),
        metadata: { number: item.number, ...metadata },
      },
      tx,
    );
  }

  private async method() {
    const s = await this.prisma.oiSetting.findFirst({ where: { key: METHOD_SETTING } });
    return activeFmeaMethod(s?.value);
  }

  private rating(r: OiFmeaRating) {
    const m = methodOf(r.method);
    const result = r.result as Record<string, unknown>;
    return {
      id: r.id,
      stage: toApiStatus(r.stage),
      severity: r.severity,
      occurrence: r.occurrence,
      detection: r.detection,
      method: { key: r.method, version: r.methodVersion, label: m?.label ?? r.method },
      result,
      display: m ? m.display(result) : JSON.stringify(result),
      rank: rankOf(r),
      rationale: r.rationale,
      ratedBy: r.ratedByEmail,
      ratedAt: r.createdAt,
    };
  }

  private summary(i: Item) {
    const current = currentRating(i.ratings);
    const initial = currentRating(i.ratings.filter((r) => r.stage === 'INITIAL'));
    return {
      id: i.id,
      number: i.number,
      processStep: i.processStep,
      function: i.function,
      failureMode: i.failureMode,
      effect: i.effect,
      cause: i.cause,
      preventionControls: i.preventionControls,
      detectionControls: i.detectionControls,
      recommendedAction: i.recommendedAction,
      actionOwnerUserId: i.actionOwnerUserId,
      actionDueDate: i.actionDueDate,
      actionTaken: i.actionTaken,
      status: toApiStatus(i.status),
      problem: i.problem,
      project: i.project,
      defectType: i.defectType,
      machineCode: i.machineCode,
      product: i.product ? { id: i.product.id, code: i.product.productId, name: i.product.productName } : null,
      current: current ? this.rating(current) : null,
      initial: initial ? this.rating(initial) : null,
      ratings: i.ratings.length,
      createdBy: i.createdByEmail,
      createdAt: i.createdAt,
      updatedAt: i.updatedAt,
    };
  }

  private async load(id: string, db: Tx | PrismaService = this.prisma): Promise<Item> {
    const i = await db.oiFmeaItem.findFirst({ where: { id }, include: INCLUDE });
    if (!i) throw new NotFoundError('FMEA item not found');
    return i;
  }

  async list(q: FmeaQueryDto) {
    const statuses = q.status
      ? q.status
          .split(',')
          .map((x) => x.trim())
          .filter((x): x is FmeaStatus => (FMEA_STATUSES as readonly string[]).includes(x))
      : undefined;
    const [items, method] = await Promise.all([
      this.prisma.oiFmeaItem.findMany({
        where: {
          status: statuses?.length ? { in: statuses.map((x) => x.toUpperCase() as OiFmeaStatus) } : undefined,
          projectId: q.projectId,
          problemId: q.problemId,
        },
        include: INCLUDE,
        orderBy: { createdAt: 'asc' },
      }),
      this.method(),
    ]);
    const rows = items.map((i) => this.summary(i));
    // Open items first; within a status, by the current assessment's rank (comparable only within one method).
    const order = (s: string) => (s === 'closed' ? 1 : 0);
    rows.sort(
      (a, b) =>
        order(a.status) - order(b.status) ||
        (a.current?.method.key ?? '').localeCompare(b.current?.method.key ?? '') ||
        (b.current?.rank ?? -1) - (a.current?.rank ?? -1) ||
        (b.current?.severity ?? 0) - (a.current?.severity ?? 0),
    );
    const methodsUsed = [...new Set(rows.map((r) => r.current?.method.key).filter(Boolean))];
    return {
      method: describeMethod(method),
      methods: Object.values(FMEA_METHODS).map(describeMethod),
      items: rows,
      notes:
        methodsUsed.length > 1
          ? ['Items are assessed with different methods; ranks are compared only within the same method.']
          : [],
    };
  }

  async get(id: string, caller: Caller) {
    const i = await this.load(id);
    let evidence: ReturnType<typeof occurrenceEvidence> | null = null;
    if (i.defectTypeId && caller.can('production.view')) {
      const entries = await this.prisma.production.findMany({
        where: {
          productionDate: { gte: addDays(startOfDay(new Date()), -EVIDENCE_DAYS) },
          machineId: i.machineCode ?? undefined,
          productId: i.productId ?? undefined,
          ...ACTIVE,
        },
        select: {
          totalUnitsProduced: true,
          scrapUnits: true,
          reworkUnits: true,
          defects: { select: { defectTypeId: true, quantity: true } },
        },
      });
      evidence = occurrenceEvidence(
        entries.map((e) => ({
          total: e.totalUnitsProduced,
          scrap: e.scrapUnits,
          rework: e.reworkUnits,
          lines: e.defects.map((l) => ({ typeId: l.defectTypeId, qty: l.quantity })),
        })),
        i.defectTypeId,
      );
    }
    return {
      ...this.summary(i),
      history: i.ratings.map((r) => this.rating(r)),
      evidence,
      method: describeMethod(await this.method()),
    };
  }

  /** Links must exist in this company (company scoping hides others, so a foreign id is "not found"). */
  private async checkLinks(tx: Tx, dto: FmeaItemDto) {
    const fields: Record<string, string> = {};
    if (dto.problemId && !(await tx.oiProblem.count({ where: { id: dto.problemId } }))) fields.problemId = 'Not found';
    if (dto.projectId && !(await tx.oiProject.count({ where: { id: dto.projectId } }))) fields.projectId = 'Not found';
    if (dto.defectTypeId && !(await tx.defectType.count({ where: { id: dto.defectTypeId } })))
      fields.defectTypeId = 'Not found';
    if (dto.productId && !(await tx.product.count({ where: { id: dto.productId } }))) fields.productId = 'Not found';
    if (dto.machineCode && !(await tx.machine.count({ where: { machineId: dto.machineCode.trim().toUpperCase() } })))
      fields.machineCode = 'Not found';
    if (dto.actionOwnerUserId) {
      const m = await this.prisma.companyMembership.findFirst({
        where: { companyId: requestCompanyId(), userId: dto.actionOwnerUserId, status: 'ACTIVE' },
      });
      if (!m) fields.actionOwnerUserId = 'Not a member';
    }
    if (Object.keys(fields).length) throw new BadRequestError('Some linked records were not found', fields);
  }

  private data(dto: FmeaItemDto) {
    return {
      processStep: text(dto.processStep) ?? undefined,
      function: text(dto.function),
      failureMode: text(dto.failureMode) ?? undefined,
      effect: text(dto.effect) ?? undefined,
      cause: text(dto.cause) ?? undefined,
      preventionControls: text(dto.preventionControls),
      detectionControls: text(dto.detectionControls),
      recommendedAction: text(dto.recommendedAction),
      actionOwnerUserId: dto.actionOwnerUserId,
      actionDueDate: dto.actionDueDate === undefined ? undefined : dateOf(dto.actionDueDate),
      actionTaken: text(dto.actionTaken),
      problemId: dto.problemId,
      projectId: dto.projectId,
      defectTypeId: dto.defectTypeId,
      machineCode: dto.machineCode === undefined ? undefined : dto.machineCode?.trim().toUpperCase() || null,
      productId: dto.productId,
    };
  }

  async create(dto: FmeaItemDto, caller: Caller) {
    const missing = Object.entries(REQUIRED).filter(([k]) => !text(dto[k as keyof typeof REQUIRED]));
    if (missing.length)
      throw new BadRequestError(
        `${missing.map(([, l]) => l).join(', ')} required`,
        Object.fromEntries(missing.map(([k]) => [k, 'Required'])),
      );
    if (dto.status && dto.status !== 'open')
      throw new BadRequestError('A new FMEA item starts open', { status: 'Not allowed' });
    const method = await this.method();
    const id = await this.prisma.transaction(async (tx) => {
      await this.checkLinks(tx, dto);
      const number = await nextNumber(tx, 'fmea', 'FMEA-');
      const item = await tx.oiFmeaItem.create({
        data: {
          ...(this.data(dto) as Required<
            Pick<Prisma.OiFmeaItemUncheckedCreateInput, 'processStep' | 'failureMode' | 'effect' | 'cause'>
          >),
          number,
          createdById: caller.userId,
          createdByEmail: caller.email,
        },
      });
      await this.record(tx, 'oi.fmea.created', item, { failureMode: item.failureMode });
      if (dto.initial) await this.addRating(tx, item, { ...dto.initial, stage: 'initial' }, method, caller);
      return item.id;
    });
    return this.get(id, caller);
  }

  async update(id: string, dto: FmeaItemDto, caller: Caller) {
    for (const k of Object.keys(REQUIRED) as Array<keyof typeof REQUIRED>)
      if (dto[k] !== undefined && !text(dto[k]))
        throw new BadRequestError(`${REQUIRED[k]} is required`, { [k]: 'Required' });
    await this.prisma.transaction(async (tx) => {
      const i = await this.load(id, tx);
      if (i.status === 'CLOSED' && (!dto.status || dto.status === 'closed'))
        throw new ConflictError('A closed FMEA item cannot be edited; reopen it first.');
      await this.checkLinks(tx, dto);
      const data = this.data(dto);
      const merged = {
        recommendedAction: data.recommendedAction === undefined ? i.recommendedAction : data.recommendedAction,
        actionTaken: data.actionTaken === undefined ? i.actionTaken : data.actionTaken,
        ratings: i.ratings.length,
      };
      const status = dto.status && dto.status !== toApiStatus(i.status) ? dto.status : undefined;
      if (status) {
        const problem = statusProblem(status, merged);
        if (problem) throw new BadRequestError(problem, { status: 'Not allowed yet' });
      }
      await tx.oiFmeaItem.update({
        where: { id },
        data: { ...data, status: status ? (status.toUpperCase() as OiFmeaStatus) : undefined },
      });
      if (status) await this.record(tx, 'oi.fmea.status', i, { from: toApiStatus(i.status), to: status });
    });
    return this.get(id, caller);
  }

  private async addRating(
    tx: Tx,
    item: Pick<OiFmeaItem, 'id' | 'number' | 'actionTaken' | 'status'>,
    dto: FmeaRatingDto,
    method: ReturnType<typeof activeFmeaMethod>,
    caller: Caller,
  ) {
    const r = checkRatings(dto);
    const rationale = dto.rationale?.trim();
    if (!rationale) throw new BadRequestError('Say why these ratings were given', { rationale: 'Required' });
    const stage = dto.stage === 'revised' ? 'REVISED' : 'INITIAL';
    if (stage === 'REVISED' && !item.actionTaken)
      throw new BadRequestError('A revised rating comes after the action: describe the action taken first.', {
        stage: 'Not allowed yet',
      });
    const result = method.compute(r);
    await tx.oiFmeaRating.create({
      data: {
        itemId: item.id,
        stage,
        ...r,
        method: method.key,
        methodVersion: method.version,
        result,
        rationale,
        ratedById: caller.userId,
        ratedByEmail: caller.email,
      },
    });
    await this.record(tx, 'oi.fmea.rated', item, {
      stage: toApiStatus(stage),
      ...r,
      method: method.key,
      methodVersion: method.version,
      result,
    });
  }

  async rate(id: string, dto: FmeaRatingDto, caller: Caller) {
    const method = await this.method();
    await this.prisma.transaction(async (tx) => {
      const i = await this.load(id, tx);
      if (i.status === 'CLOSED') throw new ConflictError('A closed FMEA item cannot be rated; reopen it first.');
      await this.addRating(tx, i, dto, method, caller);
    });
    return this.get(id, caller);
  }
}
