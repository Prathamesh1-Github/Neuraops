import { HttpStatus, Injectable } from '@nestjs/common';
import { requestContext } from '../../common/context/request-context';
import { BadRequestError, CodedError, NotFoundError } from '../../common/errors/app-errors';
import { newObjectId } from '../../common/utils/object-id';
import { advisoryLock } from '../../database/locks';
import { PrismaService, type Tx } from '../../database/prisma.service';
import type { EntitlementStatus } from '../../generated/prisma/client';
import { AccessService, type CatalogModule } from '../access/access.service';
import type { ModuleKey } from '../access/catalog';
import { AuditService } from '../audit/audit.service';
import type { EmailTemplate } from '../email/email.constants';
import { CompanyLifecycleService } from '../companies/company-lifecycle.service';
import { NotifyService } from '../companies/notify.service';

export type EntitlementAction =
  'request' | 'cancel' | 'approve' | 'reject' | 'grant' | 'suspend' | 'restore' | 'revoke';

/** Allowed status changes. Anything else is refused with 409 INVALID_TRANSITION. */
export const ENTITLEMENT_TRANSITIONS: Record<
  EntitlementAction,
  { from: EntitlementStatus[]; to: EntitlementStatus; by: 'company' | 'platform' }
> = {
  request: { from: ['NOT_REQUESTED', 'REJECTED', 'REVOKED'], to: 'PENDING', by: 'company' },
  cancel: { from: ['PENDING'], to: 'NOT_REQUESTED', by: 'company' },
  approve: { from: ['PENDING'], to: 'APPROVED', by: 'platform' },
  reject: { from: ['PENDING'], to: 'REJECTED', by: 'platform' },
  grant: { from: ['NOT_REQUESTED', 'REJECTED', 'REVOKED', 'PENDING'], to: 'APPROVED', by: 'platform' },
  suspend: { from: ['APPROVED'], to: 'SUSPENDED', by: 'platform' },
  restore: { from: ['SUSPENDED'], to: 'APPROVED', by: 'platform' },
  revoke: { from: ['APPROVED', 'SUSPENDED'], to: 'REVOKED', by: 'platform' },
};

const EMAIL_FOR: Partial<Record<EntitlementAction, EmailTemplate>> = {
  approve: 'module-approved',
  grant: 'module-approved',
  reject: 'module-rejected',
  suspend: 'module-suspended',
  restore: 'module-restored',
  revoke: 'module-revoked',
};

interface Change {
  companyId: string;
  moduleKey: ModuleKey;
  action: EntitlementAction;
  note?: string | null;
}

export interface ChangeResult {
  companyId: string;
  moduleKey: ModuleKey;
  from: EntitlementStatus;
  to: EntitlementStatus;
  /** Approved modules that depend on this one and are blocked until it is usable again. */
  blockedDependants: ModuleKey[];
}

/**
 * Company module entitlements: the request → decision workflow and Super Admin controls.
 * Dependencies: a module can only be approved together with, or after, the modules it needs. Suspending
 * or revoking a module never changes other modules' status; dependants are reported as blocked.
 */
