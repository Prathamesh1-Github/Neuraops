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
 * Poka-Yoke proposals (owner decision OI-10) on PostgreSQL with row-level security: proposal → trial →
 * verified only by an approver with evidence (enforced in the API and in the database), rejection with a
 * reason, effectiveness evidence from defect lines, audit, permissions and tenant isolation.
 */
describe('Poka-Yoke proposals (e2e)', () => {
  let t: TestApp;
  let p: Plant;
  let tenant: TenantFixture;
  let pm: string;
  let black: string;
  let id: string;
  const ymd = (offset: number) => day(offset).slice(0, 10);

  beforeAll(async () => {
    t = await createTestApp();
    tenant = await resetDatabase(t);
    p = await buildPlant(t);
    black = (await t.api().post(url('/defect-types')).send({ code: 'BLKSPK', name: 'Black specks' }).expect(201)).body
      .defectType._id;
    // Before the trial (days −8, −7): 300 black specks per 100,000; during (−3, −2): 50.
    for (const [k, qty] of [
      [-8, 300],
      [-7, 300],
      [-3, 50],
      [-2, 50],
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
          defects: [{ defectTypeId: black, quantity: qty }],
        })
        .expect(201);
    }
    await createUser(t, {
      companyId: tenant.companyId,
      roleId: tenant.roles.PRODUCTION_MANAGER,
      email: 'pm@plant.test',
      name: 'PM',
    });
    pm = await signIn(t, 'pm@plant.test');
  }, 60_000);
  afterAll(() => t.close());

  const proposal = {
    title: 'Nozzle-tip temperature alarm',
    description: 'Thermocouple on the nozzle tip stops the press above 290 °C',
    kind: 'prevention',
    method: 'fixed_value',
  };

  it('records a numbered proposal; a manager runs the trial', async () => {
    await t.api(pm).post(url('/operations/poka-yoke')).send({ title: 'x' }).expect(400);
    const res = await t
      .api(pm)
      .post(url('/operations/poka-yoke'))
      .send({ ...proposal, defectTypeId: black, machineCode: 'imm-1' })
      .expect(201);
    id = res.body.id;
    expect(res.body).toMatchObject({
      number: 'PY-0001',
      status: 'proposed',
      kind: 'prevention',
      method: 'fixed_value',
      machineCode: 'IMM-1',
    });
    expect(res.body.effectiveness).toBeNull(); // no trial yet

    await t
      .api(pm)
      .patch(url(`/operations/poka-yoke/${id}`))
      .send({ status: 'trial' })
      .expect(400);
    await t
      .api(pm)
      .patch(url(`/operations/poka-yoke/${id}`))
      .send({ status: 'verified' })
      .expect(400);
    const trial = await t
      .api(pm)
      .patch(url(`/operations/poka-yoke/${id}`))
      .send({ status: 'trial', trialFrom: ymd(-4), testResult: 'Alarm tripped twice in the first week' })
      .expect(200);
    expect(trial.body.status).toBe('trial');
  });

  it('shows recorded rates before vs during the trial as evidence', async () => {
    const res = await t
      .api(pm)
      .get(url(`/operations/poka-yoke/${id}`))
      .expect(200);
    const e = res.body.effectiveness;
    expect(e.days).toBe(5); // trial from −4 to today
    expect(e.before).toMatchObject({ entries: 2, units: 200_000, defectUnits: 600, defectPpm: 3000 });
    expect(e.during).toMatchObject({ entries: 2, units: 200_000, defectUnits: 100, defectPpm: 500 });
    expect(e.change.defectPpm).toBe(-2500);
    expect(res.body.status).toBe('trial'); // the numbers never verify on their own
  });

  it('lets only an approver verify, and only with evidence (also enforced by the database)', async () => {
    await t
      .api(pm)
      .post(url(`/operations/poka-yoke/${id}/verify`))
      .send({ evidence: 'Looks good' })
      .expect(403);
    await t
      .api()
      .post(url(`/operations/poka-yoke/${id}/verify`))
      .send({ evidence: '   ' })
      .expect(400);
    await expect(t.owner.oiPokaYoke.update({ where: { id }, data: { status: 'VERIFIED' } })).rejects.toThrow(
      /oi_poka_yokes_verified_has_evidence/,
    );

    const ok = await t
      .api()
      .post(url(`/operations/poka-yoke/${id}/verify`))
      .send({ evidence: 'Black specks 3,000 → 500 ppm over 5 days; alarm tested by heating the tip' })
      .expect(200);
    expect(ok.body).toMatchObject({ status: 'verified', verifiedBy: tenant.adminEmail });
    expect(ok.body.verificationEvidence).toMatch(/3,000 → 500 ppm/);

    await t
      .api(pm)
      .patch(url(`/operations/poka-yoke/${id}`))
      .send({ title: 'x' })
      .expect(409);
    await t
      .api()
      .post(url(`/operations/poka-yoke/${id}/verify`))
      .send({ evidence: 'again' })
      .expect(400);
    const audit = await t.owner.auditLog.findMany({ where: { entityId: id }, orderBy: { createdAt: 'asc' } });
    expect(audit.map((a) => a.action)).toEqual(['oi.pokayoke.created', 'oi.pokayoke.status', 'oi.pokayoke.verified']);
    expect(audit.every((a) => a.companyId === tenant.companyId)).toBe(true);
  });

  it('rejects with a reason and can be proposed again', async () => {
    const res = await t.api(pm).post(url('/operations/poka-yoke')).send(proposal).expect(201);
    const pid = res.body.id;
    await t
      .api(pm)
      .patch(url(`/operations/poka-yoke/${pid}`))
      .send({ status: 'rejected' })
      .expect(400);
    await t
      .api(pm)
      .patch(url(`/operations/poka-yoke/${pid}`))
      .send({ status: 'rejected', rejectionReason: 'Thermocouple does not fit this mould' })
      .expect(200);
    const again = await t
      .api(pm)
      .patch(url(`/operations/poka-yoke/${pid}`))
      .send({ status: 'proposed' })
      .expect(200);
    expect(again.body.status).toBe('proposed');
    await t
      .api(pm)
      .patch(url(`/operations/poka-yoke/${pid}`))
      .send({ trialFrom: ymd(-1), trialTo: ymd(-3) })
      .expect(400);
  });

  it('applies permissions and tenant isolation', async () => {
    await createUser(t, {
      companyId: tenant.companyId,
      roleId: tenant.roles.VIEWER,
      email: 'viewer@plant.test',
      name: 'V',
    });
    const viewer = await signIn(t, 'viewer@plant.test');
    expect((await t.api(viewer).get(url('/operations/poka-yoke')).expect(200)).body.items).toHaveLength(2);
    await t.api(viewer).post(url('/operations/poka-yoke')).send(proposal).expect(403);

    const other = await createCompany(t, { name: 'Other Plant' });
    expect((await t.api(other.adminToken).get(url('/operations/poka-yoke')).expect(200)).body.items).toEqual([]);
    await t
      .api(other.adminToken)
      .get(url(`/operations/poka-yoke/${id}`))
      .expect(404);
    const foreign = await t
      .api(other.adminToken)
      .post(url('/operations/poka-yoke'))
      .send({ ...proposal, defectTypeId: black })
      .expect(400);
    expect(foreign.body.fields).toMatchObject({ defectTypeId: 'Not found' });
  });
});
