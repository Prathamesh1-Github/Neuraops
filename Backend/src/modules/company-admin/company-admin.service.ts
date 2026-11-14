import { HttpStatus, Injectable } from '@nestjs/common';
import type { AuthSession } from '../../common/auth/session';
import {
  BadRequestError,
  CodedError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationFailedError,
} from '../../common/errors/app-errors';
import { PrismaService } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';
import { AccessService } from '../access/access.service';
import { MODULES, PERMISSIONS, PERMISSION_KEYS, type ModuleKey } from '../access/catalog';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { CompanyLifecycleService, missingProfileFields } from '../companies/company-lifecycle.service';
import { EntitlementsService } from '../entitlements/entitlements.service';
import { InvitationsService } from '../invitations/invitations.service';
import type { CompanySettingsDto, InviteEmployeeDto, RoleDto, UpdateEmployeeDto } from './company-admin.dto';

const SETTINGS_SELECT = {
  id: true,
  name: true,
  legalName: true,
  email: true,
  phone: true,
  gstin: true,
  pan: true,
  address: true,
  city: true,
  state: true,
  country: true,
  postalCode: true,
  industry: true,
  logo: true,
  status: true,
  statusReason: true,
  financialYearStartMonth: true,
  currency: true,
  gstRegistered: true,
  defaultGstRate: true,
  invoicePrefix: true,
  invoiceNumberPadding: true,
  invoiceYearBasis: true,
  invoiceTerms: true,
  preferences: true,
  onboardingCompletedAt: true,
  activatedAt: true,
  createdAt: true,
} satisfies Prisma.CompanySelect;

const blank = (v: string | undefined) => (v === undefined ? undefined : v.trim() || null);

/**
 * Company administration for the signed-in Company Admin. The company is always the one of the session —
 * never an id from the request — and every lookup by id is filtered by it, so another company's records
 * answer 404.
 */
