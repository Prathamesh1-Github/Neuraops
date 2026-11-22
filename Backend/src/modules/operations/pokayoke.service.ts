import { Injectable } from '@nestjs/common';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../common/errors/app-errors';
import { addDays, startOfDay } from '../../common/utils/dates';
import { PrismaService, type Tx } from '../../database/prisma.service';
import { nextNumber } from '../../database/numbering';
import type { OiPokaYoke, OiPokaYokeKind, OiPokaYokeMethod, OiPokaYokeStatus } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import type { PokaQueryDto, PokaVerifyDto, PokaYokeDto } from './pokayoke.dto';
import { effectiveness, moveProblem, POKA_STATUSES, verifyProblem, type PokaStatus } from './pokayoke';
import { dateOf, requestCompanyId, toApiStatus, type Caller } from './operations.service';
import { ACTIVE } from '../production/active-records';

const INCLUDE = {
  defectType: { select: { id: true, code: true, name: true } },
  fmeaItem: { select: { id: true, number: true, failureMode: true } },
  project: { select: { id: true, number: true, title: true } },
  problem: { select: { id: true, number: true, title: true } },
  product: { select: { id: true, productId: true, productName: true } },
};
type Row = OiPokaYoke & {
  defectType: { id: string; code: string; name: string } | null;
  fmeaItem: { id: string; number: string; failureMode: string } | null;
  project: { id: string; number: string; title: string } | null;
  problem: { id: string; number: string; title: string } | null;
  product: { id: string; productId: string; productName: string } | null;
};
const text = (v: string | null | undefined) => (v === undefined ? undefined : v?.trim() || null);

