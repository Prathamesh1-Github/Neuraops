import { runAsCompany } from '../../src/common/context/request-context';
import { lockRawMaterials, recordingModeLock } from '../../src/database/locks';
import { nextNumber } from '../../src/database/numbering';
import { AccessService } from '../../src/modules/access/access.service';
import { createTestApp, resetDatabase, type TenantFixture, type TestApp } from './app';

/**
 * MongoDB aborts the second of two conflicting transactions instead of making it wait. The database layer runs it
 * again, so callers see what they saw with blocking locks: every request succeeds and no update is lost.
 */
describe('Concurrent writes (e2e)', () => {
  let t: TestApp;
  let tenant: TenantFixture;
  const asCompany = <T>(fn: () => Promise<T>) => runAsCompany(tenant.companyId, fn);

  beforeAll(async () => {
    t = await createTestApp();
    tenant = await resetDatabase(t);
  });
  afterAll(() => t.close());

  const material = () =>
    asCompany(() =>
      t.prisma.rawMaterial.create({
        data: {
          rawMaterialCode: `RM-${Math.random()}`,
          rawMaterialName: 'PET',
          category: 'Resin',
          purchaseUOM: 'KG',
          currentStockLevel: 0,
        },
      }),
    );

  it('loses no stock when 25 transactions change one material', async () => {
    const { id } = await material();
    await Promise.all(
      Array.from({ length: 25 }, () =>
        asCompany(() =>
          t.prisma.transaction(async (tx) => {
            await lockRawMaterials(tx, [id]);
            const { currentStockLevel } = await tx.rawMaterial.findUniqueOrThrow({ where: { id } });
            await tx.rawMaterial.update({ where: { id }, data: { currentStockLevel: currentStockLevel + 1 } });
          }),
        ),
      ),
    );
    const after = await asCompany(() => t.prisma.rawMaterial.findUniqueOrThrow({ where: { id } }));
    expect(after.currentStockLevel).toBe(25);
  });

  it('hands out 25 different, consecutive document numbers', async () => {
    const numbers = await Promise.all(
      Array.from({ length: 25 }, () =>
        asCompany(() =>
          t.prisma.transaction(async (tx) => {
            const number = await nextNumber(tx, 'fives', 'T-');
            await tx.fiveSAudit.create({
              data: { number, area: 'A', auditedOn: new Date(), scoringVersion: 1, pillarScores: [] },
            });
            return number;
          }),
        ),
      ),
    );
    expect([...numbers].sort()).toEqual(Array.from({ length: 25 }, (_, i) => `T-${String(i + 1).padStart(4, '0')}`));
  });

  it('a shared lock lets writers through together and makes an exclusive one wait for them', async () => {
    const order: string[] = [];
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let started!: () => void;
    const isHeld = new Promise<void>((r) => (started = r));
    const reader = t.owner.$transaction(async (tx) => {
      await recordingModeLock(tx, tenant.companyId);
      started();
      await held;
      order.push('shared');
    });
    await isHeld;
    const exclusive = t.owner
      .$transaction((tx) => recordingModeLock(tx, tenant.companyId, true))
      .then(() => order.push('exclusive'));
    await new Promise((r) => setTimeout(r, 400));
    release();
    await Promise.all([reader, exclusive]);
    expect(order).toEqual(['shared', 'exclusive']);
  });

  it('does not retry an ordinary error, and rolls everything back', async () => {
    let runs = 0;
    const { id } = await material();
    await expect(
      asCompany(() =>
        t.prisma.transaction(async (tx) => {
          runs += 1;
          await tx.rawMaterial.update({ where: { id }, data: { currentStockLevel: 99 } });
          throw new Error('stop');
        }),
      ),
    ).rejects.toThrow('stop');
    expect(runs).toBe(1);
    expect((await asCompany(() => t.prisma.rawMaterial.findUniqueOrThrow({ where: { id } }))).currentStockLevel).toBe(
      0,
    );
  });

  it('writes nothing when the module catalogue is already current, and repairs what differs', async () => {
    const access = t.app.get(AccessService);
    const state = async () => ({
      modules: await t.owner.module.findMany({ orderBy: { key: 'asc' } }),
      dependencies: await t.owner.moduleDependency.findMany({ orderBy: { id: 'asc' } }),
      permissions: await t.owner.permission.findMany({ orderBy: { key: 'asc' } }),
    });
    await access.syncCatalog();
    const before = await state();
    await Promise.all([access.syncCatalog(), access.syncCatalog()]);
    expect(await state()).toEqual(before); // same updatedAt and dependency ids: not rewritten

    await t.owner.module.update({ where: { key: 'sales' }, data: { name: 'Old name', isImplemented: false } });
    await t.owner.permission.update({ where: { key: 'sales.view' }, data: { name: 'Old name' } });
    await t.owner.moduleDependency.deleteMany({ where: { moduleKey: 'sales' } });
    await access.syncCatalog();
    const after = await state();
    const plain = (s: typeof before) => ({
      modules: s.modules.map((m) => ({ ...m, updatedAt: null })),
      dependencies: s.dependencies.map((d) => `${d.moduleKey}:${d.dependsOnKey}`).sort(),
      permissions: s.permissions,
    });
    expect(plain(after)).toEqual(plain(before));
  });
});
