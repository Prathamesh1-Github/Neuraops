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
 * Operations Intelligence phase 3, defect capture and quality views, on MongoDB with company
 * scoping: the defect-type master, optional defect lines on the machine entry (never more than the
 * entry's scrap / rework), the check sheet, the defect Pareto and the scrap p-chart computed from them.
 */
describe('Defect capture and quality views (e2e)', () => {
  let t: TestApp;
  let p: Plant;
  let tenant: TenantFixture;
  let short: string;
  let flash: string;
  let entryId: string;
  const ymd = (offset: number) => day(offset).slice(0, 10);

  const entry = (offset: number, scrap: number, extra: object = {}) => ({
    machineId: 'IMM-1',
    productId: p.preformId,
    productionDate: day(offset, 8),
    availableMachineTime: 720,
    plannedProductionTime: 600,
    totalDowntime: 30,
    changeoverTime: 0,
    idealCycleTime: 0.25,
    totalUnitsProduced: 100_000,
    scrapUnits: scrap,
    reworkUnits: 50,
    ...extra,
  });

  beforeAll(async () => {
    t = await createTestApp();
    tenant = await resetDatabase(t);
    p = await buildPlant(t);
  }, 60_000);
  afterAll(() => t.close());

  it('keeps a defect-type master that operators can read but not change', async () => {
    const a = await t
      .api()
      .post(url('/defect-types'))
      .send({ code: ' short ', name: 'Short shot', category: 'Visual' })
      .expect(201);
    expect(a.body.defectType).toMatchObject({ code: 'SHORT', name: 'Short shot', active: true });
    short = a.body.defectType._id;
    flash = (
      await t.api().post(url('/defect-types')).send({ code: 'FLASH', name: 'Flash', category: 'Visual' }).expect(201)
    ).body.defectType._id;
    await t.api().post(url('/defect-types')).send({ code: 'short', name: 'Again' }).expect(409);
    await t.api().post(url('/defect-types')).send({ code: 'bad code', name: 'X' }).expect(400);

    await createUser(t, {
      companyId: tenant.companyId,
      roleId: tenant.roles.PRODUCTION_OPERATOR,
      email: 'op@plant.test',
      name: 'Op',
    });
    const op = await signIn(t, 'op@plant.test');
    const list = await t.api(op).get(url('/defect-types')).expect(200);
    expect(list.body.defectTypes.map((d: { code: string }) => d.code)).toEqual(['FLASH', 'SHORT']);
    await t.api(op).post(url('/defect-types')).send({ code: 'SINK', name: 'Sink' }).expect(403);
    await t
      .api(op)
      .put(url(`/defect-types/${short}`))
      .send({ name: 'x' })
      .expect(403);
  });

  it('saves optional defect lines with a machine entry and returns them with the type', async () => {
    const res = await t
      .api()
      .post(url('/production'))
      .send(
        entry(-1, 400, {
          defects: [
            { defectTypeId: short, quantity: 250 },
            { defectTypeId: flash, disposition: 'Rework', quantity: 50 },
          ],
        }),
      )
      .expect(201);
    entryId = res.body.productionData._id;
    expect(res.body.productionData.defects).toEqual([
      { defectTypeId: short, code: 'SHORT', name: 'Short shot', disposition: 'Scrap', quantity: 250 },
      { defectTypeId: flash, code: 'FLASH', name: 'Flash', disposition: 'Rework', quantity: 50 },
    ]);
    // The entry's own figures are unchanged by classification.
    expect(res.body.productionData).toMatchObject({ scrapUnits: 400, reworkUnits: 50, goodUnitsProduced: 99_600 });
    // Without lines the entry saves exactly as before.
    await t.api().post(url('/production')).send(entry(-2, 300)).expect(201);
    const list = await t.api().get(url('/production')).expect(200);
    const saved = list.body.productions.find((x: { _id: string }) => x._id === entryId);
    expect(saved.defects).toHaveLength(2);
  });

  it('refuses lines that classify more than the entry scrapped or reworked, and bad types', async () => {
    const over = await t
      .api()
      .post(url('/production'))
      .send(entry(-3, 100, { defects: [{ defectTypeId: short, quantity: 101 }] }))
      .expect(400);
    expect(over.body.fields.defects).toMatch(/add up to 101, more than the 100 scrap units/);
    const twice = await t
      .api()
      .post(url('/production'))
      .send(
        entry(-3, 100, {
          defects: [
            { defectTypeId: short, quantity: 1 },
            { defectTypeId: short, quantity: 2 },
          ],
        }),
      )
      .expect(400);
    expect(twice.body.fields['defects.1.defectTypeId']).toBe('SHORT is listed twice as Scrap');

    // Another company's defect type is invisible here (company scoping), so it "does not exist".
    const other = await createCompany(t, { name: 'Other Plant' });
    const foreign = await t
      .api(other.adminToken)
      .post(url('/defect-types'))
      .send({ code: 'SHORT', name: 'Theirs' })
      .expect(201);
    const res = await t
      .api()
      .post(url('/production'))
      .send(entry(-3, 100, { defects: [{ defectTypeId: foreign.body.defectType._id, quantity: 1 }] }))
      .expect(400);
    expect(res.body.fields['defects.0.defectTypeId']).toBe('Defect type does not exist');
    const theirs = await t.api(other.adminToken).get(url('/defect-types')).expect(200);
    expect(theirs.body.defectTypes.map((d: { name: string }) => d.name)).toEqual(['Theirs']);
    expect(await t.owner.productionDefect.count()).toBe(2); // nothing partial was written
  });

  it('keeps lines on edits that omit them, refuses lowering scrap below them, and clears with []', async () => {
    const kept = await t
      .api()
      .put(url(`/production/${entryId}`))
      .send({ operatorName: 'Ravi' })
      .expect(200);
    expect(kept.body.productionData.defects).toHaveLength(2);
    const lower = await t
      .api()
      .put(url(`/production/${entryId}`))
      .send({ scrapUnits: 200 })
      .expect(400);
    expect(lower.body.fields.defects).toMatch(/more than the 200 scrap units/);

    // An inactive type stays on the entry that already has it, but cannot be added to a new one.
    await t
      .api()
      .put(url(`/defect-types/${flash}`))
      .send({ active: false })
      .expect(200);
    await t
      .api()
      .put(url(`/production/${entryId}`))
      .send({ scrapUnits: 400, operatorName: 'Asha' })
      .expect(200);
    const inactive = await t
      .api()
      .post(url('/production'))
      .send(entry(-4, 100, { defects: [{ defectTypeId: flash, quantity: 5 }] }))
      .expect(400);
    expect(inactive.body.fields['defects.0.defectTypeId']).toMatch(/FLASH is inactive/);
    await t
      .api()
      .put(url(`/defect-types/${flash}`))
      .send({ active: true })
      .expect(200);

    const del = await t
      .api()
      .delete(url(`/defect-types/${short}`))
      .expect(400);
    expect(del.body.message).toMatch(/used on 1 defect line/);

    const cleared = await t
      .api()
      .put(url(`/production/${entryId}`))
      .send({ defects: [] })
      .expect(200);
    expect(cleared.body.productionData.defects).toEqual([]);
    const back = await t
      .api()
      .put(url(`/production/${entryId}`))
      .send({ defects: [{ defectTypeId: short, quantity: 250 }] })
      .expect(200);
    expect(back.body.productionData.defects).toHaveLength(1);
  });

  it('saves defect lines in a shift batch, all or nothing', async () => {
    const bad = await t
      .api()
      .post(url('/production/batch'))
      .send({ entries: [entry(-5, 100, { defects: [{ defectTypeId: short, quantity: 500 }] })] })
      .expect(400);
    expect(bad.body.message).toMatch(/^Preform press: /);
    await t
      .api()
      .post(url('/production/batch'))
      .send({ entries: [entry(-5, 200, { defects: [{ defectTypeId: flash, quantity: 120 }] })] })
      .expect(201);
    expect(await t.owner.productionDefect.count({ where: { companyId: tenant.companyId } })).toBe(2);
  });

  it('enforces positive quantities and tenant isolation in the database itself', async () => {
    const line = await t.owner.productionDefect.findFirstOrThrow({ where: { companyId: tenant.companyId } });
    await expect(t.owner.productionDefect.update({ where: { id: line.id }, data: { quantity: 0 } })).rejects.toThrow();
    const other = await t.owner.company.findFirstOrThrow({ where: { name: 'Other Plant' } });
    // A line cannot point at an entry of another company (composite foreign key).
    await expect(
      t.owner.productionDefect.create({
        data: {
          companyId: other.id,
          productionId: entryId,
          defectTypeId: line.defectTypeId,
          disposition: 'SCRAP',
          quantity: 1,
          position: 0,
        },
      }),
    ).rejects.toThrow();
  });

  it('builds the check sheet and the defect Pareto from the same lines', async () => {
    const q = `from=${ymd(-6)}&to=${ymd(0)}`;
    const sheet = await t
      .api()
      .get(url(`/operations/quality/check-sheet?${q}&by=day`))
      .expect(200);
    const row = (code: string) => sheet.body.rows.find((r: { code: string }) => r.code === code);
    expect(row('SHORT').total).toBe(250);
    expect(row('FLASH').total).toBe(120);
    // Scrap recorded: 400 + 300 + 200 = 900; classified 370.
    expect(sheet.body).toMatchObject({ total: 900, entries: 3, entriesWithLines: 2, classifiedShare: 41.1 });
    expect(sheet.body.unclassified.total).toBe(530);
    expect(sheet.body.columns).toHaveLength(7);

    const pareto = await t
      .api()
      .get(url(`/operations/pareto?measure=scrap-by-defect&by=defect&${q}&compare=none`))
      .expect(200);
    expect(pareto.body.total).toBe(900);
    expect(pareto.body.items.map((i: { label: string; value: number }) => [i.label, i.value])).toEqual([
      ['Not classified', 530],
      ['SHORT · Short shot', 250],
      ['FLASH · Flash', 120],
    ]);
    const entries = await t.owner.production.aggregate({
      _sum: { scrapUnits: true },
      where: { companyId: tenant.companyId },
    });
    expect(entries._sum.scrapUnits).toBe(900);

    await t
      .api()
      .get(url(`/operations/quality/check-sheet?from=${ymd(-90)}&to=${ymd(0)}&by=day`))
      .expect(400);
  });

  it('draws the scrap p-chart from the entries with the tolerance as a separate specification', async () => {
    const r = await t
      .api()
      .get(url(`/operations/quality/p-chart?from=${ymd(-6)}&to=${ymd(0)}&product=${p.preformId}`))
      .expect(200);
    expect(r.body.points).toHaveLength(3);
    expect(r.body.centreLine).toBeCloseTo(900 / 300_000, 6);
    expect(r.body.baseline).toMatchObject({ subgroups: 3, units: 300_000, nonconforming: 900, provisional: true });
    expect(r.body.method).toEqual(expect.arrayContaining([expect.stringMatching(/Western Electric/)]));
    expect(r.body.rules).toHaveLength(4);
    expect(r.body.chartType).toBe('p');
    expect(r.body.specification).toBeNull(); // the product has no defect tolerance yet
    await t
      .api()
      .put(url(`/product/${p.preformId}`))
      .send({ defectTolerance: 0.5 })
      .expect(200);
    const withSpec = await t
      .api()
      .get(url(`/operations/quality/p-chart?from=${ymd(-6)}&to=${ymd(0)}&product=${p.preformId}`))
      .expect(200);
    expect(withSpec.body.specification).toEqual({
      upper: 0.005,
      source: expect.stringMatching(/\(0\.5%\)\. A specification limit, not a control limit/),
    });
    expect(withSpec.body.points.map((x: { ucl: number }) => x.ucl)).toEqual(
      r.body.points.map((x: { ucl: number }) => x.ucl),
    );
    const laney = await t
      .api()
      .get(url(`/operations/quality/p-chart?from=${ymd(-6)}&to=${ymd(0)}&method=laney`))
      .expect(200);
    expect(laney.body.chartType).toBe('laney');
    expect(laney.body.sigmaZ).toBeGreaterThan(0);
    await t
      .api()
      .get(url(`/operations/quality/p-chart?baselineFrom=${ymd(-6)}`))
      .expect(400);
    await t.api().get(url('/operations/quality/p-chart?method=xbar')).expect(400);
  });

  it('needs view access to production as well as Operations Intelligence', async () => {
    await createUser(t, {
      companyId: tenant.companyId,
      roleId: tenant.roles.SALES_MANAGER,
      email: 'sales@plant.test',
      name: 'Sales',
    });
    const sales = await signIn(t, 'sales@plant.test');
    await t.api(sales).get(url('/operations/quality/check-sheet')).expect(403);
    await t.api(sales).get(url('/operations/quality/p-chart')).expect(403);
    const op = await signIn(t, 'op@plant.test');
    await t.api(op).get(url('/operations/quality/p-chart')).expect(403); // no operations.view
  });

  it('cascades lines when a machine entry is deleted', async () => {
    await t
      .api()
      .delete(url(`/production/${entryId}`))
      .expect(200);
    expect(await t.owner.productionDefect.count({ where: { productionId: entryId } })).toBe(0);
  });
});