@Injectable()
export class EntitlementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly notify: NotifyService,
    private readonly lifecycle: CompanyLifecycleService,
  ) {}

  private async statuses(tx: Tx, companyId: string): Promise<Map<string, EntitlementStatus>> {
    const rows = await tx.companyModule.findMany({ where: { companyId }, select: { moduleKey: true, status: true } });
    return new Map(rows.map((r) => [r.moduleKey, r.status]));
  }

  private async moduleOrFail(key: string): Promise<CatalogModule> {
    const m = (await this.access.catalogModules()).find((x) => x.key === key);
    if (!m) throw new NotFoundError(`Module "${key}" does not exist`);
    return m;
  }

  /** Apply changes for one company atomically, with dependency checks against the final state. */
  private async apply(tx: Tx, companyId: string, changes: Change[]): Promise<ChangeResult[]> {
    await advisoryLock(tx, `entitlements:${companyId}`);
    const catalog = await this.access.catalogModules();
    const byKey = new Map(catalog.map((m) => [m.key, m]));
    const current = await this.statuses(tx, companyId);
    const statusOf = (k: string): EntitlementStatus =>
      byKey.get(k as ModuleKey)?.isCore ? 'APPROVED' : (current.get(k) ?? 'NOT_REQUESTED');
    const next = new Map<string, EntitlementStatus>();
    const finalOf = (k: string) => next.get(k) ?? statusOf(k);

    for (const c of changes) {
      const m = byKey.get(c.moduleKey);
      if (!m) throw new NotFoundError(`Module "${c.moduleKey}" does not exist`);
      if (m.isCore) throw new BadRequestError(`${m.name} is included for every company and cannot be changed.`);
      const t = ENTITLEMENT_TRANSITIONS[c.action];
      const from = statusOf(c.moduleKey);
      if (!t.from.includes(from)) {
        throw new CodedError(
          HttpStatus.CONFLICT,
          `${m.name} is ${from.replace('_', ' ').toLowerCase()}; it cannot be ${c.action === 'request' ? 'requested' : `${c.action}d`} now.`,
          'INVALID_TRANSITION',
        );
      }
      if (['request', 'approve', 'grant', 'restore'].includes(c.action) && (!m.isActive || !m.isImplemented)) {
        throw new CodedError(HttpStatus.CONFLICT, `${m.name} is not available at the moment.`, 'MODULE_UNAVAILABLE');
      }
      if (c.action === 'request' && !m.isVisible) throw new NotFoundError(`Module "${c.moduleKey}" does not exist`);
      // Release availability (release.ts) is deliberately not checked here: an entitlement may be requested and
      // approved in advance, and the access guard keeps the module unusable until this release offers it.
      if (c.action === 'reject' && !c.note?.trim())
        throw new BadRequestError('Give a reason for the rejection', { decisionNote: 'Reason is required' });
      next.set(c.moduleKey, t.to);
    }

    // Dependencies, checked on the state after every change of this batch.
    for (const c of changes) {
      const m = byKey.get(c.moduleKey)!;
      const to = next.get(c.moduleKey)!;
      const ok = (s: EntitlementStatus) => (to === 'PENDING' ? s === 'APPROVED' || s === 'PENDING' : s === 'APPROVED');
      if (to !== 'PENDING' && to !== 'APPROVED') continue;
      const missing = m.dependsOn.filter((d) => !ok(finalOf(d)));
      if (missing.length) {
        const names = missing.map((d) => byKey.get(d)?.name ?? d).join(', ');
        throw new CodedError(
          to === 'PENDING' ? HttpStatus.BAD_REQUEST : HttpStatus.CONFLICT,
          `${m.name} needs ${names}. ${to === 'PENDING' ? 'Request them together.' : 'Approve them in the same action, or first.'}`,
          'DEPENDENCY_MISSING',
          { [c.moduleKey]: `Needs ${names}` },
        );
      }
    }

    const ctx = requestContext();
    const actorRole = ctx?.role ?? 'SYSTEM';
    const results: ChangeResult[] = [];
    for (const c of changes) {
      const from = statusOf(c.moduleKey);
      const to = next.get(c.moduleKey)!;
      await tx.companyModule.upsert({
        where: { companyId_moduleKey: { companyId, moduleKey: c.moduleKey } },
        create: {
          companyId,
          moduleKey: c.moduleKey,
          status: to,
          statusReason: c.note ?? null,
          approvedAt: to === 'APPROVED' ? new Date() : null,
          updatedById: ctx?.userId ?? null,
        },
        update: {
          status: to,
          statusReason: to === 'PENDING' || to === 'NOT_REQUESTED' ? null : (c.note ?? null),
          ...(to === 'APPROVED' ? { approvedAt: new Date() } : {}),
          updatedById: ctx?.userId ?? null,
        },
      });
      await tx.moduleEntitlementEvent.create({
        data: {
          companyId,
          moduleKey: c.moduleKey,
          fromStatus: from,
          toStatus: to,
          actorId: ctx?.userId ?? null,
          actorRole,
          note: c.note ?? null,
        },
      });
      await this.audit.record(
        {
          action: `module.${c.action}`,
          entityType: 'company_module',
          entityId: c.moduleKey,
          companyId,
          metadata: { module: c.moduleKey, from, to, note: c.note ?? undefined },
        },
        tx,
      );
      const blockedDependants =
        to === 'SUSPENDED' || to === 'REVOKED'
          ? catalog.filter((x) => x.dependsOn.includes(c.moduleKey) && finalOf(x.key) === 'APPROVED').map((x) => x.key)
          : [];
      results.push({ companyId, moduleKey: c.moduleKey, from, to, blockedDependants });
    }
    return results;
  }

  // ───────────── Company Admin ─────────────

  async request(
    companyId: string,
    moduleKeys: ModuleKey[],
    reason: string | null,
    requester: { id: string; name: string },
  ) {
    const keys = [...new Set(moduleKeys)];
    if (!keys.length)
      throw new BadRequestError('Choose at least one module', { moduleKeys: 'Choose at least one module' });
    const batchId = newObjectId();
    const results = await this.prisma.transaction(async (tx) => {
      const r = await this.apply(
        tx,
        companyId,
        keys.map((moduleKey) => ({ companyId, moduleKey, action: 'request' as const })),
      );
      await tx.moduleRequest.createMany({
        data: keys.map((moduleKey) => ({
          companyId,
          moduleKey,
          batchId,
          reason: reason?.trim() || null,
          requestedById: requester.id,
        })),
      });
      return r;
    });
    const company = await this.prisma.company.findUniqueOrThrow({ where: { id: companyId }, select: { name: true } });
    const catalog = await this.access.catalogModules();
    await this.notify.superAdmins(
      'module-request-submitted',
      {
        companyName: company.name,
        invitedBy: requester.name,
        modules: keys.map((k) => catalog.find((m) => m.key === k)?.name ?? k),
        reason: reason ?? undefined,
        actionUrl: `${this.notify.appUrl}/super-admin/module-requests`,
      },
      `module-request:${batchId}`,
      companyId,
    );
    return { batchId, results };
  }

  async cancel(companyId: string, requestId: string) {
    const req = await this.prisma.moduleRequest.findFirst({ where: { id: requestId, companyId } });
    if (!req) throw new NotFoundError('Module request not found');
    if (req.status !== 'PENDING')
      throw new CodedError(HttpStatus.CONFLICT, 'Only pending requests can be cancelled.', 'INVALID_TRANSITION');
    return this.prisma.transaction(async (tx) => {
      const [result] = await this.apply(tx, companyId, [
        { companyId, moduleKey: req.moduleKey as ModuleKey, action: 'cancel' },
      ]);
      await tx.moduleRequest.update({ where: { id: req.id }, data: { status: 'CANCELLED', decidedAt: new Date() } });
      return result;
    });
  }

  // ───────────── Super Admin ─────────────

  /** Approve or reject pending requests (any companies). All or nothing per company. */
  async decide(
    requestIds: string[],
    decision: 'approve' | 'reject',
    decisionNote: string | null,
    internalNote: string | null,
  ) {
    const ids = [...new Set(requestIds)];
    const requests = await this.prisma.moduleRequest.findMany({ where: { id: { in: ids } } });
    if (requests.length !== ids.length) throw new NotFoundError('One or more module requests do not exist');
    const notPending = requests.filter((r) => r.status !== 'PENDING');
    if (notPending.length)
      throw new CodedError(
        HttpStatus.CONFLICT,
        'Some requests were already decided. Refresh the list.',
        'INVALID_TRANSITION',
      );
    const byCompany = new Map<string, typeof requests>();
    for (const r of requests) byCompany.set(r.companyId, [...(byCompany.get(r.companyId) ?? []), r]);
    const ctx = requestContext();
    const all: ChangeResult[] = [];
    for (const [companyId, reqs] of byCompany) {
      const results = await this.prisma.transaction(async (tx) => {
        const r = await this.apply(
          tx,
          companyId,
          reqs.map((q) => ({ companyId, moduleKey: q.moduleKey as ModuleKey, action: decision, note: decisionNote })),
        );
        await tx.moduleRequest.updateMany({
          where: { id: { in: reqs.map((q) => q.id) }, status: 'PENDING' },
          data: {
            status: decision === 'approve' ? 'APPROVED' : 'REJECTED',
            decisionNote: decisionNote?.trim() || null,
            internalNote: internalNote?.trim() || null,
            decidedById: ctx?.userId ?? null,
            decidedAt: new Date(),
          },
        });
        return r;
      });
      all.push(...results);
      await this.notifyCompany(
        companyId,
        decision,
        results,
        decisionNote,
        `module-decision:${reqs
          .map((q) => q.id)
          .sort()
          .join(',')}`,
      );
      if (decision === 'approve') await this.lifecycle.activateIfReady(companyId);
    }
    return { results: all };
  }

  /** Direct Super Admin change on one company module (grant, suspend, restore, revoke). */
  async change(
    companyId: string,
    moduleKey: ModuleKey,
    action: 'grant' | 'suspend' | 'restore' | 'revoke',
    reason: string | null,
  ) {
    await this.moduleOrFail(moduleKey);
    if ((action === 'suspend' || action === 'revoke') && !reason?.trim()) {
      throw new BadRequestError('Give a reason (shown to the company)', { reason: 'Reason is required' });
    }
    const exists = await this.prisma.company.findUnique({ where: { id: companyId }, select: { id: true } });
    if (!exists) throw new NotFoundError('Company not found');
    const results = await this.prisma.transaction(async (tx) => {
      const r = await this.apply(tx, companyId, [{ companyId, moduleKey, action, note: reason }]);
      if (action === 'grant') {
        // A pending request for the module is settled by the grant.
        await tx.moduleRequest.updateMany({
          where: { companyId, moduleKey, status: 'PENDING' },
          data: {
            status: 'APPROVED',
            decidedById: requestContext()?.userId ?? null,
            decidedAt: new Date(),
            decisionNote: reason?.trim() || null,
          },
        });
      }
      return r;
    });
    await this.notifyCompany(
      companyId,
      action,
      results,
      reason,
      `module-${action}:${companyId}:${moduleKey}:${Date.now()}`,
    );
    if (action === 'grant' || action === 'restore') await this.lifecycle.activateIfReady(companyId);
    return results[0];
  }

  private async notifyCompany(
    companyId: string,
    action: EntitlementAction,
    results: ChangeResult[],
    note: string | null,
    key: string,
  ) {
    const template = EMAIL_FOR[action];
    if (!template || !results.length) return;
    const [company, catalog] = await Promise.all([
      this.prisma.company.findUniqueOrThrow({ where: { id: companyId }, select: { name: true } }),
      this.access.catalogModules(),
    ]);
    await this.notify.companyAdmins(
      companyId,
      template,
      {
        companyName: company.name,
        modules: results.map((r) => catalog.find((m) => m.key === r.moduleKey)?.name ?? r.moduleKey),
        reason: note ?? undefined,
        note: action === 'approve' || action === 'grant' ? (note ?? undefined) : undefined,
        actionUrl: `${this.notify.appUrl}/settings/modules`,
      },
      key,
    );
  }
}
