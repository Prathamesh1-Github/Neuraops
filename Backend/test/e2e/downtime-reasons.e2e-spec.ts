import {
  createCompany,
  createTestApp,
  createUser,
  resetDatabase,
  signIn,
  url,
  type TenantFixture,
  type TestApp,
} from './app';
import { buildPlant, day, type Plant } from './fixtures';

/**
 * Downtime reasons (owner decision D9) on PostgreSQL with row-level security: the seven standard reasons
 * per company, company-managed reasons, optional reason lines on machine entries limited to downtime +
 * changeover, unclassified remainder, analysis, permissions and isolation.
 */
describe('Downtime reasons (e2e)', () => {
  let t: TestApp;
  let p: Plant;
  let tenant: TenantFixture;
  let byCode: Record<string, string>;
  let entryId: string;
  const ymd = (offset: number) => day(offset).slice(0, 10);
  const entry = (offset: number, extra: object = {}) => ({
    machineId: 'IMM-1',
    productId: p.preformId,
    productionDate: day(offset, 8),
    availableMachineTime: 720,
    plannedProductionTime: 600,
    totalDowntime: 90,
    changeoverTime: 30,
    idealCycleTime: 0.25,
    totalUnitsProduced: 100_000,
    scrapUnits: 400,
    ...extra,
  });

  beforeAll(async () => {
    t = await createTestApp();
    tenant = await resetDatabase(t);
    p = await buildPlant(t);
  }, 60_000);
  afterAll(() => t.close());

  it('gives every company the seven standard reasons, once', async () => {
    const first = await t.api().get(url('/downtime-reasons')).expect(200);
    expect(first.body.downtimeReasons.map((r: { name: string }) => r.name).sort()).toEqual([
      'Breakdown',
      'Material shortage',
      'Mould change',
      'No operator',
      'Planned maintenance',
      'Power cut',
      'Quality hold',
    ]);
    expect(first.body.downtimeReasons.every((r: { standard: boolean }) => r.standard)).toBe(true);
    await t.api().get(url('/downtime-reasons')).expect(200);
    expect(await t.owner.downtimeReason.count({ where: { companyId: tenant.companyId } })).toBe(7);
    byCode = Object.fromEntries(first.body.downtimeReasons.map((r: { code: string; _id: string }) => [r.code, r._id]));

    const other = await createCompany(t, { name: 'Other Plant' });
    const theirs = await t.api(other.adminToken).get(url('/downtime-reasons')).expect(200);
    expect(theirs.body.downtimeReasons).toHaveLength(7);
    expect(theirs.body.downtimeReasons.map((r: { _id: string }) => r._id)).not.toContain(byCode.BREAKDOWN);
  });

  it('lets the company add its own reasons; standard ones keep their name and are never deleted', async () => {
    const own = await t.api().post(url('/downtime-reasons')).send({ code: 'dryer', name: 'Dryer alarm' }).expect(201);
    expect(own.body.downtimeReason).toMatchObject({ code: 'DRYER', standard: false, planned: false });
    byCode.DRYER = own.body.downtimeReason._id;
    await t
      .api()
      .put(url(`/downtime-reasons/${byCode.BREAKDOWN}`))
      .send({ name: 'Stoppage' })
      .expect(400);
    await t
      .api()
      .delete(url(`/downtime-reasons/${byCode.BREAKDOWN}`))
      .expect(400);
    await t
      .api()
      .put(url(`/downtime-reasons/${byCode.POWER}`))
      .send({ active: false })
      .expect(200);
    await t
      .api()
      .put(url(`/downtime-reasons/${byCode.POWER}`))
      .send({ active: true })
      .expect(200);

    await createUser(t, {
      companyId: tenant.companyId,
      roleId: tenant.roles.PRODUCTION_OPERATOR,
      email: 'op@plant.test',
      name: 'Op',
    });
    const op = await signIn(t, 'op@plant.test');
    await t.api(op).get(url('/downtime-reasons')).expect(200);
    await t.api(op).post(url('/downtime-reasons')).send({ code: 'X', name: 'X' }).expect(403);
  });

  it('saves optional reason lines up to downtime + changeover, leaving the rest unclassified', async () => {
    const res = await t
      .api()
      .post(url('/production'))
      .send(
        entry(-1, {
          downtimes: [
            { reasonId: byCode.BREAKDOWN, minutes: 60, note: 'Heater band failed' },
            { reasonId: byCode.MOULD_CHANGE, minutes: 30 },
          ],
        }),
      )
      .expect(201);
    entryId = res.body.productionData._id;
    expect(res.body.productionData.downtimes).toEqual([
      {
        reasonId: byCode.BREAKDOWN,
        code: 'BREAKDOWN',
        name: 'Breakdown',
        planned: false,
        minutes: 60,
        note: 'Heater band failed',
      },
      { reasonId: byCode.MOULD_CHANGE, code: 'MOULD_CHANGE', name: 'Mould change', planned: true, minutes: 30 },
    ]);
    // OEE inputs are unchanged by classification.
    expect(res.body.productionData).toMatchObject({ totalDowntime: 90, changeoverTime: 30, actualMachineRunTime: 480 });

    const over = await t
      .api()
      .post(url('/production'))
      .send(entry(-2, { downtimes: [{ reasonId: byCode.BREAKDOWN, minutes: 121 }] }))
      .expect(400);
    expect(over.body.fields.downtimes).toBe(
      'Reasons add up to 121 minutes, more than the 120 minutes of downtime and changeover',
    );

    const other = await t.owner.downtimeReason.findFirstOrThrow({ where: { NOT: { companyId: tenant.companyId } } });
    const foreign = await t
      .api()
      .post(url('/production'))
      .send(entry(-2, { downtimes: [{ reasonId: other.id, minutes: 5 }] }))
      .expect(400);
    expect(foreign.body.fields['downtimes.0.reasonId']).toBe('Reason does not exist');

    await t
      .api()
      .post(url('/production/batch'))
      .send({ entries: [entry(-2, { downtimes: [{ reasonId: byCode.DRYER, minutes: 45 }] })] })
      .expect(201);
  });

  it('keeps lines on edits that omit them, refuses cutting downtime below them, clears with []', async () => {
    const kept = await t
      .api()
      .put(url(`/production/${entryId}`))
      .send({ operatorName: 'Ravi' })
      .expect(200);
    expect(kept.body.productionData.downtimes).toHaveLength(2);
    const cut = await t
      .api()
      .put(url(`/production/${entryId}`))
      .send({ totalDowntime: 30 })
      .expect(400);
    expect(cut.body.fields.downtimes).toMatch(/more than the 60 minutes/);
    const cleared = await t
      .api()
      .put(url(`/production/${entryId}`))
      .send({ downtimes: [] })
      .expect(200);
    expect(cleared.body.productionData.downtimes).toEqual([]);
    await t
      .api()
      .put(url(`/production/${entryId}`))
      .send({ downtimes: [{ reasonId: byCode.BREAKDOWN, minutes: 60 }] })
      .expect(200);
    const line = await t.owner.productionDowntime.findFirstOrThrow({ where: { productionId: entryId } });
    await expect(t.owner.productionDowntime.update({ where: { id: line.id }, data: { minutes: 0 } })).rejects.toThrow();
  });

  it('ranks stop time by reason with the unclassified remainder', async () => {
    const r = await t
      .api()
      .get(url(`/operations/pareto?measure=stops-by-reason&by=reason&from=${ymd(-3)}&to=${ymd(0)}&compare=none`))
      .expect(200);
    // Entry 1: 120 min, 60 classified; entry 2: 120 min, 45 classified → 4 h total.
    expect(r.body.total).toBe(4);
    expect(r.body.items.map((i: { label: string; value: number }) => [i.label, i.value])).toEqual([
      ['Not classified', 2.3],
      ['Breakdown', 1],
      ['Dryer alarm', 0.8],
    ]);
    const used = await t
      .api()
      .delete(url(`/downtime-reasons/${byCode.DRYER}`))
      .expect(400);
    expect(used.body.message).toMatch(/used on 1 downtime line/);
  });

  it('cascades lines when the machine entry is deleted', async () => {
    await t
      .api()
      .delete(url(`/production/${entryId}`))
      .expect(200);
    expect(await t.owner.productionDowntime.count({ where: { productionId: entryId } })).toBe(0);
  });
});
