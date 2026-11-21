import { createCompany, createTestApp, createUser, resetDatabase, signIn, url, type TestApp } from './app';
import { buildPlant, day, type Plant } from './fixtures';

/**
 * Changeover detail (owner decision D11) on PostgreSQL with row-level security: from/to product, internal
 * and external minutes with activities, consistent totals (API and database), SMED analysis, permissions
 * and isolation.
 */
describe('Changeovers and SMED (e2e)', () => {
  let t: TestApp;
  let p: Plant;
  let entryId: string;
  const ymd = (offset: number) => day(offset).slice(0, 10);
  const entry = (offset: number, changeoverTime: number, changeovers: object[], extra: object = {}) => ({
    machineId: 'IMM-1',
    productId: p.preformId,
    productionDate: day(offset, 8),
    availableMachineTime: 720,
    plannedProductionTime: 600,
    totalDowntime: 30,
    changeoverTime,
    idealCycleTime: 0.25,
    totalUnitsProduced: 100_000,
    scrapUnits: 400,
    changeovers,
    ...extra,
  });

  beforeAll(async () => {
    t = await createTestApp();
    await resetDatabase(t);
    p = await buildPlant(t);
  }, 60_000);
  afterAll(() => t.close());

  it('saves changeover detail with activities and returns it', async () => {
    const res = await t
      .api()
      .post(url('/production'))
      .send(
        entry(-1, 60, [
          {
            fromProductId: p.capId,
            toProductId: p.preformId,
            totalMinutes: 80,
            internalMinutes: 55,
            externalMinutes: 25,
            activities: [
              { description: 'Unclamp and swap mould', minutes: 40, kind: 'internal' },
              { description: 'Purge and first-off check', minutes: 15, kind: 'internal' },
              { description: 'Pre-heat next mould', minutes: 25, kind: 'external' },
            ],
          },
        ]),
      )
      .expect(201);
    entryId = res.body.productionData._id;
    expect(res.body.productionData.changeovers).toEqual([
      expect.objectContaining({
        fromProductId: p.capId,
        toProductId: p.preformId,
        totalMinutes: 80,
        internalMinutes: 55,
        externalMinutes: 25,
        activities: expect.arrayContaining([
          expect.objectContaining({ description: 'Pre-heat next mould', kind: 'external' }),
        ]),
      }),
    ]);
    // OEE still uses the entry's changeover minutes (60), not the detail.
    expect(res.body.productionData).toMatchObject({ changeoverTime: 60, actualMachineRunTime: 510 });
  });

  it('refuses inconsistent times in the API and in the database', async () => {
    const base = { fromProductId: p.capId, toProductId: p.preformId };
    const sum = await t
      .api()
      .post(url('/production'))
      .send(entry(-2, 60, [{ ...base, totalMinutes: 70, internalMinutes: 50, externalMinutes: 25 }]))
      .expect(400);
    expect(sum.body.fields['changeovers.0.totalMinutes']).toBe(
      'Total (70) must equal internal (50) + external (25) minutes',
    );
    const over = await t
      .api()
      .post(url('/production'))
      .send(entry(-2, 30, [{ ...base, totalMinutes: 40, internalMinutes: 40, externalMinutes: 0 }]))
      .expect(400);
    expect(over.body.fields.changeovers).toMatch(/more than the 30 minutes of changeover/);
    const same = await t
      .api()
      .post(url('/production'))
      .send(
        entry(-2, 30, [{ ...base, toProductId: p.capId, totalMinutes: 10, internalMinutes: 10, externalMinutes: 0 }]),
      )
      .expect(400);
    expect(same.body.fields['changeovers.0.toProductId']).toBe('A changeover goes to a different product');
    const acts = await t
      .api()
      .post(url('/production'))
      .send(
        entry(-2, 30, [
          {
            ...base,
            totalMinutes: 30,
            internalMinutes: 30,
            externalMinutes: 0,
            activities: [{ description: 'Swap', minutes: 20, kind: 'internal' }],
          },
        ]),
      )
      .expect(400);
    expect(acts.body.fields['changeovers.0.activities']).toBe('Internal activities add up to 20, not 30 minutes');

    const row = await t.owner.productionChangeover.findFirstOrThrow({ where: { productionId: entryId } });
    await expect(
      t.owner.productionChangeover.update({ where: { id: row.id }, data: { totalMinutes: 999 } }),
    ).rejects.toThrow(/production_changeovers_times/);
  });

  it('keeps detail on edits that omit it and refuses cutting changeover time below it', async () => {
    const kept = await t
      .api()
      .put(url(`/production/${entryId}`))
      .send({ operatorName: 'Ravi' })
      .expect(200);
    expect(kept.body.productionData.changeovers).toHaveLength(1);
    const cut = await t
      .api()
      .put(url(`/production/${entryId}`))
      .send({ changeoverTime: 40 })
      .expect(400);
    expect(cut.body.fields.changeovers).toMatch(/55, more than the 40 minutes/);
    // A product in a recorded changeover cannot be deleted.
    const del = await t
      .api()
      .delete(url(`/product/${p.capId}`))
      .expect(400);
    expect(del.body.message).toMatch(/cannot be deleted/);
  });

  it('summarises changeovers per transition for SMED', async () => {
    await t
      .api()
      .post(url('/production'))
      .send(
        entry(-3, 45, [
          {
            fromProductId: p.capId,
            toProductId: p.preformId,
            totalMinutes: 60,
            internalMinutes: 45,
            externalMinutes: 15,
          },
        ]),
      )
      .expect(201);
    const r = await t
      .api()
      .get(url(`/operations/smed?from=${ymd(-5)}&to=${ymd(0)}`))
      .expect(200);
    expect(r.body).toMatchObject({ changeovers: 2, internalMinutes: 100, externalMinutes: 40, internalShare: 71.4 });
    expect(r.body.transitions[0]).toMatchObject({
      machine: 'IMM-1',
      count: 2,
      avgInternal: 50,
      bestInternal: 45,
      gapToBest: 10,
    });
    expect(r.body.transitions[0].from).toMatch(/·/);
    expect(r.body.coverage).toMatchObject({ entriesWithChangeover: 2, entriesWithDetail: 2, changeoverMinutes: 105 });
  });

  it('needs production and machine access, and stays within the company', async () => {
    const tenant = await t.owner.company.findFirstOrThrow({ where: { name: 'Test Plant' } });
    const roles = await t.owner.role.findMany({ where: { companyId: tenant.id } });
    await createUser(t, {
      companyId: tenant.id,
      roleId: roles.find((x) => x.key === 'SALES_MANAGER')!.id,
      email: 'sales@plant.test',
      name: 'S',
    });
    const sales = await signIn(t, 'sales@plant.test');
    await t.api(sales).get(url('/operations/smed')).expect(403);
    const other = await createCompany(t, { name: 'Other Plant' });
    const r = await t.api(other.adminToken).get(url('/operations/smed')).expect(200);
    expect(r.body.changeovers).toBe(0);
  });

  it('cascades detail when the machine entry is deleted', async () => {
    await t
      .api()
      .delete(url(`/production/${entryId}`))
      .expect(200);
    expect(await t.owner.productionChangeover.count({ where: { productionId: entryId } })).toBe(0);
  });
});
