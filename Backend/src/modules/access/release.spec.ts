import { computeModuleAccess, type CatalogModule } from './access.service';
import { MODULES } from './catalog';
import { validateEnv } from '../../config/configuration';
import {
  APPROVABLE_MODULES,
  MODULE_RELEASE,
  moduleRelease,
  parseReleaseApprovals,
  type ReleaseStatus,
} from './release';

const catalogWith = (approved: Set<string>): CatalogModule[] =>
  MODULES.map((m, i) => ({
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
    release: moduleRelease(m.key, approved as never),
  }));
const everyModule = MODULES.filter((m) => !m.core).map((m) => ({
  moduleKey: m.key,
  status: 'APPROVED' as const,
  statusReason: null,
}));

describe('release availability (release.ts)', () => {
  it('classifies every catalogue module, and only this release’s known statuses', () => {
    const statuses: ReleaseStatus[] = [
      'RELEASE_READY',
      'RELEASE_READY_WITH_LIMITATIONS',
      'UNDER_CONSTRUCTION',
      'NOT_AVAILABLE',
      'BLOCKED_PENDING_APPROVAL',
    ];
    for (const m of MODULES) expect(statuses).toContain(MODULE_RELEASE[m.key].status);
    expect(Object.keys(MODULE_RELEASE).sort()).toEqual(MODULES.map((m) => m.key).sort());
  });

  it('every module not offered by default says what it will do and why it is held back', () => {
    for (const m of MODULES) {
      const def = MODULE_RELEASE[m.key];
      if (def.status === 'RELEASE_READY') continue;
      expect(def.planned?.length).toBeGreaterThan(20);
      expect(def.limitations?.length).toBeGreaterThan(0);
    }
  });

  it('core modules are always offered (a company could not be administered otherwise)', () => {
    for (const m of MODULES.filter((x) => x.core)) expect(MODULE_RELEASE[m.key].status).toBe('RELEASE_READY');
  });

  it('this release holds back Invoicing (GST, A1) and Goods receipt (no reversal, D14) until the owner approves', () => {
    expect([...APPROVABLE_MODULES].sort()).toEqual(['grn', 'invoicing']);
    expect(moduleRelease('invoicing', new Set()).available).toBe(false);
    expect(moduleRelease('grn', new Set()).available).toBe(false);
    expect(moduleRelease('invoicing', new Set(['invoicing'])).available).toBe(true);
    expect(moduleRelease('invoicing', new Set(['invoicing'])).approved).toBe(true);
    expect(moduleRelease('sales', new Set()).available).toBe(true);
  });

  it('an unknown module key (an old row in the modules table) is not available', () => {
    expect(moduleRelease('moulds', new Set()).status).toBe('NOT_AVAILABLE');
    expect(moduleRelease('moulds', new Set()).available).toBe(false);
  });

  it('the approval list accepts only modules released with limitations', () => {
    expect([...parseReleaseApprovals(' invoicing , grn ').approved].sort()).toEqual(['grn', 'invoicing']);
    expect(parseReleaseApprovals('').approved.size).toBe(0);
    expect(parseReleaseApprovals(undefined).approved.size).toBe(0);
    const bad = parseReleaseApprovals('sales,moulds,invoicing');
    expect([...bad.approved]).toEqual(['invoicing']);
    expect(bad.errors).toEqual(['"sales" is release-ready and needs no approval', '"moulds" is not a module']);
  });

  it('the API refuses to boot with an invalid approval list', () => {
    const base = { DATABASE_URL: 'postgresql://x@localhost/db', JWT_ACCESS_SECRET: 'x'.repeat(40) };
    expect(() => validateEnv({ ...base, RELEASE_APPROVED_MODULES: 'invoicing,grn' })).not.toThrow();
    expect(() => validateEnv({ ...base, RELEASE_APPROVED_MODULES: 'invoicng' })).toThrow(/RELEASE_APPROVED_MODULES/);
  });

  it('an unreleased module is unusable even when approved for the company and every dependency is usable', () => {
    const m = computeModuleAccess(catalogWith(new Set()), everyModule, 'ACTIVE');
    expect(m.get('invoicing')?.status).toBe('APPROVED');
    expect(m.get('invoicing')?.effective).toBe(false);
    expect(m.get('invoicing')?.blockedBy).toEqual([]);
    expect(m.get('invoicing')?.release.available).toBe(false);
    expect(m.get('grn')?.effective).toBe(false);
    // Release-ready modules are unaffected, including the one Invoicing depends on.
    expect(m.get('sales')?.effective).toBe(true);
    expect(m.get('inventory')?.effective).toBe(true);
  });

  it('the owner’s approval makes a module released with limitations usable, still subject to its entitlement', () => {
    const approved = new Set(['invoicing']);
    expect(computeModuleAccess(catalogWith(approved), everyModule, 'ACTIVE').get('invoicing')?.effective).toBe(true);
    const notEntitled = everyModule.filter((e) => e.moduleKey !== 'invoicing');
    expect(computeModuleAccess(catalogWith(approved), notEntitled, 'ACTIVE').get('invoicing')?.effective).toBe(false);
  });
});
