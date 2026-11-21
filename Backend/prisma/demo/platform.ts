/**
 * Platform side of the demo: the Super Admin, and for each company the onboarding as it happens in the
 * app (company created → Company Admin invited and accepts → onboarding → module request → approval →
 * employees invited and accept). Module requests and decisions go through the real EntitlementsService,
 * so entitlement history, activation and audit records are the application's own. No emails are sent.
 */
import { runWithContext, type RequestContext } from '../../src/common/context/request-context';
import { hashPassword, hashToken, randomToken } from '../../src/common/auth/secrets';
import type { PrismaService } from '../../src/database/prisma.service';
import type { User } from '../../src/generated/prisma/client';
import { AccessService } from '../../src/modules/access/access.service';
import type { ModuleKey } from '../../src/modules/access/catalog';
import { ensureSystemRoles } from '../../src/modules/access/roles';
import { AuditService } from '../../src/modules/audit/audit.service';
import { CompanyLifecycleService } from '../../src/modules/companies/company-lifecycle.service';
import type { NotifyService } from '../../src/modules/companies/notify.service';
import { EntitlementsService } from '../../src/modules/entitlements/entitlements.service';
import { day } from './calendar';
import { setClock } from './clock';
import type { Profile } from './profile';

/** An employee as the simulation needs them: who to attribute records to. */
export interface Person {
  userId: string;
  email: string;
  name: string;
  roleKey: string;
}

export interface OnboardedCompany {
  companyId: string;
  people: Map<string, Person>;
  /** Run `fn` as the employee with this email (their id lands on audit records and stock movements). */
  as: <T>(email: string, fn: () => Promise<T>) => Promise<T>;
}

/** Notifications are not sent by the demo. */
const silentNotify = {
  companyAdmins: () => Promise.resolve(),
  superAdmins: () => Promise.resolve(),
  appUrl: process.env.APP_URL ?? 'http://localhost:5173',
} as unknown as NotifyService;

export class Platform {
  private readonly audit: AuditService;
  private readonly access: AccessService;
  private readonly entitlements: EntitlementsService;
  private superAdmin!: User;

  constructor(private readonly prisma: PrismaService) {
    this.audit = new AuditService(prisma);
    this.access = new AccessService(prisma);
    const lifecycle = new CompanyLifecycleService(prisma, this.audit, silentNotify);
    this.entitlements = new EntitlementsService(prisma, this.access, this.audit, silentNotify, lifecycle);
  }

  private asSuperAdmin<T>(fn: () => Promise<T>): Promise<T> {
    const u = this.superAdmin;
    return runWithContext({ scope: 'platform', userId: u.id, email: u.email, role: 'SUPER_ADMIN' }, fn);
  }

  /** Modules and permissions (the API does this when it boots). */
  async syncCatalog(): Promise<void> {
    await runWithContext({ scope: 'system', role: 'SYSTEM' }, () => this.access.syncCatalog());
  }

  async createSuperAdmin(email: string, name: string, password: string, onDay: number): Promise<void> {
    setClock(day(onDay, 10, 5));
    const passwordHash = await hashPassword(password);
    this.superAdmin = await this.prisma.user.create({
      data: {
        email,
        name,
        isSuperAdmin: true,
        status: 'ACTIVE',
        passwordHash,
        emailVerifiedAt: new Date(),
        passwordChangedAt: new Date(),
      },
    });
    await runWithContext({ scope: 'system', role: 'SYSTEM' }, () =>
      this.audit.record({
        action: 'platform.admin_added',
        entityType: 'user',
        entityId: this.superAdmin.id,
        metadata: { email, via: 'bootstrap' },
      }),
    );
  }

