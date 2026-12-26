import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { ensureSystemRoles } from './roles';
import type { CompanyStatus, EntitlementStatus } from '../../generated/prisma/client';
import { MODULES, PERMISSIONS, SYSTEM_ROLES, moduleOfPermission, type ModuleKey } from './catalog';

export interface CatalogModule {
  key: ModuleKey;
  name: string;
  description: string;
  category: string;
  icon: string;
  displayOrder: number;
  isActive: boolean;
  isVisible: boolean;
  isImplemented: boolean;
  isCore: boolean;
  dependsOn: ModuleKey[];
}

export interface ModuleAccessView {
  key: ModuleKey;
  name: string;
  category: string;
  icon: string;
  isCore: boolean;
  /** Globally available (Super Admin can switch a module off for everyone). */
  isActive: boolean;
  isVisible: boolean;
  /** The company's entitlement. Core modules are always APPROVED. */
  status: EntitlementStatus;
  statusReason: string | null;
  dependsOn: ModuleKey[];
  /** Dependencies that are not usable right now (so this module is not usable either). */
  blockedBy: ModuleKey[];
  /** ACTIVE company + active module + APPROVED entitlement + every dependency usable. */
  effective: boolean;
}

export interface CompanyAccess {
  companyId: string;
  companyName: string;
  companyStatus: CompanyStatus;
  roleId: string;
  roleKey: string | null;
  roleName: string;
  /** Permissions on the role, whether or not the module is enabled. */
  rolePermissions: string[];
  /** Permissions the user can use right now. */
  permissions: Set<string>;
  modules: Map<ModuleKey, ModuleAccessView>;
}

const CATALOG_TTL_MS = 10_000;

/**
 * Computes what a company and a user may use:
 * `ACTIVE COMPANY + ACTIVE MODULE + APPROVED ENTITLEMENT (+ dependencies) + USER PERMISSION`.
 * Runs on every authenticated request (no long-lived cache), so suspensions apply immediately.
 */
@Injectable()
export class AccessService implements OnModuleInit {
  private readonly logger = new Logger(AccessService.name);
  private catalog: { at: number; modules: CatalogModule[] } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  /** Keep the `modules` / `permissions` tables in step with catalog.ts (never overrides Super Admin switches). */
  async onModuleInit(): Promise<void> {
    await this.syncCatalog();
  }

