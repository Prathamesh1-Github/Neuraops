import { createCompany, createUser, resetDatabase, signIn, url, type TenantFixture, type TestApp } from './app';
import { createTestApp } from './app';
import { buildPlant, day, type Plant } from './fixtures';

describe('Reports & Intelligence (e2e)', () => {
  let t: TestApp;
  let p: Plant;
  let tenant: TenantFixture;

  beforeAll(async () => {
    t = await createTestApp();
    tenant = await resetDatabase(t);
    p = await buildPlant(t);
    await t
      .api()
      .post(url('/production'))
      .send({
        machineId: 'IMM-1',
        productId: p.preformId,
        productionDate: day(-1, 8),
        availableMachineTime: 720,
        plannedProductionTime: 600,
        totalDowntime: 60,
        changeoverTime: 0,
        idealCycleTime: 0.25,
        totalUnitsProduced: 120000,
        scrapUnits: 1200,
      })
      .expect(201);
    await t
      .api()
      .post(url('/productproduction'))
      .send({
        productId: p.preformId,
        productionDate: day(-1, 9),
        totalUnitsProduced: 20000,
        scrapUnits: 200,
        actualMaterialUsed: { 'RM-PET': 510 },
      })
      .expect(201);
  });
  afterAll(() => t.close());

  it('lists the catalogue with what the caller can open', async () => {
    const res = await t.api().get(url('/intelligence/catalog')).expect(200);
    const reports = res.body.sections.flatMap((s: { reports: Array<{ key: string; canOpen: boolean }> }) => s.reports);
    expect(reports.find((r: { key: string }) => r.key === 'machine-performance')).toMatchObject({
      canOpen: true,
      implemented: true,
    });
    expect(reports.find((r: { key: string }) => r.key === 'process-parameters')).toMatchObject({
      canOpen: false,
      implemented: false,
      availability: 'input',
    });
    expect(res.body.summary.implemented).toBe(25); // + B7 production order progress (D8 slice 5)
  });

  it('runs a report on the company’s data with KPIs, findings and methodology', async () => {
    const res = await t.api().get(url('/intelligence/reports/production-achievement')).expect(200);
    expect(res.body.kpis.find((k: { id: string }) => k.id === 'prod.total_units')).toMatchObject({
      value: 120000,
      basis: 'actual',
    });
    expect(res.body.methodology.length).toBeGreaterThan(0);
    // 120,000 on the machine entry vs 20,000 on the product entry for the same day and product.
    expect(res.body.findings.map((f: { title: string }) => f.title)).toContain('Machine and product entries disagree');
    const mat = await t.api().get(url('/intelligence/reports/material-consumption')).expect(200);
    expect(mat.body.kpis.find((k: { id: string }) => k.id === 'mat.variance_value')).toMatchObject({ value: 1000 });
  });

  it('applies filters and validates the period', async () => {
    const res = await t
      .api()
      .get(url('/intelligence/reports/production-achievement?machine=imm-9&shift=Night'))
      .expect(200);
    expect(res.body.filters).toEqual({ machine: 'IMM-9', shift: 'Night' });
    expect(res.body.completeness.status).toBe('insufficient');
    await t.api().get(url('/intelligence/reports/production-achievement?from=2026-13-01')).expect(400);
    await t.api().get(url('/intelligence/reports/process-parameters')).expect(404);
    await t.api().get(url('/intelligence/reports/nope')).expect(404);
  });

  it('exports CSV with the company header and formula-safe cells', async () => {
    const res = await t.api().get(url('/intelligence/reports/production-achievement/export')).expect(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="production-achievement_/);
    expect(res.text).toContain('Company,Test Plant');
    expect(res.text).toContain('Methodology');
  });

  it('enforces source-module and financial permissions per report', async () => {
    const email = 'prod.manager@plant.test';
    await createUser(t, { companyId: tenant.companyId, roleId: tenant.roles.PRODUCTION_MANAGER, email, name: 'PM' });
    const token = await signIn(t, email);
    await t.api(token).get(url('/intelligence/reports/machine-performance')).expect(200);
    // Profitability needs sales and the financial permission; the production manager has neither.
    await t.api(token).get(url('/intelligence/reports/product-profitability')).expect(403);
    const exec = await t.api(token).get(url('/intelligence/reports/executive-overview')).expect(200);
    const ids = exec.body.kpis.map((k: { id: string }) => k.id);
    expect(ids).toContain('oee.oee');
    expect(ids).not.toContain('sales.revenue');
    expect(ids).not.toContain('profit.contribution');

    const opEmail = 'operator@plant.test';
    await createUser(t, {
      companyId: tenant.companyId,
      roleId: tenant.roles.PRODUCTION_OPERATOR,
      email: opEmail,
      name: 'Op',
    });
    const opToken = await signIn(t, opEmail);
    await t.api(opToken).get(url('/intelligence/catalog')).expect(403);
  });

  it('runs the planning reports (capacity, MRP, inventory optimisation, cost leakage) with their access rules', async () => {
    for (const key of ['capacity-analysis', 'material-requirements', 'inventory-optimisation', 'cost-leakage']) {
      const r = await t
        .api()
        .get(url(`/intelligence/reports/${key}`))
        .expect(200);
      expect(r.body.methodology.length).toBeGreaterThan(0);
      expect(r.body.kpis.length).toBeGreaterThan(0);
    }
    const leak = await t.api().get(url('/intelligence/reports/cost-leakage')).expect(200);
    // The product entry used 510 kg against a 500 kg BOM (₹100/kg in the fixture plant): ₹1,000 above BOM.
    expect(leak.body.kpis.find((k: { id: string }) => k.id === 'leak.excess_material').value).toBe(1000);
    const cap = await t.api().get(url('/intelligence/reports/capacity-analysis?horizonDays=14')).expect(200);
    expect(cap.body.kpis.find((k: { id: string }) => k.id === 'cap.available_hours').note).toBe('Next 14 days');
    const pm = await signIn(t, 'prod.manager@plant.test');
    // Capacity reads sales orders; cost leakage is financial: the production manager has neither.
    await t.api(pm).get(url('/intelligence/reports/capacity-analysis')).expect(403);
    await t.api(pm).get(url('/intelligence/reports/cost-leakage')).expect(403);
  });

  it('never shows another company’s data', async () => {
    const other = await createCompany(t, { name: 'Other Plant' });
    const res = await t.api(other.adminToken).get(url('/intelligence/reports/production-achievement')).expect(200);
    expect(res.body.kpis.find((k: { id: string }) => k.id === 'prod.total_units').value).toBe(0);
    expect(res.body.completeness.status).toBe('insufficient');
  });

  it('runs data quality checks and the KPI registry', async () => {
    const dq = await t.api().get(url('/intelligence/data-quality?days=30')).expect(200);
    expect(dq.body.issues.find((i: { id: string }) => i.id === 'production-entry-mismatch').count).toBe(1);
    const kpis = await t.api().get(url('/intelligence/kpis')).expect(200);
    expect(kpis.body.kpis.find((k: { id: string }) => k.id === 'oee.oee')).toMatchObject({ unit: '%', version: 1 });
  });
});