  /** Onboard one company and its people. Returns helpers to act as them. */
  async onboard(p: Profile, password: string): Promise<OnboardedCompany> {
    const passwordHash = await hashPassword(password);
    const people = new Map<string, Person>();
    const [adminSpec, ...staff] = p.employees;

    // 1. The Super Admin creates the company and invites its Company Admin.
    setClock(day(p.createdDay, 11, 20));
    const created = await this.asSuperAdmin(async () => {
      const created = await this.prisma.company.create({
        data: {
          ...(p.company as object),
          name: p.company.name,
          email: p.company.email,
          createdById: this.superAdmin.id,
        },
      });
      const roleIds = await this.prisma.$transaction((tx) => ensureSystemRoles(tx, created.id));
      await this.audit.record({
        action: 'company.created',
        entityType: 'company',
        entityId: created.id,
        companyId: created.id,
        metadata: { name: created.name },
      });
      return { company: created, roles: roleIds };
    });
    const company = created.company;
    const roles: Record<string, string> = { ...created.roles };
    const companyId = company.id;
    const adminInvite = await this.invite(
      p,
      companyId,
      adminSpec,
      roles.COMPANY_ADMIN,
      this.superAdmin.id,
      'COMPANY_ADMIN',
    );

    // 2. The Company Admin accepts and finishes onboarding.
    const admin = await this.accept(companyId, adminInvite, adminSpec, passwordHash, day(adminSpec.joinedDay, 9, 40));
    people.set(admin.email, admin);
    await this.prisma.company.update({ where: { id: companyId }, data: { status: 'ONBOARDING' } });
    const asAdmin = <T>(fn: () => Promise<T>) => runWithContext(this.ctx(companyId, admin), fn);

    setClock(day(adminSpec.joinedDay, 10, 15));
    await this.prisma.company.update({ where: { id: companyId }, data: { onboardingCompletedAt: new Date() } });
    await asAdmin(() =>
      this.audit.record({
        action: 'company.onboarding_completed',
        entityType: 'company',
        entityId: companyId,
        companyId,
      }),
    );

    // 3. Module request → Super Admin decision next morning (activates the company).
    setClock(day(adminSpec.joinedDay, 10, 30));
    const extra = p.modules.rejectedThenPending?.module;
    const requested: ModuleKey[] = [...p.modules.approved, ...(extra ? [extra] : [])];
    await asAdmin(() =>
      this.entitlements.request(
        companyId,
        requested,
        'Moving our plant records from Excel and Tally exports to NeuraOps.',
        { id: admin.userId, name: admin.name },
      ),
    );
    const requests = await this.prisma.moduleRequest.findMany({ where: { companyId, status: 'PENDING' } });
    setClock(day(adminSpec.joinedDay + 1, 11, 5));
    await this.asSuperAdmin(() =>
      this.entitlements.decide(
        requests.filter((r) => r.moduleKey !== extra).map((r) => r.id),
        'approve',
        'Approved. Welcome to NeuraOps!',
        'Onboarding call done; plant data templates shared.',
      ),
    );
    if (extra) {
      setClock(day(adminSpec.joinedDay + 1, 11, 9));
      await this.asSuperAdmin(() =>
        this.entitlements.decide(
          requests.filter((r) => r.moduleKey === extra).map((r) => r.id),
          'reject',
          p.modules.rejectedThenPending!.rejectNote,
          'Commercials for the finance add-on pending.',
        ),
      );
    }

    // 4. Custom roles, then employees invited by the admin; each accepts on their joining day.
    for (const r of p.customRoles ?? []) {
      setClock(day(adminSpec.joinedDay + 1, 15, 0));
      const role = await this.prisma.role.create({
        data: {
          companyId,
          name: r.name,
          description: r.description,
          isSystem: false,
          permissions: { create: r.permissions.map((permissionKey) => ({ permissionKey })) },
        },
      });
      roles[r.name] = role.id;
      await asAdmin(() =>
        this.audit.record({
          action: 'role.created',
          entityType: 'role',
          entityId: role.id,
          companyId,
          metadata: { name: r.name, permissions: r.permissions },
        }),
      );
    }
    for (const e of staff) {
      const roleId = roles[e.role];
      if (!roleId) throw new Error(`Unknown role ${e.role} for ${e.email}`);
      setClock(day(e.joinedDay - 1, 16, 10 + staff.indexOf(e)));
      const inv = await asAdmin(() => this.invite(p, companyId, e, roleId, admin.userId, 'EMPLOYEE'));
      const person = await this.accept(companyId, inv, e, passwordHash, day(e.joinedDay, 9, 30 + staff.indexOf(e) * 3));
      people.set(person.email, person);
    }

    return {
      companyId,
      people,
      as: (email, fn) => {
        const who = people.get(email);
        if (!who) throw new Error(`No employee ${email}`);
        return runWithContext(this.ctx(companyId, who), fn);
      },
    };
  }

