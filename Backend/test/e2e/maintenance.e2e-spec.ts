import { AccessService } from '../../src/modules/access/access.service';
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
import { buildPlant } from './fixtures';

/**
 * Maintenance jobs (owner decision D10) on PostgreSQL with row-level security: operators report, the
 * Maintenance role manages, Production Managers approve and release; approval updates machine dates (next
 * date only with a preventive interval); only a recorded release sets the machine running.
 */
describe('Maintenance jobs (e2e)', () => {
  let t: TestApp;
  let tenant: TenantFixture;
  let op: string;
  let mt: string;
  let pm: string;
  let jobId: string;

  const machine = () =>
    t.owner.machine.findFirstOrThrow({ where: { companyId: tenant.companyId, machineId: 'IMM-1' } });
  const ymd = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  beforeAll(async () => {
    t = await createTestApp();
    tenant = await resetDatabase(t);
    await buildPlant(t);
    for (const [role, email] of [
      ['PRODUCTION_OPERATOR', 'op@plant.test'],
      ['MAINTENANCE', 'mt@plant.test'],
      ['PRODUCTION_MANAGER', 'pm@plant.test'],
    ] as const) {
      await createUser(t, { companyId: tenant.companyId, roleId: tenant.roles[role], email, name: role });
    }
    op = await signIn(t, 'op@plant.test');
    mt = await signIn(t, 'mt@plant.test');
    pm = await signIn(t, 'pm@plant.test');
  }, 60_000);
  afterAll(() => t.close());

  it('lets operators report problems but not plan maintenance', async () => {
    await t.api(op).post(url('/maintenance/jobs')).send({ machineId: 'IMM-1' }).expect(400);
    const res = await t
      .api(op)
      .post(url('/maintenance/jobs'))
      .send({ machineId: 'imm-1', type: 'breakdown', title: 'Heater zone 3 not reaching temperature' })
      .expect(201);
    jobId = res.body.id;
    expect(res.body).toMatchObject({
      number: 'MJ-0001',
      status: 'reported',
      type: 'breakdown',
      machineId: 'IMM-1',
      reportedBy: 'op@plant.test',
    });
    await t
      .api(op)
      .post(url('/maintenance/jobs'))
      .send({ machineId: 'IMM-1', type: 'preventive', title: 'PM' })
      .expect(403);
    await t
      .api(op)
      .post(url(`/maintenance/jobs/${jobId}/start`))
      .send({})
      .expect(403);
    await t.api(op).post(url('/maintenance/jobs')).send({ machineId: 'NOPE', type: 'request', title: 'x' }).expect(400);
  });

  it('lets maintenance run the job but not approve it', async () => {
    // The machine is down while it is repaired.
    await t
      .api()
      .put(url(`/machine/${(await machine()).id}`))
      .send({ status: 'Breakdown' })
      .expect(200);
    await t
      .api(mt)
      .post(url(`/maintenance/jobs/${jobId}/start`))
      .send({})
      .expect(200);
    await t
      .api(mt)
      .post(url(`/maintenance/jobs/${jobId}/complete`))
      .send({ workDone: ' ' })
      .expect(400);
    const done = await t
      .api(mt)
      .post(url(`/maintenance/jobs/${jobId}/complete`))
      .send({ workDone: 'Replaced heater band on zone 3; checked thermocouple' })
      .expect(200);
    expect(done.body).toMatchObject({ status: 'completed', completedBy: 'mt@plant.test' });
    await t
      .api(mt)
      .post(url(`/maintenance/jobs/${jobId}/approve`))
      .send({})
      .expect(403);
  });

  it('sends work back with a reason, then approval sets the last date only, not the running status', async () => {
    await t
      .api(pm)
      .post(url(`/maintenance/jobs/${jobId}/reject`))
      .send({})
      .expect(400);
    const back = await t
      .api(pm)
      .post(url(`/maintenance/jobs/${jobId}/reject`))
      .send({ note: 'Zone 3 still 10 °C low' })
      .expect(200);
    expect(back.body).toMatchObject({ status: 'in_progress', completedAt: null });
    await t
      .api(mt)
      .post(url(`/maintenance/jobs/${jobId}/complete`))
      .send({ workDone: 'Second heater band replaced; zone 3 at set point' })
      .expect(200);

    const before = await machine();
    const ok = await t
      .api(pm)
      .post(url(`/maintenance/jobs/${jobId}/approve`))
      .send({ note: 'Checked at the press' })
      .expect(200);
    expect(ok.body).toMatchObject({
      status: 'approved',
      approvedBy: 'pm@plant.test',
      awaitingRelease: true,
      setNextMaintenance: null,
    });
    const after = await machine();
    expect(ymd(after.lastMaintenanceDate)).toBe(ymd(new Date()));
    expect(after.nextScheduledMaintenanceDate?.getTime()).toBe(before.nextScheduledMaintenanceDate?.getTime()); // no preventive interval
    expect(after.status).toBe('BREAKDOWN'); // approval never declares the machine running
    const audit = await t.owner.auditLog.findMany({ where: { entityId: jobId }, orderBy: { createdAt: 'asc' } });
    expect(audit.map((a) => a.action)).toEqual([
      'maintenance.reported',
      'maintenance.sent_back',
      'maintenance.approved',
    ]);
    expect(JSON.stringify(audit[2].metadata)).toMatch(/unchanged \(no preventive interval\)/);
  });

  it('declares the machine running only through a recorded release', async () => {
    await t
      .api(mt)
      .post(url(`/maintenance/jobs/${jobId}/release`))
      .send({ inspection: 'x' })
      .expect(403);
    await t
      .api(pm)
      .post(url(`/maintenance/jobs/${jobId}/release`))
      .send({ inspection: '  ' })
      .expect(400);
    const rel = await t
      .api(pm)
      .post(url(`/maintenance/jobs/${jobId}/release`))
      .send({ inspection: 'Trial shots OK; zone temperatures within ±2 °C' })
      .expect(200);
    expect(rel.body).toMatchObject({ releasedBy: 'pm@plant.test', awaitingRelease: false });
    expect((await machine()).status).toBe('RUNNING');
    await t
      .api(pm)
      .post(url(`/maintenance/jobs/${jobId}/release`))
      .send({ inspection: 'again' })
      .expect(409);
    await t
      .api(mt)
      .patch(url(`/maintenance/jobs/${jobId}`))
      .send({ title: 'x' })
      .expect(409);
    expect(await t.owner.auditLog.count({ where: { entityId: jobId, action: 'maintenance.machine_released' } })).toBe(
      1,
    );
  });

  it('moves the next date for preventive work when the machine has an interval', async () => {
    await t
      .api()
      .put(url(`/machine/${(await machine()).id}`))
      .send({ maintenanceIntervalDays: 90 })
      .expect(200);
    await t
      .api()
      .put(url(`/machine/${(await machine()).id}`))
      .send({ maintenanceIntervalDays: 0 })
      .expect(400);
    const pmJob = await t
      .api(mt)
      .post(url('/maintenance/jobs'))
      .send({ machineId: 'IMM-1', type: 'preventive', title: 'Quarterly service' })
      .expect(201);
    const id = pmJob.body.id;
    await t
      .api(mt)
      .post(url(`/maintenance/jobs/${id}/plan`))
      .send({})
      .expect(400);
    const planned = new Date();
    await t
      .api(mt)
      .post(url(`/maintenance/jobs/${id}/plan`))
      .send({ plannedDate: ymd(planned) })
      .expect(200);
    await t
      .api(mt)
      .post(url(`/maintenance/jobs/${id}/start`))
      .send({})
      .expect(200);
    await t
      .api(mt)
      .post(url(`/maintenance/jobs/${id}/complete`))
      .send({ workDone: 'Nozzles cleaned, check rings replaced' })
      .expect(200);
    await t
      .api(pm)
      .post(url(`/maintenance/jobs/${id}/approve`))
      .send({})
      .expect(200);
    const m = await machine();
    const expected = new Date();
    expected.setHours(0, 0, 0, 0);
    expected.setDate(expected.getDate() + 90);
    expect(ymd(m.nextScheduledMaintenanceDate)).toBe(ymd(expected));
  });

  it('cancels only with a reason and keeps the facts each status needs in the database', async () => {
    const r = await t
      .api(op)
      .post(url('/maintenance/jobs'))
      .send({ machineId: 'IMM-1', type: 'request', title: 'Guard door sticks' })
      .expect(201);
    await t
      .api(mt)
      .post(url(`/maintenance/jobs/${r.body.id}/cancel`))
      .send({})
      .expect(400);
    const c = await t
      .api(mt)
      .post(url(`/maintenance/jobs/${r.body.id}/cancel`))
      .send({ note: 'Duplicate of MJ-0001' })
      .expect(200);
    expect(c.body).toMatchObject({ status: 'cancelled', cancelReason: 'Duplicate of MJ-0001' });
    await expect(
      t.owner.maintenanceJob.update({ where: { id: r.body.id }, data: { status: 'APPROVED' } }),
    ).rejects.toThrow(/maintenance_jobs_status_facts/);
  });

  it('measures MTTR from breakdown jobs next to the declared values', async () => {
    const s = await t.api(pm).get(url('/maintenance/summary')).expect(200);
    const m = s.body.machines.find((x: { machineId: string }) => x.machineId === 'IMM-1');
    expect(m.measured).toMatchObject({ breakdowns: 1, repairsMeasured: 1, mtbfHours: null });
    expect(m).toMatchObject({ maintenanceIntervalDays: 90, openJobs: 0 });
    expect(m.declared).toHaveProperty('mtbfHours');
    await t
      .api()
      .delete(url(`/machine/${(await machine()).id}`))
      .expect(400); // maintenance history keeps the machine
  });

  it('creates the Maintenance role in companies that existed before it', async () => {
    const other = await createCompany(t, { name: 'Older Plant' });
    await t.owner.rolePermission.deleteMany({ where: { role: { companyId: other.companyId, key: 'MAINTENANCE' } } });
    await t.owner.role.deleteMany({ where: { companyId: other.companyId, key: 'MAINTENANCE' } });
    await t.app.get(AccessService).syncCatalog();
    const role = await t.owner.role.findFirst({
      where: { companyId: other.companyId, key: 'MAINTENANCE' },
      include: { permissions: true },
    });
    expect(role?.permissions.map((p) => p.permissionKey).sort()).toEqual(
      [
        'dashboard.view',
        'machines.view',
        'maintenance.create',
        'maintenance.manage',
        'maintenance.view',
        'production.view',
      ].sort(),
    );
    // Isolation: another company sees none of this company's jobs.
    expect((await t.api(other.adminToken).get(url('/maintenance/jobs')).expect(200)).body.items).toEqual([]);
    await t
      .api(other.adminToken)
      .get(url(`/maintenance/jobs/${jobId}`))
      .expect(404);
    const without = await createCompany(t, {
      name: 'No Maintenance Plant',
      modules: ['machines', 'products', 'inventory', 'production'],
    });
    await t.api(without.adminToken).get(url('/maintenance/jobs')).expect(403);
  });
});
