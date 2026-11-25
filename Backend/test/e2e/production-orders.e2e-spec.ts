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
 * D8 slice 5 on PostgreSQL with row-level security: production orders (plan decisions Q4, Q5; approach A
 * condition 6). Lifecycle validated on the server; runs saved against released orders; progress from active runs
 * only (a corrected run counts once); producing more than ordered needs production.override and a reason, under a
 * lock that concurrent saves cannot bypass; history is never assigned to an order; tenant isolation.
 */
describe('Production orders (D8 slice 5, e2e)', () => {
  let t: TestApp;
  let p: Plant;
  let tenant: TenantFixture;
  let other: TenantFixture;
  let pm: string;
  let operator: string;
  let n = 0;
  const key = () => `po-key-${Date.now()}-${++n}`;
  let offset = -2;
  /** A preform run on its own day (no overlap between tests), good = total (no scrap). */
  const run = (orderId: string | null, total: number, extra: object = {}) => ({
    machineId: 'IMM-1',
    productId: p.preformId,
    productionDate: day(offset--, 8),
    shift: 'Day',
    operatorName: 'Asha',
    availableMachineTime: 720,
    plannedProductionTime: 600,
    totalDowntime: 30,
    changeoverTime: 0,
    idealCycleTime: 0.25,
    totalUnitsProduced: total,
    scrapUnits: 0,
    reworkUnits: 0,
    ...(orderId ? { productionOrderId: orderId } : {}),
    ...extra,
  });
  const save = (entries: object[], token?: string) =>
    t.api(token).post(url('/production/runs')).send({ idempotencyKey: key(), entries });
  const preview = (entries: object[], token?: string) =>
    t.api(token).post(url('/production/runs/preview')).send({ entries });
  const orders = (token?: string) => t.api(token);
  const create = (body: object, token?: string) => orders(token).post(url('/production-orders')).send(body);
  const act = (id: string, action: string, body: object = {}, token?: string) =>
    orders(token)
      .post(url(`/production-orders/${id}/${action}`))
      .send(body);
  const get = async (id: string) =>
    (
      await orders()
        .get(url(`/production-orders/${id}`))
        .expect(200)
    ).body;
  /** A released order for preforms. */
  const released = async (quantity: number, extra: object = {}) => {
    const o = await create({
      productId: p.preformId,
      quantity,
      plannedStartDate: '2026-11-01',
      plannedEndDate: '2026-12-31',
      ...extra,
    }).expect(201);
    await act(o.body.id, 'plan').expect(200);
    await act(o.body.id, 'release').expect(200);
    return o.body.id as string;
  };
  const counts = async () => ({
    machine: await t.owner.production.count({ where: { companyId: tenant.companyId } }),
    product: await t.owner.productProduction.count({ where: { companyId: tenant.companyId } }),
    movements: await t.owner.stockMovement.count({ where: { companyId: tenant.companyId } }),
    overruns: await t.owner.productionOrderOverrun.count({ where: { companyId: tenant.companyId } }),
    events: await t.owner.productionOrderEvent.count({ where: { companyId: tenant.companyId } }),
  });

  beforeAll(async () => {
    t = await createTestApp();
    tenant = await resetDatabase(t);
    p = await buildPlant(t);
    for (const [email, role] of [
      ['pm5@plant.test', 'PRODUCTION_MANAGER'],
      ['op5@plant.test', 'PRODUCTION_OPERATOR'],
    ] as const)
      await createUser(t, { email, name: role, companyId: tenant.companyId, roleId: tenant.roles[role] });
    pm = await signIn(t, 'pm5@plant.test');
    operator = await signIn(t, 'op5@plant.test');
    other = await createCompany(t, { name: 'Other Plant 5' });
    // Enough resin for every run in this suite.
    await t.owner.rawMaterial.update({ where: { id: p.resinId }, data: { currentStockLevel: 100_000 } });
  }, 60_000);
  afterAll(() => t.close());

  it('is not available to a legacy company (409), like the run entry', async () => {
    await orders().get(url('/production-orders')).expect(409);
    await create({ productId: p.preformId, quantity: 10 }).expect(409);
    await t.owner.company.update({ where: { id: tenant.companyId }, data: { productionRecordingMode: 'PILOT' } });
    await orders().get(url('/production-orders')).expect(200);
  });

  it('needs production.plan to change orders; operators can read them', async () => {
    await create({ productId: p.preformId, quantity: 10 }, operator).expect(403);
    await orders(operator).get(url('/production-orders')).expect(200);
    await create({ productId: p.preformId, quantity: 10 }, pm).expect(201);
  });

  it('creates numbered drafts and validates product, quantities, dates, customer and sales order', async () => {
    await create({ productId: p.preformId, quantity: 100, plannedQuantity: 90 })
      .expect(400)
      .expect((r) => expect(r.body.fields.plannedQuantity).toBeDefined());
    await create({
      productId: p.preformId,
      quantity: 100,
      plannedStartDate: '2026-11-10',
      plannedEndDate: '2026-11-01',
    })
      .expect(400)
      .expect((r) => expect(r.body.fields.plannedEndDate).toBeDefined());
    await create({ productId: '0'.repeat(24), quantity: 100 })
      .expect(400)
      .expect((r) => expect(r.body.fields.productId).toBe('Product not found'));
    const so = await t
      .api()
      .post(url('/orders'))
      .send({
        customerId: p.customerId,
        productId: p.bottleId,
        quantityOrdered: 500,
        sellingPrice: 10,
        deliveryCost: 0,
        deliveryDate: day(10),
      })
      .expect(201);
    const soId = so.body.order._id as string;
    await create({ productId: p.preformId, quantity: 500, salesOrderId: soId })
      .expect(400)
      .expect((r) => expect(r.body.fields.salesOrderId).toMatch(/another product/));
    const made = await create({
      productId: p.bottleId,
      quantity: 500,
      salesOrderId: soId,
      customerReference: 'CUST-PO-77',
    }).expect(201);
    expect(made.body).toMatchObject({
      status: 'draft',
      customerId: p.customerId,
      salesOrderId: soId,
      customerReference: 'CUST-PO-77',
      progress: { ordered: 500, planned: 500, good: 0, remaining: 500, completion: 0 },
    });
    expect(made.body.number).toMatch(new RegExp(`^PO-${new Date().getFullYear()}-\\d{4}$`));
    expect(made.body.history.map((h: { action: string }) => h.action)).toEqual(['created']);
    const numbers = (
      await t.owner.productionOrder.findMany({ where: { companyId: tenant.companyId }, orderBy: { number: 'asc' } })
    ).map((o) => o.number);
    expect(new Set(numbers).size).toBe(numbers.length);
  });

  it('validates every lifecycle step and what can be edited in each status', async () => {
    const o = (await create({ productId: p.preformId, quantity: 1000 }).expect(201)).body;
    await act(o.id, 'release').expect(409); // draft → released is not a step
    await act(o.id, 'plan')
      .expect(400)
      .expect((r) => expect(r.body.message).toMatch(/planned start and end dates/));
    await orders()
      .patch(url(`/production-orders/${o.id}`))
      .send({ productId: p.capId, plannedStartDate: '2026-11-01', plannedEndDate: '2026-11-30' })
      .expect(200);
    await orders()
      .patch(url(`/production-orders/${o.id}`))
      .send({ productId: p.preformId })
      .expect(200);
    await act(o.id, 'plan').expect(200);
    await act(o.id, 'complete').expect(409);
    await act(o.id, 'release').expect(200);
    await orders()
      .patch(url(`/production-orders/${o.id}`))
      .send({ productId: p.capId })
      .expect(400)
      .expect((r) => expect(r.body.message).toMatch(/can no longer change: productId/));
    await orders()
      .patch(url(`/production-orders/${o.id}`))
      .send({ quantity: 1200, priority: 'urgent' })
      .expect(200);
    await act(o.id, 'unrelease').expect(200);
    const back = await get(o.id);
    expect(back).toMatchObject({ status: 'planned', priority: 'urgent', progress: { ordered: 1200, planned: 1200 } });
    const edited = back.history.find(
      (h: { action: string; changes?: { quantity?: unknown } }) => h.action === 'edited' && h.changes?.quantity,
    );
    expect(edited.changes.quantity).toEqual({ from: 1000, to: 1200 });
    expect(back.history.map((h: { action: string }) => h.action)).toEqual([
      'created',
      'edited',
      'edited',
      'plan',
      'release',
      'edited',
      'unrelease',
    ]);
    const audits = await t.owner.auditLog.count({
      where: { companyId: tenant.companyId, entityId: o.id, entityType: 'production_order' },
    });
    expect(audits).toBe(7);
  });

  it('saves runs against released orders only, for the same product; the first run starts the order', async () => {
    const draft = (await create({ productId: p.preformId, quantity: 100 }).expect(201)).body.id as string;
    const capOrder = await released(100, { productId: p.capId });
    const before = await counts();
    await save([run(draft, 50)])
      .expect(409)
      .expect((r) => expect(r.body.fields['entries.0.productionOrderId']).toMatch(/draft/));
    await save([run(capOrder, 50)])
      .expect(400)
      .expect((r) => expect(r.body.message).toMatch(/another product/));
    expect(await counts()).toEqual(before);

    const id = await released(5000);
    const res = await save([run(id, 2000), run(null, 300)], operator).expect(201);
    expect(res.body.runs[0].productionOrderId).toBe(id);
    expect(res.body.runs[1].productionOrderId).toBeNull();
    const o = await get(id);
    expect(o).toMatchObject({
      status: 'in_progress',
      progress: {
        ordered: 5000,
        produced: 2000,
        good: 2000,
        remaining: 3000,
        overproduction: 0,
        completion: 40,
        runs: 1,
      },
      runs: [{ productionId: res.body.runs[0].productionId, totalUnitsProduced: 2000, goodUnitsProduced: 2000 }],
    });
    expect(o.history.at(-1)).toMatchObject({
      action: 'started',
      from: 'released',
      to: 'in_progress',
      by: 'op5@plant.test',
    });
    expect(o.oee.entries).toBe(1);
    // Both records of the run carry the order; legacy daily entries never do.
    const pe = await t.owner.productProduction.findFirstOrThrow({
      where: { productionId: res.body.runs[0].productionId },
    });
    expect(pe.productionOrderId).toBe(id);
    const legacy = await t
      .api()
      .post(url('/production'))
      .send({
        ...run(null, 100),
        totalUnitsProduced: 100,
      });
    expect(legacy.status).toBe(201);
    expect(
      await t.owner.production.count({
        where: { companyId: tenant.companyId, recordedVia: 'MACHINE_ENTRY', productionOrderId: { not: null } },
      }),
    ).toBe(0);
    // The records list shows the order number.
    const list = await t
      .api()
      .get(url(`/production?from=${day(-60).slice(0, 10)}`))
      .expect(200);
    expect(
      list.body.productions.find((r: { _id: string }) => r._id === res.body.runs[0].productionId).productionOrderNumber,
    ).toBe(o.number);
  });

  it('over-production: operators are refused, managers must give a reason, authorised runs are recorded', async () => {
    const id = await released(1500);
    await save([run(id, 1000)], pm).expect(201);
    const before = await counts();

    // Operator: refused (403), nothing written; the preview says why.
    const op = await save([run(id, 1000)], operator).expect(403);
    expect(op.body.code).toBe('ORDER_OVERRUN_NOT_AUTHORISED');
    expect(op.body.message).toMatch(/1500 good units ordered, 1000 made; this run adds 1000, making 2000 — 500 over/);
    expect(await counts()).toEqual(before);
    const opPreview = (await preview([run(id, 1000)], operator).expect(200)).body;
    expect(opPreview.canSave).toBe(false);
    expect(opPreview.orders[0]).toMatchObject({
      ordered: 1500,
      goodBefore: 1000,
      goodAfter: 2000,
      excess: 500,
      authorisation: 'not_allowed',
    });
    expect(opPreview.problems[0].message).toMatch(/needs a Production Manager's authorisation/);
    // Even with a reason, an operator cannot authorise.
    await save([run(id, 1000, { orderOverrideReason: 'please' })], operator).expect(403);

    // Manager without a reason: 409 naming the field; nothing written.
    const noReason = await save([run(id, 1000)], pm).expect(409);
    expect(noReason.body.code).toBe('ORDER_OVERRUN_REASON_REQUIRED');
    expect(noReason.body.fields['entries.0.orderOverrideReason']).toBeDefined();
    expect(await counts()).toEqual(before);
    const pmPreview = (await preview([run(id, 1000)], pm).expect(200)).body;
    expect(pmPreview).toMatchObject({ canSave: false, orders: [{ authorisation: 'reason_needed' }] });

    // Manager with a reason: saved, flagged and audited.
    const entry = run(id, 1000, { orderOverrideReason: 'Customer asked for 500 extra' });
    expect((await preview([entry], pm).expect(200)).body).toMatchObject({
      canSave: true,
      orders: [{ authorisation: 'given' }],
    });
    const ok = await save([entry], pm).expect(201);
    const overrun = await t.owner.productionOrderOverrun.findFirstOrThrow({ where: { orderId: id } });
    expect(overrun).toMatchObject({
      productionId: ok.body.runs[0].productionId,
      orderedQuantity: 1500,
      goodBefore: 1000,
      goodAfter: 2000,
      excess: 500,
      reason: 'Customer asked for 500 extra',
      source: 'run_save',
      authorisedByEmail: 'pm5@plant.test',
    });
    const audit = await t.owner.auditLog.findFirstOrThrow({
      where: { companyId: tenant.companyId, action: 'production.order_overrun', entityId: id },
    });
    expect(audit).toMatchObject({
      actorEmail: 'pm5@plant.test',
      metadata: expect.objectContaining({ excess: 500, reason: 'Customer asked for 500 extra' }),
    });
    const o = await get(id);
    expect(o.progress).toMatchObject({ good: 2000, remaining: 0, overproduction: 500, completion: 133.33 });
    expect(o.overruns).toHaveLength(1);
    expect(o.runs.find((r: { overrun: boolean }) => r.overrun).productionId).toBe(ok.body.runs[0].productionId);
    // A batch whose second run crosses the limit: the crossing run needs the authorisation.
    const id2 = await released(1000);
    const batch = await save([run(id2, 600), run(id2, 600)], operator).expect(403);
    expect(batch.body.fields['entries.1']).toBeDefined();
  });

  it('two concurrent saves cannot both pass the order limit', async () => {
    const id = await released(1000);
    const before = await counts();
    const results = await Promise.all([save([run(id, 600)], operator), save([run(id, 600)], operator)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 403]);
    const o = await get(id);
    expect(o.progress).toMatchObject({ good: 600, overproduction: 0, runs: 1 });
    const after = await counts();
    expect(after.overruns).toBe(before.overruns);
    expect(after.machine - before.machine).toBe(1);
  });

  it('corrections: the replacement keeps the order, counts once; product fixed; over-order needs authorisation', async () => {
    const id = await released(2000);
    const [r1] = (await save([run(id, 1500)], pm).expect(201)).body.runs;
    const correct = (target: string, body: object, token?: string) =>
      t
        .api(token)
        .post(url(`/production/${target}/corrections`))
        .send({ confirmPreviousPeriod: true, ...body });
    const lower = await correct(r1.productionId, { totalUnitsProduced: 1200, reason: 'Recount' }).expect(201);
    const replacementId = lower.body.after.productionId as string;
    expect(lower.body.productionOrder).toMatchObject({ goodBefore: 1500, goodAfter: 1200, needsOverride: false });
    let o = await get(id);
    expect(o.progress).toMatchObject({ good: 1200, produced: 1200, runs: 1, remaining: 800 });
    expect(o.correctedRuns).toBe(1);
    expect(o.runs.map((r: { productionId: string }) => r.productionId)).toEqual([replacementId]);
    expect((await t.owner.production.findUniqueOrThrow({ where: { id: replacementId } })).productionOrderId).toBe(id);
    expect(o.history.some((h: { action: string }) => h.action === 'run_corrected')).toBe(true);

    await correct(replacementId, { productId: p.capId, reason: 'x' })
      .expect(400)
      .expect((r) => expect(r.body.message).toMatch(/production order/));

    // 1,200 → 2,300: above 2,000 ordered. The preview reports it; the save needs a reason.
    const pv = await t
      .api()
      .post(url(`/production/${replacementId}/corrections/preview`))
      .send({ confirmPreviousPeriod: true, totalUnitsProduced: 2300, reason: 'Missed a box' })
      .expect(200);
    expect(pv.body).toMatchObject({
      canCorrect: true,
      productionOrder: { goodBefore: 1200, goodAfter: 2300, excess: 300, needsOverride: true, canOverride: true },
    });
    const before = await counts();
    await correct(replacementId, { totalUnitsProduced: 2300, reason: 'Missed a box' }, pm)
      .expect(409)
      .expect((r) => expect(r.body.code).toBe('ORDER_OVERRUN_REASON_REQUIRED'));
    expect(await counts()).toEqual(before);
    const up = await correct(
      replacementId,
      { totalUnitsProduced: 2300, reason: 'Missed a box', orderOverrideReason: 'Box found in QC hold' },
      pm,
    ).expect(201);
    const ov = await t.owner.productionOrderOverrun.findFirstOrThrow({ where: { orderId: id } });
    expect(ov).toMatchObject({
      source: 'correction',
      productionId: up.body.after.productionId,
      goodBefore: 1200,
      goodAfter: 2300,
      excess: 300,
    });
    o = await get(id);
    expect(o.progress).toMatchObject({ good: 2300, overproduction: 300, runs: 1 });
  });

  it('completes, closes short and cancels by the rules; closed orders take no runs', async () => {
    const full = await released(500);
    await save([run(full, 500)]).expect(201);
    await act(full, 'close', { reason: 'x' }).expect(409); // the quantity is made: complete instead
    expect((await act(full, 'complete').expect(200)).body).toMatchObject({
      status: 'completed',
      closedBy: tenant.adminEmail,
    });
    await save([run(full, 10)])
      .expect(409)
      .expect((r) => expect(r.body.message).toMatch(/completed: only released or in-progress orders take runs/));
    await orders()
      .patch(url(`/production-orders/${full}`))
      .send({ notes: 'x' })
      .expect(400);
    await orders()
      .post(url(`/production-orders/${full}/notes`))
      .send({ note: 'Delivered with lot 7' })
      .expect(200);

    const short = await released(1000);
    await save([run(short, 400)]).expect(201);
    await act(short, 'complete').expect(409);
    await act(short, 'cancel', { reason: 'x' }).expect(409);
    await act(short, 'close').expect(400);
    expect((await act(short, 'close', { reason: 'Mould damaged' }).expect(200)).body).toMatchObject({
      status: 'partially_completed',
      closeReason: 'Mould damaged',
      progress: { good: 400, remaining: 600 },
    });
    await orders()
      .patch(url(`/production-orders/${short}`))
      .send({ quantity: 300 })
      .expect(400);

    const toCancel = (await create({ productId: p.preformId, quantity: 50 }).expect(201)).body.id as string;
    await act(toCancel, 'cancel').expect(400);
    expect((await act(toCancel, 'cancel', { reason: 'Customer withdrew' }).expect(200)).body).toMatchObject({
      status: 'cancelled',
      cancelledBy: tenant.adminEmail,
    });
    await act(toCancel, 'plan').expect(409);

    // Quantity never below the good units already made.
    const running = await released(1000);
    await save([run(running, 700)]).expect(201);
    await orders()
      .patch(url(`/production-orders/${running}`))
      .send({ quantity: 600 })
      .expect(400)
      .expect((r) => expect(r.body.fields.quantity).toMatch(/At least 700/));
  });

  it('the database keeps order links honest and the history append-only', async () => {
    const id = await released(100);
    const [r] = (await save([run(id, 50)]).expect(201)).body.runs;
    await expect(
      t.owner.production.update({ where: { id: r.productionId }, data: { productionOrderId: null } }),
    ).rejects.toThrow(/never changed/);
    const legacy = await t.owner.production.findFirstOrThrow({
      where: { companyId: tenant.companyId, recordedVia: 'MACHINE_ENTRY' },
    });
    await expect(
      t.owner.production.update({ where: { id: legacy.id }, data: { productionOrderId: id } }),
    ).rejects.toThrow(/never changed/);
    const draft = (await create({ productId: p.preformId, quantity: 10 }).expect(201)).body.id as string;
    const asApp = (sql: string, ...args: unknown[]) =>
      t.owner.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('SET LOCAL ROLE neuraops_app');
        await tx.$executeRawUnsafe(`SELECT set_config('app.company_id', $1, true)`, tenant.companyId);
        return tx.$executeRawUnsafe(sql, ...args);
      });
    await expect(asApp(`DELETE FROM production_orders WHERE id = $1`, draft)).rejects.toThrow(/permission denied/);
    await expect(asApp(`UPDATE production_order_events SET note = 'x' WHERE order_id = $1`, id)).rejects.toThrow(
      /permission denied/,
    );
    await expect(asApp(`DELETE FROM production_order_overruns`)).rejects.toThrow(/permission denied/);
    await expect(asApp(`UPDATE production_orders SET status = 'cancelled' WHERE id = $1`, draft)).rejects.toThrow(
      /production_orders_status_facts/,
    );
  });

  it('isolates tenants: another company cannot see, change or run against an order', async () => {
    const id = await released(100);
    await t.owner.company.update({ where: { id: other.companyId }, data: { productionRecordingMode: 'PILOT' } });
    await orders(other.adminToken)
      .get(url(`/production-orders/${id}`))
      .expect(404);
    await act(id, 'cancel', { reason: 'x' }, other.adminToken).expect(404);
    expect((await orders(other.adminToken).get(url('/production-orders')).expect(200)).body.total).toBe(0);
    const before = await t.owner.production.count({ where: { companyId: other.companyId } });
    await save([run(id, 10)], other.adminToken).expect(400);
    expect(await t.owner.production.count({ where: { companyId: other.companyId } })).toBe(before);
  });

  it('lists, the dashboard and the order report show the same figures', async () => {
    const list = (
      await orders().get(url('/production-orders?status=in_progress&sort=completion&dir=desc&pageSize=2')).expect(200)
    ).body;
    expect(list.items.length).toBeLessThanOrEqual(2);
    expect(list.total).toBeGreaterThan(2);
    expect(list.items.every((i: { status: string }) => i.status === 'in_progress')).toBe(true);
    const page2 = (
      await orders()
        .get(url('/production-orders?status=in_progress&sort=completion&dir=desc&pageSize=2&page=2'))
        .expect(200)
    ).body;
    expect(page2.items[0]?.id).not.toBe(list.items[0].id);
    const search = (
      await orders()
        .get(url(`/production-orders?q=${encodeURIComponent(list.items[0].number)}`))
        .expect(200)
    ).body;
    expect(search.items.map((i: { id: string }) => i.id)).toEqual([list.items[0].id]);

    const all = (await orders().get(url('/production-orders?pageSize=200')).expect(200)).body;
    const dash = (await t.api().get(url('/dashboard/summary')).expect(200)).body.productionOrders;
    expect(dash).toMatchObject({
      open: all.items.filter((i: { status: string }) => ['released', 'in_progress'].includes(i.status)).length,
      overproduced: all.items.filter(
        (i: { status: string; progress: { overproduction: number } }) =>
          ['planned', 'released', 'in_progress'].includes(i.status) && i.progress.overproduction > 0,
      ).length,
    });
    const report = (await t.api().get(url('/intelligence/reports/production-order-progress')).expect(200)).body;
    const table = report.sections.find((s: { id: string }) => s.id === 'orders');
    for (const i of all.items as Array<{ number: string; progress: { good: number; overproduction: number } }>) {
      const row = table.rows.find((r: { order: string }) => r.order === i.number);
      expect(row).toMatchObject({ good: i.progress.good, overproduction: i.progress.overproduction });
    }
    // An operator sees the dashboard section (production.view) but a legacy company has none.
    expect((await t.api(operator).get(url('/dashboard/summary')).expect(200)).body.productionOrders).not.toBeNull();
    await t.owner.company.update({ where: { id: other.companyId }, data: { productionRecordingMode: 'LEGACY' } });
    expect((await t.api(other.adminToken).get(url('/dashboard/summary')).expect(200)).body.productionOrders).toBeNull();
  });
});