  /** Things that happen late in the period: someone leaves, a module is re-requested, a new invite. */
  async lateEvents(p: Profile, c: OnboardedCompany): Promise<void> {
    const admin = c.people.get(p.actors.admin)!;
    for (const e of p.employees.filter((x) => x.leftDay !== undefined)) {
      setClock(day(e.leftDay!, 18, 10));
      const who = c.people.get(e.email)!;
      const m = await this.prisma.companyMembership.findFirstOrThrow({ where: { userId: who.userId } });
      await this.prisma.companyMembership.update({
        where: { id: m.id },
        data: { status: 'DEACTIVATED', deactivatedAt: new Date() },
      });
      await this.prisma.user.update({ where: { id: who.userId }, data: { tokenVersion: { increment: 1 } } });
      await c.as(admin.email, () =>
        this.audit.record({
          action: 'employee.deactivated',
          entityType: 'membership',
          entityId: m.id,
          companyId: c.companyId,
          metadata: { userId: who.userId },
        }),
      );
    }
    const again = p.modules.rejectedThenPending;
    if (again) {
      setClock(day(again.day, 12, 40));
      await c.as(admin.email, () =>
        this.entitlements.request(c.companyId, [again.module], again.reason, { id: admin.userId, name: admin.name }),
      );
    }
    if (p.pendingInvite) {
      const roles = await this.prisma.role.findMany({ where: { companyId: c.companyId } });
      const role = roles.find((r) => r.key === p.pendingInvite!.role)!;
      setClock(day(p.pendingInvite.day, 15, 25));
      await c.as(admin.email, () => this.invite(p, c.companyId, p.pendingInvite!, role.id, admin.userId, 'EMPLOYEE'));
    }
  }

  /** Recent sign-ins, so the user lists don't all say "never". */
  async lastLogins(c: OnboardedCompany, p: Profile): Promise<void> {
    for (const e of p.employees) {
      if (e.leftDay !== undefined) continue;
      const who = c.people.get(e.email)!;
      const at = day(-(e.email.length % 3), 9 + (e.name.length % 3), (e.name.length * 7) % 60);
      await this.prisma.user.update({
        where: { id: who.userId },
        data: { lastLoginAt: at > new Date() ? day(-1, 18) : at },
      });
    }
  }

  async superAdminLastLogin(): Promise<void> {
    await this.prisma.user.update({ where: { id: this.superAdmin.id }, data: { lastLoginAt: day(-1, 17, 45) } });
  }

  private ctx(companyId: string, who: Person): RequestContext {
    return { scope: 'company', companyId, userId: who.userId, email: who.email, role: who.roleKey };
  }

  private async invite(
    p: Profile,
    companyId: string,
    e: { name: string; email: string; jobTitle: string },
    roleId: string,
    invitedById: string,
    kind: 'COMPANY_ADMIN' | 'EMPLOYEE',
  ) {
    const inv = await this.prisma.invitation.create({
      data: {
        kind,
        companyId,
        email: e.email,
        name: e.name,
        roleId,
        jobTitle: e.jobTitle,
        tokenHash: hashToken(randomToken()),
        expiresAt: new Date(Date.now() + 7 * 86_400_000),
        invitedById,
        sendCount: 1,
        lastSentAt: new Date(),
      },
      include: { role: true },
    });
    const audit = () =>
      this.audit.record({
        action: kind === 'COMPANY_ADMIN' ? 'company.admin_invited' : 'employee.invited',
        entityType: 'invitation',
        entityId: inv.id,
        companyId,
        metadata: { email: e.email, roleId, company: p.company.name },
      });
    if (kind === 'COMPANY_ADMIN') await this.asSuperAdmin(audit);
    else await audit();
    return inv;
  }

  private async accept(
    companyId: string,
    inv: {
      id: string;
      roleId: string;
      kind: string;
      invitedById: string | null;
      role: { key: string | null; name: string };
    },
    e: { name: string; email: string; jobTitle: string; phone: string },
    passwordHash: string,
    at: Date,
  ): Promise<Person> {
    setClock(at);
    const user = await this.prisma.user.create({
      data: {
        email: e.email,
        name: e.name,
        phone: e.phone || null,
        passwordHash,
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        passwordChangedAt: new Date(),
      },
    });
    await this.prisma.companyMembership.create({
      data: { companyId, userId: user.id, roleId: inv.roleId, jobTitle: e.jobTitle, invitedById: inv.invitedById },
    });
    await this.prisma.invitation.update({
      where: { id: inv.id },
      data: { status: 'ACCEPTED', acceptedAt: new Date(), acceptedUserId: user.id },
    });
    const roleKey = inv.role.key ?? inv.role.name;
    await this.audit.record({
      action: 'invitation.accepted',
      entityType: 'invitation',
      entityId: inv.id,
      companyId,
      actor: { id: user.id, email: user.email, role: inv.role.key ?? 'EMPLOYEE' },
      metadata: { kind: inv.kind, roleId: inv.roleId },
    });
    return { userId: user.id, email: user.email, name: user.name, roleKey };
  }
}
