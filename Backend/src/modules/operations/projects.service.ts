import { Injectable } from '@nestjs/common';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../common/errors/app-errors';
import { addDays, dayKey } from '../../common/utils/dates';
import { PrismaService, type Tx } from '../../database/prisma.service';
import { nextNumber } from '../../database/numbering';
import type {
  OiActionStatus,
  OiCauseStatus,
  OiDecision,
  OiMeasurementKind,
  OiMethodology,
  OiProject,
  OiProjectStage,
  OiRaciRole,
  Prisma,
} from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { FRAMEWORK_BY_KEY, frameworksFor } from './frameworks';
import { checkTransition, DMAIC_PHASE, evaluate, PDCA_PHASE, STAGE_LABELS, STAGES, type Stage } from './lifecycle';
import { cleanScope, MEASURE_BY_KPI, unsupportedScope } from './measures';
import type {
  ActionDto,
  CauseDto,
  ConcludeWhyDto,
  CreateProjectDto,
  DecisionDto,
  MeasurementDto,
  MemberDto,
  StageDto,
  UpdateProjectDto,
  VerifiedBenefitDto,
  WhyChainDto,
  WhyStepDto,
} from './operations.dto';
import {
  assertCanMeasure,
  dateOf,
  OperationsService,
  requestCompanyId,
  scopeOf,
  toApiStatus,
  type Caller,
} from './operations.service';

const up = <T extends string>(s: string) => s.toUpperCase() as T;

interface WhyStep {
  answer: string;
  evidence: string | null;
}

/** Trimmed steps; every step needs an answer (an empty step would break the chain of explanations). */
function cleanSteps(steps: WhyStepDto[]): WhyStep[] {
  const out = steps.map((x) => ({ answer: (x.answer ?? '').trim(), evidence: x.evidence?.trim() || null }));
  const missing = out.findIndex((x) => !x.answer);
  if (missing >= 0)
    throw new BadRequestError(`Step ${missing + 1} needs an answer`, { [`steps.${missing}.answer`]: 'Required' });
  return out;
}
const BEFORE_IMPLEMENTATION: Stage[] = ['identified', 'baseline', 'target', 'investigation', 'plan', 'approved'];
const CHECK_STAGES: Stage[] = ['implementation', 'measurement', 'evaluation'];
const MONITOR_STAGES: Stage[] = ['standardised', 'monitoring', 'closed'];

type ProjectFull = Prisma.OiProjectGetPayload<{
  include: {
    measurements: true;
    actions: true;
    causes: true;
    members: true;
    events: true;
    whyChains: true;
    problems: { select: { id: true; number: true; title: true; status: true; requires: true } };
  };
}>;

