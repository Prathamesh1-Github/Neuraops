import { Injectable } from '@nestjs/common';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../common/errors/app-errors';
import { addDays, dayKey, startOfDay } from '../../common/utils/dates';
import { currentCompanyId } from '../../common/context/request-context';
import { PrismaService } from '../../database/prisma.service';
import { nextNumber } from '../../database/numbering';
import type { OiProblem, OiProblemStatus, Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { resolvePeriod } from '../intelligence/engine/dataset';
import type { Dataset } from '../intelligence/engine/dataset';
import { IntelligenceService } from '../intelligence/intelligence.service';
import { canOpen } from '../intelligence/reports';
import { REPORT_BY_KEY } from '../intelligence/catalog/report-catalog';
import { defaultParams, detect, RULE_BY_KEY, RULES, type MonitoredProject, type Signal } from './detection';
import { FRAMEWORKS, frameworksFor } from './frameworks';
import { MEASURE_BY_KPI, MEASURES, unsupportedScope } from './measures';
import { PARETO_MEASURES, paretoMeasure, runPareto } from './pareto';
import { checkSheet, scrapPChart, type CheckSheetBy, type DispositionFilter } from './quality';
import { smedSummary } from '../production/changeovers';
import type { SpcMethod } from './spc';
import {
  DEFAULT_FINANCIAL_REFERENCE,
  DEFAULT_WEIGHTS,
  levelLabel,
  PRIORITY_FACTORS,
  PRIORITY_LEVELS,
  scorePriority,
  type Weights,
} from './priority';
import { STAGE_LABELS, type Stage } from './lifecycle';
import type {
  CheckSheetQueryDto,
  DismissDto,
  NoteDto,
  ParetoQueryDto,
  PChartQueryDto,
  PriorityOverrideDto,
  ProblemQueryDto,
  SettingsDto,
  TargetDto,
} from './operations.dto';

export interface Caller {
  can: (permission: string) => boolean;
  userId: string;
  email: string;
}

const OPEN: OiProblemStatus[] = ['DETECTED', 'VALIDATED', 'IN_PROJECT'];
/** Look-back loaded for detection: the longest rule window plus its baseline. */
const DETECTION_HISTORY_DAYS = 400;

export interface CompanySettings {
  rules: Record<string, { enabled: boolean; params: Record<string, number> }>;
  weights: Weights;
  financialReference: number;
}

export { companyId as requestCompanyId };
export const toApiStatus = (s: string) => s.toLowerCase();

function companyId(): string {
  const id = currentCompanyId();
  if (!id) throw new Error('No company in the request context');
  return id;
}

@Injectable()
export class OperationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly intelligence: IntelligenceService,
    private readonly audit: AuditService,
  ) {}

  /** Tenant-scoped dataset (same loader as the reports). */
  loadDataset(sinceDays = DETECTION_HISTORY_DAYS, from?: Date): Promise<Dataset> {
    const today = new Date();
    const since = addDays(startOfDay(today), -sinceDays);
    return this.intelligence.load(from && from < since ? from : since, today);
  }

  // ── Settings ──

  async settings(): Promise<CompanySettings> {
    const rows = await this.prisma.oiSetting.findMany();
    const byKey = new Map(rows.map((r) => [r.key, r.value as Record<string, unknown>]));
    const rules: CompanySettings['rules'] = {};
    for (const rule of RULES) {
      const o = byKey.get(`rule:${rule.key}`) ?? {};
      const params = { ...defaultParams(rule) };
      for (const p of rule.params) {
        const v = (o.params as Record<string, unknown> | undefined)?.[p.key];
        if (typeof v === 'number' && Number.isFinite(v)) params[p.key] = Math.min(Math.max(v, p.min), p.max);
      }
      rules[rule.key] = { enabled: o.enabled !== false, params };
    }
    const pr = byKey.get('priority') ?? {};
    const weights = { ...DEFAULT_WEIGHTS };
    for (const f of PRIORITY_FACTORS) {
      const v = (pr.weights as Record<string, unknown> | undefined)?.[f.key];
      if (typeof v === 'number' && Number.isFinite(v)) weights[f.key] = Math.min(Math.max(v, 0), 100);
    }
    const ref = typeof pr.financialReference === 'number' ? pr.financialReference : DEFAULT_FINANCIAL_REFERENCE;
    return { rules, weights, financialReference: ref };
  }

  async settingsView() {
    const s = await this.settings();
    return {
      rules: RULES.map((r) => ({ ...r, enabled: s.rules[r.key].enabled, values: s.rules[r.key].params })),
      priority: {
        factors: PRIORITY_FACTORS.map((f) => ({ ...f, weight: s.weights[f.key] })),
        financialReference: s.financialReference,
        defaultFinancialReference: DEFAULT_FINANCIAL_REFERENCE,
        levels: PRIORITY_LEVELS,
      },
      note: 'Defaults are NeuraOps starting points, not industry benchmarks. Changes apply to the next detection run.',
    };
  }

  async updateSettings(dto: SettingsDto, caller: Caller) {
    const changes: Record<string, unknown> = {};
    await this.prisma.transaction(async (tx) => {
      for (const key of dto.reset ?? []) {
        const k = key === 'priority' ? 'priority' : `rule:${key}`;
        if (key !== 'priority' && !RULE_BY_KEY.has(key)) throw new BadRequestError(`Unknown rule ${key}`);
        await tx.oiSetting.deleteMany({ where: { key: k } });
        changes[k] = 'reset';
      }
      for (const [key, v] of Object.entries(dto.rules ?? {})) {
        const rule = RULE_BY_KEY.get(key);
        if (!rule) throw new BadRequestError(`Unknown rule ${key}`, { rules: `Unknown rule ${key}` });
        const params: Record<string, number> = {};
        for (const [pk, pv] of Object.entries(v.params ?? {})) {
          const def = rule.params.find((p) => p.key === pk);
          if (!def) throw new BadRequestError(`${rule.name} has no parameter ${pk}`);
          if (typeof pv !== 'number' || !Number.isFinite(pv) || pv < def.min || pv > def.max)
            throw new BadRequestError(`${rule.name}: ${def.label} must be between ${def.min} and ${def.max}`, {
              [`${key}.${pk}`]: 'Out of range',
            });
          params[pk] = pv;
        }
        const value = { enabled: v.enabled !== false, params } as Prisma.InputJsonValue;
        await tx.oiSetting.upsert({
          where: { companyId_key: { companyId: companyId(), key: `rule:${key}` } },
          create: { key: `rule:${key}`, value, updatedBy: caller.email },
          update: { value, updatedBy: caller.email },
        });
        changes[`rule:${key}`] = value;
      }
      if (dto.weights || dto.financialReference !== undefined) {
        const weights: Record<string, number> = {};
        for (const [k, w] of Object.entries(dto.weights ?? {})) {
          if (!PRIORITY_FACTORS.some((f) => f.key === k)) throw new BadRequestError(`Unknown priority factor ${k}`);
          if (typeof w !== 'number' || w < 0 || w > 100)
            throw new BadRequestError('Weights must be between 0 and 100', { [`weights.${k}`]: 'Out of range' });
          weights[k] = w;
        }
        const current = await this.settings();
        const value = {
          weights: { ...current.weights, ...weights },
          financialReference: dto.financialReference ?? current.financialReference,
        } as Prisma.InputJsonValue;
        await tx.oiSetting.upsert({
          where: { companyId_key: { companyId: companyId(), key: 'priority' } },
          create: { key: 'priority', value, updatedBy: caller.email },
          update: { value, updatedBy: caller.email },
        });
        changes.priority = value;
      }
      await this.audit.record(
        { action: 'oi.settings.changed', entityType: 'oi_settings', companyId: companyId(), metadata: changes },
        tx,
      );
    });
    return this.settingsView();
  }

  // ── Detection ──

  private async monitoredProjects(): Promise<MonitoredProject[]> {
    const projects = await this.prisma.oiProject.findMany({
      where: {
        stage: { in: ['STANDARDISED', 'MONITORING', 'CLOSED'] },
        decision: { in: ['ADOPT', 'ADAPT'] },
        kpiId: { not: null },
      },
      include: { measurements: { orderBy: { createdAt: 'asc' } } },
    });
    const out: MonitoredProject[] = [];
    for (const p of projects) {
      const m = MEASURE_BY_KPI.get(p.kpiId!);
      if (!m) continue;
      const baseline = [...p.measurements].reverse().find((x) => x.kind === 'BASELINE' && x.value !== null);
      const checks = p.measurements.filter((x) => x.kind !== 'BASELINE' && x.value !== null).map((x) => x.value!);
      if (!baseline || !checks.length) continue;
      const best = m.direction === 'lower-better' ? Math.min(...checks) : Math.max(...checks);
      out.push({
        id: p.id,
        number: p.number,
        title: p.title,
        kpiId: p.kpiId!,
        scope: scopeOf(p),
        baseline: baseline.value!,
        best,
      });
    }
    return out;
  }

  /** Run every enabled rule and record the signals as problems (deduplicated). */
  async scan(caller: Caller) {
    const [ds, settings, projects, targets] = await Promise.all([
      this.loadDataset(),
      this.settings(),
      this.monitoredProjects(),
      this.currentTargets(),
    ]);
    const signals = detect({
      targets: targets.map((t) => ({ kpiId: t.kpiId, scope: t.scope, target: t.target, label: t.label })),
      ds,
      params: Object.fromEntries(Object.entries(settings.rules).map(([k, v]) => [k, v.params])),
      enabled: Object.fromEntries(Object.entries(settings.rules).map(([k, v]) => [k, v.enabled])),
      projects,
    });
    const now = new Date();
    const result = await this.prisma.transaction(async (tx) => {
      // Inside: the transaction may run again after a write conflict, and must count from zero.
      const result = { signals: signals.length, created: 0, updated: 0, suppressed: 0, recurrences: 0 };
      const existing = await tx.oiProblem.findMany({
        where: { dedupeKey: { in: signals.map((s) => s.dedupeKey) } },
        orderBy: { createdAt: 'desc' },
      });
      const latest = new Map<string, OiProblem>();
      for (const e of existing) if (!latest.has(e.dedupeKey)) latest.set(e.dedupeKey, e);
      for (const s of signals) {
        const ex = latest.get(s.dedupeKey);
        if (ex && OPEN.includes(ex.status)) {
          const newDay = dayKey(ex.lastDetectedAt) !== dayKey(now);
          const occurrences = ex.occurrences + (newDay ? 1 : 0);
          const priority = scorePriority(
            { signal: s, occurrences, isRecurrence: !!ex.recurrenceOfId },
            settings.weights,
            settings.financialReference,
          );
          await tx.oiProblem.update({
            where: { id: ex.id },
            data: {
              ...signalColumns(s),
              latest: signalJson(s),
              lastDetectedAt: now,
              occurrences,
              ...priorityColumns(priority),
            },
          });
          result.updated += 1;
          continue;
        }
        if (ex && ex.status === 'DISMISSED' && ex.suppressedUntil && ex.suppressedUntil > now) {
          result.suppressed += 1;
          continue;
        }
        const isRecurrence = !!ex;
        const priority = scorePriority(
          { signal: s, occurrences: 1, isRecurrence },
          settings.weights,
          settings.financialReference,
        );
        await tx.oiProblem.create({
          data: {
            number: await nextNumber(tx, 'problem', 'PRB-'),
            ruleKey: s.ruleKey,
            dedupeKey: s.dedupeKey,
            category: s.category,
            kind: s.kind,
            requires: s.requires,
            financial: s.financial,
            detection: signalJson(s),
            latest: signalJson(s),
            firstDetectedAt: now,
            lastDetectedAt: now,
            recurrenceOfId: ex?.id ?? null,
            ...signalColumns(s),
            ...priorityColumns(priority),
          },
        });
        result.created += 1;
        if (isRecurrence) result.recurrences += 1;
      }
      await this.audit.record(
        {
          action: 'oi.problems.scanned',
          entityType: 'oi_problems',
          companyId: companyId(),
          metadata: { ...result, by: caller.email },
        },
        tx,
      );
      return result;
    });
    return { ...result, ranAt: now.toISOString(), message: scanMessage(result) };
  }

  // ── Problems ──

  private visible(p: Pick<OiProblem, 'requires'>, caller: Caller) {
    return p.requires.every((r) => caller.can(r));
  }

  problemView(
    p: OiProblem & { project?: { id: string; number: string; title: string; stage: string } | null },
    caller: Caller,
  ) {
    const showMoney = !p.financial || caller.can('reports.financial');
    const latest = p.latest as unknown as Signal;
    const level = p.priorityOverride ?? (p.priorityBreakdown as { level?: number }).level ?? 4;
    const drill =
      latest.drill &&
      REPORT_BY_KEY.get(latest.drill.report) &&
      canOpen(REPORT_BY_KEY.get(latest.drill.report)!, { can: caller.can, financial: caller.can('reports.financial') })
        ? latest.drill
        : null;
    return {
      id: p.id,
      number: p.number,
      ruleKey: p.ruleKey,
      rule: RULE_BY_KEY.get(p.ruleKey)?.name ?? p.ruleKey,
      category: p.category,
      kind: p.kind,
      title: p.title,
      status: toApiStatus(p.status),
      scopeLabel: p.scopeLabel,
      scope: {
        machine: p.machineCode,
        product: p.productId,
        material: p.materialCode,
        customer: p.customerId,
        shift: p.shift,
      },
      kpiId: p.kpiId,
      kpiName: p.kpiId ? (MEASURE_BY_KPI.get(p.kpiId)?.name ?? p.kpiId) : null,
      unit: p.unit,
      window: { from: dayKey(p.windowFrom), to: dayKey(p.windowTo) },
      baseline:
        p.baselineValue !== null || p.baselineFrom
          ? {
              value: p.baselineValue,
              from: p.baselineFrom ? dayKey(p.baselineFrom) : null,
              to: p.baselineTo ? dayKey(p.baselineTo) : null,
            }
          : null,
      actual: p.actualValue,
      target: p.targetValue,
      deviation: p.deviation,
      trend: latest.trend,
      impact:
        p.impactValue === null
          ? null
          : showMoney
            ? { value: p.impactValue, unit: p.impactUnit, basis: p.impactBasis, note: latest.impact?.note ?? '' }
            : { hidden: true, unit: p.impactUnit },
      confidence: p.confidence,
      confidenceReason: latest.confidenceReason,
      reason: latest.reason,
      evidence: latest.evidence,
      limitations: latest.limitations,
      drill,
      detectedSnapshot: { reason: (p.detection as unknown as Signal).reason, at: p.firstDetectedAt },
      priority: {
        score: p.priorityScore,
        calculatedLevel: (p.priorityBreakdown as { level?: number }).level ?? 4,
        level,
        label: levelLabel(level),
        overridden: p.priorityOverride !== null,
        rationale: p.priorityRationale,
        overriddenBy: p.priorityOverriddenBy,
        overriddenAt: p.priorityOverriddenAt,
        breakdown: showMoney
          ? p.priorityBreakdown
          : hideFinancialFactor(p.priorityBreakdown as unknown as { factors: Array<{ key: string; note: string }> }),
      },
      occurrences: p.occurrences,
      firstDetectedAt: p.firstDetectedAt,
      lastDetectedAt: p.lastDetectedAt,
      recurrenceOfId: p.recurrenceOfId,
      validated: p.validatedAt ? { at: p.validatedAt, by: p.validatedBy, note: p.validationNote } : null,
      dismissed: p.dismissedAt
        ? { at: p.dismissedAt, by: p.dismissedBy, reason: p.dismissedReason, suppressedUntil: p.suppressedUntil }
        : null,
      resolvedAt: p.resolvedAt,
      project: p.project ? { ...p.project, stage: toApiStatus(p.project.stage) } : null,
      frameworks: frameworksFor(p.category),
    };
  }

  async problems(q: ProblemQueryDto, caller: Caller) {
    const statuses = q.status ? q.status.split(',').map((s) => s.trim().toUpperCase() as OiProblemStatus) : OPEN;
    const rows = await this.prisma.oiProblem.findMany({
      where: { status: { in: statuses }, ...(q.category ? { category: q.category } : {}) },
      include: { project: { select: { id: true, number: true, title: true, stage: true } } },
      orderBy: [{ lastDetectedAt: 'desc' }],
      take: 500,
    });
    const visible = rows.filter((r) => this.visible(r, caller));
    const items = visible
      .map((r) => this.problemView(r, caller))
      .sort((a, b) => a.priority.level - b.priority.level || b.priority.score - a.priority.score);
    return { items, hidden: rows.length - visible.length };
  }

  async problem(id: string, caller: Caller) {
    const p = await this.prisma.oiProblem.findFirst({
      where: { id },
      include: { project: { select: { id: true, number: true, title: true, stage: true } } },
    });
    if (!p) throw new NotFoundError('Problem not found');
    if (!this.visible(p, caller))
      throw new ForbiddenError('This problem uses data from modules your role cannot view.', 'PERMISSION_DENIED');
    const history = await this.prisma.oiProblem.findMany({
      where: { dedupeKey: p.dedupeKey, id: { not: p.id } },
      select: { id: true, number: true, status: true, firstDetectedAt: true, resolvedAt: true, dismissedReason: true },
      orderBy: { createdAt: 'desc' },
    });
    return {
      ...this.problemView(p, caller),
      history: history.map((h) => ({ ...h, status: toApiStatus(h.status) })),
    };
  }

  private async mutateProblem(
    id: string,
    caller: Caller,
    fn: (p: OiProblem) => { data: Prisma.OiProblemUpdateInput; action: string; metadata: Record<string, unknown> },
  ) {
    await this.prisma.transaction(async (tx) => {
      const p = await tx.oiProblem.findFirst({ where: { id } });
      if (!p) throw new NotFoundError('Problem not found');
      if (!this.visible(p, caller))
        throw new ForbiddenError('This problem uses data from modules your role cannot view.', 'PERMISSION_DENIED');
      const { data, action, metadata } = fn(p);
      await tx.oiProblem.update({ where: { id }, data });
      await this.audit.record(
        {
          action,
          entityType: 'oi_problem',
          entityId: id,
          companyId: companyId(),
          metadata: { number: p.number, ...metadata },
        },
        tx,
      );
    });
    return this.problem(id, caller);
  }

  validate(id: string, dto: NoteDto, caller: Caller) {
    return this.mutateProblem(id, caller, (p) => {
      if (p.status !== 'DETECTED')
        throw new ConflictError(`Only a detected problem can be validated (this one is ${toApiStatus(p.status)}).`);
      return {
        data: {
          status: 'VALIDATED',
          validatedAt: new Date(),
          validatedBy: caller.email,
          validationNote: dto.note?.trim() || null,
        },
        action: 'oi.problem.validated',
        metadata: { note: dto.note ?? null },
      };
    });
  }

  dismiss(id: string, dto: DismissDto, caller: Caller) {
    return this.mutateProblem(id, caller, (p) => {
      if (!['DETECTED', 'VALIDATED'].includes(p.status))
        throw new ConflictError(`A ${toApiStatus(p.status)} problem cannot be dismissed.`);
      const reason = dto.reason?.trim();
      if (!reason) throw new BadRequestError('Say why this is not a problem', { reason: 'Required' });
      const days = dto.suppressDays ?? 30;
      return {
        data: {
          status: 'DISMISSED',
          dismissedAt: new Date(),
          dismissedBy: caller.email,
          dismissedReason: reason,
          suppressedUntil: days ? addDays(new Date(), days) : null,
        },
        action: 'oi.problem.dismissed',
        metadata: { reason, suppressDays: days },
      };
    });
  }

  resolve(id: string, dto: NoteDto, caller: Caller) {
    return this.mutateProblem(id, caller, (p) => {
      if (!['DETECTED', 'VALIDATED'].includes(p.status))
        throw new ConflictError(
          p.status === 'IN_PROJECT'
            ? 'This problem is handled by an improvement project; it is resolved when the project is standardised and closed.'
            : `A ${toApiStatus(p.status)} problem cannot be resolved.`,
        );
      const note = dto.note?.trim();
      if (!note) throw new BadRequestError('Say how the problem was resolved', { note: 'Required' });
      return {
        data: { status: 'RESOLVED', resolvedAt: new Date(), validationNote: p.validationNote ?? note },
        action: 'oi.problem.resolved',
        metadata: { note },
      };
    });
  }

  overridePriority(id: string, dto: PriorityOverrideDto, caller: Caller) {
    return this.mutateProblem(id, caller, (p) => {
      const rationale = dto.rationale?.trim();
      if (!rationale) throw new BadRequestError('Record the reason for the priority', { rationale: 'Required' });
      const level = dto.level ?? null;
      return {
        data: {
          priorityOverride: level,
          priorityRationale: rationale,
          priorityOverriddenBy: caller.email,
          priorityOverriddenAt: new Date(),
        },
        action: 'oi.problem.priority_overridden',
        metadata: { from: p.priorityOverride, to: level, calculatedScore: p.priorityScore, rationale },
      };
    });
  }

  // ── Catalogues ──

  measures(caller: Caller) {
    return {
      measures: MEASURES.map((m) => ({
        kpiId: m.kpiId,
        name: m.name,
        unit: m.unit,
        direction: m.direction,
        basis: m.basis,
        version: m.version,
        dims: m.dims,
        minRecords: m.minRecords,
        requires: m.requires,
        canMeasure: m.requires.every((r) => caller.can(r)),
      })),
    };
  }

  async frameworks() {
    const ds = await this.loadDataset(120);
    return {
      frameworks: FRAMEWORKS.map(({ coverage, ...f }) => ({ ...f, coverage: coverage?.(ds) ?? [] })),
      summary: {
        ready: FRAMEWORKS.filter((f) => f.readiness === 'ready').length,
        partial: FRAMEWORKS.filter((f) => f.readiness === 'partial').length,
        notReady: FRAMEWORKS.filter((f) => f.readiness === 'not-ready').length,
      },
      coverageWindowDays: 120,
    };
  }

  // ── Pareto ──

  paretoMeasures(caller: Caller) {
    return {
      measures: PARETO_MEASURES.map((m) => ({
        ...m,
        canOpen: m.requires.every((r) => caller.can(r)) && (!m.financial || caller.can('reports.financial')),
      })),
    };
  }

  async pareto(q: ParetoQueryDto, caller: Caller) {
    const m = paretoMeasure(q.measure);
    if (!m.requires.every((r) => caller.can(r)) || (m.financial && !caller.can('reports.financial')))
      throw new ForbiddenError('Your role cannot see the data this measure uses.', 'PERMISSION_DENIED');
    const period = resolvePeriod(q);
    const ds = await this.loadDataset(30, period.prevFrom ?? period.from);
    return runPareto(ds, { measure: q.measure, by: q.by, ...period });
  }

  // ── Quality (machine entries and their defect lines) ──

  private requireSource(caller: Caller, permissions: string[]) {
    if (!permissions.every((p) => caller.can(p)))
      throw new ForbiddenError('Your role cannot see the data this view uses.', 'PERMISSION_DENIED');
  }

  async checkSheet(q: CheckSheetQueryDto, caller: Caller) {
    this.requireSource(caller, ['production.view']);
    const period = resolvePeriod({ from: q.from, to: q.to, compare: 'none' });
    const ds = await this.loadDataset(0, period.from);
    return checkSheet(ds, {
      ...period,
      by: (q.by ?? 'day') as CheckSheetBy,
      disposition: (q.disposition ?? 'scrap') as DispositionFilter,
      machine: q.machine?.trim().toUpperCase() || undefined,
      product: q.product,
    });
  }

  /** SMED view of changeovers recorded with detail (owner decision D11). */
  async smed(q: { from?: string; to?: string; machine?: string }, caller: Caller) {
    this.requireSource(caller, ['production.view', 'machines.view']);
    const period = resolvePeriod({ from: q.from, to: q.to, compare: 'none' });
    const ds = await this.loadDataset(0, period.from);
    const machine = q.machine?.trim().toUpperCase() || undefined;
    const product = new Map(ds.products.map((p) => [p.id, `${p.code} · ${p.name}`]));
    const entries = ds.machineEntries.filter(
      (e) => e.date >= period.from && e.date < period.toExcl && (!machine || e.machine === machine),
    );
    const summary = smedSummary(
      entries.flatMap((e) =>
        e.changeoverLines.map((l) => ({
          machine: e.machine,
          date: e.date,
          fromProductId: l.fromProductId,
          toProductId: l.toProductId,
          internal: l.internal,
          external: l.external,
        })),
      ),
    );
    const withMinutes = entries.filter((e) => e.changeover > 0);
    return {
      period: { from: dayKey(period.from), to: dayKey(addDays(period.toExcl, -1)) },
      machine: machine ?? null,
      ...summary,
      transitions: summary.transitions.map((t) => ({
        ...t,
        from: product.get(t.fromProductId) ?? 'Deleted product',
        to: product.get(t.toProductId) ?? 'Deleted product',
      })),
      coverage: {
        entriesWithChangeover: withMinutes.length,
        entriesWithDetail: withMinutes.filter((e) => e.changeoverLines.length > 0).length,
        changeoverMinutes: Math.round(withMinutes.reduce((s, e) => s + e.changeover, 0)),
      },
    };
  }

  async pChart(q: PChartQueryDto, caller: Caller) {
    this.requireSource(caller, ['production.view']);
    if (!q.baselineFrom !== !q.baselineTo)
      throw new BadRequestError('Give both baseline dates or neither', { baselineFrom: 'Incomplete baseline' });
    const period = resolvePeriod({ from: q.from, to: q.to, compare: 'none' });
    const baseline = q.baselineFrom ? resolvePeriod({ from: q.baselineFrom, to: q.baselineTo, compare: 'none' }) : null;
    const earliest = baseline && baseline.from < period.from ? baseline.from : period.from;
    const ds = await this.loadDataset(0, earliest);
    // The chart covers the period and, when the baseline lies outside it, the baseline as well.
    return scrapPChart(ds, {
      from: earliest,
      toExcl: baseline && baseline.toExcl > period.toExcl ? baseline.toExcl : period.toExcl,
      machine: q.machine?.trim().toUpperCase() || undefined,
      product: q.product,
      method: (q.method ?? 'p') as SpcMethod,
      baselineFrom: baseline?.from,
      baselineToExcl: baseline?.toExcl,
    });
  }

  // ── Overview ──

  async overview(caller: Caller) {
    const [problemsRes, projects, openActions, dataQuality, targets] = await Promise.all([
      this.problems({}, caller),
      this.prisma.oiProject.findMany({
        include: { measurements: { orderBy: { createdAt: 'asc' } } },
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.oiProjectAction.findMany({
        where: { status: { in: ['OPEN', 'IN_PROGRESS'] } },
        include: { project: { select: { id: true, number: true, title: true } } },
        orderBy: { dueDate: 'asc' },
      }),
      caller.can('reports.view') ? this.intelligence.dataQuality('30', { can: caller.can, companyName: '' }) : null,
      this.targets(caller),
    ]);
    // MongoDB sorts missing dates first; actions without a due date belong at the end.
    const actions = [...openActions.filter((a) => a.dueDate), ...openActions.filter((a) => !a.dueDate)];
    const items = problemsRes.items;
    const byLevel = [1, 2, 3, 4].map((l) => ({
      level: l,
      label: levelLabel(l),
      count: items.filter((i) => i.priority.level === l).length,
    }));
    const byCategory = Object.entries(
      items.reduce<Record<string, number>>((a, i) => ({ ...a, [i.category]: (a[i.category] ?? 0) + 1 }), {}),
    )
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count);
    const recurring = items.filter((i) => i.occurrences > 1 || i.recurrenceOfId).length;
    const today = startOfDay(new Date());
    const active = projects.filter((p) => !['CLOSED', 'CANCELLED'].includes(p.stage));
    const showMoney = caller.can('reports.financial');
    const projectRows = active.map((p) => {
      const m = p.kpiId ? MEASURE_BY_KPI.get(p.kpiId) : undefined;
      const canSee = !m || m.requires.every((r) => caller.can(r));
      const baseline = [...p.measurements].reverse().find((x) => x.kind === 'BASELINE');
      const latest = [...p.measurements].reverse().find((x) => x.kind !== 'BASELINE');
      return {
        id: p.id,
        number: p.number,
        title: p.title,
        stage: toApiStatus(p.stage),
        stageLabel: STAGE_LABELS[toApiStatus(p.stage) as Stage],
        kpiId: p.kpiId,
        kpiName: m?.name ?? null,
        unit: m?.unit ?? null,
        direction: m?.direction ?? null,
        baseline: canSee ? (baseline?.value ?? null) : null,
        latest: canSee ? (latest?.value ?? null) : null,
        target: canSee ? p.targetValue : null,
        targetDate: p.targetDate,
        hidden: !canSee,
      };
    });
    const stageCounts = Object.entries(
      projects.reduce<Record<string, number>>(
        (a, p) => ({ ...a, [toApiStatus(p.stage)]: (a[toApiStatus(p.stage)] ?? 0) + 1 }),
        {},
      ),
    ).map(([stage, count]) => ({ stage, label: STAGE_LABELS[stage as Stage], count }));
    return {
      problems: {
        open: items.length,
        hidden: problemsRes.hidden,
        detected: items.filter((i) => i.status === 'detected').length,
        validated: items.filter((i) => i.status === 'validated').length,
        inProject: items.filter((i) => i.status === 'in_project').length,
        recurring,
        byLevel,
        byCategory,
        top: items.slice(0, 8),
        lastScan: items.reduce<Date | null>((a, i) => (!a || i.lastDetectedAt > a ? i.lastDetectedAt : a), null),
      },
      projects: {
        total: projects.length,
        active: active.length,
        byStage: stageCounts,
        rows: projectRows,
      },
      actions: {
        open: actions.length,
        overdue: actions.filter((a) => a.dueDate && a.dueDate < today).length,
        upcoming: actions.slice(0, 8).map((a) => ({
          id: a.id,
          title: a.title,
          dueDate: a.dueDate,
          status: toApiStatus(a.status),
          overdue: !!a.dueDate && a.dueDate < today,
          project: a.project,
        })),
      },
      benefits: showMoney
        ? {
            estimated: projects.reduce((s, p) => s + (p.estimatedBenefit ?? 0), 0),
            verified: projects.reduce((s, p) => s + (p.verifiedBenefit ?? 0), 0),
            verifiedProjects: projects.filter((p) => p.verifiedBenefit !== null).length,
            note: 'Estimated benefits are calculations or planning figures. Verified benefits were recorded by an approver with evidence.',
          }
        : null,
      targets: {
        window: targets.window,
        set: targets.targets.length,
        met: targets.targets.filter((t) => t.met === true).length,
        missed: targets.targets.filter((t) => t.met === false).length,
        rows: targets.targets.filter((t) => !t.hidden).slice(0, 10),
      },
      dataQuality: dataQuality
        ? {
            failing: dataQuality.failing,
            checks: dataQuality.checks,
            issues: dataQuality.issues
              .filter((i) => i.count > 0)
              .slice(0, 6)
              .map((i) => ({ id: i.id, title: i.title, severity: i.severity, count: i.count })),
          }
        : null,
    };
  }

  // ── KPI targets (append-only history; latest row per KPI and scope wins) ──

  async currentTargets() {
    const [rows, products, machines] = await Promise.all([
      this.prisma.oiKpiTarget.findMany({ orderBy: { createdAt: 'asc' } }),
      this.prisma.product.findMany({ select: { id: true, productId: true, productName: true } }),
      this.prisma.machine.findMany({ select: { machineId: true, machineName: true } }),
    ]);
    const pName = new Map(products.map((p) => [p.id, `${p.productId} · ${p.productName}`]));
    const mName = new Map(machines.map((m) => [m.machineId, `${m.machineId} · ${m.machineName}`]));
    const latest = new Map<string, (typeof rows)[number] & { changes: number }>();
    for (const r of rows) {
      const key = `${r.kpiId}|${r.machineCode ?? ''}|${r.productId ?? ''}`;
      latest.set(key, { ...r, changes: (latest.get(key)?.changes ?? 0) + 1 });
    }
    return [...latest.values()]
      .filter((r) => r.target !== null)
      .map((r) => {
        const scope: Record<string, string> = {};
        if (r.machineCode) scope.machine = r.machineCode;
        if (r.productId) scope.product = r.productId;
        const label = r.machineCode
          ? (mName.get(r.machineCode) ?? r.machineCode)
          : r.productId
            ? (pName.get(r.productId) ?? 'Deleted product')
            : 'Whole company';
        return {
          id: r.id,
          kpiId: r.kpiId,
          kpiVersion: r.kpiVersion,
          scope,
          label,
          target: r.target!,
          reason: r.reason,
          setBy: r.setByEmail,
          setAt: r.createdAt,
          changes: r.changes,
        };
      });
  }

  /** Targets with the KPI over the last 30 days, measured with the shared calculation. */
  async targets(caller: Caller) {
    const [targets, ds] = await Promise.all([this.currentTargets(), this.loadDataset(60)]);
    const toExcl = addDays(startOfDay(new Date()), 1);
    const from = addDays(toExcl, -30);
    return {
      window: { from: dayKey(from), to: dayKey(addDays(toExcl, -1)) },
      targets: targets.map((t) => {
        const m = MEASURE_BY_KPI.get(t.kpiId);
        const canSee = !!m && m.requires.every((r) => caller.can(r));
        const r = canSee ? m.measure(ds, t.scope, from, toExcl) : null;
        const value = r?.value ?? null;
        const met =
          value === null || !m ? null : m.direction === 'lower-better' ? value <= t.target : value >= t.target;
        return {
          ...t,
          kpiName: m?.name ?? t.kpiId,
          unit: m?.unit ?? null,
          direction: m?.direction ?? null,
          value,
          met,
          hidden: !canSee,
          records: r?.records ?? null,
        };
      }),
    };
  }

  async setTarget(dto: TargetDto, caller: Caller) {
    const m = assertCanMeasure(dto.kpiId, caller);
    const reason = dto.reason?.trim();
    if (!reason) throw new BadRequestError('Say why the target is set or changed', { reason: 'Required' });
    const scope: Record<string, string> = {};
    if (dto.machineCode) scope.machine = dto.machineCode.trim().toUpperCase();
    if (dto.productId) scope.product = dto.productId;
    const bad = unsupportedScope(m, scope);
    if (bad.length)
      throw new BadRequestError(`${m.name} cannot be set per ${bad.join(', ')}`, { kpiId: 'Scope not supported' });
    if (scope.machine && !(await this.prisma.machine.findFirst({ where: { machineId: scope.machine } })))
      throw new BadRequestError('Unknown machine', { machineCode: 'Not found' });
    if (scope.product && !(await this.prisma.product.findFirst({ where: { id: scope.product } })))
      throw new BadRequestError('Unknown product', { productId: 'Not found' });
    const target = dto.target ?? null;
    await this.prisma.transaction(async (tx) => {
      const row = await tx.oiKpiTarget.create({
        data: {
          kpiId: m.kpiId,
          kpiVersion: m.version,
          machineCode: scope.machine ?? null,
          productId: scope.product ?? null,
          target,
          reason,
          setById: caller.userId,
          setByEmail: caller.email,
        },
      });
      await this.audit.record(
        {
          action: target === null ? 'oi.kpi_target.cleared' : 'oi.kpi_target.set',
          entityType: 'oi_kpi_target',
          entityId: row.id,
          companyId: companyId(),
          metadata: { kpiId: m.kpiId, scope, target, reason },
        },
        tx,
      );
    });
    return this.targets(caller);
  }

  /** Active members of the company, for owner and RACI pickers. */
  async people(companyId: string) {
    const rows = await this.prisma.companyMembership.findMany({
      where: { companyId, status: 'ACTIVE' },
      include: { user: { select: { id: true, name: true, email: true } }, role: { select: { name: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return {
      people: rows.map((r) => ({ userId: r.user.id, name: r.user.name, email: r.user.email, role: r.role.name })),
    };
  }
}

// ── Helpers shared with the projects service ──

export function scopeOf(p: {
  machineCode: string | null;
  productId: string | null;
  materialCode: string | null;
  shift: string | null;
}) {
  const s: Record<string, string> = {};
  if (p.machineCode) s.machine = p.machineCode;
  if (p.productId) s.product = p.productId;
  if (p.materialCode) s.material = p.materialCode;
  if (p.shift) s.shift = p.shift;
  return s;
}

function signalColumns(s: Signal) {
  const day = (k: string) => new Date(`${k}T00:00:00`);
  return {
    title: s.title,
    kpiId: s.kpiId,
    unit: s.unit,
    scopeLabel: s.scopeLabel,
    machineCode: s.scope.machine ?? null,
    productId: s.scope.product ?? null,
    materialCode: s.scope.material ?? null,
    customerId: s.scope.customer ?? null,
    shift: s.scope.shift ?? null,
    windowFrom: day(s.window.from),
    windowTo: day(s.window.to),
    baselineFrom: s.baseline?.from ? day(s.baseline.from) : null,
    baselineTo: s.baseline?.to ? day(s.baseline.to) : null,
    baselineValue: s.baseline?.value ?? null,
    actualValue: s.actual,
    targetValue: s.target,
    deviation: s.deviation,
    impactValue: s.impact?.value ?? null,
    impactUnit: s.impact?.unit ?? null,
    impactBasis: s.impact?.basis ?? null,
    confidence: s.confidence,
  };
}

const signalJson = (s: Signal) => s as unknown as Prisma.InputJsonValue;

function priorityColumns(p: ReturnType<typeof scorePriority>) {
  return { priorityScore: p.score, priorityBreakdown: p as unknown as Prisma.InputJsonValue };
}

function hideFinancialFactor(b: { factors: Array<{ key: string; note: string }> }) {
  return {
    ...b,
    factors: b.factors.map((f) =>
      f.key === 'financial' ? { ...f, note: 'Hidden: needs financial figures permission' } : f,
    ),
  };
}

function scanMessage(r: { signals: number; created: number; updated: number; suppressed: number }) {
  if (!r.signals) return 'No rule found a problem in the current data.';
  return `${r.signals} signal(s): ${r.created} new problem(s), ${r.updated} already open (updated)${r.suppressed ? `, ${r.suppressed} suppressed after dismissal` : ''}.`;
}

export function assertCanMeasure(kpiId: string, caller: Caller) {
  const m = MEASURE_BY_KPI.get(kpiId);
  if (!m) throw new BadRequestError(`${kpiId} cannot be measured for projects`, { kpiId: 'Not measurable' });
  if (!m.requires.every((r) => caller.can(r)))
    throw new ForbiddenError(`Your role cannot see the data behind ${m.name}.`, 'PERMISSION_DENIED');
  return m;
}

export const dateOf = (k: string | null | undefined) => (k ? new Date(`${k}T00:00:00`) : null);
