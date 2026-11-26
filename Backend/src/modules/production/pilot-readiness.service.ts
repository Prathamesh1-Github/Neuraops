import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { currentCompanyId, requestContext } from '../../common/context/request-context';
import { BadRequestError, ConflictError } from '../../common/errors/app-errors';
import { dayKey, startOfDay } from '../../common/utils/dates';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { runDataQuality } from '../intelligence/data-quality';
import { IntelligenceService } from '../intelligence/intelligence.service';
import { InventoryService } from '../inventory/inventory.service';
import { ACTIVE, INCLUDING_CORRECTED } from './active-records';
import {
  beforeSignoff,
  correctionAuditCheck,
  criticalDefectsCheck,
  PILOT_MIN_DAYS,
  pilotDaysCheck,
  productionStockCheck,
  reportsCheck,
  signoffCheck,
  stockLedgerCheck,
  unlinkedCheck,
  type ReadinessCheck,
} from './pilot-readiness.rules';
import { ProductionHistoryService } from './production-history.service';
import { productionToDraft, validateProduction } from './production.rules';
import { lockRecordingMode, machineMadeProducts, type RecordingMode } from './recording-mode';

export interface Readiness {
  mode: RecordingMode;
  /** When the current pilot started (null outside the pilot). */
  pilotStartedAt: Date | null;
  /** Every check passed, the sign-off included. */
  ready: boolean;
  checks: ReadinessCheck[];
  signoff: { id: string; at: Date; by: string | null; role: string | null; note: string } | null;
}

/**
 * D8 slice 7: the pilot exit verification (owner decision 2026-11-25). Read-only, except `signoff`. Runs as the
 * company in the request context: the company's Production Manager, or a Super Admin's mode change (which runs it
 * as the company it is changing, under the exclusive recording-mode lock, and sees only the check results).
 */