@Injectable()
export class ProjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ops: OperationsService,
    private readonly audit: AuditService,
  ) {}

  private record(
    tx: Tx,
    action: string,
    project: Pick<OiProject, 'id' | 'number'>,
    metadata: Record<string, unknown> = {},
  ) {
    return this.audit.record(
      {
        action,
        entityType: 'oi_project',
        entityId: project.id,
        companyId: requestCompanyId(),
        metadata: { number: project.number, ...metadata },
      },
      tx,
    );
  }

  private async assertMember(userId: string | null | undefined, field: string) {
    if (!userId) return;
    const m = await this.prisma.companyMembership.findFirst({
      where: { companyId: requestCompanyId(), userId, status: 'ACTIVE' },
    });
    if (!m) throw new BadRequestError('Choose an active member of the company', { [field]: 'Not a member' });
  }

  // ── Read ──

  async list(stage: string | undefined, caller: Caller) {
    const rows = await this.prisma.oiProject.findMany({
      where: stage ? { stage: { in: stage.split(',').map((s) => up<OiProjectStage>(s.trim())) } } : {},
      include: { measurements: { orderBy: { createdAt: 'asc' } }, actions: true },
      orderBy: [{ updatedAt: 'desc' }],
    });
    const people = await this.peopleMap();
    return {
      items: rows.map((p) => {
        const m = p.kpiId ? MEASURE_BY_KPI.get(p.kpiId) : undefined;
        const canSee = !m || m.requires.every((r) => caller.can(r));
        const baseline = [...p.measurements].reverse().find((x) => x.kind === 'BASELINE');
        const latest = [...p.measurements].reverse().find((x) => x.kind !== 'BASELINE');
        const stageKey = toApiStatus(p.stage) as Stage;
        return {
          id: p.id,
          number: p.number,
          title: p.title,
          methodology: toApiStatus(p.methodology),
          stage: stageKey,
          stageLabel: STAGE_LABELS[stageKey],
          pdca: PDCA_PHASE[stageKey],
          dmaic: DMAIC_PHASE[stageKey],
          category: p.category,
          kpiId: p.kpiId,
          kpiName: m?.name ?? null,
          unit: m?.unit ?? null,
          baseline: canSee ? (baseline?.value ?? null) : null,
          latest: canSee ? (latest?.value ?? null) : null,
          target: canSee ? p.targetValue : null,
          targetDate: p.targetDate,
          owner: p.ownerUserId ? (people.get(p.ownerUserId) ?? null) : null,
          openActions: p.actions.filter((a) => a.status === 'OPEN' || a.status === 'IN_PROGRESS').length,
          decision: p.decision ? toApiStatus(p.decision) : null,
          estimatedBenefit: caller.can('reports.financial') ? p.estimatedBenefit : null,
          verifiedBenefit: caller.can('reports.financial') ? p.verifiedBenefit : null,
          updatedAt: p.updatedAt,
        };
      }),
    };
  }

  private async peopleMap() {
    const { people } = await this.ops.people(requestCompanyId());
    return new Map(people.map((p) => [p.userId, { userId: p.userId, name: p.name, email: p.email }]));
  }

  private async load(id: string, db: Tx | PrismaService = this.prisma): Promise<ProjectFull> {
    const p = await db.oiProject.findFirst({
      where: { id },
      include: {
        measurements: { orderBy: { createdAt: 'asc' } },
        actions: { orderBy: { createdAt: 'asc' } },
        causes: { orderBy: { createdAt: 'asc' } },
        members: { orderBy: { createdAt: 'asc' } },
        events: { orderBy: { createdAt: 'asc' } },
        whyChains: { orderBy: { createdAt: 'asc' } },
        problems: { select: { id: true, number: true, title: true, status: true, requires: true } },
      },
    });
    if (!p) throw new NotFoundError('Improvement project not found');
    return p;
  }

  async get(id: string, caller: Caller) {
    const p = await this.load(id);
    const people = await this.peopleMap();
    const person = (uid: string | null) =>
      uid ? (people.get(uid) ?? { userId: uid, name: 'Former member', email: '' }) : null;
    const m = p.kpiId ? MEASURE_BY_KPI.get(p.kpiId) : undefined;
    const canSee = !m || m.requires.every((r) => caller.can(r));
    const money = caller.can('reports.financial');
    const stage = toApiStatus(p.stage) as Stage;
    const measurements = p.measurements.map((x) => ({
      id: x.id,
      kind: toApiStatus(x.kind),
      kpiId: x.kpiId,
      kpiVersion: x.kpiVersion,
      scope: x.scope,
      from: dayKey(x.periodFrom),
      to: dayKey(x.periodTo),
      value: canSee ? x.value : null,
      unit: x.unit,
      basis: x.basis,
      recordsUsed: canSee ? x.recordsUsed : null,
      notes: canSee ? x.notes : [],
      completeness: x.completeness,
      reason: x.reason,
      createdBy: x.createdByEmail,
      createdAt: x.createdAt,
    }));
    const baselines = p.measurements.filter((x) => x.kind === 'BASELINE');
    const baseline = baselines.at(-1) ?? null;
    const checks = p.measurements.filter((x) => x.kind !== 'BASELINE');
    const latestCheck = checks.at(-1) ?? null;
    const recordsOf = (x: { recordsUsed: unknown } | null) =>
      x ? (Object.values((x.recordsUsed ?? {}) as Record<string, number>)[0] ?? 0) : 0;
    const evaluation =
      m && canSee
        ? evaluate({
            baseline: baseline
              ? { value: baseline.value, kpiVersion: baseline.kpiVersion, records: recordsOf(baseline) }
              : null,
            check: latestCheck
              ? { value: latestCheck.value, kpiVersion: latestCheck.kpiVersion, records: recordsOf(latestCheck) }
              : null,
            target: p.targetValue,
            direction: m.direction,
          })
        : null;
    const facts = this.facts(p);
    const next = STAGES.filter((s) => s !== stage).map((s) => {
      const c = checkTransition(stage, s, facts, 'x');
      return {
        stage: s,
        label: STAGE_LABELS[s],
        allowed: c.allowed,
        needsApproval: c.needsApproval,
        problems: c.problems,
      };
    });
    return {
      id: p.id,
      number: p.number,
      title: p.title,
      problemStatement: p.problemStatement,
      source: p.source,
      methodology: toApiStatus(p.methodology),
      frameworks: p.frameworks.map((k) => {
        const f = FRAMEWORK_BY_KEY.get(k);
        return { key: k, name: f?.name ?? k, readiness: f?.readiness ?? 'not-ready' };
      }),
      suggestedFrameworks: p.category ? frameworksFor(p.category) : [],
      stage,
      stageLabel: STAGE_LABELS[stage],
      pdca: PDCA_PHASE[stage],
      dmaic: DMAIC_PHASE[stage],
      category: p.category,
      scope: { machine: p.machineCode, product: p.productId, material: p.materialCode, shift: p.shift, mould: p.mould },
      process: p.process,
      department: p.department,
      kpi: m
        ? {
            id: m.kpiId,
            name: m.name,
            unit: m.unit,
            direction: m.direction,
            basis: m.basis,
            version: m.version,
            dims: m.dims,
          }
        : p.kpiId
          ? { id: p.kpiId, name: p.kpiId, unit: null, direction: null, basis: null, version: null, dims: [] }
          : null,
      kpiHidden: !canSee,
      targetValue: canSee ? p.targetValue : null,
      targetDate: p.targetDate,
      hypothesis: p.hypothesis,
      intervention: p.intervention,
      dataQualityNote: p.dataQualityNote,
      estimatedBenefit: money ? { value: p.estimatedBenefit, note: p.estimatedBenefitNote, basis: 'estimate' } : null,
      verifiedBenefit: money
        ? { value: p.verifiedBenefit, note: p.verifiedBenefitNote, by: p.verifiedBenefitBy, at: p.verifiedBenefitAt }
        : null,
      decision: p.decision
        ? { decision: toApiStatus(p.decision), note: p.decisionNote, by: p.decidedBy, at: p.decidedAt }
        : null,
      standardisation: p.standardisation,
      lessonsLearned: p.lessonsLearned,
      owner: person(p.ownerUserId),
      startDate: p.startDate,
      closedAt: p.closedAt,
      createdBy: p.createdByEmail,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      measurements,
      baseline: canSee && baseline ? measurements.find((x) => x.id === baseline.id) : null,
      baselineHistory: baselines.length,
      evaluation,
      actions: p.actions.map((a) => ({
        id: a.id,
        title: a.title,
        description: a.description,
        phase: a.phase,
        owner: person(a.ownerUserId),
        dueDate: a.dueDate,
        status: toApiStatus(a.status),
        completedAt: a.completedAt,
        overdue: !!a.dueDate && a.dueDate < new Date() && (a.status === 'OPEN' || a.status === 'IN_PROGRESS'),
      })),
      causes: p.causes.map((c) => ({
        id: c.id,
        description: c.description,
        category: c.category,
        status: toApiStatus(c.status),
        evidence: c.evidence,
        verifiedBy: c.verifiedBy,
        verifiedAt: c.verifiedAt,
      })),
      whys: p.whyChains.map((w) => ({
        id: w.id,
        effect: w.effect,
        steps: w.steps as unknown as WhyStep[],
        causeId: w.causeId,
        concludedAt: w.concludedAt,
        createdBy: w.createdByEmail,
        createdAt: w.createdAt,
      })),
      members: p.members.map((x) => ({ id: x.id, role: toApiStatus(x.role), person: person(x.userId) })),
      events: p.events.map((e) => ({
        from: e.fromStage ? toApiStatus(e.fromStage) : null,
        to: toApiStatus(e.toStage),
        note: e.note,
        by: e.actorEmail,
        at: e.createdAt,
      })),
      problems: p.problems
        .filter((x) => x.requires.every((r) => caller.can(r)))
        .map((x) => ({ id: x.id, number: x.number, title: x.title, status: toApiStatus(x.status) })),
      next,
    };
  }

  private facts(p: ProjectFull) {
    return {
      problemStatement: p.problemStatement,
      kpiId: p.kpiId,
      hasBaseline: p.measurements.some((x) => x.kind === 'BASELINE' && x.value !== null),
      targetValue: p.targetValue,
      targetDate: p.targetDate,
      causes: p.causes.filter((c) => c.status !== 'REJECTED').length,
      hypothesis: p.hypothesis,
      actions: p.actions.filter((a) => a.status !== 'CANCELLED').length,
      openActions: p.actions.filter((a) => a.status === 'OPEN' || a.status === 'IN_PROGRESS').length,
      hasCheck: p.measurements.some((x) => x.kind === 'CHECK' && x.value !== null),
      decision: p.decision ? (toApiStatus(p.decision) as 'adopt' | 'adapt' | 'abandon') : null,
      standardisation: p.standardisation,
      lessonsLearned: p.lessonsLearned,
    };
  }

  // ── Create / edit ──

  async create(dto: CreateProjectDto, caller: Caller) {
    await this.assertMember(dto.ownerUserId, 'ownerUserId');
    const id = await this.prisma.transaction(async (tx) => {
      let fromProblem: Awaited<ReturnType<typeof tx.oiProblem.findFirst>> = null;
      if (dto.problemId) {
        fromProblem = await tx.oiProblem.findFirst({ where: { id: dto.problemId } });
        if (!fromProblem) throw new NotFoundError('Problem not found');
        if (!fromProblem.requires.every((r) => caller.can(r)))
          throw new ForbiddenError('This problem uses data from modules your role cannot view.', 'PERMISSION_DENIED');
        if (fromProblem.status !== 'VALIDATED')
          throw new ConflictError(
            fromProblem.status === 'DETECTED'
              ? 'Validate the problem before starting a project on it.'
              : `A ${toApiStatus(fromProblem.status)} problem cannot start a project.`,
          );
      }
      const kpiId = dto.kpiId ?? fromProblem?.kpiId ?? null;
      const m = kpiId ? assertCanMeasure(kpiId, caller) : null;
      const scope = {
        machineCode: dto.machineCode?.trim().toUpperCase() || fromProblem?.machineCode || null,
        productId: dto.productId ?? fromProblem?.productId ?? null,
        materialCode: dto.materialCode?.trim().toUpperCase() || fromProblem?.materialCode || null,
        shift: dto.shift ?? fromProblem?.shift ?? null,
      };
      if (m) {
        const bad = unsupportedScope(m, scopeOf(scope));
        if (bad.length)
          throw new BadRequestError(`${m.name} cannot be filtered by ${bad.join(', ')}`, {
            kpiId: 'Scope not supported',
          });
      }
      const title = dto.title?.trim() || fromProblem?.title;
      if (!title) throw new BadRequestError('Give the project a title', { title: 'Required' });
      const latest = fromProblem?.latest as
        { reason?: string; impact?: { unit: string; value: number; basis: string; note: string } } | undefined;
      const project = await tx.oiProject.create({
        data: {
          number: await nextNumber(tx, 'project', 'CI-'),
          title,
          problemStatement:
            dto.problemStatement?.trim() ??
            (fromProblem ? `${fromProblem.title} — ${fromProblem.scopeLabel}. ${latest?.reason ?? ''}`.trim() : ''),
          source: fromProblem ? 'problem' : 'manual',
          methodology: up<OiMethodology>(dto.methodology ?? 'pdca'),
          frameworks: fromProblem
            ? frameworksFor(fromProblem.category)
                .filter((f) => f.readiness !== 'not-ready')
                .map((f) => f.key)
            : [],
          category: fromProblem?.category ?? null,
          kpiId,
          ...scope,
          estimatedBenefit: latest?.impact?.unit === 'INR' ? latest.impact.value : null,
          estimatedBenefitNote:
            latest?.impact?.unit === 'INR'
              ? `From detection (${latest.impact.basis}): ${latest.impact.note} This is the size of the problem, not a saving.`
              : null,
          ownerUserId: dto.ownerUserId ?? null,
          createdById: caller.userId,
          createdByEmail: caller.email,
        },
      });
      await tx.oiProjectEvent.create({
        data: {
          projectId: project.id,
          toStage: 'IDENTIFIED',
          note: fromProblem ? `Created from ${fromProblem.number}` : 'Created',
          actorId: caller.userId,
          actorEmail: caller.email,
        },
      });
      if (fromProblem) {
        await tx.oiProblem.update({
          where: { id: fromProblem.id },
          data: { status: 'IN_PROJECT', projectId: project.id },
        });
      }
      await this.record(tx, 'oi.project.created', project, { problem: fromProblem?.number ?? null, kpiId });
      return project.id;
    });
    return this.get(id, caller);
  }

  async update(id: string, dto: UpdateProjectDto, caller: Caller) {
    if (dto.ownerUserId) await this.assertMember(dto.ownerUserId, 'ownerUserId');
    await this.prisma.transaction(async (tx) => {
      const p = await this.load(id, tx);
      if (p.stage === 'CLOSED' || p.stage === 'CANCELLED')
        throw new ConflictError('A closed or cancelled project cannot be edited; reopen it first.');
      if (dto.kpiId !== undefined && dto.kpiId !== p.kpiId) {
        if (p.measurements.length)
          throw new ConflictError('The KPI cannot change once it has been measured; start a new project instead.');
        if (dto.kpiId) {
          const m = assertCanMeasure(dto.kpiId, caller);
          const bad = unsupportedScope(m, scopeOf(p));
          if (bad.length)
            throw new BadRequestError(`${m.name} cannot be filtered by ${bad.join(', ')}`, {
              kpiId: 'Scope not supported',
            });
        }
      }
      for (const k of dto.frameworks ?? [])
        if (!FRAMEWORK_BY_KEY.has(k))
          throw new BadRequestError(`Unknown framework ${k}`, { frameworks: 'Unknown framework' });
      const text = (v: string | null | undefined) =>
        v === undefined ? undefined : v === null ? null : v.trim() || null;
      const data: Prisma.OiProjectUpdateInput = {
        title: dto.title?.trim() || undefined,
        problemStatement: dto.problemStatement === undefined ? undefined : dto.problemStatement.trim(),
        methodology: dto.methodology ? up<OiMethodology>(dto.methodology) : undefined,
        frameworks: dto.frameworks,
        process: text(dto.process),
        department: text(dto.department),
        mould: text(dto.mould),
        kpiId: dto.kpiId === undefined ? undefined : dto.kpiId || null,
        targetValue: dto.targetValue,
        targetDate: dto.targetDate === undefined ? undefined : dateOf(dto.targetDate),
        hypothesis: text(dto.hypothesis),
        intervention: text(dto.intervention),
        dataQualityNote: text(dto.dataQualityNote),
        estimatedBenefit: dto.estimatedBenefit,
        estimatedBenefitNote: text(dto.estimatedBenefitNote),
        standardisation: text(dto.standardisation),
        lessonsLearned: text(dto.lessonsLearned),
        ownerUserId: dto.ownerUserId,
        startDate: dto.startDate === undefined ? undefined : dateOf(dto.startDate),
      };
      if (
        dto.targetValue !== undefined &&
        dto.targetValue !== p.targetValue &&
        p.measurements.some((x) => x.kind === 'BASELINE')
      ) {
        await this.record(tx, p.targetValue === null ? 'oi.project.target_set' : 'oi.project.target_changed', p, {
          from: p.targetValue,
          to: dto.targetValue,
        });
      }
      await tx.oiProject.update({ where: { id }, data });
    });
    return this.get(id, caller);
  }

  // ── Stage gates ──

  async changeStage(id: string, dto: StageDto, caller: Caller) {
    await this.prisma.transaction(async (tx) => {
      const p = await this.load(id, tx);
      const from = toApiStatus(p.stage) as Stage;
      const note = dto.note?.trim() || null;
      const check = checkTransition(from, dto.to, this.facts(p), note);
      if (check.needsApproval && !caller.can('operations.approve'))
        throw new ForbiddenError(
          `Moving to “${STAGE_LABELS[dto.to]}” needs the Operations Intelligence: Approve permission.`,
          'PERMISSION_DENIED',
        );
      if (!check.allowed) throw new ConflictError(check.problems.join(' '));
      const toDb = up<OiProjectStage>(dto.to);
      const data: Prisma.OiProjectUpdateInput = { stage: toDb };
      if (dto.to === 'implementation' && !p.startDate) data.startDate = new Date();
      if (dto.to === 'closed' || dto.to === 'cancelled') data.closedAt = new Date();
      if (from === 'closed') data.closedAt = null;
      await tx.oiProject.update({ where: { id }, data });
      await tx.oiProjectEvent.create({
        data: {
          projectId: id,
          fromStage: p.stage,
          toStage: toDb,
          note,
          actorId: caller.userId,
          actorEmail: caller.email,
        },
      });
      // Linked problems follow the project's outcome.
      const linked = p.problems.map((x) => x.id);
      if (linked.length) {
        if (dto.to === 'closed' && (p.decision === 'ADOPT' || p.decision === 'ADAPT'))
          await tx.oiProblem.updateMany({
            where: { id: { in: linked } },
            data: { status: 'RESOLVED', resolvedAt: new Date() },
          });
        else if (dto.to === 'cancelled' || (dto.to === 'closed' && p.decision === 'ABANDON'))
          await tx.oiProblem.updateMany({ where: { id: { in: linked } }, data: { status: 'VALIDATED' } });
        else if (from === 'closed')
          await tx.oiProblem.updateMany({
            where: { id: { in: linked } },
            data: { status: 'IN_PROJECT', resolvedAt: null },
          });
      }
      await this.record(tx, 'oi.project.stage_changed', p, { from, to: dto.to, note });
    });
    return this.get(id, caller);
  }

  // ── Measurements (append-only) ──

  async measure(id: string, dto: MeasurementDto, caller: Caller) {
    const p = await this.load(id);
    if (!p.kpiId) throw new ConflictError('Choose the project KPI before measuring it.');
    const m = assertCanMeasure(p.kpiId, caller);
    const stage = toApiStatus(p.stage) as Stage;
    const allowed: Record<string, Stage[]> = {
      baseline: BEFORE_IMPLEMENTATION,
      check: CHECK_STAGES,
      monitor: MONITOR_STAGES,
    };
    if (!allowed[dto.kind].includes(stage))
      throw new ConflictError(
        {
          baseline: 'A baseline is recorded before implementation starts.',
          check: 'Check measurements are recorded during implementation, measurement or evaluation.',
          monitor: 'Monitoring measurements are recorded once the improvement is standardised.',
        }[dto.kind],
      );
    const from = dateOf(dto.from)!;
    const to = dateOf(dto.to)!;
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to)
      throw new BadRequestError('Choose a valid period (from on or before to)', { from: 'Invalid period' });
    if (to > new Date()) throw new BadRequestError('The period cannot end in the future', { to: 'In the future' });
    const hasBaseline = p.measurements.some((x) => x.kind === 'BASELINE');
    const reason = dto.reason?.trim() || null;
    if (dto.kind === 'baseline' && hasBaseline && !reason)
      throw new BadRequestError('Say why the baseline is being re-established (the original is kept)', {
        reason: 'Required',
      });
    if (dto.kind !== 'baseline' && !hasBaseline) throw new ConflictError('Record the baseline first.');
    const ds = await this.ops.loadDataset(30, from);
    const scope = cleanScope(m, scopeOf(p));
    const r = m.measure(ds, scope, from, addDays(to, 1));
    await this.prisma.transaction(async (tx) => {
      await tx.oiProjectMeasurement.create({
        data: {
          projectId: id,
          kind: up<OiMeasurementKind>(dto.kind),
          kpiId: r.kpiId,
          kpiVersion: r.kpiVersion,
          scope: scope,
          periodFrom: from,
          periodTo: to,
          value: r.value,
          unit: r.unit,
          basis: r.basis,
          recordsUsed: r.records,
          notes: r.notes,
          completeness: r.completeness,
          reason,
          createdById: caller.userId,
          createdByEmail: caller.email,
        },
      });
      if (dto.kind === 'baseline')
        await this.record(tx, hasBaseline ? 'oi.project.rebaselined' : 'oi.project.baseline_recorded', p, {
          kpiId: r.kpiId,
          value: r.value,
          period: `${dto.from}..${dto.to}`,
          reason,
        });
    });
    return this.get(id, caller);
  }

  // ── Decision and verified benefit (approvers) ──

  async decide(id: string, dto: DecisionDto, caller: Caller) {
    await this.prisma.transaction(async (tx) => {
      const p = await this.load(id, tx);
      if (p.stage !== 'EVALUATION') throw new ConflictError('The decision is recorded at the Evaluation stage.');
      const note = dto.note?.trim();
      if (!note) throw new BadRequestError('Explain the decision', { note: 'Required' });
      await tx.oiProject.update({
        where: { id },
        data: {
          decision: up<OiDecision>(dto.decision),
          decisionNote: note,
          decidedBy: caller.email,
          decidedAt: new Date(),
        },
      });
      await this.record(tx, 'oi.project.decision', p, { decision: dto.decision, note });
    });
    return this.get(id, caller);
  }

  async verifyBenefit(id: string, dto: VerifiedBenefitDto, caller: Caller) {
    if (!caller.can('reports.financial'))
      throw new ForbiddenError('Recording money figures needs the financial figures permission.', 'PERMISSION_DENIED');
    await this.prisma.transaction(async (tx) => {
      const p = await this.load(id, tx);
      if (!['EVALUATION', 'STANDARDISED', 'MONITORING', 'CLOSED'].includes(p.stage))
        throw new ConflictError('A verified benefit is recorded after the change has been evaluated.');
      const note = dto.note?.trim();
      if (!note) throw new BadRequestError('Describe the evidence for the figure', { note: 'Required' });
      await tx.oiProject.update({
        where: { id },
        data: {
          verifiedBenefit: dto.amount,
          verifiedBenefitNote: note,
          verifiedBenefitBy: caller.email,
          verifiedBenefitAt: new Date(),
        },
      });
      await this.record(tx, 'oi.project.benefit_verified', p, { from: p.verifiedBenefit, to: dto.amount, note });
    });
    return this.get(id, caller);
  }

  // ── Actions, causes, team ──

  private async editable(id: string, tx: Tx) {
    const p = await tx.oiProject.findFirst({ where: { id }, select: { id: true, number: true, stage: true } });
    if (!p) throw new NotFoundError('Improvement project not found');
    if (p.stage === 'CANCELLED') throw new ConflictError('A cancelled project cannot be changed.');
    return p;
  }

  async addAction(id: string, dto: ActionDto, caller: Caller) {
    await this.assertMember(dto.ownerUserId, 'ownerUserId');
    const title = dto.title?.trim();
    if (!title) throw new BadRequestError('Describe the action', { title: 'Required' });
    await this.prisma.transaction(async (tx) => {
      await this.editable(id, tx);
      await tx.oiProjectAction.create({
        data: {
          projectId: id,
          title,
          description: dto.description?.trim() || null,
          phase: dto.phase ?? null,
          ownerUserId: dto.ownerUserId ?? null,
          dueDate: dateOf(dto.dueDate),
          status: up<OiActionStatus>(dto.status ?? 'open'),
        },
      });
    });
    return this.get(id, caller);
  }

  async updateAction(id: string, actionId: string, dto: ActionDto, caller: Caller) {
    if (dto.ownerUserId) await this.assertMember(dto.ownerUserId, 'ownerUserId');
    await this.prisma.transaction(async (tx) => {
      await this.editable(id, tx);
      const a = await tx.oiProjectAction.findFirst({ where: { id: actionId, projectId: id } });
      if (!a) throw new NotFoundError('Action not found');
      const status = dto.status ? up<OiActionStatus>(dto.status) : undefined;
      await tx.oiProjectAction.update({
        where: { id: actionId },
        data: {
          title: dto.title?.trim() || undefined,
          description: dto.description === undefined ? undefined : dto.description?.trim() || null,
          phase: dto.phase === undefined ? undefined : dto.phase,
          ownerUserId: dto.ownerUserId,
          dueDate: dto.dueDate === undefined ? undefined : dateOf(dto.dueDate),
          status,
          completedAt: status === undefined ? undefined : status === 'DONE' ? (a.completedAt ?? new Date()) : null,
        },
      });
    });
    return this.get(id, caller);
  }

  async addCause(id: string, dto: CauseDto, caller: Caller) {
    const description = dto.description?.trim();
    if (!description) throw new BadRequestError('Describe the cause', { description: 'Required' });
    if (dto.status === 'verified')
      throw new BadRequestError('Record the cause first, then verify it with evidence.', { status: 'Not allowed' });
    await this.prisma.transaction(async (tx) => {
      await this.editable(id, tx);
      await tx.oiProjectCause.create({
        data: {
          projectId: id,
          description,
          category: dto.category ?? null,
          status: up<OiCauseStatus>(dto.status ?? 'suspected'),
          evidence: dto.evidence?.trim() || null,
        },
      });
    });
    return this.get(id, caller);
  }

  async updateCause(id: string, causeId: string, dto: CauseDto, caller: Caller) {
    await this.prisma.transaction(async (tx) => {
      const p = await this.editable(id, tx);
      const c = await tx.oiProjectCause.findFirst({ where: { id: causeId, projectId: id } });
      if (!c) throw new NotFoundError('Cause not found');
      const evidence = dto.evidence === undefined ? c.evidence : dto.evidence?.trim() || null;
      const verifying = dto.status === 'verified' && c.status !== 'VERIFIED';
      if (verifying && !evidence)
        throw new BadRequestError('A cause is verified only with evidence: describe what confirmed it.', {
          evidence: 'Required',
        });
      await tx.oiProjectCause.update({
        where: { id: causeId },
        data: {
          description: dto.description?.trim() || undefined,
          category: dto.category === undefined ? undefined : dto.category,
          status: dto.status ? up<OiCauseStatus>(dto.status) : undefined,
          evidence,
          ...(verifying ? { verifiedBy: caller.email, verifiedAt: new Date() } : {}),
          ...(dto.status && dto.status !== 'verified' ? { verifiedBy: null, verifiedAt: null } : {}),
        },
      });
      if (verifying) await this.record(tx, 'oi.cause.verified', p, { cause: c.description, evidence });
    });
    return this.get(id, caller);
  }

  // ── 5 Whys ──

  private async chain(tx: Tx, id: string, chainId: string) {
    const w = await tx.oiWhyChain.findFirst({ where: { id: chainId, projectId: id } });
    if (!w) throw new NotFoundError('5 Whys chain not found');
    if (w.concludedAt)
      throw new ConflictError('A concluded 5 Whys is kept as recorded; start a new chain to revise it.');
    return w;
  }

  async addWhyChain(id: string, dto: WhyChainDto, caller: Caller) {
    const effect = dto.effect?.trim();
    if (!effect) throw new BadRequestError('Describe the effect the chain starts from', { effect: 'Required' });
    const steps = cleanSteps(dto.steps ?? []);
    await this.prisma.transaction(async (tx) => {
      await this.editable(id, tx);
      await tx.oiWhyChain.create({
        data: {
          projectId: id,
          effect,
          steps: steps as unknown as Prisma.InputJsonValue,
          createdById: caller.userId,
          createdByEmail: caller.email,
        },
      });
    });
    return this.get(id, caller);
  }

  async updateWhyChain(id: string, chainId: string, dto: WhyChainDto, caller: Caller) {
    const effect = dto.effect === undefined ? undefined : dto.effect.trim();
    if (effect === '') throw new BadRequestError('Describe the effect the chain starts from', { effect: 'Required' });
    const steps = dto.steps === undefined ? undefined : cleanSteps(dto.steps);
    await this.prisma.transaction(async (tx) => {
      await this.editable(id, tx);
      await this.chain(tx, id, chainId);
      await tx.oiWhyChain.update({
        where: { id: chainId },
        data: { effect, steps: steps as unknown as Prisma.InputJsonValue | undefined },
      });
    });
    return this.get(id, caller);
  }

  /** Record the last answer as a suspected cause and keep the chain as it stands. */
  async concludeWhyChain(id: string, chainId: string, dto: ConcludeWhyDto, caller: Caller) {
    await this.prisma.transaction(async (tx) => {
      const p = await this.editable(id, tx);
      const w = await this.chain(tx, id, chainId);
      const steps = w.steps as unknown as WhyStep[];
      const last = steps[steps.length - 1];
      if (!last) throw new BadRequestError('Answer at least one "why?" before concluding.', { steps: 'Required' });
      const cause = await tx.oiProjectCause.create({
        data: {
          projectId: id,
          description: last.answer,
          category: dto.category ?? null,
          status: 'SUSPECTED',
          evidence: last.evidence,
        },
      });
      await tx.oiWhyChain.update({ where: { id: chainId }, data: { causeId: cause.id, concludedAt: new Date() } });
      await this.record(tx, 'oi.whys.concluded', p, { effect: w.effect, steps: steps.length, cause: last.answer });
    });
    return this.get(id, caller);
  }

  async deleteWhyChain(id: string, chainId: string, caller: Caller) {
    await this.prisma.transaction(async (tx) => {
      await this.editable(id, tx);
      await this.chain(tx, id, chainId);
      await tx.oiWhyChain.delete({ where: { id: chainId } });
    });
    return this.get(id, caller);
  }

  async addMember(id: string, dto: MemberDto, caller: Caller) {
    await this.assertMember(dto.userId, 'userId');
    await this.prisma.transaction(async (tx) => {
      await this.editable(id, tx);
      const exists = await tx.oiProjectMember.findFirst({
        where: { projectId: id, userId: dto.userId, role: up<OiRaciRole>(dto.role) },
      });
      if (exists) throw new ConflictError('This person already has that role on the project.');
      if (dto.role === 'accountable') {
        const other = await tx.oiProjectMember.findFirst({ where: { projectId: id, role: 'ACCOUNTABLE' } });
        if (other) throw new ConflictError('A project has one accountable person; remove the current one first.');
      }
      await tx.oiProjectMember.create({ data: { projectId: id, userId: dto.userId, role: up<OiRaciRole>(dto.role) } });
    });
    return this.get(id, caller);
  }

  async removeMember(id: string, memberId: string, caller: Caller) {
    await this.prisma.transaction(async (tx) => {
      await this.editable(id, tx);
      const m = await tx.oiProjectMember.findFirst({ where: { id: memberId, projectId: id } });
      if (!m) throw new NotFoundError('Team member not found');
      await tx.oiProjectMember.deleteMany({ where: { id: memberId, projectId: id } });
    });
    return this.get(id, caller);
  }
}
