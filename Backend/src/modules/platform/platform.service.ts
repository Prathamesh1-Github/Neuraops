import { HttpStatus, Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import type { AuthSession } from '../../common/auth/session';
import { CodedError, ConflictError, ForbiddenError, NotFoundError } from '../../common/errors/app-errors';
import { paging, type Page } from '../../common/pagination';
import { PrismaService } from '../../database/prisma.service';
import { CompanyStatus, type Prisma, type ProductionRecordingMode } from '../../generated/prisma/client';
import { requestContext, runWithContext } from '../../common/context/request-context';
import { recordingModeLock } from '../../database/locks';
import { PilotReadinessService, type Readiness } from '../production/pilot-readiness.service';
import { BadRequestError } from '../../common/errors/app-errors';
import { AccessService } from '../access/access.service';
import type { ModuleKey } from '../access/catalog';
import { ensureSystemRoles } from '../access/roles';
import { AuditService } from '../audit/audit.service';
import { AuthService, normalizeEmail } from '../auth/auth.service';
import { CompanyLifecycleService, missingProfileFields } from '../companies/company-lifecycle.service';
import { deliveryView, EmailService } from '../email/email.service';
import { InvitationsService } from '../invitations/invitations.service';
import type {
  CompanyListQueryDto,
  CreateCompanyDto,
  EmailQueryDto,
  InvitationQueryDto,
  ModuleRequestQueryDto,
  UpdateModuleDto,
} from './platform.dto';
import type { CompanyProfileDto, CompanyProfileFieldsDto } from '../company-admin/company-admin.dto';

const blank = (v: string | undefined) => (v === undefined ? undefined : v.trim() || null);

function profileData(dto: CompanyProfileFieldsDto & { name?: string; email?: string }) {
  return {
    name: dto.name?.trim(),
    legalName: blank(dto.legalName),
    email: dto.email?.trim().toLowerCase(),
    phone: blank(dto.phone),
    gstin: blank(dto.gstin?.toUpperCase()),
    pan: blank(dto.pan?.toUpperCase()),
    address: blank(dto.address),
    city: blank(dto.city),
    state: blank(dto.state),
    country: dto.country?.trim() || undefined,
    postalCode: blank(dto.postalCode),
    industry: blank(dto.industry),
  };
}

/**
 * Super Admin services. Platform analytics use counts on platform tables only; a Super Admin session
 * has no tenant, so company operational data (orders, stock, finance…) is not reachable from here.
 */
const monthOf = (d: Date): string => d.toISOString().slice(0, 7);

/** The last `n` months (UTC, "YYYY-MM"), oldest first, including the current one. */
function lastMonths(n: number, now = new Date()): string[] {
  return Array.from({ length: n }, (_, i) =>
    monthOf(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (n - 1 - i), 1))),
  );
}