@Injectable()
export class PilotReadinessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly history: ProductionHistoryService,
    private readonly inventory: InventoryService,
    private readonly intelligence: IntelligenceService,
    private readonly audit: AuditService,
  ) {}

  private async pilotStart(): Promise<{ mode: RecordingMode; startedAt: Date | null }> {
    const c = await this.prisma.company.findUniqueOrThrow({
      where: { id: currentCompanyId() },
      select: { productionRecordingMode: true, productionModeChangedAt: true },
    });
    const mode = c.productionRecordingMode.toLowerCase() as RecordingMode;
    return { mode, startedAt: mode === 'pilot' ? (c.productionModeChangedAt ?? new Date(0)) : null };
  }

  private async latestSignoff(since: Date) {
    const s = await this.prisma.productionPilotSignoff.findFirst({
      // Same rule as the database's mode-move guard: both confirmations, during the current pilot.
      where: { createdAt: { gte: since }, operationalReadiness: true, noCriticalDefects: true },
      orderBy: { createdAt: 'desc' },
    });
    return s ? { id: s.id, at: s.createdAt, by: s.signedByEmail, role: s.signedByRole, note: s.note } : null;
  }

  /** Every check, computed now. Outside the pilot, no checks apply. */
  async evaluate(): Promise<Readiness> {
    const { mode, startedAt } = await this.pilotStart();
    if (!startedAt) return { mode, pilotStartedAt: null, ready: false, checks: [], signoff: null };
    const checks = await this.automatedChecks(startedAt);
    const signoff = await this.latestSignoff(startedAt);
    checks.push(signoffCheck(signoff));
    return { mode, pilotStartedAt: startedAt, ready: checks.every((c) => c.passed), checks, signoff };
  }

  /** Checks 0–6. */
  private async automatedChecks(startedAt: Date): Promise<ReadinessCheck[]> {
    const from = startOfDay(startedAt);
    const machineMade = await machineMadeProducts(this.prisma);
    // The pilot period: records dated on or after the day the pilot started, or created since it started (a
    // correction of an older run during the pilot).
    const inPilot = { OR: [{ productionDate: { gte: from } }, { createdAt: { gte: startedAt } }] };

    // 0. Pilot days.
    const runs = await this.prisma.production.findMany({
      where: { ...ACTIVE, recordedVia: 'RUN_ENTRY', productionDate: { gte: from } },
      select: { productionDate: true },
    });
    const days = pilotDaysCheck(runs.map((r) => dayKey(r.productionDate)));

    // 1. Unlinked entries (all time).
    const { machines, products } = await this.history.rows(this.prisma);
    const unlinked = unlinkedCheck(machines, products, machineMade);

    // 2. Stock ledger.
    const rec = (await this.inventory.reconciliation()) as { items: number; mismatches: unknown[] };
    const ledger = stockLedgerCheck(rec.items, rec.mismatches.length);

    // 3 and 5. Stock records of the pilot period (corrected originals included: their output must be reversed).
    const entries = await this.prisma.productProduction.findMany({
      where: { ...INCLUDING_CORRECTED, ...inPilot },
      select: {
        id: true,
        productId: true,
        machineId: true,
        productionDate: true,
        goodUnitsProduced: true,
        supersededAt: true,
        productionId: true,
        production: { select: { goodUnitsProduced: true } },
      },
    });
    const sums = entries.length
      ? await this.prisma.stockMovement.groupBy({
          by: ['referenceId', 'itemId'],
          where: {
            referenceType: 'ProductProduction',
            itemType: 'PRODUCT',
            referenceId: { in: entries.map((e) => e.id) },
          },
          _sum: { quantity: true },
        })
      : [];
    const net = new Map(sums.map((s) => [`${s.referenceId}:${s.itemId}`, s._sum.quantity ?? 0]));
    const stock = productionStockCheck(
      entries.map((e) => ({
        id: e.id,
        productId: e.productId,
        good: e.goodUnitsProduced,
        active: !e.supersededAt,
        machineGood: e.production?.goodUnitsProduced ?? null,
      })),
      net,
    );

    // 4. Corrections (all time).
    const corrections = await this.correctionFacts();

    // 5. Reports over the pilot period (by production date, as the reports count).
    const madeOnMachine = (e: (typeof entries)[number]) =>
      !!e.productionId || !!e.machineId || machineMade.has(e.productId);
    const dated = entries.filter((e) => e.productionDate >= from && madeOnMachine(e));
    const machineRuns = await this.prisma.production.findMany({
      where: { ...ACTIVE, productionDate: { gte: from }, productId: { not: null } },
    });
    // The shared OEE formula, recomputed from each run's own fields (a run that no longer validates counts too).
    const oeeMismatches = machineRuns.filter((r) => {
      try {
        return Math.abs(Number(validateProduction(productionToDraft(r)).oee ?? 0) - r.oee) > 1e-9;
      } catch {
        return true;
      }
    }).length;
    const reports = reportsCheck({
      machineGood: machineRuns.reduce((a, r) => a + r.goodUnitsProduced, 0),
      stockGood: dated.filter((e) => !e.supersededAt).reduce((a, e) => a + e.goodUnitsProduced, 0),
      ledgerGood: dated.reduce((a, e) => a + (net.get(`${e.id}:${e.productId}`) ?? 0), 0),
      oeeMismatches,
      runs: machineRuns.length,
    });

    // 6. High-severity production data-quality findings since the pilot started. Product entries of products not
    //    made on a machine are left out: they have no machine entry by nature.
    const ds = await this.intelligence.load(from, new Date());
    const findings = runDataQuality(
      {
        ...ds,
        productEntries: ds.productEntries.filter(
          (e) => !!e.productionId || !!e.machine || machineMade.has(e.productId),
        ),
      },
      from,
      () => true,
    ).filter((i) => i.module === 'Production' && i.severity === 'high');
    const defects = criticalDefectsCheck(findings);

    return [days, unlinked, ledger, stock, corrections, reports, defects];
  }

  private async correctionFacts(): Promise<ReadinessCheck> {
    const list = await this.prisma.productionCorrection.findMany({
      select: {
        id: true,
        originalProductionId: true,
        originalProductEntryId: true,
        replacementProductionId: true,
        replacementProductEntryId: true,
      },
    });
    if (!list.length) return correctionAuditCheck([]);
    const [machines, stock, audits, reversals] = await Promise.all([
      this.prisma.production.findMany({
        where: { id: { in: list.map((c) => c.originalProductionId) }, ...INCLUDING_CORRECTED },
        select: { id: true, supersededById: true },
      }),
      this.prisma.productProduction.findMany({
        where: { id: { in: list.map((c) => c.originalProductEntryId) }, ...INCLUDING_CORRECTED },
        select: { id: true, supersededById: true, goodUnitsProduced: true },
      }),
      this.prisma.auditLog.findMany({
        where: { companyId: currentCompanyId(), action: 'production.run_corrected' },
        select: { metadata: true },
      }),
      this.prisma.stockMovement.groupBy({
        by: ['referenceId'],
        where: {
          referenceType: 'ProductProduction',
          movementType: 'PRODUCTION_REVERSAL',
          referenceId: { in: list.map((c) => c.originalProductEntryId) },
        },
        _count: { _all: true },
      }),
    ]);
    const audited = new Set(audits.map((a) => (a.metadata as { correctionId?: string } | null)?.correctionId));
    const m = new Map(machines.map((x) => [x.id, x.supersededById]));
    const s = new Map(stock.map((x) => [x.id, x]));
    const reversed = new Set(reversals.map((r) => r.referenceId));
    return correctionAuditCheck(
      list.map((c) => ({
        id: c.id,
        audited: audited.has(c.id),
        originalSupersededByReplacement: m.get(c.originalProductionId) === c.replacementProductionId,
        originalEntrySupersededByReplacement:
          s.get(c.originalProductEntryId)?.supersededById === c.replacementProductEntryId,
        // A run with no good units and no materials moved nothing to reverse.
        reversed: reversed.has(c.originalProductEntryId) || !(s.get(c.originalProductEntryId)?.goodUnitsProduced ?? 0),
      })),
    );
  }

  /** GET /production-readiness: the report, and every sign-off of the company (newest first). */
  async report() {
    const r = await this.evaluate();
    const signoffs = await this.prisma.productionPilotSignoff.findMany({ orderBy: { createdAt: 'desc' }, take: 20 });
    return {
      ...r,
      minimumDays: PILOT_MIN_DAYS,
      signoffs: signoffs.map((s) => ({
        id: s.id,
        at: s.createdAt,
        by: s.signedByEmail,
        role: s.signedByRole,
        note: s.note,
        confirmations: { operationalReadiness: s.operationalReadiness, noCriticalDefects: s.noCriticalDefects },
        pilotStartedAt: s.pilotStartedAt,
        report: s.report,
      })),
    };
  }

  /**
   * POST /production-readiness/signoff: a Production Manager or Company Admin (`production.signoff`, owner decision
   * 2026-11-26) reviews the report and approves it (check 7). Needs a note and two explicit confirmations: operational
   * readiness, and no open critical workflow defect. Refused outside the pilot and unless checks 0–6 all pass now.
   * Append-only; the audit row records the signer's identity, role, time, note and confirmations.
   */
  async signoff(dto: { note?: string | null; operationalReadiness?: boolean; noCriticalDefects?: boolean }) {
    const note = (dto.note ?? '').trim();
    if (!note) throw new BadRequestError('Say what you reviewed', { note: 'Required' });
    if (note.length > 1000) throw new BadRequestError('Keep the note under 1,000 characters', { note: 'Too long' });
    if (dto.operationalReadiness !== true)
      throw new BadRequestError(
        'Confirm that the plant is operationally ready to record production with the run entry only',
        {
          operationalReadiness: 'Required to sign off',
        },
      );
    if (dto.noCriticalDefects !== true)
      throw new BadRequestError('Confirm that no critical production workflow defect is open', {
        noCriticalDefects: 'Required to sign off',
      });
    return this.prisma.transaction(async (tx) => {
      // Shared mode lock: a mode change waits for the sign-off, and the mode cannot change under it.
      if ((await lockRecordingMode(tx)) !== 'pilot')
        throw new ConflictError('Only a company in the pilot signs off the pilot verification.', {
          mode: 'Not in pilot',
        });
      const { startedAt } = await this.pilotStart();
      const checks = await this.automatedChecks(startedAt!);
      const failing = beforeSignoff(checks).filter((c) => !c.passed);
      if (failing.length)
        throw new ConflictError(
          `The pilot verification has not passed: ${failing.map((c) => c.label.toLowerCase()).join('; ')}. Sign off once every check passes.`,
          { checks: 'Not all checks pass' },
        );
      const ctx = requestContext();
      const report = checks.map((c) => ({ ...c })) as unknown as Prisma.InputJsonValue;
      const s = await tx.productionPilotSignoff.create({
        data: {
          pilotStartedAt: startedAt!,
          note,
          operationalReadiness: true,
          noCriticalDefects: true,
          report,
          signedById: ctx?.userId ?? null,
          signedByEmail: ctx?.email ?? null,
          signedByRole: ctx?.role ?? null,
        },
      });
      await this.audit.record(
        {
          action: 'production.pilot_signed_off',
          entityType: 'ProductionPilotSignoff',
          entityId: s.id,
          companyId: currentCompanyId() ?? null,
          // `ok`, not `passed`: the audit log redacts keys that look like passwords.
          metadata: {
            signer: { id: ctx?.userId ?? null, email: ctx?.email ?? null, role: ctx?.role ?? null },
            signedAt: s.createdAt.toISOString(),
            confirmations: { operationalReadiness: true, noCriticalDefects: true },
            note,
            pilotStartedAt: startedAt,
            checks: checks.map((c) => ({ id: c.id, ok: c.passed, detail: c.detail })),
          },
        },
        tx,
      );
      return {
        id: s.id,
        at: s.createdAt,
        by: s.signedByEmail,
        role: s.signedByRole,
        note: s.note,
        confirmations: { operationalReadiness: s.operationalReadiness, noCriticalDefects: s.noCriticalDefects },
        checks,
      };
    });
  }
}