  /**
   * Writes only what differs. Usually that is nothing, so a start costs a few reads however far away the database is,
   * and two instances starting together do not conflict.
   */
  async syncCatalog(): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const storedModules = new Map((await tx.module.findMany()).map((m) => [m.key, m]));
      for (const [i, m] of MODULES.entries()) {
        const stored = storedModules.get(m.key);
        if (
          stored?.isImplemented &&
          stored.name === m.name &&
          stored.category === m.category &&
          stored.icon === m.icon &&
          stored.isCore === m.core
        )
          continue;
        await tx.module.upsert({
          where: { key: m.key },
          create: {
            key: m.key,
            name: m.name,
            description: m.description,
            category: m.category,
            icon: m.icon,
            displayOrder: i * 10,
            isCore: m.core,
          },
          update: { name: m.name, category: m.category, icon: m.icon, isCore: m.core, isImplemented: true },
        });
      }
      const dependencies = MODULES.flatMap((m) => m.dependsOn.map((d) => ({ moduleKey: m.key, dependsOnKey: d })));
      const pair = (d: { moduleKey: string; dependsOnKey: string }) => `${d.moduleKey}:${d.dependsOnKey}`;
      const storedPairs = new Set((await tx.moduleDependency.findMany()).map(pair));
      if (storedPairs.size !== dependencies.length || !dependencies.every((d) => storedPairs.has(pair(d)))) {
        await tx.moduleDependency.deleteMany({});
        await tx.moduleDependency.createMany({ data: dependencies });
      }
      const known = new Map((await tx.permission.findMany()).map((p) => [p.key, p]));
      for (const p of PERMISSIONS) {
        const stored = known.get(p.key);
        if (
          stored?.moduleKey === p.moduleKey &&
          stored.action === p.action &&
          stored.name === p.name &&
          stored.description === p.description &&
          stored.position === p.position
        )
          continue;
        await tx.permission.upsert({
          where: { key: p.key },
          create: p,
          update: {
            moduleKey: p.moduleKey,
            action: p.action,
            name: p.name,
            description: p.description,
            position: p.position,
          },
        });
      }
      // A permission introduced by this release goes to the existing system roles whose definition has it,
      // once. Later changes made by a Company Admin are never overridden: known permissions are skipped.
      const added = new Set(PERMISSIONS.filter((p) => !known.has(p.key)).map((p) => p.key));
      if (added.size) {
        for (const def of SYSTEM_ROLES) {
          const grant = def.permissions.filter((p) => added.has(p));
          if (!grant.length) continue;
          const roles = await tx.role.findMany({ where: { key: def.key }, select: { id: true } });
          if (!roles.length) continue;
          const held = await tx.rolePermission.findMany({
            where: { roleId: { in: roles.map((r) => r.id) }, permissionKey: { in: grant } },
          });
          const has = new Set(held.map((h) => `${h.roleId}:${h.permissionKey}`));
          const missing = roles
            .flatMap((r) => grant.map((permissionKey) => ({ roleId: r.id, permissionKey })))
            .filter((g) => !has.has(`${g.roleId}:${g.permissionKey}`));
          const count = missing.length ? (await tx.rolePermission.createMany({ data: missing })).count : 0;
          if (count) this.logger.log(`Granted ${grant.join(', ')} to ${roles.length} existing ${def.name} role(s)`);
        }
      }
      // A system role introduced by this release (e.g. Maintenance, owner decision D10) is created in every
      // existing company once, with its catalogue permissions. Existing roles are never changed here.
      const companies = await tx.company.findMany({ select: { id: true } });
      let created = 0;
      for (const c of companies) {
        const have = new Set(
          (await tx.role.findMany({ where: { companyId: c.id, isSystem: true }, select: { key: true } })).map(
            (r) => r.key,
          ),
        );
        if (SYSTEM_ROLES.every((r) => have.has(r.key))) continue;
        await ensureSystemRoles(tx, c.id);
        created += SYSTEM_ROLES.filter((r) => !have.has(r.key)).length;
      }
      if (created) this.logger.log(`Created ${created} new system role(s) in existing companies`);
      const current = new Set<string>(PERMISSIONS.map((p) => p.key));
      if ([...known.keys()].some((key) => !current.has(key))) {
        const removed = await tx.permission.deleteMany({ where: { key: { notIn: [...current] } } });
        this.logger.warn(`Removed ${removed.count} permission(s) no longer in the catalogue`);
      }
      const implemented = new Set<string>(MODULES.map((m) => m.key));
      if ([...storedModules.values()].some((m) => m.isImplemented && !implemented.has(m.key))) {
        await tx.module.updateMany({ where: { key: { notIn: [...implemented] } }, data: { isImplemented: false } });
      }
    });
    this.invalidateCatalog();
  }

  invalidateCatalog(): void {
    this.catalog = null;
  }

  async catalogModules(): Promise<CatalogModule[]> {
    if (this.catalog && Date.now() - this.catalog.at < CATALOG_TTL_MS) return this.catalog.modules;
    const rows = await this.prisma.module.findMany({ include: { dependsOn: true }, orderBy: { displayOrder: 'asc' } });
    const modules = rows.map((r) => ({
      key: r.key as ModuleKey,
      name: r.name,
      description: r.description,
      category: r.category,
      icon: r.icon,
      displayOrder: r.displayOrder,
      isActive: r.isActive,
      isVisible: r.isVisible,
      isImplemented: r.isImplemented,
      isCore: r.isCore,
      dependsOn: r.dependsOn.map((d) => d.dependsOnKey as ModuleKey),
    }));
    this.catalog = { at: Date.now(), modules };
    return modules;
  }

  /** Module views for a company (status, dependencies, whether usable). */
  async companyModules(companyId: string, companyStatus: CompanyStatus): Promise<Map<ModuleKey, ModuleAccessView>> {
    const [catalog, rows] = await Promise.all([
      this.catalogModules(),
      this.prisma.companyModule.findMany({ where: { companyId } }),
    ]);
    return computeModuleAccess(catalog, rows, companyStatus);
  }

  /** Full access of a member: their role's permissions intersected with the company's usable modules. */
  async companyAccess(params: {
    companyId: string;
    companyName: string;
    companyStatus: CompanyStatus;
    role: { id: string; key: string | null; name: string; permissions: Array<{ permissionKey: string }> };
  }): Promise<CompanyAccess> {
    const modules = await this.companyModules(params.companyId, params.companyStatus);
    const rolePermissions = params.role.permissions.map((p) => p.permissionKey);
    const permissions = new Set(rolePermissions.filter((p) => modules.get(moduleOfPermission(p))?.effective === true));
    return {
      companyId: params.companyId,
      companyName: params.companyName,
      companyStatus: params.companyStatus,
      roleId: params.role.id,
      roleKey: params.role.key,
      roleName: params.role.name,
      rolePermissions,
      permissions,
      modules,
    };
  }
}

/** Pure computation, unit-tested: which modules a company can use. */
export function computeModuleAccess(
  catalog: CatalogModule[],
  entitlements: Array<{ moduleKey: string; status: EntitlementStatus; statusReason: string | null }>,
  companyStatus: CompanyStatus,
): Map<ModuleKey, ModuleAccessView> {
  const byKey = new Map(catalog.map((m) => [m.key, m]));
  const ent = new Map(entitlements.map((e) => [e.moduleKey, e]));
  const statusOf = (m: CatalogModule): EntitlementStatus =>
    m.isCore ? 'APPROVED' : (ent.get(m.key)?.status ?? 'NOT_REQUESTED');
  // ONBOARDING companies can only use core modules (settings, employees, dashboard shell).
  const companyUsable = (m: CatalogModule) =>
    companyStatus === 'ACTIVE' || (companyStatus === 'ONBOARDING' && m.isCore);

  const memo = new Map<ModuleKey, boolean>();
  const usable = (key: ModuleKey, seen: Set<ModuleKey>): boolean => {
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    const m = byKey.get(key);
    if (!m || seen.has(key)) return false;
    seen.add(key);
    const ok =
      m.isActive &&
      m.isImplemented &&
      companyUsable(m) &&
      statusOf(m) === 'APPROVED' &&
      m.dependsOn.every((d) => usable(d, seen));
    memo.set(key, ok);
    return ok;
  };

  const out = new Map<ModuleKey, ModuleAccessView>();
  for (const m of catalog) {
    out.set(m.key, {
      key: m.key,
      name: m.name,
      category: m.category,
      icon: m.icon,
      isCore: m.isCore,
      isActive: m.isActive,
      isVisible: m.isVisible,
      status: statusOf(m),
      statusReason: m.isCore ? null : (ent.get(m.key)?.statusReason ?? null),
      dependsOn: m.dependsOn,
      blockedBy: m.dependsOn.filter((d) => !usable(d, new Set())),
      effective: usable(m.key, new Set()),
    });
  }
  return out;
}
