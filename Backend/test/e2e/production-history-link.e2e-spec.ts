import { runAsCompany } from '../../src/common/context/request-context';
import { ProductionHistoryService } from '../../src/modules/production/production-history.service';
import { createCompany, createTestApp, resetDatabase, url, type TenantFixture, type TestApp } from './app';
import { buildPlant, day, type Plant } from './fixtures';

/**
 * D8 slice 1 on PostgreSQL with row-level security: historical machine and product entries are linked
 * only on exact one-to-one matches; everything else is listed for review; quantities never change; a
 * linked run cannot drift (service guard and database triggers); tenant isolation.
 */
describe('Production history links (D8 slice 1, e2e)', () => {
  let t: TestApp;
  let p: Plant;
  let tenant: TenantFixture;
  const ids: Record<string, string> = {};

  const machine = (offset: number, scrap: number) => ({
    machineId: 'IMM-1',
    productId: p.preformId,
    productionDate: day(offset, 8),
    shift: 'Day',
    availableMachineTime: 720,
    plannedProductionTime: 600,
    totalDowntime: 30,
    changeoverTime: 0,
    idealCycleTime: 0.25,
    totalUnitsProduced: 4000,
    scrapUnits: scrap,
    reworkUnits: 0,
  });
  const product = (offset: number, scrap: number, machineId: string | null = 'IMM-1') => ({
    productId: p.preformId,
    machineId,
    productionDate: day(offset, 8),
    shift: 'Day',
    totalUnitsProduced: 4000,
    scrapUnits: scrap,
    reworkUnits: 0,
  });

  beforeAll(async () => {
    t = await createTestApp();
    tenant = await resetDatabase(t);
    p = await buildPlant(t);
    // A: exact match. B: scrap differs. C: product entry only. D: machine entry only. E: no machine on the product entry.
    ids.mA = (await t.api().post(url('/production')).send(machine(-1, 40)).expect(201)).body.productionData._id;
    ids.pA = (await t.api().post(url('/productproduction')).send(product(-1, 40)).expect(201)).body.productionData._id;
    ids.mB = (await t.api().post(url('/production')).send(machine(-2, 40)).expect(201)).body.productionData._id;
    ids.pB = (await t.api().post(url('/productproduction')).send(product(-2, 30)).expect(201)).body.productionData._id;
    ids.pC = (await t.api().post(url('/productproduction')).send(product(-3, 0)).expect(201)).body.productionData._id;
    ids.mD = (await t.api().post(url('/production')).send(machine(-4, 0)).expect(201)).body.productionData._id;
    ids.pE = (
      await t
        .api()
        .post(url('/productproduction'))
        .send(product(-5, 0, null))
        .expect(201)
    ).body.productionData._id;
  }, 60_000);
  afterAll(() => t.close());

  it('reviews what is linkable and lists every unmatched entry with its reason', async () => {
    const r = await t.api().get(url('/production/history-links')).expect(200);
    expect(r.body).toMatchObject({ machineEntries: 3, productEntries: 4, linked: 0, linkable: 1, unmatched: 5 });
    const reasons = Object.fromEntries(
      r.body.byReason.map((b: { reason: string; count: number }) => [b.reason, b.count]),
    );
    expect(reasons).toEqual({
      'units-differ': 2,
      'no-machine-entry': 1,
      'no-product-entry': 1,
      'product-entry-without-machine': 1,
    });
    const b = r.body.items.find((i: { id: string }) => i.id === ids.pB);
    expect(b.detail).toEqual({
      machine: { total: 4000, scrap: 40, rework: 0 },
      product: { total: 4000, scrap: 30, rework: 0 },
    });
    expect(await t.owner.productProduction.count({ where: { productionId: { not: null } } })).toBe(0); // review changes nothing
  });

  it('links only the exact match, changes no quantity and audits the run', async () => {
    const before = await t.owner.productProduction.findMany({ orderBy: { id: 'asc' } });
    const history = t.app.get(ProductionHistoryService);
    const done = await runAsCompany(tenant.companyId, () => t.prisma.transaction((tx) => history.applyLinks(tx)));
    expect(done).toEqual({ linked: 1, unmatched: 5 });
    const after = await t.owner.productProduction.findMany({ orderBy: { id: 'asc' } });
    expect(after.find((x) => x.id === ids.pA)!.productionId).toBe(ids.mA);
    expect(after.filter((x) => x.productionId).map((x) => x.id)).toEqual([ids.pA]);
    const units = (rows: typeof before) =>
      rows.map((x) => [x.id, x.totalUnitsProduced, x.scrapUnits, x.reworkUnits, x.goodUnitsProduced]);
    expect(units(after)).toEqual(units(before));
    expect(
      await t.owner.auditLog.count({ where: { action: 'production.history_linked', companyId: tenant.companyId } }),
    ).toBe(1);
    // Running it again links nothing more.
    expect(await runAsCompany(tenant.companyId, () => t.prisma.transaction((tx) => history.applyLinks(tx)))).toEqual({
      linked: 0,
      unmatched: 5,
    });
    const r = await t.api().get(url('/production/history-links')).expect(200);
    expect(r.body).toMatchObject({ linked: 1, linkable: 0, unmatched: 5 });
  });

  it('keeps a linked run from drifting: quantities change only through a correction', async () => {
    const bad = await t
      .api()
      .put(url(`/production/${ids.mA}`))
      .send({ scrapUnits: 50 })
      .expect(400);
    expect(bad.body.fields.scrapUnits).toBe('Linked run: use a correction');
    await t
      .api()
      .put(url(`/production/${ids.mA}`))
      .send({ productionDate: day(-3, 8) })
      .expect(400);
    await t
      .api()
      .put(url(`/production/${ids.mA}`))
      .send({ operatorName: 'Ravi', totalDowntime: 35 })
      .expect(200);
    await expect(t.owner.production.update({ where: { id: ids.mA }, data: { scrapUnits: 1 } })).rejects.toThrow(
      /only through a correction/,
    );
    // The database refuses linking two records that disagree.
    await expect(
      t.owner.productProduction.update({ where: { id: ids.pB }, data: { productionId: ids.mB } }),
    ).rejects.toThrow(/quantities differ/);
    // Deleting: the stock record first (it reverses the stock), then the machine entry.
    const del = await t
      .api()
      .delete(url(`/production/${ids.mA}`))
      .expect(400);
    expect(del.body.message).toMatch(/Delete the product entry first/);
  });

  it('reports unmatched runs as a data-quality issue', async () => {
    const dq = await t.api().get(url('/intelligence/data-quality?days=30')).expect(200);
    const issue = dq.body.issues.find((i: { id: string }) => i.id === 'production-unlinked-runs');
    expect(issue).toMatchObject({ count: 5, severity: 'medium' });
  });

  it('stays within the company', async () => {
    const other = await createCompany(t, { name: 'Other Plant' });
    const r = await t.api(other.adminToken).get(url('/production/history-links')).expect(200);
    expect(r.body).toMatchObject({ machineEntries: 0, productEntries: 0, unmatched: 0 });
  });

  it('still lets the old workflow delete a linked pair in order', async () => {
    await t
      .api()
      .delete(url(`/productproduction/${ids.pA}`))
      .expect(200);
    await t
      .api()
      .delete(url(`/production/${ids.mA}`))
      .expect(200);
  });
});
