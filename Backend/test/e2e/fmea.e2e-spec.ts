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
 * FMEA register (owner decision OI-9) on PostgreSQL with row-level security: traditional RPN by default,
 * people-entered ratings, append-only and method-versioned assessments, status rules, occurrence evidence
 * from defect lines, permissions and tenant isolation.
 */
describe('FMEA register (e2e)', () => {
  let t: TestApp;
  let p: Plant;
  let tenant: TenantFixture;
  let black: string;
  let itemId: string;

  beforeAll(async () => {
    t = await createTestApp();
    tenant = await resetDatabase(t);
    p = await buildPlant(t);
    black = (await t.api().post(url('/defect-types')).send({ code: 'BLKSPK', name: 'Black specks' }).expect(201)).body
      .defectType._id;
    // Two entries: 250 black specks on 100,000 units, then 100,000 units without defect lines.
    for (const [k, lines] of [
      [-2, [{ defectTypeId: black, quantity: 250 }]],
      [-1, []],
    ] as const) {
      await t
        .api()
        .post(url('/production'))
        .send({
          machineId: 'IMM-1',
          productId: p.preformId,
          productionDate: day(k, 8),
          availableMachineTime: 720,
          plannedProductionTime: 600,
          totalDowntime: 30,
          changeoverTime: 0,
          idealCycleTime: 0.25,
          totalUnitsProduced: 100_000,
          scrapUnits: 400,
          defects: lines,
        })
        .expect(201);
    }
  }, 60_000);
  afterAll(() => t.close());

  const item = {
    processStep: 'Preform injection',
    failureMode: 'Black specks in the preform wall',
    effect: 'Bottle rejected by the customer’s vision system',
    cause: 'Resin degrading at the hot-runner nozzle tip',
    detectionControls: 'Visual check of 5 preforms per hour',
  };

  it('creates numbered items with an optional initial assessment, using the traditional RPN', async () => {
    await t.api().post(url('/operations/fmea')).send({ processStep: 'x' }).expect(400);
    const res = await t
      .api()
      .post(url('/operations/fmea'))
      .send({
        ...item,
        defectTypeId: black,
        machineCode: 'imm-1',
        productId: p.preformId,
        initial: { severity: 8, occurrence: 5, detection: 6, rationale: 'Customer rejects lots; seen weekly' },
      })
      .expect(201);
    itemId = res.body.id;
    expect(res.body).toMatchObject({ number: 'FMEA-0001', status: 'open', machineCode: 'IMM-1' });
    expect(res.body.current).toMatchObject({
      stage: 'initial',
      severity: 8,
      occurrence: 5,
      detection: 6,
      method: { key: 'rpn', version: 1, label: 'Traditional RPN (Severity × Occurrence × Detection)' },
      result: { rpn: 240 },
      display: 'RPN 240',
      ratedBy: tenant.adminEmail,
    });
    expect(res.body.method.description).toMatch(/not the AIAG & VDA 2019 Action Priority method/);

    const second = await t
      .api()
      .post(url('/operations/fmea'))
      .send({
        ...item,
        failureMode: 'Short shot',
        initial: { severity: 6, occurrence: 3, detection: 2, rationale: 'r' },
      })
      .expect(201);
    expect(second.body.number).toBe('FMEA-0002');
    const list = await t.api().get(url('/operations/fmea')).expect(200);
    expect(list.body.items.map((i: { number: string }) => i.number)).toEqual(['FMEA-0001', 'FMEA-0002']); // 240 > 36
    expect(list.body.method.key).toBe('rpn');
    expect(list.body.methods.map((m: { key: string }) => m.key)).toEqual(['rpn']);
  });

  it('shows recorded occurrence evidence beside the rating, as a lower bound', async () => {
    const res = await t
      .api()
      .get(url(`/operations/fmea/${itemId}`))
      .expect(200);
    expect(res.body.evidence).toMatchObject({
      entries: 2,
      entriesWithLines: 1,
      units: 200_000,
      defectUnits: 250,
      ppm: 1250,
    });
    expect(res.body.evidence.note).toMatch(/lower bound/);
    expect(res.body.current.occurrence).toBe(5); // the team's rating is untouched
  });

  it('validates ratings and keeps assessments append-only in the database', async () => {
    const bad = await t
      .api()
      .post(url(`/operations/fmea/${itemId}/ratings`))
      .send({ severity: 11, occurrence: 0, detection: 3, rationale: 'x' })
      .expect(400);
    expect(Object.keys(bad.body.fields ?? {}).length + (bad.body.message ? 1 : 0)).toBeGreaterThan(0);
    await t
      .api()
      .post(url(`/operations/fmea/${itemId}/ratings`))
      .send({ severity: 8, occurrence: 5, detection: 6, rationale: '  ' })
      .expect(400);
    // A revised assessment needs the action taken first.
    const early = await t
      .api()
      .post(url(`/operations/fmea/${itemId}/ratings`))
      .send({ stage: 'revised', severity: 8, occurrence: 2, detection: 3, rationale: 'After the new nozzle' })
      .expect(400);
    expect(early.body.message).toMatch(/action taken first/);

    const row = await t.owner.oiFmeaRating.findFirstOrThrow({ where: { itemId } });
    await expect(t.owner.oiFmeaRating.update({ where: { id: row.id }, data: { severity: 1 } })).rejects.toThrow(
      /append-only/,
    );
    await expect(t.owner.oiFmeaRating.delete({ where: { id: row.id } })).rejects.toThrow(/append-only/);
  });

  it('moves through statuses only with the facts recorded, and re-rates after the action', async () => {
    const base = `/operations/fmea/${itemId}`;
    await t.api().patch(url(base)).send({ status: 'action_planned' }).expect(400);
    await t
      .api()
      .patch(url(base))
      .send({ recommendedAction: 'Replace nozzle tips every 3 months', status: 'action_planned' })
      .expect(200);
    await t.api().patch(url(base)).send({ status: 'action_taken' }).expect(400);
    await t
      .api()
      .patch(url(base))
      .send({ actionTaken: 'Tips replaced 12 Nov; PM schedule updated', status: 'action_taken' })
      .expect(200);
    const revised = await t
      .api()
      .post(url(`${base}/ratings`))
      .send({ stage: 'revised', severity: 8, occurrence: 2, detection: 6, rationale: 'No black specks since' })
      .expect(201);
    expect(revised.body.current).toMatchObject({ stage: 'revised', result: { rpn: 96 } });
    expect(revised.body.initial).toMatchObject({ stage: 'initial', result: { rpn: 240 } });
    expect(revised.body.history).toHaveLength(2);

    await t.api().patch(url(base)).send({ status: 'closed' }).expect(200);
    await t.api().patch(url(base)).send({ effect: 'x' }).expect(409);
    await t
      .api()
      .post(url(`${base}/ratings`))
      .send({ severity: 1, occurrence: 1, detection: 1, rationale: 'x' })
      .expect(409);
    await t.api().patch(url(base)).send({ status: 'open' }).expect(200);

    const audit = await t.owner.auditLog.findMany({ where: { entityId: itemId }, orderBy: { createdAt: 'asc' } });
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining(['oi.fmea.created', 'oi.fmea.rated', 'oi.fmea.status']),
    );
    const rated = audit.filter((a) => a.action === 'oi.fmea.rated');
    expect(rated.at(-1)?.metadata).toMatchObject({ method: 'rpn', methodVersion: 1, result: { rpn: 96 } });
  });

  it('keeps an assessment made with another method exactly as recorded', async () => {
    // Simulates a future method (e.g. Action Priority from the verified table) having been used earlier.
    await t.owner.oiFmeaRating.create({
      data: {
        companyId: tenant.companyId,
        itemId,
        stage: 'REVISED',
        severity: 8,
        occurrence: 2,
        detection: 6,
        method: 'future-method',
        methodVersion: 3,
        result: { priority: 'L' },
        rationale: 'Made with another method',
      },
    });
    const res = await t
      .api()
      .get(url(`/operations/fmea/${itemId}`))
      .expect(200);
    const last = res.body.history.at(-1);
    expect(last).toMatchObject({
      method: { key: 'future-method', version: 3 },
      result: { priority: 'L' },
      rank: null,
    });
    // Earlier RPN assessments are unchanged.
    expect(
      res.body.history
        .filter((h: { method: { key: string } }) => h.method.key === 'rpn')
        .map((h: { result: object }) => h.result),
    ).toEqual([{ rpn: 240 }, { rpn: 96 }]);
  });

  it('applies permissions and tenant isolation', async () => {
    await createUser(t, {
      companyId: tenant.companyId,
      roleId: tenant.roles.VIEWER,
      email: 'viewer@plant.test',
      name: 'V',
    });
    const viewer = await signIn(t, 'viewer@plant.test');
    await t.api(viewer).get(url('/operations/fmea')).expect(200);
    await t.api(viewer).post(url('/operations/fmea')).send(item).expect(403);
    await t
      .api(viewer)
      .post(url(`/operations/fmea/${itemId}/ratings`))
      .send({ severity: 1, occurrence: 1, detection: 1, rationale: 'x' })
      .expect(403);

    const other = await createCompany(t, { name: 'Other Plant' });
    expect((await t.api(other.adminToken).get(url('/operations/fmea')).expect(200)).body.items).toEqual([]);
    await t
      .api(other.adminToken)
      .get(url(`/operations/fmea/${itemId}`))
      .expect(404);
    const foreign = await t
      .api(other.adminToken)
      .post(url('/operations/fmea'))
      .send({ ...item, defectTypeId: black, productId: p.preformId })
      .expect(400);
    expect(foreign.body.fields).toMatchObject({ defectTypeId: 'Not found', productId: 'Not found' });
    // Numbering is per company.
    const own = await t.api(other.adminToken).post(url('/operations/fmea')).send(item).expect(201);
    expect(own.body.number).toBe('FMEA-0001');
  });
});
