import { computeModuleAccess, type CatalogModule } from './access.service';
import { MODULES, PERMISSIONS, SYSTEM_ROLES, PERMISSION_KEYS } from './catalog';

const catalog: CatalogModule[] = MODULES.map((m, i) => ({
  key: m.key,
  name: m.name,
  description: m.description,
  category: m.category,
  icon: m.icon,
  displayOrder: i,
  isActive: true,
  isVisible: true,
  isImplemented: true,
  isCore: m.core,
  dependsOn: m.dependsOn,
  release: { status: 'RELEASE_READY' as const, available: true, approved: false, planned: null },
}));

const approved = (...keys: string[]) =>
  keys.map((moduleKey) => ({ moduleKey, status: 'APPROVED' as const, statusReason: null }));

describe('computeModuleAccess', () => {
  it('only APPROVED modules of an ACTIVE company are usable; core modules always are', () => {
    const m = computeModuleAccess(catalog, approved('customers'), 'ACTIVE');
    expect(m.get('customers')?.effective).toBe(true);
    expect(m.get('finance')?.effective).toBe(false);
    expect(m.get('finance')?.status).toBe('NOT_REQUESTED');
    expect(m.get('settings')?.effective).toBe(true);
  });

  it.each(['PENDING', 'REJECTED', 'SUSPENDED', 'REVOKED'] as const)('%s is not usable', (status) => {
    const m = computeModuleAccess(catalog, [{ moduleKey: 'finance', status, statusReason: 'x' }], 'ACTIVE');
    expect(m.get('finance')?.effective).toBe(false);
    expect(m.get('finance')?.statusReason).toBe('x');
  });

  it('a module is blocked while a dependency is not usable, without changing its own status', () => {
    const m = computeModuleAccess(
      catalog,
      [
        ...approved('sales', 'products', 'inventory'),
        { moduleKey: 'customers', status: 'SUSPENDED', statusReason: null },
      ],
      'ACTIVE',
    );
    expect(m.get('sales')?.status).toBe('APPROVED');
    expect(m.get('sales')?.effective).toBe(false);
    expect(m.get('sales')?.blockedBy).toEqual(['customers']);
  });

  it('blocks transitively (invoicing → sales → customers)', () => {
    const m = computeModuleAccess(catalog, approved('invoicing', 'sales', 'products', 'inventory'), 'ACTIVE');
    expect(m.get('invoicing')?.effective).toBe(false);
    expect(m.get('invoicing')?.blockedBy).toEqual(['sales']);
  });

  it('a globally deactivated module is unusable for everyone', () => {
    const off = catalog.map((c) => (c.key === 'finance' ? { ...c, isActive: false } : c));
    expect(computeModuleAccess(off, approved('finance'), 'ACTIVE').get('finance')?.effective).toBe(false);
  });

  it('suspended, archived and onboarding companies cannot use ERP modules', () => {
    for (const status of ['SUSPENDED', 'ARCHIVED', 'INVITED'] as const) {
      const m = computeModuleAccess(catalog, approved('finance'), status);
      expect(m.get('finance')?.effective).toBe(false);
      expect(m.get('settings')?.effective).toBe(false);
    }
    const onboarding = computeModuleAccess(catalog, approved('finance'), 'ONBOARDING');
    expect(onboarding.get('finance')?.effective).toBe(false);
    expect(onboarding.get('settings')?.effective).toBe(true);
  });
});

describe('catalogue', () => {
  it('every system role only uses permissions that exist', () => {
    for (const role of SYSTEM_ROLES) for (const p of role.permissions) expect(PERMISSION_KEYS.has(p)).toBe(true);
  });

  it('Company Admin has every permission; production operators cannot see finance', () => {
    expect(SYSTEM_ROLES.find((r) => r.key === 'COMPANY_ADMIN')?.permissions).toHaveLength(PERMISSIONS.length);
    const operator = SYSTEM_ROLES.find((r) => r.key === 'PRODUCTION_OPERATOR')!;
    expect(operator.permissions.some((p) => p.startsWith('finance.'))).toBe(false);
  });

  it('dependencies point at modules that exist and have no cycles', () => {
    const keys = new Set(MODULES.map((m) => m.key));
    const visit = (k: string, path: string[]): void => {
      expect(path).not.toContain(k);
      for (const d of MODULES.find((m) => m.key === k)!.dependsOn) {
        expect(keys.has(d)).toBe(true);
        visit(d, [...path, k]);
      }
    };
    for (const m of MODULES) visit(m.key, []);
  });
});