@Injectable()
export class PlatformService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
    private readonly invitations: InvitationsService,
    private readonly lifecycle: CompanyLifecycleService,
    private readonly email: EmailService,
    private readonly moduleRef: ModuleRef,
  ) {}

  // ───────────── Dashboard ─────────────

  async dashboard() {
    const now = new Date();
    const [
      statusCounts,
      users,
      activeUsers,
      pendingInvitations,
      pendingRequests,
      approvedEntitlements,
      recentCompanies,
      recentActivity,
    ] = await Promise.all([
      this.prisma.company.groupBy({ by: ['status'], _count: { _all: true } }),
      this.prisma.user.count({ where: { isSuperAdmin: false } }),
      this.prisma.user.count({ where: { isSuperAdmin: false, status: 'ACTIVE', membership: { status: 'ACTIVE' } } }),
      this.prisma.invitation.count({ where: { status: 'PENDING', expiresAt: { gt: now } } }),
      this.prisma.moduleRequest.count({ where: { status: 'PENDING' } }),
      this.prisma.companyModule.count({ where: { status: 'APPROVED', module: { isCore: false } } }),
      this.prisma.company.findMany({
        orderBy: { createdAt: 'desc' },
        take: 6,
        select: { id: true, name: true, status: true, city: true, state: true, createdAt: true },
      }),
      this.prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 12,
        select: {
          id: true,
          action: true,
          actorEmail: true,
          actorRole: true,
          entityType: true,
          createdAt: true,
          company: { select: { id: true, name: true } },
        },
      }),
    ]);
    const byStatus = Object.fromEntries(statusCounts.map((s) => [s.status, s._count._all]));
    const count = (s: string) => (byStatus[s] as number | undefined) ?? 0;

    // Last 12 months, every month present even when zero.
    const months = lastMonths(12);
    const since = new Date(`${months[0]}-01T00:00:00Z`);
    const [newCompanies, newUsers, decisions] = await Promise.all([
      this.prisma.company.findMany({ where: { createdAt: { gte: since } }, select: { createdAt: true } }),
      this.prisma.user.findMany({
        where: { isSuperAdmin: false, createdAt: { gte: since } },
        select: { createdAt: true },
      }),
      this.prisma.moduleRequest.findMany({
        where: { decidedAt: { gte: since }, status: { in: ['APPROVED', 'REJECTED'] } },
        select: { decidedAt: true, status: true },
      }),
    ]);
    const perMonth = (dates: Array<Date | null>) => {
      const counts = new Map<string, number>();
      for (const d of dates) if (d) counts.set(monthOf(d), (counts.get(monthOf(d)) ?? 0) + 1);
      return (month: string) => counts.get(month) ?? 0;
    };
    const companiesIn = perMonth(newCompanies.map((c) => c.createdAt));
    const usersIn = perMonth(newUsers.map((u) => u.createdAt));
    const approvedIn = perMonth(decisions.filter((d) => d.status === 'APPROVED').map((d) => d.decidedAt));
    const rejectedIn = perMonth(decisions.filter((d) => d.status === 'REJECTED').map((d) => d.decidedAt));
    const companiesByMonth = months.map((month) => ({ month, created: companiesIn(month) }));
    const usersByMonth = months.map((month) => ({ month, created: usersIn(month) }));
    const decisionsByMonth = months.map((month) => ({
      month,
      approved: approvedIn(month),
      rejected: rejectedIn(month),
    }));
    const [companiesBefore, usersBefore] = await Promise.all([
      this.prisma.company.count({ where: { createdAt: { lt: since } } }),
      this.prisma.user.count({
        where: { isSuperAdmin: false, createdAt: { lt: since } },
      }),
    ]);
    let companyTotal = companiesBefore;
    let userTotal = usersBefore;

    const catalog = await this.access.catalogModules();
    const popularity = await this.prisma.companyModule.groupBy({ by: ['moduleKey', 'status'], _count: { _all: true } });
    const moduleStats = catalog
      .filter((m) => !m.isCore)
      .map((m) => ({
        key: m.key,
        name: m.name,
        approved: popularity.find((p) => p.moduleKey === m.key && p.status === 'APPROVED')?._count._all ?? 0,
        pending: popularity.find((p) => p.moduleKey === m.key && p.status === 'PENDING')?._count._all ?? 0,
      }))
      .sort((a, b) => b.approved - a.approved);

    return {
      companies: {
        total: statusCounts.reduce((s, x) => s + x._count._all, 0),
        active: count('ACTIVE'),
        suspended: count('SUSPENDED'),
        invited: count('INVITED'),
        onboarding: count('ONBOARDING'),
        archived: count('ARCHIVED'),
      },
      users: { total: users, active: activeUsers },
      pendingInvitations,
      pendingModuleRequests: pendingRequests,
      approvedEntitlements,
      charts: {
        companyGrowth: companiesByMonth.map((r) => ({
          month: r.month,
          created: Number(r.created),
          total: (companyTotal += Number(r.created)),
        })),
        userGrowth: usersByMonth.map((r) => ({
          month: r.month,
          created: Number(r.created),
          total: (userTotal += Number(r.created)),
        })),
        statusBreakdown: ['ACTIVE', 'ONBOARDING', 'INVITED', 'SUSPENDED', 'ARCHIVED'].map((s) => ({
          status: s,
          count: count(s),
        })),
        modulePopularity: moduleStats,
        approvalTrend: decisionsByMonth.map((r) => ({
          month: r.month,
          approved: Number(r.approved),
          rejected: Number(r.rejected),
        })),
      },
      recentCompanies,
      recentActivity,
    };
  }

  // ───────────── Companies ─────────────

  private async companyIdsByStatus(where: Prisma.CompanyWhereInput, order: 'asc' | 'desc', skip: number, take: number) {
    const lifecycle = Object.values(CompanyStatus);
    const all = await this.prisma.company.findMany({
      where,
      orderBy: { id: 'asc' },
      select: { id: true, status: true },
    });
    const direction = order === 'asc' ? 1 : -1;
    return all
      .sort((a, b) => direction * (lifecycle.indexOf(a.status) - lifecycle.indexOf(b.status)))
      .slice(skip, skip + take)
      .map((c) => c.id);
  }

  async companies(q: CompanyListQueryDto): Promise<Page<unknown>> {
    const { skip, take, page, pageSize } = paging(q);
    const where: Prisma.CompanyWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.search
        ? {
            OR: [
              { name: { contains: q.search, mode: 'insensitive' } },
              { legalName: { contains: q.search, mode: 'insensitive' } },
              { email: { contains: q.search, mode: 'insensitive' } },
              { gstin: { contains: q.search, mode: 'insensitive' } },
              { city: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const sort = q.sort ?? 'createdAt';
    const order = q.order ?? (sort === 'createdAt' ? 'desc' : 'asc');
    // Statuses sort by lifecycle (invited → archived), not by name, so that page is chosen here.
    const byStatus = sort === 'status' ? await this.companyIdsByStatus(where, order, skip, take) : null;
    const range: Pick<Prisma.CompanyFindManyArgs, 'where' | 'orderBy' | 'skip' | 'take'> = byStatus
      ? { where: { id: { in: byStatus } } }
      : { where, orderBy: [{ [sort]: order }, { id: 'asc' }], skip, take };
    const [found, total] = await Promise.all([
      this.prisma.company.findMany({
        ...range,
        select: {
          id: true,
          name: true,
          legalName: true,
          email: true,
          gstin: true,
          city: true,
          state: true,
          industry: true,
          status: true,
          createdAt: true,
          onboardingCompletedAt: true,
          activatedAt: true,
          _count: {
            select: {
              memberships: { where: { status: 'ACTIVE' } },
              modules: { where: { status: 'APPROVED' } },
              moduleRequests: { where: { status: 'PENDING' } },
            },
          },
        },
      }),
      this.prisma.company.count({ where }),
    ]);
    const rows = byStatus ? found.sort((a, b) => byStatus.indexOf(a.id) - byStatus.indexOf(b.id)) : found;
    const items = rows.map(({ _count, ...c }) => ({
      ...c,
      employees: _count.memberships,
      approvedModules: _count.modules,
      pendingRequests: _count.moduleRequests,
    }));
    return { items, total, page, pageSize };
  }

  async createCompany(session: AuthSession, dto: CreateCompanyDto) {
    const adminEmail = normalizeEmail(dto.adminEmail);
    const { company, invitation, token } = await this.prisma.transaction(async (tx) => {
      const c = await tx.company.create({
        data: {
          ...profileData(dto),
          name: dto.name.trim(),
          email: dto.email.trim().toLowerCase(),
          status: 'INVITED',
          createdById: session.userId,
        },
      });
      const roles = await ensureSystemRoles(tx, c.id);
      await this.audit.record(
        {
          action: 'company.created',
          entityType: 'company',
          entityId: c.id,
          companyId: c.id,
          metadata: { name: c.name },
        },
        tx,
      );
      const { invitation: inv, token: t } = await this.invitations.createInTx(tx, {
        kind: 'COMPANY_ADMIN',
        companyId: c.id,
        email: adminEmail,
        name: dto.adminName,
        roleId: roles.COMPANY_ADMIN,
        invitedBy: { id: session.userId, name: session.name },
      });
      return { company: c, invitation: inv, token: t };
    });
    await this.invitations.send(invitation.id, token, session.name);
    return { company, invitation: await this.invitations.view(invitation.id) };
  }

  async company(id: string) {
    const c = await this.prisma.company.findUnique({
      where: { id },
      include: {
        createdBy: { select: { id: true, name: true, email: true } },
        _count: { select: { memberships: true } },
      },
    });
    if (!c) throw new NotFoundError('Company not found');
    const [admins, membershipCounts, modules, requests] = await Promise.all([
      this.prisma.companyMembership.findMany({
        where: { companyId: id, role: { key: 'COMPANY_ADMIN' } },
        select: {
          id: true,
          status: true,
          createdAt: true,
          user: { select: { id: true, name: true, email: true, lastLoginAt: true, status: true } },
        },
      }),
      this.prisma.companyMembership.groupBy({ by: ['status'], where: { companyId: id }, _count: { _all: true } }),
      this.access.companyModules(id, c.status),
      this.prisma.moduleRequest.count({ where: { companyId: id, status: 'PENDING' } }),
    ]);
    const { _count, logo, ...rest } = c;
    return {
      ...rest,
      hasLogo: !!logo,
      admins: admins.map((a) => ({
        ...a.user,
        accountStatus: a.user.status,
        membershipId: a.id,
        status: a.status,
        joinedAt: a.createdAt,
      })),
      employees: {
        total: _count.memberships,
        active: membershipCounts.find((m) => m.status === 'ACTIVE')?._count._all ?? 0,
        deactivated: membershipCounts.find((m) => m.status === 'DEACTIVATED')?._count._all ?? 0,
      },
      modules: {
        approved: [...modules.values()].filter((m) => !m.isCore && m.status === 'APPROVED').length,
        pendingRequests: requests,
      },
      onboarding: { completedAt: c.onboardingCompletedAt, missingProfile: missingProfileFields(c) },
    };
  }

  async updateCompany(id: string, dto: CompanyProfileDto) {
    await this.requireCompany(id);
    const data = profileData(dto);
    const updated = await this.prisma.company.update({ where: { id }, data });
    await this.audit.record({
      action: 'company.profile_updated',
      entityType: 'company',
      entityId: id,
      companyId: id,
      metadata: { fields: Object.keys(data).filter((k) => data[k as keyof typeof data] !== undefined) },
    });
    return updated;
  }

  /**
   * D8 rollout, Super Admin only: the company's production recording mode and every audited change of it (previous
   * mode, new mode, who, when, reason). Reads only the company's mode columns and these audit entries — never the
   * company's production, stock or other ERP records.
   */
  async productionRecordingMode(id: string) {
    const c = await this.prisma.company.findUnique({
      where: { id },
      select: {
        id: true,
        productionRecordingMode: true,
        productionModeChangedAt: true,
        productionModeChangedBy: true,
        productionModeNote: true,
      },
    });
    if (!c) throw new NotFoundError('Company not found');
    const changes = await this.prisma.auditLog.findMany({
      where: { companyId: id, action: 'company.production_recording_mode_changed' },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: { createdAt: true, actorEmail: true, actorRole: true, metadata: true },
    });
    // D8 slice 7: in the pilot, the verification checks (results and counts only, computed as the company).
    const readiness =
      c.productionRecordingMode === 'PILOT'
        ? PlatformService.readinessView(await this.asCompany(id, (r) => r.evaluate()))
        : null;
    return {
      companyId: c.id,
      mode: c.productionRecordingMode.toLowerCase(),
      readiness,
      changedAt: c.productionModeChangedAt,
      changedBy: c.productionModeChangedBy,
      reason: c.productionModeNote,
      history: changes.map((h) => {
        const m = (h.metadata ?? {}) as { from?: string; to?: string; reason?: string };
        return { at: h.createdAt, by: h.actorEmail, role: h.actorRole, from: m.from, to: m.to, reason: m.reason };
      }),
    };
  }

  /** Run `fn` with the readiness service as company `id`, keeping the Super Admin as the actor (audit). */
  private asCompany<T>(id: string, fn: (r: PilotReadinessService) => Promise<T>): Promise<T> {
    const readiness = this.moduleRef.get(PilotReadinessService, { strict: false });
    return runWithContext({ ...requestContext(), companyId: id }, () => fn(readiness));
  }

  /** What a Super Admin sees of the pilot verification: each check's result and counts, and who signed off. */
  private static readinessView(r: Readiness) {
    return {
      ready: r.ready,
      pilotStartedAt: r.pilotStartedAt,
      checks: r.checks.map((c) => ({ id: c.id, label: c.label, passed: c.passed, detail: c.detail })),
      signoff: r.signoff ? { at: r.signoff.at, by: r.signoff.by, role: r.signoff.role, note: r.signoff.note } : null,
    };
  }

  /**
   * D8 rollout, Super Admin only (owner decision Q3): legacy ⇄ pilot ⇄ unified, with a reason, audited. Moving to
   * unified (owner decision 2026-11-25) re-runs every pilot verification check, the Production Manager's sign-off
   * included, in the same transaction as the change and under the exclusive recording-mode lock, so no production
   * write slips in between; any failing check refuses the move. Only the mode and the check results are read or
   * written here — never the company's production records themselves.
   */
  async setProductionRecordingMode(id: string, mode: 'legacy' | 'pilot' | 'unified', reason: string) {
    const note = reason?.trim();
    if (!note) throw new BadRequestError('Give the reason for the change', { reason: 'Required' });
    const to = mode.toUpperCase() as ProductionRecordingMode;
    if (!(await this.prisma.company.findUnique({ where: { id }, select: { id: true } })))
      throw new NotFoundError('Company not found');
    return this.asCompany(id, (readiness) =>
      this.prisma.transaction(async (tx) => {
        await recordingModeLock(tx, id, true);
        const c = await tx.company.findUniqueOrThrow({ where: { id }, select: { productionRecordingMode: true } });
        const from = c.productionRecordingMode;
        const allowed: Record<ProductionRecordingMode, ProductionRecordingMode[]> = {
          LEGACY: ['PILOT'],
          PILOT: ['LEGACY', 'UNIFIED'],
          UNIFIED: ['PILOT'],
        };
        if (!allowed[from].includes(to))
          throw new ConflictError(
            to === 'UNIFIED'
              ? 'Only a company in the pilot can move to the unified workflow.'
              : `The company is already ${from.toLowerCase()}; it cannot move to ${mode}.`,
            { mode: 'Invalid transition' },
          );
        let verification: ReturnType<typeof PlatformService.readinessView> | null = null;
        if (to === 'UNIFIED') {
          verification = PlatformService.readinessView(await readiness.evaluate());
          const failing = verification.checks.filter((x) => !x.passed);
          if (failing.length)
            throw new CodedError(
              HttpStatus.CONFLICT,
              `The pilot verification has not passed: ${failing.map((x) => `${x.label.toLowerCase()} (${x.detail})`).join('; ')}.`,
              'PILOT_VERIFICATION_FAILED',
              { mode: 'Pilot verification required' },
            );
        }
        const by = requestContext()?.email ?? null;
        const now = new Date();
        // Guard against a concurrent change: only update if the mode is still what was read.
        const { count } = await tx.company.updateMany({
          where: { id, productionRecordingMode: from },
          data: {
            productionRecordingMode: to,
            productionModeChangedAt: now,
            productionModeChangedBy: by,
            productionModeNote: note,
          },
        });
        if (!count)
          throw new ConflictError('The mode was changed by someone else; reload and try again.', {
            mode: 'Changed meanwhile',
          });
        await this.audit.record(
          {
            action: 'company.production_recording_mode_changed',
            entityType: 'company',
            entityId: id,
            companyId: id,
            metadata: {
              from: from.toLowerCase(),
              to: mode,
              reason: note,
              ...(verification
                ? {
                    pilotStartedAt: verification.pilotStartedAt?.toISOString() ?? null,
                    signoff: verification.signoff
                      ? { at: verification.signoff.at.toISOString(), by: verification.signoff.by }
                      : null,
                    // `ok`, not `passed`: the audit log redacts keys that look like passwords.
                    checks: verification.checks.map((x) => ({ id: x.id, ok: x.passed, detail: x.detail })),
                  }
                : {}),
            },
          },
          tx,
        );
        return { companyId: id, mode, changedAt: now, changedBy: by, reason: note };
      }),
    );
  }

  changeStatus(id: string, action: Parameters<CompanyLifecycleService['change']>[1], reason: string | undefined) {
    return this.lifecycle.change(id, action, reason ?? null);
  }

  /** Who works there — names, roles and status only; never the company's operational records. */
  async companyEmployees(id: string) {
    await this.requireCompany(id);
    const rows = await this.prisma.companyMembership.findMany({
      where: { companyId: id },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        status: true,
        jobTitle: true,
        createdAt: true,
        role: { select: { name: true, key: true } },
        user: { select: { name: true, email: true, lastLoginAt: true, status: true } },
      },
    });
    return rows.map((m) => ({
      membershipId: m.id,
      ...m.user,
      accountStatus: m.user.status,
      status: m.status,
      jobTitle: m.jobTitle,
      role: m.role,
      joinedAt: m.createdAt,
    }));
  }

  async inviteCompanyAdmin(session: AuthSession, companyId: string, name: string, email: string) {
    const c = await this.requireCompany(companyId);
    if (c.status === 'ARCHIVED' || c.status === 'SUSPENDED') {
      throw new CodedError(HttpStatus.CONFLICT, `Reactivate the company before inviting admins.`, 'INVALID_TRANSITION');
    }
    const roles = await this.prisma.transaction((tx) => ensureSystemRoles(tx, companyId));
    return this.invitations.create({
      kind: 'COMPANY_ADMIN',
      companyId,
      email,
      name,
      roleId: roles.COMPANY_ADMIN,
      invitedBy: { id: session.userId, name: session.name },
    });
  }

  async companyModules(id: string) {
    const c = await this.requireCompany(id);
    const [views, catalog, requests] = await Promise.all([
      this.access.companyModules(id, c.status),
      this.access.catalogModules(),
      this.prisma.moduleRequest.findMany({
        where: { companyId: id, status: 'PENDING' },
        select: { id: true, moduleKey: true, reason: true, createdAt: true },
      }),
    ]);
    return catalog.map((m) => ({
      ...views.get(m.key)!,
      description: m.description,
      isImplemented: m.isImplemented,
      pendingRequest: requests.find((r) => r.moduleKey === m.key) ?? null,
    }));
  }

  async moduleHistory(companyId: string) {
    await this.requireCompany(companyId);
    return this.prisma.moduleEntitlementEvent.findMany({
      where: { companyId },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
  }

  private async requireCompany(id: string) {
    const c = await this.prisma.company.findUnique({ where: { id } });
    if (!c) throw new NotFoundError('Company not found');
    return c;
  }

  // ───────────── Module catalogue & requests ─────────────

  async modules() {
    const [catalog, usage] = await Promise.all([
      this.access.catalogModules(),
      this.prisma.companyModule.groupBy({ by: ['moduleKey', 'status'], _count: { _all: true } }),
    ]);
    return catalog.map((m) => ({
      ...m,
      companies: Object.fromEntries(usage.filter((u) => u.moduleKey === m.key).map((u) => [u.status, u._count._all])),
    }));
  }

  async updateModule(key: string, dto: UpdateModuleDto) {
    const m = await this.prisma.module.findUnique({ where: { key } });
    if (!m) throw new NotFoundError('Module not found');
    if (m.isCore && (dto.isActive === false || dto.isVisible === false)) {
      throw new ForbiddenError('Core modules are always on.', 'MODULE_LOCKED');
    }
    const updated = await this.prisma.module.update({
      where: { key },
      data: { isActive: dto.isActive, isVisible: dto.isVisible, description: dto.description?.trim() || undefined },
    });
    this.access.invalidateCatalog();
    await this.audit.record({
      action: 'module.catalog_updated',
      entityType: 'module',
      entityId: key,
      metadata: { ...dto },
    });
    return updated;
  }

  async moduleRequests(q: ModuleRequestQueryDto) {
    const { skip, take, page, pageSize } = paging(q);
    const where: Prisma.ModuleRequestWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.companyId ? { companyId: q.companyId } : {}),
      ...(q.moduleKey ? { moduleKey: q.moduleKey } : {}),
      ...(q.search ? { company: { name: { contains: q.search, mode: 'insensitive' } } } : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.moduleRequest.findMany({
        where,
        orderBy: { createdAt: q.order === 'asc' ? 'asc' : 'desc' },
        skip,
        take,
        include: {
          company: { select: { id: true, name: true, status: true } },
          module: { select: { name: true, dependsOn: { select: { dependsOnKey: true } } } },
        },
      }),
      this.prisma.moduleRequest.count({ where }),
    ]);
    const people = await this.prisma.user.findMany({
      where: { id: { in: rows.flatMap((r) => [r.requestedById, r.decidedById]).filter((x): x is string => !!x) } },
      select: { id: true, name: true, email: true },
    });
    const person = (id: string | null) => people.find((p) => p.id === id) ?? null;
    const items = rows.map(({ module, ...r }) => ({
      ...r,
      moduleName: module.name,
      dependsOn: module.dependsOn.map((d) => d.dependsOnKey),
      requestedBy: person(r.requestedById),
      decidedBy: person(r.decidedById),
    }));
    return { items, total, page, pageSize };
  }

  // ───────────── Invitations ─────────────

  async invitationList(q: InvitationQueryDto) {
    const { skip, take, page, pageSize } = paging(q);
    const now = new Date();
    const where: Prisma.InvitationWhereInput = {
      ...(q.kind ? { kind: q.kind } : {}),
      ...(q.state === 'EXPIRED'
        ? { status: 'PENDING', expiresAt: { lte: now } }
        : q.state === 'PENDING'
          ? { status: 'PENDING', expiresAt: { gt: now } }
          : q.state
            ? { status: q.state }
            : {}),
      ...(q.search
        ? {
            OR: [
              { email: { contains: q.search, mode: 'insensitive' } },
              { name: { contains: q.search, mode: 'insensitive' } },
              { company: { name: { contains: q.search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };
    const [ids, total] = await Promise.all([
      this.prisma.invitation.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take, select: { id: true } }),
      this.prisma.invitation.count({ where }),
    ]);
    const items = await this.invitations.list({ id: { in: ids.map((i) => i.id) } });
    return { items, total, page, pageSize };
  }

  companyInvitations(companyId: string) {
    return this.invitations.list({ companyId });
  }

  // ───────────── Super Admin accounts ─────────────

  admins() {
    return this.prisma.user.findMany({
      where: { isSuperAdmin: true },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        name: true,
        email: true,
        status: true,
        emailVerifiedAt: true,
        lastLoginAt: true,
        createdAt: true,
      },
    });
  }

  async addAdmin(name: string, emailInput: string) {
    const email = normalizeEmail(emailInput);
    if (await this.prisma.user.findUnique({ where: { email } })) {
      throw new ConflictError('This email address already has a NeuraOps account.', {
        email: 'Already has an account',
      });
    }
    const user = await this.prisma.user.create({
      data: { email, name: name.trim(), isSuperAdmin: true, status: 'PENDING' },
    });
    await this.audit.record({
      action: 'platform.admin_added',
      entityType: 'user',
      entityId: user.id,
      metadata: { email },
    });
    await this.auth.sendVerification(user);
    return { id: user.id, name: user.name, email: user.email, status: user.status };
  }

  async setAdminActive(session: AuthSession, id: string, active: boolean) {
    if (id === session.userId) throw new ForbiddenError('You cannot change your own account here.', 'SELF_CHANGE');
    const user = await this.prisma.user.findFirst({ where: { id, isSuperAdmin: true } });
    if (!user) throw new NotFoundError('Super Admin not found');
    if (!active) {
      const others = await this.prisma.user.count({ where: { isSuperAdmin: true, status: 'ACTIVE', id: { not: id } } });
      if (!others)
        throw new CodedError(HttpStatus.CONFLICT, 'At least one Super Admin must stay active.', 'LAST_ADMIN');
    }
    await this.prisma.transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: { status: active ? (user.emailVerifiedAt ? 'ACTIVE' : 'PENDING') : 'SUSPENDED' },
      });
      if (!active) await this.auth.revokeAllSessions(id, tx);
      await this.audit.record(
        { action: active ? 'platform.admin_activated' : 'platform.admin_suspended', entityType: 'user', entityId: id },
        tx,
      );
    });
    return this.admins();
  }

  // ───────────── Emails ─────────────

  async emails(q: EmailQueryDto) {
    const { skip, take, page, pageSize } = paging(q);
    const where: Prisma.EmailMessageWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(q.search
        ? { OR: [{ toEmail: { contains: q.search, mode: 'insensitive' } }, { template: { contains: q.search } }] }
        : {}),
    };
    const [rows, total] = await Promise.all([
      this.prisma.emailMessage.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
        select: {
          id: true,
          template: true,
          toEmail: true,
          subject: true,
          status: true,
          attempts: true,
          lastError: true,
          sentAt: true,
          deliveredAt: true,
          createdAt: true,
          relatedType: true,
          relatedId: true,
          payload: true,
          company: { select: { id: true, name: true } },
        },
      }),
      this.prisma.emailMessage.count({ where }),
    ]);
    return {
      items: rows.map(({ payload, ...r }) => ({ ...r, retryable: r.status === 'FAILED' && payload !== null })),
      total,
      page,
      pageSize,
      transport: this.email.transportName,
    };
  }

  async retryEmail(id: string) {
    const row = await this.prisma.emailMessage.findUnique({ where: { id } });
    if (!row) throw new NotFoundError('Email not found');
    if (row.status !== 'FAILED')
      throw new CodedError(HttpStatus.CONFLICT, 'Only failed emails can be retried.', 'INVALID_TRANSITION');
    if (row.payload === null) {
      throw new CodedError(
        HttpStatus.CONFLICT,
        'This email contained a one-time link. Resend the invitation or ask the user to request a new link.',
        'NOT_RETRYABLE',
      );
    }
    await this.audit.record({ action: 'email.retried', entityType: 'email', entityId: id, companyId: row.companyId });
    return deliveryView(await this.email.retry(id));
  }

  companyModuleKey(key: string): ModuleKey {
    return key as ModuleKey;
  }
}
