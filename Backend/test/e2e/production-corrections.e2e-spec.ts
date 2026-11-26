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
 * D8 slice 4a on PostgreSQL with row-level security: authorised corrections of linked runs (owner decisions Q1/Q2,
 * slice 4 decisions 1–7). Originals kept, superseded and frozen; replacement pairs with the same recording source;
 * stock checked on the net effect; previous-period confirmation; corrected runs not deletable through any path;
 * permission, tenant isolation; one transaction (no partial writes); concurrent corrections and saves.
 */
describe('Production corrections (D8 slice 4a, e2e)', () => {
  let t: TestApp;
  let p: Plant;
  let tenant: TenantFixture;
  let pm: string;
  let operator: string;
  let other: TenantFixture;
  let n = 0;
  const key = () => `corr-key-${Date.now()}-${++n}`;
  const ids: Record<string, string> = {};

  const run = (machineId: string, offset: number, hour: number, shift: string, extra: object = {}) => ({
    machineId,
    productId: p.preformId,
    productionDate: day(offset, hour),
    shift,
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
  const save = async (entries: object[]) => {
    const res = await t.api().post(url('/production/runs')).send({ idempotencyKey: key(), entries });
    if (res.status !== 201) throw new Error(`save → ${res.status} ${JSON.stringify(res.body)}`);
    return res.body.runs as Array<{ productionId: string; productEntryId: string }>;
  };
  /** A correction; previous periods confirmed unless the test says otherwise (dates near a month start). */
  const correct = (id: string, body: object, token?: string) =>
    t
      .api(token)
      .post(url(`/production/${id}/corrections`))
      .send({ confirmPreviousPeriod: true, ...body });
  const preview = (id: string, body: object, token?: string) =>
    t
      .api(token)
      .post(url(`/production/${id}/corrections/preview`))
      .send({ confirmPreviousPeriod: true, ...body });
  const history = (id: string, token?: string) => t.api(token).get(url(`/production/${id}/corrections`));
  const counts = async () => ({
    machine: await t.owner.production.count({ where: { companyId: tenant.companyId } }),
    product: await t.owner.productProduction.count({ where: { companyId: tenant.companyId } }),
    movements: await t.owner.stockMovement.count({ where: { companyId: tenant.companyId } }),
    corrections: await t.owner.productionCorrection.count({ where: { companyId: tenant.companyId } }),
    audits: await t.owner.auditLog.count({ where: { companyId: tenant.companyId } }),
    superseded: await t.owner.production.count({
      where: { companyId: tenant.companyId, supersededAt: { not: null } },
    }),
  });
  const stock = async () => ({
    pet: (await t.owner.rawMaterial.findFirstOrThrow({ where: { id: p.resinId } })).currentStockLevel,
    hdpe: (
      await t.owner.rawMaterial.findFirstOrThrow({ where: { companyId: tenant.companyId, rawMaterialCode: 'RM-HDPE' } })
    ).currentStockLevel,
    preform: (await t.owner.product.findFirstOrThrow({ where: { id: p.preformId } })).currentStock,
    cap: (await t.owner.product.findFirstOrThrow({ where: { id: p.capId } })).currentStock,
    bottle: (await t.owner.product.findFirstOrThrow({ where: { id: p.bottleId } })).currentStock,
  });
  const reconcile = async () => (await t.api().get(url('/inventory/reconciliation')).expect(200)).body;
  const round = (x: number) => Math.round(x * 1e4) / 1e4;

  beforeAll(async () => {
    t = await createTestApp();
    tenant = await resetDatabase(t);
    p = await buildPlant(t);
    await t
      .api()
      .post(url('/machine'))
      .send({
        machineId: 'IMM-2',
        machineName: 'Second press',
        machineType: 'Injection',
        manufacturer: 'M',
        modelNumber: '2',
        machineLocation: 'B',
        voltagePhase: '415',
        coolingSystemType: 'Water',
        lastMaintenanceDate: day(-30),
        nextScheduledMaintenanceDate: day(3),
        maintenanceFrequency: 'Monthly',
        supplierContact: 'S',
        idealCycleTime: 0.25,
        availableMachineTime: 22,
      })
      .expect(201);
    for (const [email, role] of [
      ['pm4@plant.test', 'PRODUCTION_MANAGER'],
      ['op4@plant.test', 'PRODUCTION_OPERATOR'],
    ] as const)
      await createUser(t, { email, name: role, companyId: tenant.companyId, roleId: tenant.roles[role] });
    pm = await signIn(t, 'pm4@plant.test');
    operator = await signIn(t, 'op4@plant.test');
    other = await createCompany(t, { name: 'Other Plant 4' });
    await t.owner.company.update({ where: { id: tenant.companyId }, data: { productionRecordingMode: 'PILOT' } });
  }, 60_000);
  afterAll(() => t.close());

  it('corrects the quantities of a unified run, keeping the original as superseded history', async () => {
    [ids.a] = (await save([run('IMM-1', 0, 8, 'Day')])).map((r) => r.productionId);
    ids.aPe = (await t.owner.productProduction.findFirstOrThrow({ where: { productionId: ids.a } })).id;
    const before = await stock();
    // Ordered by id: both movements of one save share a createdAt, so an unordered read can come back either way.
    const movementsBefore = await t.owner.stockMovement.findMany({
      where: { referenceId: ids.aPe },
      orderBy: { id: 'asc' },
    });
    expect(movementsBefore.map((m) => m.movementType).sort()).toEqual(['PRODUCTION_ISSUE', 'PRODUCTION_OUTPUT']);
    const res = await correct(ids.a, { totalUnitsProduced: 3000, scrapUnits: 30, reason: 'Counter read twice' }).expect(
      201,
    );
    expect(res.body.changedFields).toEqual(['totalUnitsProduced', 'scrapUnits']);
    expect(res.body.before).toMatchObject({ totalUnitsProduced: 4000, scrapUnits: 40, goodUnitsProduced: 3960 });
    expect(res.body.after).toMatchObject({ totalUnitsProduced: 3000, scrapUnits: 30, goodUnitsProduced: 2970 });
    ids.a1 = res.body.after.productionId;
    ids.a1Pe = res.body.after.productEntryId;

    // Stock: the net effect only (3,960 → 2,970 preforms; 100 → 75 kg resin).
    const after = await stock();
    expect(round(after.preform - before.preform)).toBe(-990);
    expect(round(after.pet - before.pet)).toBe(25);
    expect(res.body.stockEffect).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'PF', change: -990 }),
        expect.objectContaining({ code: 'RM-PET', change: 25 }),
      ]),
    );

    // The original pair is kept, superseded by the replacement; the replacement is linked, same source.
    const orig = await t.owner.production.findUniqueOrThrow({ where: { id: ids.a } });
    const origPe = await t.owner.productProduction.findUniqueOrThrow({ where: { id: ids.aPe } });
    expect(orig).toMatchObject({ totalUnitsProduced: 4000, supersededById: ids.a1, recordedVia: 'RUN_ENTRY' });
    expect(orig.supersededAt).toBeInstanceOf(Date);
    expect(origPe).toMatchObject({ totalUnitsProduced: 4000, goodUnitsProduced: 3960, supersededById: ids.a1Pe });
    const repl = await t.owner.production.findUniqueOrThrow({ where: { id: ids.a1 } });
    expect(repl).toMatchObject({
      totalUnitsProduced: 3000,
      scrapUnits: 30,
      recordedVia: 'RUN_ENTRY',
      supersededAt: null,
    });
    expect(await t.owner.productProduction.findUniqueOrThrow({ where: { id: ids.a1Pe } })).toMatchObject({
      productionId: ids.a1,
      totalUnitsProduced: 3000,
      goodUnitsProduced: 2970,
    });

    // Original movements untouched; reversals dated at the original run; the corrected run's movements.
    expect(
      await t.owner.stockMovement.findMany({
        where: { id: { in: movementsBefore.map((m) => m.id) } },
        orderBy: { id: 'asc' },
      }),
    ).toEqual(movementsBefore);
    const reversals = await t.owner.stockMovement.findMany({
      where: { referenceId: ids.aPe, movementType: 'PRODUCTION_REVERSAL' },
      orderBy: { id: 'asc' },
    });
    expect(reversals.map((m) => [m.itemCode, m.quantity]).sort()).toEqual([
      ['PF', -3960],
      ['RM-PET', 100],
    ]);
    expect(reversals.every((m) => m.occurredAt.getTime() === orig.productionDate.getTime())).toBe(true);
    expect(reversals[0].reason).toBe('Corrected: Counter read twice');

    // The correction record and the audit, with actor, reason, before/after.
    const c = await t.owner.productionCorrection.findUniqueOrThrow({ where: { originalProductionId: ids.a } });
    expect(c).toMatchObject({
      companyId: tenant.companyId,
      replacementProductionId: ids.a1,
      originalProductEntryId: ids.aPe,
      replacementProductEntryId: ids.a1Pe,
      reason: 'Counter read twice',
      changedFields: ['totalUnitsProduced', 'scrapUnits'],
      correctedByEmail: tenant.adminEmail,
      previousPeriodConfirmed: false,
    });
    const audit = await t.owner.auditLog.findFirstOrThrow({
      where: { action: 'production.run_corrected', entityId: ids.a },
    });
    expect(audit).toMatchObject({ companyId: tenant.companyId, actorEmail: tenant.adminEmail });
    expect(audit.metadata).toMatchObject({
      correctionId: c.id,
      reason: 'Counter read twice',
      before: { totalUnitsProduced: 4000, scrapUnits: 40 },
      after: { totalUnitsProduced: 3000, scrapUnits: 30 },
      recordedVia: 'run_entry',
    });

    // Lists hide the original unless asked; the replacement is listed.
    const list = (await t.api().get(url('/production')).expect(200)).body.productions as Array<{ _id: string }>;
    expect(list.map((r) => r._id)).toContain(ids.a1);
    // The lists say which runs are linked (correctable) and which replaced an earlier record (4b screens).
    expect(list.find((r) => r._id === ids.a1)).toMatchObject({ productEntryId: ids.a1Pe, correctedFromId: ids.a });
    expect(list.map((r) => r._id)).not.toContain(ids.a);
    const all = (await t.api().get(url('/production?includeCorrected=true')).expect(200)).body.productions as Array<{
      _id: string;
      supersededById?: string;
    }>;
    expect(all.find((r) => r._id === ids.a)).toMatchObject({ supersededById: ids.a1 });
    const pes = (await t.api().get(url('/productproduction')).expect(200)).body.productions as Array<{ _id: string }>;
    expect(pes.map((r) => r._id)).not.toContain(ids.aPe);
    expect(pes.find((r) => r._id === ids.a1Pe)).toMatchObject({ correctedFromId: ids.aPe });
    const allPes = (await t.api().get(url('/productproduction?includeCorrected=true')).expect(200)).body
      .productions as Array<{ _id: string; supersededById?: string }>;
    expect(allPes.find((r) => r._id === ids.aPe)).toMatchObject({ supersededById: ids.a1Pe });
  });

  it('corrects a corrected run again and keeps the whole chain as history', async () => {
    await correct(ids.a, { totalUnitsProduced: 3500, reason: 'again' })
      .expect(409)
      .expect((r) => expect(r.body.message).toMatch(new RegExp(`already corrected.*${ids.a1}`)));
    const res = await correct(ids.a1, { totalUnitsProduced: 3200, reason: 'Recounted the boxes' }).expect(201);
    ids.a2 = res.body.after.productionId;
    for (const from of [ids.a, ids.a1, ids.a2]) {
      const h = (await history(from).expect(200)).body;
      expect(h.currentProductionId).toBe(ids.a2);
      expect(h.corrections.map((c: { reason: string }) => c.reason)).toEqual([
        'Counter read twice',
        'Recounted the boxes',
      ]);
      expect(h.corrections[1]).toMatchObject({
        originalProductionId: ids.a1,
        replacementProductionId: ids.a2,
        correctedBy: tenant.adminEmail,
        before: { totalUnitsProduced: 3000 },
        after: { totalUnitsProduced: 3200 },
      });
    }
  });

  it('keeps corrected records: no edit or delete through the API, frozen in the database', async () => {
    const before = await counts();
    const levels = await stock();
    // Superseded records: no time edit; edits go to the current record.
    await t
      .api()
      .put(url(`/production/${ids.a}`))
      .send({ totalDowntime: 40, reason: 'x' })
      .expect(409)
      .expect((r) => expect(r.body.message).toMatch(/replaced by a correction/));
    // Neither the originals nor the replacements can be deleted.
    for (const id of [ids.a, ids.a1, ids.a2])
      await t
        .api()
        .delete(url(`/production/${id}`))
        .expect(409)
        .expect((r) => expect(r.body.message).toMatch(/corrected|cannot be deleted/));
    for (const id of [ids.aPe, ids.a1Pe])
      await t
        .api()
        .delete(url(`/productproduction/${id}`))
        .expect(409)
        .expect((r) => expect(r.body.message).toMatch(/correction history/));
    expect(await counts()).toEqual(before);
    expect(await stock()).toEqual(levels);

    // The database refuses too: delete (correction references), change, un-supersede, detail lines.
    await expect(t.owner.productProduction.delete({ where: { id: ids.aPe } })).rejects.toThrow();
    await expect(t.owner.production.delete({ where: { id: ids.a1 } })).rejects.toThrow();
    await expect(t.owner.production.update({ where: { id: ids.a }, data: { totalDowntime: 1 } })).rejects.toThrow(
      /kept as history/,
    );
    await expect(
      t.owner.production.update({ where: { id: ids.a }, data: { supersededAt: null, supersededById: null } }),
    ).rejects.toThrow(/kept as history/);
    await expect(t.owner.productProduction.update({ where: { id: ids.aPe }, data: { notes: 'x' } })).rejects.toThrow(
      /kept as history/,
    );
    const defect = await t.owner.defectType.create({ data: { companyId: tenant.companyId, code: 'DB', name: 'DB' } });
    await expect(
      t.owner.productionDefect.create({
        data: {
          companyId: tenant.companyId,
          productionId: ids.a,
          defectTypeId: defect.id,
          disposition: 'SCRAP',
          quantity: 1,
          position: 0,
        },
      }),
    ).rejects.toThrow(/kept as history/);
    await expect(
      t.owner.productProductionMaterial.deleteMany({ where: { productProductionId: ids.aPe } }),
    ).rejects.toThrow(/kept as history/);
    // A record is superseded only by its correction.
    const [loose] = await save([
      run('IMM-2', 0, 20, 'Night', { totalUnitsProduced: 500, scrapUnits: 0, reworkUnits: 0 }),
    ]);
    ids.loose = loose.productionId;
    await expect(
      t.owner.production.update({
        where: { id: ids.loose },
        data: { supersededAt: new Date(), supersededById: ids.a2 },
      }),
    ).rejects.toThrow(/only by its correction/);

    // Correction records are append-only for the application role (slice 4 verification, 2026-11-25).
    const [record] = await t.owner.productionCorrection.findMany({ where: { companyId: tenant.companyId }, take: 1 });
    const asApp = (sql: string) =>
      t.owner.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('SET LOCAL ROLE neuraops_app');
        await tx.$executeRawUnsafe(`SELECT set_config('app.company_id', $1, true)`, tenant.companyId);
        return tx.$executeRawUnsafe(sql, record.id);
      });
    await expect(asApp(`UPDATE production_corrections SET reason = 'changed' WHERE id = $1`)).rejects.toThrow(
      /permission denied/,
    );
    await expect(asApp(`DELETE FROM production_corrections WHERE id = $1`)).rejects.toThrow(/permission denied/);
    expect((await t.owner.productionCorrection.findUniqueOrThrow({ where: { id: record.id } })).reason).toBe(
      record.reason,
    );
  });

  it('corrects the identity — product, machine, date and shift — moving stock between products', async () => {
    const [b] = await save([
      run('IMM-1', 0, 20, 'Night', { totalUnitsProduced: 2000, scrapUnits: 20, reworkUnits: 0 }),
    ]);
    ids.b = b.productionId;
    const before = await stock();
    const res = await correct(ids.b, {
      productId: p.capId,
      machineId: 'imm-2',
      productionDate: day(-1, 8),
      shift: 'Day',
      reason: 'Entered on the wrong press and product',
    }).expect(201);
    expect(res.body.changedFields).toEqual(['productId', 'machineId', 'productionDate', 'shift']);
    ids.b1 = res.body.after.productionId;
    expect(res.body.after).toMatchObject({ productId: p.capId, productCode: 'CAP', machineId: 'IMM-2', shift: 'Day' });
    const after = await stock();
    // Preforms and PET given back; caps made from HDPE (2,000 × 0.002 kg).
    expect(round(after.preform - before.preform)).toBe(-1980);
    expect(round(after.pet - before.pet)).toBe(50);
    expect(round(after.cap - before.cap)).toBe(1980);
    expect(round(after.hdpe - before.hdpe)).toBe(-4);
    // The original slot (IMM-1, today, Night) is free again: superseded records never block.
    expect(
      await t.owner.production.count({
        where: {
          companyId: tenant.companyId,
          machineId: 'IMM-1',
          shift: 'NIGHT',
          supersededAt: null,
          productionDate: { gte: new Date(day(0, 0)) },
        },
      }),
    ).toBe(0);

    // Correcting into a run that already exists is refused like any duplicate, and nothing is written.
    const c0 = await counts();
    const s0 = await stock();
    const dup = await correct(ids.a2, {
      productId: p.capId,
      machineId: 'IMM-2',
      productionDate: day(-1, 8),
      shift: 'Day',
      reason: 'x',
    }).expect(400);
    expect(dup.body.message).toMatch(/already has a Day shift entry for this product|already recorded/);
    expect(await counts()).toEqual(c0);
    expect(await stock()).toEqual(s0);
  });

  it('corrects a history-linked pair, keeps its recording source, then refuses delete-in-order', async () => {
    ids.histM = (
      await t
        .api()
        .post(url('/production'))
        .send(run('IMM-2', -5, 8, 'Day', { totalUnitsProduced: 1000, scrapUnits: 10, reworkUnits: 0 }))
        .expect(201)
    ).body.productionData._id;
    ids.histP = (
      await t
        .api()
        .post(url('/productproduction'))
        .send({
          productId: p.preformId,
          machineId: 'IMM-2',
          productionDate: day(-5, 8),
          shift: 'Day',
          totalUnitsProduced: 1000,
          scrapUnits: 10,
        })
        .expect(201)
    ).body.productionData._id;
    await t.owner.productProduction.update({ where: { id: ids.histP }, data: { productionId: ids.histM } });
    // An unlinked legacy entry is not correctable; it keeps its edit and delete.
    ids.legacy = (
      await t
        .api()
        .post(url('/production'))
        .send(run('IMM-2', -6, 8, 'Day'))
        .expect(201)
    ).body.productionData._id;
    await correct(ids.legacy, { totalUnitsProduced: 10, reason: 'x' })
      .expect(409)
      .expect((r) => expect(r.body.message).toMatch(/not linked/));

    // A Production Manager corrects it.
    const res = await correct(ids.histM, { totalUnitsProduced: 900, reason: 'Short count' }, pm).expect(201);
    ids.hist1 = res.body.after.productionId;
    ids.hist1Pe = res.body.after.productEntryId;
    expect(await t.owner.production.findUniqueOrThrow({ where: { id: ids.hist1 } })).toMatchObject({
      recordedVia: 'MACHINE_ENTRY',
      totalUnitsProduced: 900,
    });
    expect(
      (await t.owner.productionCorrection.findUniqueOrThrow({ where: { originalProductionId: ids.histM } }))
        .correctedByEmail,
    ).toBe('pm4@plant.test');
    // Once corrected, the old delete-in-order is refused for the original and the replacement.
    await t
      .api()
      .delete(url(`/productproduction/${ids.hist1Pe}`))
      .expect(409);
    await t
      .api()
      .delete(url(`/productproduction/${ids.histP}`))
      .expect(409);
    await t
      .api()
      .delete(url(`/production/${ids.hist1}`))
      .expect(409);
    await t
      .api()
      .delete(url(`/production/${ids.histM}`))
      .expect(409);
    // The legacy entry still deletes as before.
    await t
      .api()
      .delete(url(`/production/${ids.legacy}`))
      .expect(200);
  });

  it('checks stock on the net effect: partly consumed output is fine, below zero is refused', async () => {
    const [c] = await save([run('IMM-2', 0, 8, 'Day', { totalUnitsProduced: 4000, scrapUnits: 40, reworkUnits: 0 })]);
    ids.c = c.productionId;
    // Consume preforms in bottles until 1,000 are left (well under the run's 3,960).
    const s = await stock();
    const k = s.preform - 1000;
    expect(k).toBeGreaterThan(0);
    expect(s.cap).toBeGreaterThanOrEqual(k);
    await t
      .api()
      .post(url('/productproduction'))
      .send({ productId: p.bottleId, productionDate: day(0, 9), shift: 'Day', totalUnitsProduced: k, scrapUnits: 0 })
      .expect(201);
    expect((await stock()).preform).toBe(1000);

    // 3,960 → 3,460 good: only 500 have to come back, and 1,000 are in stock (deleting would need 3,960).
    const ok = await correct(ids.c, { totalUnitsProduced: 3500, reason: 'Recount' }).expect(201);
    ids.c1 = ok.body.after.productionId;
    expect((await stock()).preform).toBe(500);

    // 3,460 → 100 good would need 3,360 back with 500 in stock: refused, nothing written.
    const c0 = await counts();
    const s0 = await stock();
    const low = await correct(ids.c1, { totalUnitsProduced: 100, scrapUnits: 0, reason: 'x' }).expect(400);
    expect(low.body.message).toMatch(/cannot go below zero/);
    expect(await counts()).toEqual(c0);
    expect(await stock()).toEqual(s0);
    // More output needs more resin than there is: refused, nothing written.
    const short = await correct(ids.c1, { totalUnitsProduced: 10_000_000, reason: 'x' }).expect(400);
    expect(short.body.message).toMatch(/not enough stock/);
    expect(await counts()).toEqual(c0);
    expect(await stock()).toEqual(s0);
    expect((await reconcile()).mismatches).toEqual([]);
  });

  it('asks for confirmation when a previous period is touched, naming both periods; saved finance is untouched', async () => {
    const [d] = await save([run('IMM-1', -40, 8, 'Day', { totalUnitsProduced: 1000, scrapUnits: 0, reworkUnits: 0 })]);
    ids.d = d.productionId;
    const dDate = new Date(day(-40, 8));
    const period = `${dDate.getFullYear()}-${String(dDate.getMonth() + 1).padStart(2, '0')}`;
    const finance = await t.owner.finance.create({
      data: { companyId: tenant.companyId, period, rawMaterialCost: 1234.5, totalProductionVolume: 77 },
    });
    const body = { totalUnitsProduced: 900, productionDate: day(0, 20), shift: 'Night', reason: 'Wrong day' };
    const c0 = await counts();
    const res = await t
      .api()
      .post(url(`/production/${ids.d}/corrections`))
      .send(body)
      .expect(409);
    expect(res.body.code).toBe('PREVIOUS_PERIOD_CONFIRMATION_REQUIRED');
    expect(res.body.message).toMatch(new RegExp(`${period} reporting period \\(original run\\)`));
    expect(res.body.message).toMatch(/reporting period \(corrected run\)/);
    expect(await counts()).toEqual(c0);

    const pv = (
      await t
        .api()
        .post(url(`/production/${ids.d}/corrections/preview`))
        .send(body)
        .expect(200)
    ).body;
    expect(pv).toMatchObject({ canCorrect: true, periods: { original: period, confirmationRequired: true } });
    expect(pv.financeReview.records[0]).toMatchObject({ period, figures: expect.arrayContaining(['rawMaterialCost']) });

    const ok = await t
      .api()
      .post(url(`/production/${ids.d}/corrections`))
      .send({ ...body, confirmPreviousPeriod: true })
      .expect(201);
    expect(ok.body.periods).toMatchObject({ original: period, confirmed: true, previous: [period] });
    expect(ok.body.financeReview.records.map((r: { period: string }) => r.period)).toContain(period);
    expect(ok.body.financeReview.note).toMatch(/never changed/);
    expect(
      (await t.owner.productionCorrection.findUniqueOrThrow({ where: { originalProductionId: ids.d } }))
        .previousPeriodConfirmed,
    ).toBe(true);
    expect(await t.owner.finance.findUniqueOrThrow({ where: { id: finance.id } })).toEqual(finance);
  });

  it('enforces production.correct, tenant isolation and the reason on the server', async () => {
    const target = ids.c1;
    const c0 = await counts();
    await correct(target, { totalUnitsProduced: 3000, reason: 'x' }, operator).expect(403);
    await preview(target, { totalUnitsProduced: 3000, reason: 'x' }, operator).expect(403);
    await history(target, operator).expect(200); // viewing history needs production.view only
    await correct(target, { totalUnitsProduced: 3000, reason: 'x' }, other.adminToken).expect(404);
    await preview(target, { totalUnitsProduced: 3000, reason: 'x' }, other.adminToken).expect(404);
    await history(target, other.adminToken).expect(404);
    const noReason = await correct(target, { totalUnitsProduced: 3000 }).expect(400);
    expect(noReason.body.fields.reason).toBeDefined();
    const same = await correct(target, { totalUnitsProduced: 3500, reason: 'x' }).expect(400);
    expect(same.body.message).toMatch(/Nothing to correct/);
    expect(await counts()).toEqual(c0);
  });

  it('two simultaneous corrections of one run: exactly one succeeds, the other gets 409', async () => {
    const [e] = await save([
      run('IMM-1', -4, 8, 'Day', { productId: p.capId, totalUnitsProduced: 1000, scrapUnits: 0, reworkUnits: 0 }),
    ]);
    const before = await stock();
    const results = await Promise.all([
      correct(e.productionId, { totalUnitsProduced: 800, reason: 'first' }),
      correct(e.productionId, { totalUnitsProduced: 900, reason: 'second' }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const won = results.find((r) => r.status === 201)!;
    expect(await t.owner.productionCorrection.count({ where: { originalProductionId: e.productionId } })).toBe(1);
    expect(round((await stock()).cap - before.cap)).toBe(round(won.body.after.goodUnitsProduced - 1000));
    expect((await reconcile()).mismatches).toEqual([]);
  });

  it('a correction concurrent with a run save on the same machine-day leaves consistent records', async () => {
    const [f] = await save([run('IMM-1', -3, 8, 'Day', { totalUnitsProduced: 1000, scrapUnits: 0, reworkUnits: 0 })]);
    const [corr, saved] = await Promise.all([
      correct(f.productionId, { shift: 'Night', reason: 'Night shift' }),
      t
        .api()
        .post(url('/production/runs'))
        .send({
          idempotencyKey: key(),
          entries: [run('IMM-1', -3, 20, 'Night', { totalUnitsProduced: 700, scrapUnits: 0, reworkUnits: 0 })],
        }),
    ]);
    // Whichever came second is refused as a duplicate; never both.
    expect([corr.status, saved.status].sort()).toEqual([201, 400]);
    const day3 = new Date(day(-3, 0));
    const night = await t.owner.production.findMany({
      where: {
        companyId: tenant.companyId,
        machineId: 'IMM-1',
        shift: 'NIGHT',
        supersededAt: null,
        productionDate: { gte: day3, lt: new Date(day3.getTime() + 86_400_000) },
      },
      include: { productEntry: true },
    });
    expect(night).toHaveLength(1);
    expect(night[0].productEntry).toMatchObject({
      totalUnitsProduced: night[0].totalUnitsProduced,
      supersededAt: null,
    });
    expect((await reconcile()).mismatches).toEqual([]);
  });

  it('the preview is exactly what the correction does, and writes nothing', async () => {
    const [h] = await save([
      run('IMM-2', -2, 20, 'Night', { totalUnitsProduced: 2000, scrapUnits: 0, reworkUnits: 0 }),
    ]);
    const body = { totalUnitsProduced: 1500, scrapUnits: 15, reason: 'Preview check' };
    const c0 = await counts();
    const s0 = await stock();
    const pv = (await preview(h.productionId, body).expect(200)).body;
    expect(pv).toMatchObject({ canCorrect: true, correctionId: null });
    expect(await counts()).toEqual(c0);
    expect(await stock()).toEqual(s0);
    const done = (await correct(h.productionId, body).expect(201)).body;
    expect(done.changedFields).toEqual(pv.changedFields);
    expect(done.stockEffect).toEqual(pv.stockEffect);
    const strip = ({ productionId: _a, productEntryId: _b, ...rest }: Record<string, unknown>) => rest;
    expect(strip(done.after)).toEqual(strip(pv.after));
    // A refusal is the preview's answer, not an error.
    const refused = (await preview(h.productionId, body).expect(200)).body;
    expect(refused).toMatchObject({ canCorrect: false, refusal: { status: 409 } });
  });

  it('every active machine entry of a linked run still matches its stock record, and stock reconciles', async () => {
    const runs = await t.owner.production.findMany({
      where: { companyId: tenant.companyId, supersededAt: null, productEntry: { isNot: null } },
      include: { productEntry: true },
    });
    for (const r of runs)
      expect(r.productEntry).toMatchObject({
        supersededAt: null,
        totalUnitsProduced: r.totalUnitsProduced,
        scrapUnits: r.scrapUnits,
        reworkUnits: r.reworkUnits,
      });
    // No active stock record points at a superseded machine entry.
    expect(
      await t.owner.productProduction.count({
        where: { companyId: tenant.companyId, supersededAt: null, production: { supersededAt: { not: null } } },
      }),
    ).toBe(0);
    expect((await reconcile()).mismatches).toEqual([]);
  });
});
