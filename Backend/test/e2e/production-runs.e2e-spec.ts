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
 * D8 slice 2 on PostgreSQL with row-level security: the unified run save writes the machine entry and the
 * stock record with the same quantities, linked, atomically; rollout mode is changed only by a Super Admin,
 * with a reason, audited; retries are idempotent; no double posting across legacy and unified paths; one
 * lock order under concurrency; reports, OEE and stock agree; tenant isolation.
 */
describe('Unified production runs (D8 slice 2, e2e)', () => {
  let t: TestApp;
  let p: Plant;
  let tenant: TenantFixture;
  let sa: string;
  let other: Awaited<ReturnType<typeof createCompany>>;
  let n = 0;
  const key = () => `run-key-${Date.now()}-${++n}`;

  const run = (offset: number, extra: object = {}) => ({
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
    scrapUnits: 40,
    reworkUnits: 10,
    ...extra,
  });
  const post = (entries: object[], k = key(), token?: string) =>
    t.api(token).post(url('/production/runs')).send({ idempotencyKey: k, entries });
  const stock = async (path: string, field: string) => (await t.api().get(url(path)).expect(200)).body[field];
  const counts = async () => ({
    machine: await t.owner.production.count({ where: { companyId: tenant.companyId } }),
    product: await t.owner.productProduction.count({ where: { companyId: tenant.companyId } }),
    movements: await t.owner.stockMovement.count({ where: { companyId: tenant.companyId } }),
    submissions: await t.owner.productionRunSubmission.count({ where: { companyId: tenant.companyId } }),
  });

  beforeAll(async () => {
    t = await createTestApp();
    tenant = await resetDatabase(t);
    p = await buildPlant(t);
    await t
      .api()
      .post(url('/machine'))
      .send({
        machineId: 'IMM-2',
        machineName: 'Bottle line',
        machineType: 'Blow',
        manufacturer: 'M',
        modelNumber: '2',
        machineLocation: 'B',
        voltagePhase: '415',
        coolingSystemType: 'Water',
        lastMaintenanceDate: day(-30),
        nextScheduledMaintenanceDate: day(3),
        maintenanceFrequency: 'Monthly',
        supplierContact: 'S',
        idealCycleTime: 0.5,
        availableMachineTime: 22,
      })
      .expect(201);
    await createUser(t, { email: 'sa@neuraops.test', name: 'SA', superAdmin: true });
    sa = await signIn(t, 'sa@neuraops.test', 'platform');
    other = await createCompany(t, { name: 'Other Plant' });
  }, 60_000);
  afterAll(() => t.close());

  it('keeps every company on the legacy workflow until a Super Admin changes it', async () => {
    expect((await t.api().get(url('/production/recording-mode')).expect(200)).body.mode).toBe('legacy');
    const refused = await post([run(-1)]).expect(409);
    expect(refused.body.message).toMatch(/not enabled for this company/);
    expect((await counts()).machine).toBe(0);
  });

  it('lets only a Super Admin change the mode, with a reason, audited, without returning production data', async () => {
    const path = url(`/platform/companies/${tenant.companyId}/production-recording-mode`);
    await t.api().post(path).send({ mode: 'pilot', reason: 'x' }).expect(403); // Company Admin
    await t.api(sa).post(path).send({ mode: 'pilot', reason: '  ' }).expect(400);
    await t.api(sa).post(path).send({ mode: 'unified', reason: 'too early' }).expect(409);
    const ok = await t
      .api(sa)
      .post(path)
      .send({ mode: 'pilot', reason: 'Pilot agreed with the plant head' })
      .expect(200);
    expect(Object.keys(ok.body).sort()).toEqual(['changedAt', 'changedBy', 'companyId', 'mode', 'reason']);
    expect(ok.body).toMatchObject({ mode: 'pilot', changedBy: 'sa@neuraops.test' });
    await t.api(sa).post(path).send({ mode: 'pilot', reason: 'again' }).expect(409);
    const audit = await t.owner.auditLog.findFirstOrThrow({
      where: { action: 'company.production_recording_mode_changed' },
    });
    expect(audit).toMatchObject({ companyId: tenant.companyId, actorEmail: 'sa@neuraops.test' });
    expect(audit.metadata).toMatchObject({ from: 'legacy', to: 'pilot', reason: 'Pilot agreed with the plant head' });
    expect((await t.api().get(url('/production/recording-mode')).expect(200)).body.mode).toBe('pilot');
    // Other companies are untouched, and a Super Admin session cannot record production.
    expect((await t.api(other.adminToken).get(url('/production/recording-mode')).expect(200)).body.mode).toBe('legacy');
    await post([run(-1)], key(), sa).expect(403);
  });

  it('saves a run as a linked pair with the same quantities, stock and OEE, in one transaction', async () => {
    const resinBefore = await stock(`/rawmaterial/${p.resinId}`, 'rawMaterial').then((r) => r.currentStockLevel);
    const res = await post([run(-1)]).expect(201);
    expect(res.body).toMatchObject({ replayed: false });
    const [r] = res.body.runs;
    const m = await t.owner.production.findUniqueOrThrow({ where: { id: r.productionId } });
    const pe = await t.owner.productProduction.findUniqueOrThrow({ where: { id: r.productEntryId } });
    expect(pe.productionId).toBe(m.id);
    for (const f of ['totalUnitsProduced', 'scrapUnits', 'reworkUnits'] as const) expect(pe[f]).toBe(m[f]);
    expect(pe.goodUnitsProduced).toBe(3960);
    expect(m.goodUnitsProduced).toBe(3960);
    expect(m.oee).toBeGreaterThan(0);
    const preform = await stock(`/product/${p.preformId}`, 'product');
    expect(preform.currentStock).toBe(3960);
    const resinAfter = await stock(`/rawmaterial/${p.resinId}`, 'rawMaterial').then((x) => x.currentStockLevel);
    expect(resinBefore - resinAfter).toBeCloseTo(100, 6); // 4,000 × 0.025 kg
    const mv = await t.owner.stockMovement.findMany({ where: { referenceId: r.productEntryId } });
    expect(mv.map((x) => x.movementType).sort()).toEqual(['PRODUCTION_ISSUE', 'PRODUCTION_OUTPUT']);
    expect(await t.owner.auditLog.count({ where: { action: 'production.runs_recorded' } })).toBe(1);
  });

  it('makes components before the products that use them in the same batch', async () => {
    const res = await post([
      run(-2, {
        machineId: 'IMM-2',
        productId: p.bottleId,
        totalUnitsProduced: 1000,
        scrapUnits: 0,
        reworkUnits: 0,
        idealCycleTime: 0.5,
      }),
      run(-2, { totalUnitsProduced: 2000, scrapUnits: 0, reworkUnits: 0 }),
    ]).expect(201);
    // Results come back in the submitted order.
    expect(res.body.runs.map((x: { productId: string }) => x.productId)).toEqual([p.bottleId, p.preformId]);
    expect((await stock(`/product/${p.bottleId}`, 'product')).currentStock).toBe(1000);
  });

  it('is idempotent: a retry returns the saved result and writes nothing; a reused key with other content is refused', async () => {
    const k = key();
    const body = [run(-3)];
    const first = await post(body, k).expect(201);
    const before = await counts();
    const again = await post(body, k).expect(201);
    expect(again.body).toMatchObject({ replayed: true, runs: first.body.runs });
    expect(await counts()).toEqual(before);
    const changed = await post([run(-3, { scrapUnits: 41 })], k).expect(409);
    expect(changed.body.fields.idempotencyKey).toBeDefined();
    expect(await counts()).toEqual(before);
  });

  it('handles two identical submissions at the same time as one', async () => {
    const k = key();
    const before = await counts();
    const [a, b] = await Promise.all([post([run(-4)], k), post([run(-4)], k)]);
    expect([a.status, b.status].sort()).toEqual([201, 201]);
    expect([a.body.replayed, b.body.replayed].sort()).toEqual([false, true]);
    const after = await counts();
    expect(after.machine - before.machine).toBe(1);
    expect(after.product - before.product).toBe(1);
  });

  it('writes nothing when any run of the batch fails', async () => {
    const before = await counts();
    const resin = await stock(`/rawmaterial/${p.resinId}`, 'rawMaterial').then((r) => r.currentStockLevel);
    // Second run needs far more resin than there is.
    const bad = await post([
      run(-5),
      run(-5, { shift: 'Night', totalUnitsProduced: 1_000_000, scrapUnits: 0, reworkUnits: 0 }),
    ]).expect(400);
    expect(bad.body.message).toMatch(/not enough stock/);
    expect(await counts()).toEqual(before);
    expect(await stock(`/rawmaterial/${p.resinId}`, 'rawMaterial').then((r) => r.currentStockLevel)).toBe(resin);
  });

  it('never posts the same run twice across the legacy and unified paths', async () => {
    // Legacy product entry after a unified run (same day, shift, product, machine).
    const dup = await t
      .api()
      .post(url('/productproduction'))
      .send({
        productId: p.preformId,
        machineId: 'IMM-1',
        productionDate: day(-1, 8),
        shift: 'Day',
        totalUnitsProduced: 100,
      })
      .expect(400);
    expect(dup.body.message).toMatch(/already recorded with the production run entry/);
    // ...also without a machine on the legacy entry.
    await t
      .api()
      .post(url('/productproduction'))
      .send({ productId: p.preformId, productionDate: day(-1, 8), shift: 'Day', totalUnitsProduced: 100 })
      .expect(400);
    // Legacy machine entry for the same run.
    await t.api().post(url('/production')).send(run(-1)).expect(400);
    // Unified run after a legacy product entry for the same run.
    await t
      .api()
      .post(url('/productproduction'))
      .send({
        productId: p.preformId,
        machineId: 'IMM-1',
        productionDate: day(-6, 8),
        shift: 'Day',
        totalUnitsProduced: 100,
      })
      .expect(201);
    const clash = await post([run(-6)]).expect(400);
    expect(clash.body.message).toMatch(/already recorded with the product daily entry/);
    // A different shift is a different run.
    await post([run(-6, { shift: 'Night' })]).expect(201);
  });

  it('serialises concurrent saves in one lock order without deadlocks or double posting', async () => {
    const before = await counts();
    // Same machine, shift and product from two submissions: exactly one is saved.
    const [a, b] = await Promise.all([post([run(-7)]), post([run(-7)])]);
    expect([a.status, b.status].sort()).toEqual([201, 400]);
    // Different machines consuming the same resin at the same time: both saved, stock exact.
    const resin = await stock(`/rawmaterial/${p.resinId}`, 'rawMaterial').then((r) => r.currentStockLevel);
    const [c, d] = await Promise.all([
      post([run(-8, { totalUnitsProduced: 1000, scrapUnits: 0, reworkUnits: 0 })]),
      post([run(-8, { machineId: 'IMM-2', totalUnitsProduced: 1000, scrapUnits: 0, reworkUnits: 0 })]),
    ]);
    expect([c.status, d.status]).toEqual([201, 201]);
    const after = await stock(`/rawmaterial/${p.resinId}`, 'rawMaterial').then((r) => r.currentStockLevel);
    expect(resin - after).toBeCloseTo(50, 6);
    expect((await counts()).machine - before.machine).toBe(3);
  });

  it('keeps reports, OEE and stock consistent with the runs', async () => {
    const machines = (await t.api().get(url('/production')).expect(200)).body.productions as Array<{
      totalUnitsProduced: number;
      goodUnitsProduced: number;
      scrapUnits: number;
    }>;
    const products = (await t.api().get(url('/productproduction')).expect(200)).body.productions as Array<{
      goodUnitsProduced: number;
    }>;
    const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
    const kpis = (await t.api().get(url('/intelligence/reports/production-achievement?days=30')).expect(200)).body
      .kpis as Array<{ id: string; value: number }>;
    expect(kpis.find((k) => k.id === 'prod.total_units')!.value).toBe(sum(machines.map((r) => r.totalUnitsProduced)));
    expect(kpis.find((k) => k.id === 'prod.good_units')!.value).toBe(sum(machines.map((r) => r.goodUnitsProduced)));
    // Every unified run's stock record has the same good units as its machine entry.
    const linked = await t.owner.productProduction.findMany({
      where: { companyId: tenant.companyId, productionId: { not: null } },
      include: { production: true },
    });
    expect(linked.length).toBeGreaterThan(0);
    for (const l of linked) expect(l.goodUnitsProduced).toBe(l.production!.goodUnitsProduced);
    expect(products.length).toBe(linked.length + 1); // + the one legacy product entry
    const rec = (await t.api().get(url('/inventory/reconciliation')).expect(200)).body;
    expect(rec.mismatches).toEqual([]);
  });

  it('keeps runs, submissions and keys within the company', async () => {
    const otherRun = await t
      .api(other.adminToken)
      .post(url('/production/runs'))
      .send({ idempotencyKey: key(), entries: [run(-1)] })
      .expect(409);
    expect(otherRun.body.message).toMatch(/not enabled/);
    expect((await t.api(other.adminToken).get(url('/productproduction')).expect(200)).body.productions).toEqual([]);
    expect(await t.owner.productionRunSubmission.count({ where: { companyId: other.companyId } })).toBe(0);
    // The same idempotency key in another pilot company is a separate submission.
    await t
      .api(sa)
      .post(url(`/platform/companies/${other.companyId}/production-recording-mode`))
      .send({ mode: 'pilot', reason: 'test' })
      .expect(200);
    const shared = 'shared-key-123';
    await post([run(-9)], shared).expect(201);
    const theirs = await t
      .api(other.adminToken)
      .post(url('/production/runs'))
      .send({ idempotencyKey: shared, entries: [run(-9)] })
      .expect(400);
    expect(theirs.body.message).toMatch(/Machine IMM-1 does not exist|does not exist/); // their own data, not a replay of ours
  });
});
