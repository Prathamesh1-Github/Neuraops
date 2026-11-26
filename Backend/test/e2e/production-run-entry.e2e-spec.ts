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
 * D8 slice 3 on PostgreSQL with row-level security: unified runs are marked `run_entry` (immutable), can't be
 * deleted through any path while history-linked and legacy entries keep their behaviour; a unified run's times
 * change only with a reason and an audited before/after (Q6), legacy edits unchanged; the read-only preview
 * matches what the save then does to stock and writes nothing; errors name the run; the Super Admin sees the
 * mode history without ERP data; tenant isolation.
 */
describe('Production run entry (D8 slice 3, e2e)', () => {
  let t: TestApp;
  let p: Plant;
  let tenant: TenantFixture;
  let sa: string;
  let operator: string;
  let other: Awaited<ReturnType<typeof createCompany>>;
  let n = 0;
  const key = () => `entry-key-${Date.now()}-${++n}`;
  const ids: Record<string, string> = {};

  const run = (offset: number, extra: object = {}) => ({
    machineId: 'IMM-1',
    productId: p.preformId,
    productionDate: day(offset, 8),
    shift: 'Day',
    operatorName: 'Asha',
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
  const preview = (entries: object[], token?: string) =>
    t.api(token).post(url('/production/runs/preview')).send({ entries });
  const counts = async () => ({
    machine: await t.owner.production.count({ where: { companyId: tenant.companyId } }),
    product: await t.owner.productProduction.count({ where: { companyId: tenant.companyId } }),
    movements: await t.owner.stockMovement.count({ where: { companyId: tenant.companyId } }),
    submissions: await t.owner.productionRunSubmission.count({ where: { companyId: tenant.companyId } }),
    audits: await t.owner.auditLog.count({ where: { companyId: tenant.companyId } }),
  });
  const stockLevels = async () => ({
    resin: (await t.owner.rawMaterial.findFirstOrThrow({ where: { id: p.resinId } })).currentStockLevel,
    preform: (await t.owner.product.findFirstOrThrow({ where: { id: p.preformId } })).currentStock,
    cap: (await t.owner.product.findFirstOrThrow({ where: { id: p.capId } })).currentStock,
    bottle: (await t.owner.product.findFirstOrThrow({ where: { id: p.bottleId } })).currentStock,
  });
  const modePath = () => url(`/platform/companies/${tenant.companyId}/production-recording-mode`);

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
    await createUser(t, { email: 'sa3@neuraops.test', name: 'SA', superAdmin: true });
    sa = await signIn(t, 'sa3@neuraops.test', 'platform');
    await createUser(t, {
      email: 'op3@plant.test',
      name: 'Operator',
      companyId: tenant.companyId,
      roleId: tenant.roles.PRODUCTION_OPERATOR,
    });
    operator = await signIn(t, 'op3@plant.test');
    other = await createCompany(t, { name: 'Other Plant 3' });

    // Recorded while the company is legacy: a machine daily entry, and a pair later linked by the history tool.
    ids.legacy = (await t.api().post(url('/production')).send(run(-20)).expect(201)).body.productionData._id;
    ids.histM = (await t.api().post(url('/production')).send(run(-21)).expect(201)).body.productionData._id;
    ids.histP = (
      await t
        .api()
        .post(url('/productproduction'))
        .send({
          productId: p.preformId,
          machineId: 'IMM-1',
          productionDate: day(-21, 8),
          shift: 'Day',
          totalUnitsProduced: 4000,
          scrapUnits: 40,
          reworkUnits: 10,
        })
        .expect(201)
    ).body.productionData._id;
    await t.owner.productProduction.update({ where: { id: ids.histP }, data: { productionId: ids.histM } });

    await t.api(sa).post(modePath()).send({ mode: 'pilot', reason: 'Slice 3 pilot' }).expect(200);
  }, 60_000);
  afterAll(() => t.close());

  it('marks unified runs as run entries and every other entry as a machine entry', async () => {
    const res = await post([run(-1)]).expect(201);
    ids.runM = res.body.runs[0].productionId;
    ids.runP = res.body.runs[0].productEntryId;
    const rows = await t.owner.production.findMany({ where: { companyId: tenant.companyId } });
    const via = Object.fromEntries(rows.map((r) => [r.id, r.recordedVia]));
    expect(via).toEqual({ [ids.legacy]: 'MACHINE_ENTRY', [ids.histM]: 'MACHINE_ENTRY', [ids.runM]: 'RUN_ENTRY' });
    // The lists say so, so screens don't offer to delete a run (the API refuses anyway).
    const machines = (await t.api().get(url('/production')).expect(200)).body.productions as Array<{
      _id: string;
      recordedVia: string;
    }>;
    expect(machines.find((m) => m._id === ids.runM)!.recordedVia).toBe('run_entry');
    expect(machines.find((m) => m._id === ids.legacy)!.recordedVia).toBe('machine_entry');
    const products = (await t.api().get(url('/productproduction')).expect(200)).body.productions as Array<{
      _id: string;
      recordedVia?: string;
      productionId?: string;
    }>;
    expect(products.find((x) => x._id === ids.runP)).toMatchObject({
      recordedVia: 'run_entry',
      productionId: ids.runM,
    });
    expect(products.find((x) => x._id === ids.histP)).toMatchObject({ recordedVia: 'machine_entry' });
  });

  it('refuses to delete either record of a unified run, through the API and in the database', async () => {
    const before = await counts();
    const stock = await stockLevels();
    const m = await t
      .api()
      .delete(url(`/production/${ids.runM}`))
      .expect(409);
    expect(m.body.message).toMatch(/cannot be deleted.*authorised correction/);
    const pe = await t
      .api()
      .delete(url(`/productproduction/${ids.runP}`))
      .expect(409);
    expect(pe.body.message).toMatch(/cannot be deleted/);
    expect(await counts()).toEqual(before);
    expect(await stockLevels()).toEqual(stock);
    // The database refuses too, and how a row was recorded can never change.
    await expect(t.owner.productProduction.delete({ where: { id: ids.runP } })).rejects.toThrow(/cannot be deleted/);
    await expect(t.owner.production.delete({ where: { id: ids.runM } })).rejects.toThrow();
    await expect(
      t.owner.production.update({ where: { id: ids.runM }, data: { recordedVia: 'MACHINE_ENTRY' } }),
    ).rejects.toThrow(/cannot change/);
    await expect(
      t.owner.production.update({ where: { id: ids.legacy }, data: { recordedVia: 'RUN_ENTRY' } }),
    ).rejects.toThrow(/cannot change/);
  });

  it('edits a unified run’s times only with a reason, audited with before and after', async () => {
    const path = url(`/production/${ids.runM}`);
    const noReason = await t.api().put(path).send({ totalDowntime: 45 }).expect(400);
    expect(noReason.body.fields.reason).toBeDefined();
    const ideal = await t.api().put(path).send({ idealCycleTime: 0.3, reason: 'Faster mould' }).expect(400);
    expect(ideal.body.fields.idealCycleTime).toMatch(/correction/);
    const units = await t.api().put(path).send({ scrapUnits: 50, reason: 'Recount' }).expect(400);
    expect(units.body.fields.scrapUnits).toMatch(/correction/);
    // Operators have no edit permission.
    await t.api(operator).put(path).send({ totalDowntime: 45, reason: 'x' }).expect(403);

    const stock = await stockLevels();
    const pe = await t.owner.productProduction.findUniqueOrThrow({ where: { id: ids.runP } });
    const old = await t.owner.production.findUniqueOrThrow({ where: { id: ids.runM } });
    const ok = await t
      .api()
      .put(path)
      .send({ totalDowntime: 45, operatorName: 'Ravi', idealCycleTime: 0.25, reason: 'Stop log read wrongly' })
      .expect(200);
    expect(ok.body.productionData).toMatchObject({ totalDowntime: 45, operatorName: 'Ravi', totalUnitsProduced: 4000 });
    const audit = await t.owner.auditLog.findFirstOrThrow({
      where: { action: 'production.run_times_edited', entityId: ids.runM },
    });
    expect(audit).toMatchObject({ companyId: tenant.companyId, actorEmail: tenant.adminEmail });
    expect(audit.createdAt).toBeInstanceOf(Date);
    expect(audit.metadata).toMatchObject({
      reason: 'Stop log read wrongly',
      fields: ['operatorName', 'totalDowntime'],
      before: { operatorName: 'Asha', totalDowntime: 30 },
      after: { operatorName: 'Ravi', totalDowntime: 45 },
      availability: { before: old.availability },
      oee: { before: old.oee },
    });
    const derived = audit.metadata as { availability: { after: number }; oee: { after: number } };
    expect(derived.availability.after).toBeLessThan(old.availability);
    expect(derived.oee.after).toBe(ok.body.productionData.oee);
    // Quantities and stock are untouched.
    expect(await t.owner.productProduction.findUniqueOrThrow({ where: { id: ids.runP } })).toEqual(pe);
    expect(await stockLevels()).toEqual(stock);
    // A save that changes nothing is refused rather than audited.
    await t.api().put(path).send({ totalDowntime: 45, reason: 'Again' }).expect(400);
    expect(await t.owner.auditLog.count({ where: { action: 'production.run_times_edited' } })).toBe(1);
  });

  it('leaves the machine daily entry and history-linked pairs as they were', async () => {
    // Legacy edit: no reason needed, no new audit.
    await t
      .api()
      .put(url(`/production/${ids.legacy}`))
      .send({ totalDowntime: 50, idealCycleTime: 0.3 })
      .expect(200);
    expect(await t.owner.auditLog.count({ where: { action: 'production.run_times_edited' } })).toBe(1);
    // History-linked pair: deleted in order through the old screens, as before.
    await t
      .api()
      .delete(url(`/productproduction/${ids.histP}`))
      .expect(200);
    await t
      .api()
      .delete(url(`/production/${ids.histM}`))
      .expect(200);
    await t
      .api()
      .delete(url(`/production/${ids.legacy}`))
      .expect(200);
  });

  it('previews stock impact read-only, with the same maths the save then applies', async () => {
    const batch = [
      // The bottle uses a preform and a cap; the preform run in the same batch is made first.
      run(-2, {
        machineId: 'IMM-2',
        productId: p.bottleId,
        totalUnitsProduced: 1000,
        scrapUnits: 10,
        reworkUnits: 0,
        idealCycleTime: 0.5,
      }),
      run(-2, { totalUnitsProduced: 3000, scrapUnits: 0, reworkUnits: 0, actualMaterialUsed: { 'RM-PET': 80 } }),
    ];
    const before = await counts();
    const stock = await stockLevels();
    const pv = (await preview(batch, operator).expect(200)).body;
    expect(await counts()).toEqual(before); // nothing written, not even an audit entry
    expect(pv).toMatchObject({ canSave: true, shortages: [], problems: [], warnings: [] });
    const resin = pv.materials.find((m: { code: string }) => m.code === 'RM-PET');
    expect(resin).toMatchObject({ consumed: 80, inStock: stock.resin, short: false }); // the actual, not 75
    const prod = Object.fromEntries(
      (pv.products as Array<{ productId: string; added: number; consumed: number; after: number }>).map((x) => [
        x.productId,
        x,
      ]),
    );
    expect(prod[p.preformId]).toMatchObject({ added: 3000, consumed: 1000 });
    expect(prod[p.bottleId]).toMatchObject({ added: 990, consumed: 0 });
    expect(prod[p.capId]).toMatchObject({ added: 0, consumed: 1000 });

    await post(batch).expect(201);
    const after = await stockLevels();
    expect(after.resin).toBeCloseTo(resin.after, 6);
    expect(after.preform).toBe(prod[p.preformId].after);
    expect(after.bottle).toBe(prod[p.bottleId].after);
    expect(after.cap).toBe(prod[p.capId].after);

    // The same batch again: the preview warns about the double posting the save would refuse.
    const again = (await preview(batch).expect(200)).body;
    expect(again.canSave).toBe(false);
    expect(again.warnings.map((w: { run: number }) => w.run)).toEqual([0, 1]);
  });

  it('flags shortages and overlaps in the preview, and the save refuses them independently', async () => {
    const huge = [run(-3, { totalUnitsProduced: 10_000_000, scrapUnits: 0, reworkUnits: 0 })];
    const pv = (await preview(huge).expect(200)).body;
    expect(pv.canSave).toBe(false);
    expect(pv.shortages[0]).toMatchObject({ run: 0 });
    expect(pv.materials[0]).toMatchObject({ code: 'RM-PET', short: true });
    const refused = await post(huge).expect(400);
    expect(refused.body.message).toMatch(/not enough stock/);
    expect(refused.body.fields['entries.0']).toMatch(/not enough stock/);

    // More than a day of planned time on one machine: warned in the preview, refused by the save.
    const long = [
      run(-4, { plannedProductionTime: 720 }),
      run(-4, { shift: 'Night', plannedProductionTime: 720 }),
      run(-4, { shift: 'General', availableMachineTime: 100, plannedProductionTime: 100 }),
    ];
    const overlap = (await preview(long).expect(200)).body;
    expect(overlap.canSave).toBe(false);
    expect(overlap.warnings.some((w: { message: string }) => /1540 minutes.*a day has 1440/.test(w.message))).toBe(
      true,
    );
    const saved = await post(long).expect(400);
    expect(saved.body.fields['entries.2']).toMatch(/a day has 1440/);
  });

  it('names the run an error belongs to', async () => {
    const res = await post([run(-5), run(-5, { shift: 'Night', scrapUnits: 5000 })]).expect(400);
    expect(res.body.fields['entries.1']).toBeDefined();
    expect(res.body.fields['entries.0']).toBeUndefined();
  });

  it('shows the Super Admin the mode, its history and the pilot verification results, and nothing else', async () => {
    await t.api().get(modePath()).expect(403); // Company Admin
    const res = await t.api(sa).get(modePath()).expect(200);
    expect(Object.keys(res.body).sort()).toEqual([
      'changedAt',
      'changedBy',
      'companyId',
      'history',
      'mode',
      'readiness',
      'reason',
    ]);
    // D8 slice 7: in the pilot, each check's result and counts, and the sign-off — no production records.
    expect(Object.keys(res.body.readiness).sort()).toEqual(['checks', 'pilotStartedAt', 'ready', 'signoff']);
    for (const c of res.body.readiness.checks)
      expect(Object.keys(c).sort()).toEqual(['detail', 'id', 'label', 'passed']);
    expect(res.body).toMatchObject({ mode: 'pilot', changedBy: 'sa3@neuraops.test', reason: 'Slice 3 pilot' });
    expect(res.body.history).toEqual([
      expect.objectContaining({ from: 'legacy', to: 'pilot', by: 'sa3@neuraops.test', reason: 'Slice 3 pilot' }),
    ]);
    expect(Object.keys(res.body.history[0]).sort()).toEqual(['at', 'by', 'from', 'reason', 'role', 'to']);
  });

  it('keeps run entry, preview and edits within the company and refuses them in legacy companies', async () => {
    // Legacy company: no preview, no runs.
    await t
      .api(other.adminToken)
      .post(url('/production/runs/preview'))
      .send({ entries: [run(-1)] })
      .expect(409);
    // Another company cannot see, edit or delete this company's run.
    await t
      .api(other.adminToken)
      .put(url(`/production/${ids.runM}`))
      .send({ totalDowntime: 1, reason: 'x' })
      .expect(404);
    await t
      .api(other.adminToken)
      .delete(url(`/productproduction/${ids.runP}`))
      .expect(404);
    // Even in pilot, a preview from another company sees none of this company's machines or stock.
    await t
      .api(sa)
      .post(url(`/platform/companies/${other.companyId}/production-recording-mode`))
      .send({ mode: 'pilot', reason: 'test' })
      .expect(200);
    const theirs = await t
      .api(other.adminToken)
      .post(url('/production/runs/preview'))
      .send({ entries: [run(-1)] })
      .expect(400);
    expect(theirs.body.message).toMatch(/Machine IMM-1 does not exist/);
    expect(JSON.stringify(theirs.body)).not.toMatch(/RM-PET|currentStock/);
  });
});