/** Poka-Yoke proposals (owner decision OI-10): only an approver verifies, and only with evidence. */
@Injectable()
export class PokaYokeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private record(tx: Tx, action: string, p: Pick<OiPokaYoke, 'id' | 'number'>, metadata: Record<string, unknown>) {
    return this.audit.record(
      {
        action,
        entityType: 'oi_poka_yoke',
        entityId: p.id,
        companyId: requestCompanyId(),
        metadata: { number: p.number, ...metadata },
      },
      tx,
    );
  }

  private view(p: Row) {
    return {
      id: p.id,
      number: p.number,
      title: p.title,
      description: p.description,
      kind: toApiStatus(p.kind),
      method: toApiStatus(p.method),
      status: toApiStatus(p.status) as PokaStatus,
      defectType: p.defectType,
      fmeaItem: p.fmeaItem,
      project: p.project,
      problem: p.problem,
      machineCode: p.machineCode,
      product: p.product ? { id: p.product.id, code: p.product.productId, name: p.product.productName } : null,
      trialFrom: p.trialFrom,
      trialTo: p.trialTo,
      testResult: p.testResult,
      verificationEvidence: p.verificationEvidence,
      verifiedBy: p.verifiedBy,
      verifiedAt: p.verifiedAt,
      rejectionReason: p.rejectionReason,
      createdBy: p.createdByEmail,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
    };
  }

  private async load(id: string, db: Tx | PrismaService = this.prisma): Promise<Row> {
    const p = await db.oiPokaYoke.findFirst({ where: { id }, include: INCLUDE });
    if (!p) throw new NotFoundError('Poka-Yoke proposal not found');
    return p;
  }

  async list(q: PokaQueryDto) {
    const statuses = q.status
      ? q.status
          .split(',')
          .map((x) => x.trim())
          .filter((x): x is PokaStatus => (POKA_STATUSES as readonly string[]).includes(x))
      : undefined;
    const rows = await this.prisma.oiPokaYoke.findMany({
      where: {
        status: statuses?.length ? { in: statuses.map((x) => x.toUpperCase() as OiPokaYokeStatus) } : undefined,
        fmeaItemId: q.fmeaItemId,
        projectId: q.projectId,
      },
      include: INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
    return { items: rows.map((r) => this.view(r)) };
  }

  async get(id: string, caller: Caller) {
    const p = await this.load(id);
    let evidence: ReturnType<typeof effectiveness> | null = null;
    if (p.trialFrom && caller.can('production.view')) {
      const toExcl = addDays(startOfDay(p.trialTo && p.trialTo < new Date() ? p.trialTo : new Date()), 1);
      const days = Math.min(
        Math.max(Math.round((toExcl.getTime() - startOfDay(p.trialFrom).getTime()) / 86_400_000), 1),
        90,
      );
      const entries = await this.prisma.production.findMany({
        where: {
          productionDate: { gte: addDays(toExcl, -2 * days), lt: toExcl },
          machineId: p.machineCode ?? undefined,
          productId: p.productId ?? undefined,
          ...ACTIVE,
        },
        select: {
          productionDate: true,
          totalUnitsProduced: true,
          scrapUnits: true,
          reworkUnits: true,
          defects: { select: { defectTypeId: true, quantity: true } },
        },
      });
      evidence = effectiveness(
        entries.map((e) => ({
          date: e.productionDate,
          total: e.totalUnitsProduced,
          scrap: e.scrapUnits,
          rework: e.reworkUnits,
          lines: e.defects.map((l) => ({ typeId: l.defectTypeId, qty: l.quantity })),
        })),
        p.defectTypeId,
        startOfDay(p.trialFrom),
        toExcl,
      );
    }
    return { ...this.view(p), effectiveness: evidence };
  }

  private async checkLinks(tx: Tx, dto: PokaYokeDto) {
    const fields: Record<string, string> = {};
    if (dto.defectTypeId && !(await tx.defectType.count({ where: { id: dto.defectTypeId } })))
      fields.defectTypeId = 'Not found';
    if (dto.fmeaItemId && !(await tx.oiFmeaItem.count({ where: { id: dto.fmeaItemId } })))
      fields.fmeaItemId = 'Not found';
    if (dto.projectId && !(await tx.oiProject.count({ where: { id: dto.projectId } }))) fields.projectId = 'Not found';
    if (dto.problemId && !(await tx.oiProblem.count({ where: { id: dto.problemId } }))) fields.problemId = 'Not found';
    if (dto.productId && !(await tx.product.count({ where: { id: dto.productId } }))) fields.productId = 'Not found';
    if (dto.machineCode && !(await tx.machine.count({ where: { machineId: dto.machineCode.trim().toUpperCase() } })))
      fields.machineCode = 'Not found';
    if (Object.keys(fields).length) throw new BadRequestError('Some linked records were not found', fields);
  }

  private data(dto: PokaYokeDto) {
    const from = dto.trialFrom === undefined ? undefined : dateOf(dto.trialFrom);
    const to = dto.trialTo === undefined ? undefined : dateOf(dto.trialTo);
    return {
      title: text(dto.title) ?? undefined,
      description: text(dto.description) ?? undefined,
      kind: dto.kind ? (dto.kind.toUpperCase() as OiPokaYokeKind) : undefined,
      method: dto.method ? (dto.method.toUpperCase() as OiPokaYokeMethod) : undefined,
      defectTypeId: dto.defectTypeId,
      fmeaItemId: dto.fmeaItemId,
      projectId: dto.projectId,
      problemId: dto.problemId,
      machineCode: dto.machineCode === undefined ? undefined : dto.machineCode?.trim().toUpperCase() || null,
      productId: dto.productId,
      trialFrom: from,
      trialTo: to,
      testResult: text(dto.testResult),
      rejectionReason: text(dto.rejectionReason),
    };
  }

  private checkDates(from: Date | null, to: Date | null) {
    if (from && to && to < from)
      throw new BadRequestError('The trial cannot end before it starts', { trialTo: 'Before start' });
  }

  async create(dto: PokaYokeDto, caller: Caller) {
    const missing: Record<string, string> = {};
    if (!text(dto.title)) missing.title = 'Required';
    if (!text(dto.description)) missing.description = 'Required';
    if (!dto.kind) missing.kind = 'Required';
    if (!dto.method) missing.method = 'Required';
    if (Object.keys(missing).length) throw new BadRequestError('Describe the proposal, its kind and method', missing);
    if (dto.status && dto.status !== 'proposed')
      throw new BadRequestError('A new proposal starts as proposed', { status: 'Not allowed' });
    const data = this.data(dto);
    this.checkDates(data.trialFrom ?? null, data.trialTo ?? null);
    const id = await this.prisma.transaction(async (tx) => {
      await this.checkLinks(tx, dto);
      const number = await nextNumber(tx, 'pokayoke', 'PY-');
      const row = await tx.oiPokaYoke.create({
        data: {
          ...data,
          title: data.title!,
          description: data.description!,
          kind: data.kind!,
          method: data.method!,
          number,
          createdById: caller.userId,
          createdByEmail: caller.email,
        },
      });
      await this.record(tx, 'oi.pokayoke.created', row, { title: row.title });
      return row.id;
    });
    return this.get(id, caller);
  }

  async update(id: string, dto: PokaYokeDto, caller: Caller) {
    for (const k of ['title', 'description'] as const)
      if (dto[k] !== undefined && !text(dto[k])) throw new BadRequestError(`${k} is required`, { [k]: 'Required' });
    await this.prisma.transaction(async (tx) => {
      const p = await this.load(id, tx);
      const from = toApiStatus(p.status) as PokaStatus;
      if (from === 'verified') throw new ConflictError('A verified proposal is kept as verified.');
      await this.checkLinks(tx, dto);
      const data = this.data(dto);
      const trialFrom = data.trialFrom === undefined ? p.trialFrom : data.trialFrom;
      this.checkDates(trialFrom, data.trialTo === undefined ? p.trialTo : data.trialTo);
      const to = dto.status && dto.status !== from ? dto.status : undefined;
      if (to) {
        const problem = moveProblem(from, to, {
          trialFrom,
          rejectionReason: data.rejectionReason === undefined ? p.rejectionReason : data.rejectionReason,
        });
        if (problem) throw new BadRequestError(problem, { status: 'Not allowed' });
      }
      await tx.oiPokaYoke.update({
        where: { id },
        data: { ...data, status: to ? (to.toUpperCase() as OiPokaYokeStatus) : undefined },
      });
      if (to) await this.record(tx, 'oi.pokayoke.status', p, { from, to });
    });
    return this.get(id, caller);
  }

  /** Owner decision OI-10: approvers only, evidence mandatory. */
  async verify(id: string, dto: PokaVerifyDto, caller: Caller) {
    if (!caller.can('operations.approve'))
      throw new ForbiddenError(
        'Verifying a Poka-Yoke needs the Operations Intelligence: Approve permission.',
        'PERMISSION_DENIED',
      );
    await this.prisma.transaction(async (tx) => {
      const p = await this.load(id, tx);
      const problem = verifyProblem(toApiStatus(p.status) as PokaStatus, dto.evidence);
      if (problem) throw new BadRequestError(problem, { evidence: problem });
      const evidence = dto.evidence.trim();
      await tx.oiPokaYoke.update({
        where: { id },
        data: { status: 'VERIFIED', verificationEvidence: evidence, verifiedBy: caller.email, verifiedAt: new Date() },
      });
      await this.record(tx, 'oi.pokayoke.verified', p, { evidence });
    });
    return this.get(id, caller);
  }
}
