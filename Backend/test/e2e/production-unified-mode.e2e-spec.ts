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
 * D8 slice 7 on PostgreSQL with row-level security (owner decisions 2026-11-25): the pilot exit verification, the
 * Production Manager's sign-off, the Super Admin's move to unified (re-verified under the exclusive mode lock), what
 * unified mode refuses (API and database) and keeps (history, reports, runs, corrections, machine-less product
 * entries), the slice 5 choices enforced in the database, and tenant isolation.
 */
describe('Pilot exit and unified mode (D8 slice 7, e2e)', () => {
  let t: TestApp;
  let p: Plant;
  let tenant: TenantFixture;
  let other: TenantFixture;
  let sa: string;
  let pm: string;
  let operator: string;
  let legacyMachineId: string;
  let legacyEntryId: string;
  let n = 0;
  const key = () => `unified-key-${Date.now()}-${++n}`;
  const modePath = (id: string) => url(`/platform/companies/${id}/production-recording-mode`);
  const toMode = (mode: string, token = sa, company = tenant.companyId) =>
    t
      .api(token)
      .post(modePath(company))
      .send({ mode, reason: `Move to ${mode}` });
  const readiness = async (token?: string) => (await t.api(token).get(url('/production-readiness')).expect(200)).body;
  const failing = (r: { checks: Array<{ id: string; passed: boolean }> }) =>
    r.checks.filter((c) => !c.passed).map((c) => c.id);
  const signoff = (body: object, token = pm) => t.api(token).post(url('/production-readiness/signoff')).send(body);
  const machineEntry = (offset: number, extra: object = {}) => ({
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
    totalUnitsProduced: 1000,
    scrapUnits: 0,
    reworkUnits: 0,
    ...extra,
  });
  const saveRuns = (entries: object[], token?: string) =>
    t.api(token).post(url('/production/runs')).send({ idempotencyKey: key(), entries });
  const productEntry = (productId: string, offset: number, extra: object = {}) => ({
    productId,
    productionDate: day(offset, 8),
    shift: 'Day',
    totalUnitsProduced: 100,
    scrapUnits: 0,
    reworkUnits: 0,
    ...extra,
  });
  const companyMode = async (id = tenant.companyId) =>
    (await t.owner.company.findUniqueOrThrow({ where: { id } })).productionRecordingMode;

  beforeAll(async () => {
    t = await createTestApp();
    tenant = await resetDatabase(t);
    p = await buildPlant(t);
    for (const [email, role] of [
      ['pm7@plant.test', 'PRODUCTION_MANAGER'],
      ['op7@plant.test', 'PRODUCTION_OPERATOR'],
    ] as const)
      await createUser(t, { email, name: role, companyId: tenant.companyId, roleId: tenant.roles[role] });
    pm = await signIn(t, 'pm7@plant.test');
    operator = await signIn(t, 'op7@plant.test');
    await createUser(t, { email: 'sa7@neuraops.test', name: 'SA', superAdmin: true });
    sa = await signIn(t, 'sa7@neuraops.test', 'platform');
    other = await createCompany(t, { name: 'Other Plant 7' });
  }, 60_000);
  afterAll(() => t.close());

  it('refuses unified for a legacy company, at the API and in the database', async () => {
    await toMode('unified').expect(409);
    await expect(
      t.owner.company.update({ where: { id: tenant.companyId }, data: { productionRecordingMode: 'UNIFIED' } }),
    ).rejects.toThrow(/legacy ⇄ pilot ⇄ unified/);
    expect(await companyMode()).toBe('LEGACY');
    // Decision 2, choice 2, in the database: no production order for a legacy company.
    await expect(
      t.owner.$executeRawUnsafe(
        `INSERT INTO production_orders (company_id, number, product_id, quantity, planned_quantity, updated_at)
         VALUES ($1, 'PO-X-0001', $2, 10, 10, now())`,
        other.companyId,
        p.preformId,
      ),
    ).rejects.toThrow(/only to companies in pilot or unified/);
  });

  it('starts the pilot and reports every check, failing, with no sign-off possible yet', async () => {
    await toMode('pilot').expect(200);
    const r = await readiness(pm);
    expect(r).toMatchObject({ mode: 'pilot', ready: false, minimumDays: 10, signoff: null });
    expect(r.checks.map((c: { id: string }) => c.id)).toEqual([
      'pilot_days',
      'unlinked_entries',
      'stock_ledger',
      'production_stock',
      'correction_audit',
      'reports_reconcile',
      'critical_defects',
      'signoff',
    ]);
    expect(failing(r)).toEqual(['pilot_days', 'signoff']);
    await signoff({ note: 'Reviewed', operationalReadiness: true, noCriticalDefects: true })
      .expect(409)
      .expect((x) => expect(x.body.message).toMatch(/at least 10 working days/));
    // The Super Admin sees results and counts, and the move is refused, naming what failed.
    const view = (await t.api(sa).get(modePath(tenant.companyId)).expect(200)).body;
    expect(view.readiness.ready).toBe(false);
    expect(Object.keys(view.readiness.checks[0]).sort()).toEqual(['detail', 'id', 'label', 'passed']);
    const refused = await toMode('unified').expect(409);
    expect(refused.body.code).toBe('PILOT_VERIFICATION_FAILED');
    expect(refused.body.message).toMatch(/production days with unified runs/);
    expect(await companyMode()).toBe('PILOT');
  });

  it('counts an unlinked legacy entry against the pilot until it is linked', async () => {
    // A legacy run recorded with both daily entries during the pilot.
    legacyMachineId = (await t.api().post(url('/production')).send(machineEntry(-18)).expect(201)).body.productionData
      ._id;
    legacyEntryId = (
      await t
        .api()
        .post(url('/productproduction'))
        .send(productEntry(p.preformId, -18, { machineId: 'IMM-1', totalUnitsProduced: 1000 }))
        .expect(201)
    ).body.productionData._id;
    expect(failing(await readiness(pm))).toContain('unlinked_entries');
    // Linked as the link tool would (exact one-to-one match; the database checks the pair).
    await t.owner.productProduction.update({ where: { id: legacyEntryId }, data: { productionId: legacyMachineId } });
    expect(failing(await readiness(pm))).not.toContain('unlinked_entries');
  });

  it('passes checks 0–6 after 10 production days of unified runs; machine-less assembly is not counted as unlinked', async () => {
    // The pilot started 20 days ago (test set-up: a real pilot runs for the days themselves).
    await t.owner.company.update({
      where: { id: tenant.companyId },
      data: { productionModeChangedAt: new Date(Date.now() - 20 * 86_400_000) },
    });
    for (let d = -12; d <= -4; d++) await saveRuns([machineEntry(d)], pm).expect(201);
    let r = await readiness(pm);
    expect(r.checks[0]).toMatchObject({ passed: false, detail: expect.stringMatching(/^9 production days/) });
    await saveRuns([machineEntry(-3)], pm).expect(201);
    // Bottles are assembled (no machine): a product entry without a machine, never linked.
    await t.api().post(url('/productproduction')).send(productEntry(p.bottleId, -3)).expect(201);
    r = await readiness(pm);
    expect(failing(r)).toEqual(['signoff']);
    expect(r.checks.find((c: { id: string }) => c.id === 'reports_reconcile').detail).toMatch(
      /^11,000 good units since the pilot started on machine entries, stock records and the stock ledger alike; OEE of 11 runs/,
    );
    // Still no unified without the sign-off.
    await toMode('unified').expect(409);
  });

  it('lets a Production Manager sign off with a note and both confirmations, audited with identity, role, time and confirmations', async () => {
    const ok = { operationalReadiness: true, noCriticalDefects: true };
    await signoff({ note: 'Reviewed', ...ok }, operator).expect(403);
    await signoff({ note: '   ', ...ok }).expect(400);
    await signoff({ note: 'Reviewed', operationalReadiness: true, noCriticalDefects: false }).expect(400);
    // Owner decision 2026-11-26: the signer explicitly confirms operational readiness.
    await signoff({ note: 'Reviewed', noCriticalDefects: true })
      .expect(400)
      .expect((x) => expect(x.body.fields.operationalReadiness).toBeDefined());
    await signoff({ note: 'Reviewed', operationalReadiness: false, noCriticalDefects: true }).expect(400);
    expect(await t.owner.productionPilotSignoff.count()).toBe(0);
    const s = await signoff({ note: 'Reviewed the report with the shift leads', ...ok }).expect(201);
    expect(s.body).toMatchObject({ by: 'pm7@plant.test', role: 'PRODUCTION_MANAGER', confirmations: ok });
    const r = await readiness(pm);
    expect(r.ready).toBe(true);
    expect(r.signoffs).toHaveLength(1);
    expect(r.signoffs[0].report).toHaveLength(7); // the report as signed: checks 0–6
    const audit = await t.owner.auditLog.findFirstOrThrow({ where: { action: 'production.pilot_signed_off' } });
    expect(audit).toMatchObject({
      companyId: tenant.companyId,
      actorEmail: 'pm7@plant.test',
      actorRole: 'PRODUCTION_MANAGER',
      entityId: s.body.id,
    });
    const meta = audit.metadata as {
      signer: { email: string; role: string };
      signedAt: string;
      confirmations: Record<string, unknown>;
      checks: Array<{ id: string; ok: unknown }>;
    };
    expect(meta.signer).toMatchObject({ email: 'pm7@plant.test', role: 'PRODUCTION_MANAGER' });
    expect(new Date(meta.signedAt).getTime()).toBe(new Date(s.body.at).getTime());
    expect(meta.confirmations).toEqual(ok);
    expect(meta.checks).toHaveLength(7);
    expect(meta.checks.every((c) => c.ok === true)).toBe(true); // a real boolean, never redacted
    // The database refuses a sign-off without the readiness confirmation, whatever the path.
    await expect(
      t.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.company_id', ${tenant.companyId}, true)`;
        await tx.$executeRaw`INSERT INTO production_pilot_signoffs (pilot_started_at, note, operational_readiness, no_critical_defects, report)
          VALUES (now(), 'x', false, true, '[]')`;
      }),
    ).rejects.toThrow(/production_pilot_signoffs_readiness/);
    // A Company Admin may sign off too (owner decision 2026-11-26), on the same conditions.
    const ca = await signoff({ note: 'Admin review of the pilot report', ...ok }, tenant.adminToken).expect(201);
    expect(ca.body).toMatchObject({ by: tenant.adminEmail, role: 'COMPANY_ADMIN', confirmations: ok });
    expect((await readiness(pm)).signoffs).toHaveLength(2);
    await expect(
      t.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.company_id', ${tenant.companyId}, true)`;
        await tx.$executeRaw`UPDATE production_pilot_signoffs SET note = 'changed'`;
      }),
    ).rejects.toThrow(/permission denied/);
    await expect(
      t.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.company_id', ${tenant.companyId}, true)`;
        await tx.$executeRaw`DELETE FROM production_pilot_signoffs`;
      }),
    ).rejects.toThrow(/permission denied/);
  });

  it('keeps sign-offs and readiness per company', async () => {
    const o = await readiness(other.adminToken);
    expect(o).toMatchObject({ mode: 'legacy', checks: [], signoffs: [] });
    await signoff({ note: 'x', operationalReadiness: true, noCriticalDefects: true }, other.adminToken).expect(409);
    expect((await t.api(sa).get(modePath(other.companyId)).expect(200)).body.readiness).toBeNull();
    // Another company's pilot cannot use this company's sign-off, even in the database.
    await toMode('pilot', sa, other.companyId).expect(200);
    await expect(
      t.owner.company.update({ where: { id: other.companyId }, data: { productionRecordingMode: 'UNIFIED' } }),
    ).rejects.toThrow(/sign-off made during the current pilot/);
  });

  it('lets only a Super Admin move the company to unified; the move waits for in-flight production writes', async () => {
    await toMode('unified', tenant.adminToken).expect(403);
    await toMode('unified', pm).expect(403);
    // An in-flight production write holds the shared recording-mode lock: the move waits for it.
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    let locked!: () => void;
    const isLocked = new Promise<void>((r) => (locked = r));
    const writer = t.owner.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT pg_advisory_xact_lock_shared(hashtext(${`production-recording-mode:${tenant.companyId}`}))::text`;
        locked();
        await held;
      },
      { timeout: 30_000 },
    );
    await isLocked;
    let finished = false;
    const move = toMode('unified').then((r) => {
      finished = true;
      return r;
    });
    await new Promise((r) => setTimeout(r, 700));
    expect(finished).toBe(false);
    expect(await companyMode()).toBe('PILOT');
    release();
    await writer;
    const res = await move;
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ mode: 'unified', changedBy: 'sa7@neuraops.test' });
    const audit = await t.owner.auditLog.findFirstOrThrow({
      where: { action: 'company.production_recording_mode_changed', companyId: tenant.companyId },
      orderBy: { createdAt: 'desc' },
    });
    const meta = audit.metadata as {
      from: string;
      to: string;
      checks: Array<{ ok: unknown }>;
      signoff: { by: string };
    };
    expect(meta).toMatchObject({ from: 'pilot', to: 'unified', signoff: { by: tenant.adminEmail } }); // the latest sign-off
    expect(meta.checks).toHaveLength(8);
    expect(meta.checks.every((c) => c.ok === true)).toBe(true); // a real boolean, never redacted
    expect((await t.api().get(url('/production/recording-mode')).expect(200)).body).toMatchObject({
      mode: 'unified',
      machineMadeProductIds: [p.preformId],
    });
  });

  it('refuses the legacy machine daily entry and edits or deletes of legacy history (API)', async () => {
    for (const [path, body] of [
      ['/production', machineEntry(-1)],
      ['/production/batch', { entries: [machineEntry(-1)] }],
    ] as const) {
      const r = await t.api().post(url(path)).send(body).expect(409);
      expect(r.body.code).toBe('UNIFIED_RECORDING');
    }
    await t
      .api()
      .put(url(`/production/${legacyMachineId}`))
      .send({ operatorName: 'Someone else' })
      .expect(409)
      .expect((r) => expect(r.body.code).toBe('UNIFIED_RECORDING'));
    await t
      .api()
      .delete(url(`/production/${legacyMachineId}`))
      .expect(409);
    await t
      .api()
      .delete(url(`/productproduction/${legacyEntryId}`))
      .expect(409);
    expect(await t.owner.production.count({ where: { companyId: tenant.companyId } })).toBe(11);
  });

  it('refuses the product daily entry for machine-made products only', async () => {
    const before = await t.owner.productProduction.count({ where: { companyId: tenant.companyId } });
    // Preform: routed to a machine — with or without a machine named.
    for (const extra of [{ machineId: 'IMM-1' }, {}])
      await t
        .api()
        .post(url('/productproduction'))
        .send(productEntry(p.preformId, -1, extra))
        .expect(409)
        .expect((r) => expect(r.body.code).toBe('UNIFIED_RECORDING'));
    await t
      .api()
      .post(url('/productproduction/batch'))
      .send({ entries: [productEntry(p.bottleId, -1), productEntry(p.preformId, -1)] })
      .expect(409);
    // Bottles named on a machine count as machine-made; assembled bottles (no machine) are still recorded here.
    await t
      .api()
      .post(url('/productproduction'))
      .send(productEntry(p.bottleId, -1, { machineId: 'IMM-1' }))
      .expect(409);
    const ok = await t.api().post(url('/productproduction')).send(productEntry(p.bottleId, -1)).expect(201);
    expect(await t.owner.productProduction.count({ where: { companyId: tenant.companyId } })).toBe(before + 1);
    await t
      .api()
      .delete(url(`/productproduction/${ok.body.productionData._id}`))
      .expect(200);
  });

  it('refuses the same writes in the database, as the last line of defence', async () => {
    const before = await t.owner.production.count({ where: { companyId: tenant.companyId } });
    await expect(
      t.owner.$executeRawUnsafe(
        `INSERT INTO productions (company_id, machine_code, product_id, available_machine_time, planned_production_time,
           total_downtime, changeover_time, ideal_cycle_time, total_units_produced, scrap_units, updated_at)
         VALUES ($1, 'IMM-1', $2, 720, 600, 0, 0, 0.25, 10, 0, now())`,
        tenant.companyId,
        p.preformId,
      ),
    ).rejects.toThrow(/production run entry only \(unified\)/);
    expect(await t.owner.production.count({ where: { companyId: tenant.companyId } })).toBe(before);
    await expect(
      t.owner.production.update({ where: { id: legacyMachineId }, data: { operatorName: 'x' } }),
    ).rejects.toThrow(/kept as history/);
    await expect(t.owner.production.delete({ where: { id: legacyMachineId } })).rejects.toThrow(/kept as history/);
    await expect(
      t.owner.$executeRawUnsafe(
        `INSERT INTO product_productions (company_id, product_id, total_units_produced, updated_at)
         VALUES ($1, $2, 10, now())`,
        tenant.companyId,
        p.preformId,
      ),
    ).rejects.toThrow(/recorded with the production run entry/);
    await expect(t.owner.productProduction.delete({ where: { id: legacyEntryId } })).rejects.toThrow(/kept as history/);
    // Unified goes back only to pilot.
    await expect(
      t.owner.company.update({ where: { id: tenant.companyId }, data: { productionRecordingMode: 'LEGACY' } }),
    ).rejects.toThrow(/legacy ⇄ pilot ⇄ unified/);
  });

  it('keeps the unified workflow: runs, audited time edits, orders and corrections (legacy history included)', async () => {
    const saved = await saveRuns([machineEntry(-2)], operator).expect(201);
    const runId = saved.body.runs[0].productionId as string;
    await t
      .api(pm)
      .put(url(`/production/${runId}`))
      .send({ operatorName: 'Ravi', reason: 'Wrong operator' })
      .expect(200);
    // A linked legacy run is corrected through the correction workflow: its replacement keeps how it was recorded.
    const c = await t
      .api(pm)
      .post(url(`/production/${legacyMachineId}/corrections`))
      .send({ reason: 'Counted twice', totalUnitsProduced: 900, confirmPreviousPeriod: true })
      .expect(201);
    const replacement = await t.owner.production.findFirstOrThrow({
      where: { companyId: tenant.companyId, recordedVia: 'MACHINE_ENTRY', supersededAt: null },
    });
    expect(replacement.totalUnitsProduced).toBe(900);
    expect(c.body.correctionId).toBeDefined();
    // Orders work in unified mode.
    const o = await t
      .api(pm)
      .post(url('/production-orders'))
      .send({ productId: p.preformId, quantity: 5000, plannedStartDate: '2026-11-01', plannedEndDate: '2026-12-31' })
      .expect(201);
    await t
      .api(pm)
      .post(url(`/production-orders/${o.body.id}/plan`))
      .expect(200);
    await t
      .api(pm)
      .post(url(`/production-orders/${o.body.id}/release`))
      .expect(200);
    await saveRuns([machineEntry(-1, { productionOrderId: o.body.id })], pm).expect(201);
  });

  it('enforces decision 2, choice 3, in the database: a correction keeps the run order and product', async () => {
    const pairs = await t.owner.productProduction.findMany({
      where: { companyId: tenant.companyId, supersededAt: null, productionId: { not: null } },
      select: { id: true, productionId: true, productionOrderId: true },
    });
    const withOrder = pairs.find((x) => x.productionOrderId)!;
    const without = pairs.find((x) => !x.productionOrderId)!;
    await expect(
      t.owner.$executeRawUnsafe(
        `INSERT INTO production_corrections (company_id, original_production_id, original_product_entry_id,
           replacement_production_id, replacement_product_entry_id, reason, before, after, stock_effect,
           original_period, replacement_period)
         VALUES ($1, $2, $3, $4, $5, 'test', '{}', '{}', '{}', '2026-11', '2026-11')`,
        tenant.companyId,
        withOrder.productionId,
        withOrder.id,
        without.productionId,
        without.id,
      ),
    ).rejects.toThrow(/keeps the run's production order/);
  });

  it('keeps history, reports, the dashboard and stock reconciliation available', async () => {
    const list = (await t.api().get(url('/production?includeCorrected=true')).expect(200)).body;
    expect(JSON.stringify(list)).toContain(legacyMachineId);
    const entries = (await t.api().get(url('/productproduction?includeCorrected=true')).expect(200)).body.productions;
    expect(entries.some((e: { _id: string }) => e._id === legacyEntryId)).toBe(true);
    await t.api().get(url('/production/summary')).expect(200);
    await t.api().get(url('/dashboard/summary')).expect(200);
    await t.api().get(url('/intelligence/reports/production-order-progress')).expect(200);
    await t.api().get(url('/intelligence/reports/production-achievement')).expect(200);
    await t.api().get(url('/intelligence/data-quality')).expect(200);
    expect((await t.api().get(url('/inventory/reconciliation')).expect(200)).body.mismatches).toEqual([]);
  });

  it('moves back to the pilot only through a Super Admin, reopening the daily entries', async () => {
    await toMode('legacy').expect(409);
    await toMode('pilot').expect(200);
    await t.api().post(url('/production')).send(machineEntry(-25)).expect(201);
    // A new pilot needs a new sign-off: the earlier one belongs to the previous pilot.
    expect(failing(await readiness(pm))).toContain('signoff');
  });
});