@Injectable()
export class CompanyAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly auth: AuthService,
    private readonly invitations: InvitationsService,
    private readonly entitlements: EntitlementsService,
    private readonly lifecycle: CompanyLifecycleService,
  ) {}

  // ───────────── Profile & settings ─────────────

  getSettings(companyId: string) {
    return this.prisma.company.findUniqueOrThrow({ where: { id: companyId }, select: SETTINGS_SELECT });
  }

  async updateSettings(companyId: string, dto: CompanySettingsDto) {
    const data: Prisma.CompanyUpdateInput = {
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
      logo: dto.logo === undefined ? undefined : dto.logo || null,
      financialYearStartMonth: dto.financialYearStartMonth,
      currency: dto.currency,
      gstRegistered: dto.gstRegistered,
      defaultGstRate: dto.defaultGstRate,
      invoicePrefix: dto.invoicePrefix,
      invoiceNumberPadding: dto.invoiceNumberPadding,
      invoiceYearBasis: dto.invoiceYearBasis,
      invoiceTerms: blank(dto.invoiceTerms),
      preferences: dto.preferences as Prisma.InputJsonValue | undefined,
    };
    const changed = Object.entries(data)
      .filter(([, v]) => v !== undefined)
      .map(([k]) => k);
    const updated = await this.prisma.company.update({ where: { id: companyId }, data, select: SETTINGS_SELECT });
    await this.audit.record({
      action: 'company.settings_updated',
      entityType: 'company',
      entityId: companyId,
      companyId,
      metadata: { fields: changed },
    });
    return updated;
  }

  // ───────────── Onboarding ─────────────

  async onboarding(companyId: string) {
    const [company, requests, approved] = await Promise.all([
      this.prisma.company.findUniqueOrThrow({ where: { id: companyId } }),
      this.prisma.companyModule.count({
        where: { companyId, status: { in: ['PENDING', 'APPROVED'] }, module: { isCore: false } },
      }),
      this.prisma.companyModule.count({ where: { companyId, status: 'APPROVED', module: { isCore: false } } }),
    ]);
    const missing = missingProfileFields(company);
    return {
      status: company.status,
      completedAt: company.onboardingCompletedAt,
      steps: [
        { key: 'account', title: 'Accept the invitation', done: true },
        { key: 'profile', title: 'Complete the company profile', done: missing.length === 0, missing },
        { key: 'modules', title: 'Request the modules you need', done: requests > 0 },
        { key: 'submit', title: 'Submit for review', done: !!company.onboardingCompletedAt },
        { key: 'approval', title: 'NeuraOps approves at least one module', done: approved > 0 },
      ],
    };
  }

  async completeOnboarding(companyId: string) {
    const company = await this.prisma.company.findUniqueOrThrow({ where: { id: companyId } });
    if (company.status !== 'ONBOARDING') {
      throw new CodedError(HttpStatus.CONFLICT, 'Onboarding is already complete.', 'INVALID_TRANSITION');
    }
    const missing = missingProfileFields(company);
    if (missing.length) {
      throw new ValidationFailedError(Object.fromEntries(missing.map((f) => [f, 'Required to finish onboarding'])));
    }
    const requested = await this.prisma.companyModule.count({
      where: { companyId, status: { in: ['PENDING', 'APPROVED'] }, module: { isCore: false } },
    });
    if (!requested)
      throw new BadRequestError('Request at least one module first.', { modules: 'Request at least one module' });
    await this.prisma.company.update({
      where: { id: companyId },
      data: { onboardingCompletedAt: company.onboardingCompletedAt ?? new Date() },
    });
    await this.audit.record({
      action: 'company.onboarding_completed',
      entityType: 'company',
      entityId: companyId,
      companyId,
    });
    const activated = await this.lifecycle.activateIfReady(companyId);
    return { ...(await this.onboarding(companyId)), activated };
  }

  // ───────────── Modules ─────────────

  async modules(companyId: string) {
    const company = await this.prisma.company.findUniqueOrThrow({ where: { id: companyId }, select: { status: true } });
    const [views, catalog, pending] = await Promise.all([
      this.access.companyModules(companyId, company.status),
      this.access.catalogModules(),
      this.prisma.moduleRequest.findMany({
        where: { companyId, status: 'PENDING' },
        select: { id: true, moduleKey: true, createdAt: true, reason: true },
      }),
    ]);
    const pendingBy = new Map(pending.map((p) => [p.moduleKey, p]));
    return catalog
      .filter((m) => m.isVisible && m.isImplemented)
      .map((m) => ({ ...views.get(m.key)!, description: m.description, pendingRequest: pendingBy.get(m.key) ?? null }));
  }

  async moduleRequests(companyId: string) {
    return this.prisma.moduleRequest.findMany({
      where: { companyId },
      orderBy: { createdAt: 'desc' },
      take: 200,
      // internalNote is platform-only.
      select: {
        id: true,
        moduleKey: true,
        batchId: true,
        status: true,
        reason: true,
        decisionNote: true,
        createdAt: true,
        decidedAt: true,
      },
    });
  }

  requestModules(session: AuthSession, moduleKeys: ModuleKey[], reason: string | undefined) {
    return this.entitlements.request(session.company!.companyId, moduleKeys, reason ?? null, {
      id: session.userId,
      name: session.name,
    });
  }

  cancelModuleRequest(companyId: string, id: string) {
    return this.entitlements.cancel(companyId, id);
  }

  // ───────────── Roles & permissions ─────────────

  permissionCatalog() {
    return MODULES.map((m) => ({
      module: { key: m.key, name: m.name, category: m.category },
      permissions: PERMISSIONS.filter((p) => p.moduleKey === m.key).map((p) => ({
        key: p.key,
        action: p.action,
        name: p.name,
        description: p.description,
      })),
    }));
  }

  async roles(companyId: string) {
    const rows = await this.prisma.role.findMany({
      where: { companyId },
      include: {
        permissions: { select: { permissionKey: true } },
        _count: { select: { memberships: { where: { status: 'ACTIVE' } } } },
      },
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
    });
    return rows.map((r) => ({
      id: r.id,
      key: r.key,
      name: r.name,
      description: r.description,
      isSystem: r.isSystem,
      editable: r.key !== 'COMPANY_ADMIN',
      permissions: r.permissions.map((p) => p.permissionKey).sort(),
      members: r._count.memberships,
    }));
  }

  /** You can only hand out permissions you hold yourself. */
  private assertGrantable(session: AuthSession, permissions: string[]): void {
    const unknown = permissions.filter((p) => !PERMISSION_KEYS.has(p));
    if (unknown.length) throw new ValidationFailedError({ permissions: `Unknown permission: ${unknown.join(', ')}` });
    const mine = new Set(session.company!.rolePermissions);
    const beyond = permissions.filter((p) => !mine.has(p));
    if (beyond.length) {
      throw new ForbiddenError(
        `You cannot grant permissions you do not have: ${beyond.join(', ')}`,
        'PRIVILEGE_ESCALATION',
      );
    }
  }

  async createRole(session: AuthSession, dto: RoleDto) {
    const companyId = session.company!.companyId;
    if (!dto.name?.trim()) throw new ValidationFailedError({ name: 'Role name is required' });
    const permissions = [...new Set(dto.permissions ?? [])];
    this.assertGrantable(session, permissions);
    try {
      const role = await this.prisma.transaction(async (tx) => {
        const r = await tx.role.create({
          data: {
            companyId,
            name: dto.name!.trim(),
            description: dto.description?.trim() || null,
            permissions: { create: permissions.map((permissionKey) => ({ permissionKey })) },
          },
        });
        await this.audit.record(
          {
            action: 'role.created',
            entityType: 'role',
            entityId: r.id,
            companyId,
            metadata: { name: r.name, permissions },
          },
          tx,
        );
        return r;
      });
      return (await this.roles(companyId)).find((r) => r.id === role.id);
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002')
        throw new ConflictError('A role with this name already exists', { name: 'Already used' });
      throw e;
    }
  }

  async updateRole(session: AuthSession, id: string, dto: RoleDto) {
    const companyId = session.company!.companyId;
    const role = await this.prisma.role.findFirst({ where: { id, companyId }, include: { permissions: true } });
    if (!role) throw new NotFoundError('Role not found');
    if (role.key === 'COMPANY_ADMIN')
      throw new ForbiddenError('The Company Admin role always has every permission.', 'ROLE_LOCKED');
    if (role.isSystem && dto.name !== undefined && dto.name.trim() !== role.name) {
      throw new ValidationFailedError({ name: 'System roles cannot be renamed' });
    }
    const before = role.permissions.map((p) => p.permissionKey);
    const permissions = dto.permissions ? [...new Set(dto.permissions)] : undefined;
    if (permissions) {
      // Only check what changes: removing a permission you lack is fine, adding one is not.
      this.assertGrantable(
        session,
        permissions.filter((p) => !before.includes(p)),
      );
    }
    await this.prisma.transaction(async (tx) => {
      await tx.role.update({
        where: { id: role.id },
        data: {
          name: dto.name?.trim() || undefined,
          description: dto.description === undefined ? undefined : dto.description.trim() || null,
        },
      });
      if (permissions) {
        await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
        if (permissions.length)
          await tx.rolePermission.createMany({
            data: permissions.map((permissionKey) => ({ roleId: role.id, permissionKey })),
          });
      }
      await this.audit.record(
        {
          action: 'role.updated',
          entityType: 'role',
          entityId: role.id,
          companyId,
          metadata: permissions
            ? {
                added: permissions.filter((p) => !before.includes(p)),
                removed: before.filter((p) => !permissions.includes(p)),
              }
            : { name: dto.name },
        },
        tx,
      );
    });
    return (await this.roles(companyId)).find((r) => r.id === role.id);
  }

  async deleteRole(companyId: string, id: string) {
    const role = await this.prisma.role.findFirst({
      where: { id, companyId },
      include: { _count: { select: { memberships: true, invitations: { where: { status: 'PENDING' } } } } },
    });
    if (!role) throw new NotFoundError('Role not found');
    if (role.isSystem) throw new ForbiddenError('System roles cannot be deleted.', 'ROLE_LOCKED');
    if (role._count.memberships || role._count.invitations) {
      throw new BadRequestError('Move the employees and pending invitations of this role to another role first.');
    }
    await this.prisma.role.delete({ where: { id: role.id } });
    await this.audit.record({
      action: 'role.deleted',
      entityType: 'role',
      entityId: role.id,
      companyId,
      metadata: { name: role.name },
    });
    return { message: 'Role deleted' };
  }

  // ───────────── Employees ─────────────

  async employees(companyId: string) {
    const rows = await this.prisma.companyMembership.findMany({
      where: { companyId },
      include: {
        user: { select: { id: true, email: true, name: true, phone: true, status: true, lastLoginAt: true } },
        role: { select: { id: true, name: true, key: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((m) => ({
      id: m.id,
      userId: m.user.id,
      name: m.user.name,
      email: m.user.email,
      phone: m.user.phone,
      jobTitle: m.jobTitle,
      role: m.role,
      status: m.status,
      accountStatus: m.user.status,
      lastLoginAt: m.user.lastLoginAt,
      joinedAt: m.createdAt,
      deactivatedAt: m.deactivatedAt,
    }));
  }

  private async membership(companyId: string, id: string) {
    const m = await this.prisma.companyMembership.findFirst({
      where: { id, companyId },
      include: { role: true, user: true },
    });
    if (!m) throw new NotFoundError('Employee not found');
    return m;
  }

  private async assertNotLastAdmin(companyId: string, membershipId: string): Promise<void> {
    const admins = await this.prisma.companyMembership.count({
      where: { companyId, status: 'ACTIVE', role: { key: 'COMPANY_ADMIN' }, id: { not: membershipId } },
    });
    if (!admins)
      throw new CodedError(HttpStatus.CONFLICT, 'The company needs at least one active Company Admin.', 'LAST_ADMIN');
  }

  async updateEmployee(session: AuthSession, id: string, dto: UpdateEmployeeDto) {
    const companyId = session.company!.companyId;
    const m = await this.membership(companyId, id);
    const roleChange = dto.roleId && dto.roleId !== m.roleId;
    if (roleChange) {
      if (m.id === session.membershipId) throw new ForbiddenError('You cannot change your own role.', 'SELF_CHANGE');
      if (!session.company!.permissions.has('employees.roles') && !session.company!.permissions.has('employees.edit')) {
        throw new ForbiddenError('You cannot change roles.', 'PERMISSION_DENIED');
      }
      const role = await this.prisma.role.findFirst({
        where: { id: dto.roleId, companyId },
        include: { permissions: true },
      });
      if (!role) throw new ValidationFailedError({ roleId: 'Choose a role of this company' });
      this.assertGrantable(
        session,
        role.permissions.map((p) => p.permissionKey),
      );
      // Changing a Company Admin's role needs the same power as being one.
      if (m.role.key === 'COMPANY_ADMIN') {
        this.assertGrantable(
          session,
          PERMISSIONS.map((p) => p.key),
        );
        await this.assertNotLastAdmin(companyId, m.id);
      }
    }
    await this.prisma.transaction(async (tx) => {
      await tx.user.update({
        where: { id: m.userId },
        data: {
          name: dto.name?.trim() || undefined,
          phone: dto.phone === undefined ? undefined : dto.phone.trim() || null,
        },
      });
      await tx.companyMembership.update({
        where: { id: m.id },
        data: {
          jobTitle: dto.jobTitle === undefined ? undefined : dto.jobTitle.trim() || null,
          ...(roleChange ? { roleId: dto.roleId } : {}),
        },
      });
      await this.audit.record(
        {
          action: roleChange ? 'employee.role_changed' : 'employee.updated',
          entityType: 'membership',
          entityId: m.id,
          companyId,
          metadata: roleChange
            ? { userId: m.userId, fromRoleId: m.roleId, toRoleId: dto.roleId }
            : { userId: m.userId },
        },
        tx,
      );
    });
    return (await this.employees(companyId)).find((e) => e.id === m.id);
  }

  async setEmployeeActive(session: AuthSession, id: string, active: boolean) {
    const companyId = session.company!.companyId;
    const m = await this.membership(companyId, id);
    if (m.id === session.membershipId) throw new ForbiddenError('You cannot deactivate yourself.', 'SELF_CHANGE');
    if (!active && m.role.key === 'COMPANY_ADMIN') await this.assertNotLastAdmin(companyId, m.id);
    if (m.role.key === 'COMPANY_ADMIN')
      this.assertGrantable(
        session,
        PERMISSIONS.map((p) => p.key),
      );
    await this.prisma.transaction(async (tx) => {
      await tx.companyMembership.update({
        where: { id: m.id },
        data: { status: active ? 'ACTIVE' : 'DEACTIVATED', deactivatedAt: active ? null : new Date() },
      });
      // Old access tokens stop working at once (version check); refresh tokens are revoked.
      if (!active) await this.auth.revokeAllSessions(m.userId, tx);
      await this.audit.record(
        {
          action: active ? 'employee.activated' : 'employee.deactivated',
          entityType: 'membership',
          entityId: m.id,
          companyId,
          metadata: { userId: m.userId },
        },
        tx,
      );
    });
    return (await this.employees(companyId)).find((e) => e.id === m.id);
  }

  // ───────────── Invitations ─────────────

  invitationList(companyId: string) {
    return this.invitations.list({ companyId });
  }

  async invite(session: AuthSession, dto: InviteEmployeeDto) {
    const companyId = session.company!.companyId;
    const role = await this.prisma.role.findFirst({
      where: { id: dto.roleId, companyId },
      include: { permissions: true },
    });
    if (!role) throw new ValidationFailedError({ roleId: 'Choose a role of this company' });
    this.assertGrantable(
      session,
      role.permissions.map((p) => p.permissionKey),
    );
    return this.invitations.create({
      kind: 'EMPLOYEE',
      companyId,
      email: dto.email,
      name: dto.name,
      roleId: role.id,
      jobTitle: dto.jobTitle,
      invitedBy: { id: session.userId, name: session.name },
    });
  }

  resendInvitation(session: AuthSession, id: string) {
    return this.invitations.resend(id, session.company!.companyId, { id: session.userId, name: session.name });
  }

  revokeInvitation(session: AuthSession, id: string) {
    return this.invitations.revoke(id, session.company!.companyId, { id: session.userId });
  }
}
