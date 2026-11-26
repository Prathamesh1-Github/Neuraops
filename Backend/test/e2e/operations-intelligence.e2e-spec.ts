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
 * Operations Intelligence end to end, on PostgreSQL with row-level security: deterministic detection on
 * real entries, deduplication and suppression, the improvement lifecycle with its gates and approvals,
 * append-only baselines, consistency with the reports, permissions and tenant isolation. No AI anywhere.
 */
describe('Operations Intelligence (e2e)', () => {
  let t: TestApp;
  let p: Plant;
  let tenant: TenantFixture;
  let pm: string;
  const ymd = (offset: number) => day(offset).slice(0, 10);

  beforeAll(async () => {
    t = await createTestApp();
    tenant = await resetDatabase(t);
    p = await buildPlant(t);
    // 70 days on IMM-1: downtime 30–50 min a day before, 150–170 min in the last 14 days.
    // Units keep performance near 82% so the drop shows in availability.
    for (let k = 69; k >= 0; k--) {
      const downtime = (k < 14 ? 150 : 30) + (k % 5) * 5;
      const run = 600 - downtime;
      await t
        .api()
        .post(url('/production'))
        .send({
          machineId: 'IMM-1',
          productId: p.preformId,
          productionDate: day(-k, 8),
          availableMachineTime: 720,
          plannedProductionTime: 600,
          totalDowntime: downtime,
          changeoverTime: 0,
          idealCycleTime: 0.25,
          totalUnitsProduced: Math.round(((run * 60) / 0.25) * 0.82),
          scrapUnits: 500,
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
  }, 120_000);
  afterAll(() => t.close());

  let problemId: string;
  let downtimeProblemId: string;
  let projectId: string;

  it('detects the OEE drop and the downtime rise from the entries, with evidence', async () => {
    const scan = await t.api().post(url('/operations/problems/scan')).expect(200);
    expect(scan.body.created).toBeGreaterThanOrEqual(2);
    const list = await t.api().get(url('/operations/problems')).expect(200);
    const oee = list.body.items.find((i: { ruleKey: string }) => i.ruleKey === 'oee-drop');
    const dt = list.body.items.find((i: { ruleKey: string }) => i.ruleKey === 'downtime-rise');
    expect(oee).toMatchObject({ status: 'detected', kind: 'anomaly', kpiId: 'oee.oee', scope: { machine: 'IMM-1' } });
    expect(oee.number).toMatch(/^PRB-\d{4}$/);
    expect(oee.deviation).toBeLessThan(-10);
    expect(oee.priority.breakdown.factors.length).toBe(7);
    expect(oee.frameworks.map((f: { key: string }) => f.key)).toContain('pareto');
    expect(oee.drill).toMatchObject({ report: 'machine-performance', filters: { machine: 'IMM-1' } });
    problemId = oee.id;
    downtimeProblemId = dt.id;
  });

  it('does not duplicate problems on a re-scan', async () => {
    const again = await t.api().post(url('/operations/problems/scan')).expect(200);
    expect(again.body.created).toBe(0);
    expect(again.body.updated).toBeGreaterThanOrEqual(2);
    const res = await t
      .api()
      .get(url(`/operations/problems/${problemId}`))
      .expect(200);
    expect(res.body.occurrences).toBe(1); // same day
  });

  it('validates and dismisses with audit; a dismissed signal stays suppressed', async () => {
    await t
      .api()
      .post(url(`/operations/problems/${problemId}/validate`))
      .send({ note: 'Confirmed on the shop floor' })
      .expect(200);
    await t
      .api()
      .post(url(`/operations/problems/${downtimeProblemId}/dismiss`))
      .send({})
      .expect(400);
    const d = await t
      .api()
      .post(url(`/operations/problems/${downtimeProblemId}/dismiss`))
      .send({ reason: 'Same event as the OEE drop', suppressDays: 30 })
      .expect(200);
    expect(d.body.status).toBe('dismissed');
    const scan = await t.api().post(url('/operations/problems/scan')).expect(200);
    expect(scan.body.suppressed).toBe(1);
    const audit = await t.owner.auditLog.findMany({ where: { action: { startsWith: 'oi.problem.' } } });
    expect(audit.map((a) => a.action).sort()).toEqual(['oi.problem.dismissed', 'oi.problem.validated']);
    expect(audit.every((a) => a.companyId === tenant.companyId)).toBe(true);
  });

  it('only a validated problem starts a project, which inherits scope, KPI and frameworks', async () => {
    await t.api().post(url('/operations/problems/scan')).expect(200);
    const created = await t.api().post(url('/operations/projects')).send({ problemId }).expect(201);
    expect(created.body).toMatchObject({
      number: 'CI-0001',
      source: 'problem',
      stage: 'identified',
      kpi: { id: 'oee.oee' },
      scope: { machine: 'IMM-1' },
    });
    expect(created.body.frameworks.map((f: { key: string }) => f.key)).toEqual(
      expect.arrayContaining(['oee', 'pareto']),
    );
    projectId = created.body.id;
    const prob = await t
      .api()
      .get(url(`/operations/problems/${problemId}`))
      .expect(200);
    expect(prob.body).toMatchObject({ status: 'in_project', project: { number: 'CI-0001' } });
  });

  it('enforces stage gates and records a baseline equal to the report figure', async () => {
    await t
      .api()
      .post(url(`/operations/projects/${projectId}/stage`))
      .send({ to: 'baseline' })
      .expect(200);
    const gate = await t
      .api()
      .post(url(`/operations/projects/${projectId}/stage`))
      .send({ to: 'target' })
      .expect(409);
    expect(gate.body.message).toMatch(/baseline/);

    const from = ymd(-69);
    const to = ymd(-14);
    const m = await t
      .api()
      .post(url(`/operations/projects/${projectId}/measurements`))
      .send({ kind: 'baseline', from, to })
      .expect(201);
    const report = await t
      .api()
      .get(url(`/intelligence/reports/machine-performance?machine=IMM-1&from=${from}&to=${to}&compare=none`))
      .expect(200);
    const oee = report.body.kpis.find((k: { id: string }) => k.id === 'oee.oee').value;
    expect(m.body.baseline).toMatchObject({ kind: 'baseline', value: oee, kpiVersion: 1 });

    // The original baseline is kept: re-baselining needs a reason and adds a record.
    await t
      .api()
      .post(url(`/operations/projects/${projectId}/measurements`))
      .send({ kind: 'baseline', from, to })
      .expect(400);
    const again = await t
      .api()
      .post(url(`/operations/projects/${projectId}/measurements`))
      .send({ kind: 'baseline', from: ymd(-50), to, reason: 'Exclude the commissioning weeks' })
      .expect(201);
    expect(again.body.baselineHistory).toBe(2);
    await expect(t.owner.$executeRaw`UPDATE oi_project_measurements SET value = 0`).rejects.toThrow(/append-only/);
    await expect(t.owner.$executeRaw`DELETE FROM oi_project_events`).rejects.toThrow(/append-only/);
  });

  it('runs the plan with manager and approver permissions kept apart', async () => {
    const go = (to: string, token?: string, note?: string) =>
      t
        .api(token)
        .post(url(`/operations/projects/${projectId}/stage`))
        .send({ to, note });
    await t
      .api()
      .patch(url(`/operations/projects/${projectId}`))
      .send({ targetValue: 70, targetDate: ymd(30) })
      .expect(200);
    await go('target').expect(200);
    await go('investigation').expect(200);
    await t
      .api(pm)
      .post(url(`/operations/projects/${projectId}/causes`))
      .send({ description: 'Hydraulic leak causing stops', category: 'machine' })
      .expect(201);
    await go('plan', pm).expect(200);
    await t
      .api(pm)
      .post(url(`/operations/projects/${projectId}/actions`))
      .send({ title: 'Replace seal kit', phase: 'do', dueDate: ymd(7) })
      .expect(201);
    const denied = await go('approved', pm).expect(403);
    expect(denied.body.message).toMatch(/Approve/);
    await go('approved').expect(200);
    await go('implementation', pm).expect(200);
    await go('measurement', pm).expect(200);
  });

  it('measures the result, evaluates it, and needs an approver to decide, standardise and close', async () => {
    const check = await t
      .api(pm)
      .post(url(`/operations/projects/${projectId}/measurements`))
      .send({ kind: 'check', from: ymd(-13), to: ymd(0) })
      .expect(201);
    expect(check.body.evaluation.outcome).toBe('worse'); // the drop is still in the data
    expect(check.body.evaluation.notes.join(' ')).toMatch(/decided by an approver/);
    const go = (to: string, token?: string, note?: string) =>
      t
        .api(token)
        .post(url(`/operations/projects/${projectId}/stage`))
        .send({ to, note });
    await go('evaluation', pm).expect(200);
    await t
      .api(pm)
      .post(url(`/operations/projects/${projectId}/decision`))
      .send({ decision: 'adopt', note: 'x' })
      .expect(403);
    await t
      .api()
      .post(url(`/operations/projects/${projectId}/decision`))
      .send({ decision: 'adopt', note: 'Seal kit fixed it' })
      .expect(200);
    await go('standardised').expect(409);
    await t
      .api()
      .patch(url(`/operations/projects/${projectId}`))
      .send({ standardisation: 'PM checklist item 14 added' })
      .expect(200);
    await go('standardised').expect(200);
    await go('monitoring').expect(200);
    await go('closed').expect(409); // lessons and open actions
    const proj = await t
      .api()
      .get(url(`/operations/projects/${projectId}`))
      .expect(200);
    await t
      .api()
      .patch(url(`/operations/projects/${projectId}/actions/${proj.body.actions[0].id}`))
      .send({ status: 'done' })
      .expect(200);
    await t
      .api()
      .patch(url(`/operations/projects/${projectId}`))
      .send({ lessonsLearned: 'Check seals at every PM' })
      .expect(200);
    const closed = await go('closed').expect(200);
    expect(closed.body.events.map((e: { to: string }) => e.to)).toEqual([
      'identified',
      'baseline',
      'target',
      'investigation',
      'plan',
      'approved',
      'implementation',
      'measurement',
      'evaluation',
      'standardised',
      'monitoring',
      'closed',
    ]);
    const prob = await t
      .api()
      .get(url(`/operations/problems/${problemId}?`))
      .expect(200);
    expect(prob.body.status).toBe('resolved');
  });

  it('keeps verified benefits separate from estimates and only for approvers with financial access', async () => {
    await t
      .api(pm)
      .post(url(`/operations/projects/${projectId}/verified-benefit`))
      .send({ amount: 1, note: 'x' })
      .expect(403);
    const v = await t
      .api()
      .post(url(`/operations/projects/${projectId}/verified-benefit`))
      .send({ amount: 180000, note: 'Maintenance invoices Oct vs Nov' })
      .expect(200);
    expect(v.body.verifiedBenefit).toMatchObject({ value: 180000, by: expect.any(String) });
    const ov = await t.api().get(url('/operations/overview')).expect(200);
    expect(ov.body.benefits).toMatchObject({ verified: 180000, verifiedProjects: 1 });
  });

  it('ranks downtime by machine with the same hours the entries hold', async () => {
    const r = await t
      .api()
      .get(url(`/operations/pareto?measure=downtime-hours&by=machine&from=${ymd(-69)}&to=${ymd(0)}`))
      .expect(200);
    let minutes = 0;
    for (let k = 0; k < 70; k++) minutes += (k < 14 ? 150 : 30) + (k % 5) * 5;
    expect(r.body.items[0]).toMatchObject({ key: 'IMM-1', share: 100, abcClass: 'A' });
    expect(r.body.total).toBe(Math.round((minutes / 60) * 10) / 10);
    await t.api().get(url('/operations/pareto?measure=downtime-hours&by=customer')).expect(400);
  });

  it('validates settings and keeps configuration to the configure permission', async () => {
    await t
      .api(pm)
      .put(url('/operations/settings'))
      .send({ rules: { 'oee-drop': { params: { minDropPp: 8 } } } })
      .expect(403);
    await t
      .api()
      .put(url('/operations/settings'))
      .send({ rules: { 'oee-drop': { params: { minDropPp: 999 } } } })
      .expect(400);
    const ok = await t
      .api()
      .put(url('/operations/settings'))
      .send({ rules: { 'oee-drop': { params: { minDropPp: 8 } } }, weights: { financial: 40 } })
      .expect(200);
    expect(ok.body.rules.find((r: { key: string }) => r.key === 'oee-drop').values.minDropPp).toBe(8);
    expect(ok.body.priority.factors.find((f: { key: string }) => f.key === 'financial').weight).toBe(40);
  });

  it('keeps KPI targets as history, gated by configure, and raises a KPI off target', async () => {
    await t
      .api(pm)
      .post(url('/operations/targets'))
      .send({ kpiId: 'time.downtime_share', machineCode: 'IMM-1', target: 5, reason: 'x' })
      .expect(403);
    await t.api().post(url('/operations/targets')).send({ kpiId: 'time.downtime_share', target: 5 }).expect(400);
    await t
      .api()
      .post(url('/operations/targets'))
      .send({ kpiId: 'time.downtime_share', machineCode: 'IMM-1', target: 8, reason: 'Plan for this year' })
      .expect(200);
    const set = await t
      .api()
      .post(url('/operations/targets'))
      .send({ kpiId: 'time.downtime_share', machineCode: 'imm-1', target: 5, reason: 'Tightened after the PM review' })
      .expect(200);
    expect(set.body.targets).toHaveLength(1);
    expect(set.body.targets[0]).toMatchObject({
      target: 5,
      changes: 2,
      label: expect.stringContaining('IMM-1'),
      met: false,
    });
    expect(set.body.targets[0].value).toBeGreaterThan(5);
    await expect(t.owner.$executeRaw`UPDATE oi_kpi_targets SET target = 1`).rejects.toThrow(/append-only/);

    const scan = await t.api().post(url('/operations/problems/scan')).expect(200);
    expect(scan.body.created).toBeGreaterThanOrEqual(1);
    const list = await t.api().get(url('/operations/problems')).expect(200);
    expect(list.body.items.find((i: { ruleKey: string }) => i.ruleKey === 'kpi-off-target')).toMatchObject({
      category: 'kpi-target',
      target: 5,
      scope: { machine: 'IMM-1' },
    });
    const ov = await t.api().get(url('/operations/overview')).expect(200);
    expect(ov.body.targets).toMatchObject({ set: 1, missed: 1 });

    const cleared = await t
      .api()
      .post(url('/operations/targets'))
      .send({
        kpiId: 'time.downtime_share',
        machineCode: 'IMM-1',
        target: null,
        reason: 'Replaced by the plant-wide target',
      })
      .expect(200);
    expect(cleared.body.targets).toEqual([]);
    expect(await t.owner.oiKpiTarget.count()).toBe(3);
  });

  it('applies role permissions and never shows another company’s problems or projects', async () => {
    await createUser(t, {
      companyId: tenant.companyId,
      roleId: tenant.roles.PRODUCTION_OPERATOR,
      email: 'op@plant.test',
      name: 'Op',
    });
    const op = await signIn(t, 'op@plant.test');
    await t.api(op).get(url('/operations/overview')).expect(403);
    await createUser(t, {
      companyId: tenant.companyId,
      roleId: tenant.roles.VIEWER,
      email: 'viewer@plant.test',
      name: 'V',
    });
    const viewer = await signIn(t, 'viewer@plant.test');
    await t.api(viewer).get(url('/operations/overview')).expect(200);
    await t.api(viewer).post(url('/operations/problems/scan')).expect(403);

    const other = await createCompany(t, { name: 'Other Plant' });
    const list = await t
      .api(other.adminToken)
      .get(url('/operations/problems?status=detected,validated,in_project,resolved,dismissed'))
      .expect(200);
    expect(list.body.items).toEqual([]);
    await t
      .api(other.adminToken)
      .get(url(`/operations/projects/${projectId}`))
      .expect(404);
    await t
      .api(other.adminToken)
      .get(url(`/operations/problems/${problemId}`))
      .expect(404);
    const otherScan = await t.api(other.adminToken).post(url('/operations/problems/scan')).expect(200);
    expect(otherScan.body.signals).toBe(0);

    // Operations Intelligence is requested and approved like other modules (decision OI-1).
    const without = await createCompany(t, {
      name: 'No OI Plant',
      modules: ['machines', 'products', 'inventory', 'production'],
    });
    await t.api(without.adminToken).get(url('/operations/overview')).expect(403);
  });

  it('lists framework readiness with this company’s data coverage', async () => {
    const r = await t.api().get(url('/operations/frameworks')).expect(200);
    expect(r.body.frameworks).toHaveLength(26);
    // TPM moved from not ready to partial once maintenance jobs (D10) and stop reasons (D9) existed.
    expect(r.body.summary).toEqual({ ready: 9, partial: 16, notReady: 1 });
    expect(r.body.frameworks.find((f: { key: string }) => f.key === 'tpm')).toMatchObject({ readiness: 'partial' });
    const oee = r.body.frameworks.find((f: { key: string }) => f.key === 'oee');
    expect(oee.coverage[0]).toMatchObject({ label: 'machine entries', count: 70 });
  });

  it('records 5 Whys chains whose conclusion is only a suspected cause, then keeps them frozen', async () => {
    const base = `/operations/projects/${projectId}/whys`;
    await t.api().post(url(base)).send({ steps: [] }).expect(400);
    const bad = await t
      .api()
      .post(url(base))
      .send({ effect: 'OEE fell on IMM-1', steps: [{ answer: 'More downtime' }, { answer: '  ' }] })
      .expect(400);
    expect(bad.body.fields).toEqual({ 'steps.1.answer': 'Required' });

    const created = await t
      .api()
      .post(url(base))
      .send({
        effect: 'OEE fell on IMM-1',
        steps: [{ answer: 'Downtime rose to 150 min a shift', evidence: 'Machine entries' }],
      })
      .expect(201);
    const chain = created.body.whys.at(-1);
    expect(chain).toMatchObject({ effect: 'OEE fell on IMM-1', causeId: null, concludedAt: null });
    const causesBefore = created.body.causes.length;

    await t
      .api()
      .put(url(`${base}/${chain.id}`))
      .send({
        steps: [
          { answer: 'Downtime rose to 150 min a shift', evidence: 'Machine entries' },
          { answer: 'The mould is cleaned every shift' },
          { answer: 'Dryer dew point drifts, leaving moisture', evidence: 'Dryer log, 3 readings above −30 °C' },
        ],
      })
      .expect(200);
    const done = await t
      .api()
      .post(url(`${base}/${chain.id}/conclude`))
      .send({ category: 'machine' })
      .expect(201);
    const concluded = done.body.whys.find((w: { id: string }) => w.id === chain.id);
    expect(concluded.steps).toHaveLength(3);
    expect(concluded.concludedAt).not.toBeNull();
    const cause = done.body.causes.find((c: { id: string }) => c.id === concluded.causeId);
    expect(done.body.causes).toHaveLength(causesBefore + 1);
    // A conclusion is a suspicion with its evidence attached; only a person verifies it.
    expect(cause).toMatchObject({
      description: 'Dryer dew point drifts, leaving moisture',
      category: 'machine',
      status: 'suspected',
      evidence: 'Dryer log, 3 readings above −30 °C',
      verifiedBy: null,
    });

    await t
      .api()
      .put(url(`${base}/${chain.id}`))
      .send({ effect: 'x' })
      .expect(409);
    await t
      .api()
      .post(url(`${base}/${chain.id}/conclude`))
      .send({})
      .expect(409);
    await t
      .api()
      .delete(url(`${base}/${chain.id}`))
      .expect(409);
    const audit = await t.owner.auditLog.findFirst({ where: { action: 'oi.whys.concluded' } });
    expect(audit).toMatchObject({ companyId: tenant.companyId, entityId: projectId });

    // An empty chain cannot be concluded; an open one can be deleted.
    const empty = await t.api().post(url(base)).send({ effect: 'Scrap on night shift' }).expect(201);
    const emptyId = empty.body.whys.at(-1).id;
    await t
      .api()
      .post(url(`${base}/${emptyId}/conclude`))
      .send({})
      .expect(400);
    const after = await t
      .api()
      .delete(url(`${base}/${emptyId}`))
      .expect(200);
    expect(after.body.whys.map((w: { id: string }) => w.id)).not.toContain(emptyId);

    const viewer = await signIn(t, 'viewer@plant.test');
    await t.api(viewer).post(url(base)).send({ effect: 'x' }).expect(403);
    const other = await createCompany(t, { name: 'Whys Other Plant' });
    await t.api(other.adminToken).post(url(base)).send({ effect: 'x' }).expect(404);
  });
});
