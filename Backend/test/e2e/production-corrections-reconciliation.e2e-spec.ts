import { createCompany, createTestApp, resetDatabase, url, type TenantFixture, type TestApp } from './app';
import { buildPlant, day, type Plant } from './fixtures';

/**
 * D8 slice 4a (owner decision 6): no reader double counts a corrected run.
 *
 * Two identical plants. In *Corrected*, runs are saved with wrong figures and then corrected (quantities, defect
 * lines, shift, product). In *Direct*, the corrected figures are saved directly. Every production, OEE, dashboard,
 * report, data-quality, finance, stock, quality and Operations Intelligence reader must return the same figures
 * for both companies. A reader that counted a superseded original would differ.
 */
describe('Corrections never double count (D8 slice 4a, e2e)', () => {
  let t: TestApp;
  const plant: Record<
    'corrected' | 'direct',
    { tenant: TenantFixture; p: Plant; black: string; fmea: string; py: string }
  > = {} as never;
  let n = 0;
  const key = () => `recon-key-${Date.now()}-${++n}`;

  const run = (p: Plant, extra: object) => ({
    machineId: 'IMM-1',
    productId: p.preformId,
    operatorName: 'Asha',
    availableMachineTime: 720,
    plannedProductionTime: 600,
    totalDowntime: 30,
    changeoverTime: 0,
    idealCycleTime: 0.25,
    ...extra,
  });

  async function setUp(which: 'corrected' | 'direct', tenant: TenantFixture) {
    t.token = tenant.adminToken;
    const p = await buildPlant(t);
    const black = (await t.api().post(url('/defect-types')).send({ code: 'BLKSPK', name: 'Black specks' }).expect(201))
      .body.defectType._id as string;
    await t.owner.company.update({ where: { id: tenant.companyId }, data: { productionRecordingMode: 'PILOT' } });
    const fmea = (
      await t
        .api()
        .post(url('/operations/fmea'))
        .send({
          processStep: 'Preform injection',
          failureMode: 'Black specks',
          effect: 'Bottle rejected',
          cause: 'Resin degrading',
          detectionControls: 'Visual check',
          defectTypeId: black,
          machineCode: 'IMM-1',
          productId: p.preformId,
          initial: { severity: 8, occurrence: 5, detection: 6, rationale: 'r' },
        })
        .expect(201)
    ).body.id as string;
    const py = (
      await t
        .api()
        .post(url('/operations/poka-yoke'))
        .send({
          title: 'Nozzle alarm',
          description: 'd',
          kind: 'prevention',
          method: 'fixed_value',
          defectTypeId: black,
          machineCode: 'IMM-1',
        })
        .expect(201)
    ).body.id as string;
    await t
      .api()
      .patch(url(`/operations/poka-yoke/${py}`))
      .send({ status: 'trial', trialFrom: day(-4).slice(0, 10), testResult: 'Alarm tested' })
      .expect(200);
    plant[which] = { tenant, p, black, fmea, py };
  }

  const save = async (entries: object[]) => {
    const res = await t.api().post(url('/production/runs')).send({ idempotencyKey: key(), entries });
    if (res.status !== 201) throw new Error(`save → ${res.status} ${JSON.stringify(res.body)}`);
    return res.body.runs as Array<{ productionId: string }>;
  };

  beforeAll(async () => {
    t = await createTestApp();
    await setUp('corrected', await resetDatabase(t));
    await setUp('direct', await createCompany(t, { name: 'Twin Plant' }));

    // Corrected: wrong figures first, then authorised corrections.
    {
      const { tenant, p, black } = plant.corrected;
      t.token = tenant.adminToken;
      const [x, z, w] = await save([
        run(p, {
          productionDate: day(-1, 8),
          shift: 'Day',
          totalUnitsProduced: 5000,
          scrapUnits: 100,
          reworkUnits: 20,
          defects: [{ defectTypeId: black, quantity: 60 }],
        }),
        run(p, { productionDate: day(-2, 8), shift: 'Day', totalUnitsProduced: 1000, scrapUnits: 0, reworkUnits: 0 }),
        run(p, { productionDate: day(-3, 8), shift: 'Day', totalUnitsProduced: 3000, scrapUnits: 30, reworkUnits: 0 }),
      ]);
      const fix = (id: string, body: object) =>
        t
          .api()
          .post(url(`/production/${id}/corrections`))
          .send({ confirmPreviousPeriod: true, reason: 'Reconciliation check', ...body })
          .expect(201);
      // Quantities, defect lines and shift.
      await fix(x.productionId, {
        totalUnitsProduced: 4000,
        scrapUnits: 80,
        reworkUnits: 10,
        shift: 'Night',
        defects: [{ defectTypeId: black, quantity: 50 }],
      });
      // Product: the caps were booked as preforms.
      await fix(z.productionId, { productId: p.capId });
      // Corrected twice: only the last record counts.
      const first = await fix(w.productionId, { totalUnitsProduced: 2500, scrapUnits: 25 });
      await fix(first.body.after.productionId as string, { totalUnitsProduced: 2800, scrapUnits: 28 });
    }
    // Direct: the corrected figures, saved once.
    {
      const { tenant, p, black } = plant.direct;
      t.token = tenant.adminToken;
      await save([
        run(p, {
          productionDate: day(-1, 8),
          shift: 'Night',
          totalUnitsProduced: 4000,
          scrapUnits: 80,
          reworkUnits: 10,
          defects: [{ defectTypeId: black, quantity: 50 }],
        }),
        run(p, {
          productionDate: day(-2, 8),
          shift: 'Day',
          productId: p.capId,
          totalUnitsProduced: 1000,
          scrapUnits: 0,
          reworkUnits: 0,
        }),
        run(p, { productionDate: day(-3, 8), shift: 'Day', totalUnitsProduced: 2800, scrapUnits: 28, reworkUnits: 0 }),
      ]);
    }
  }, 120_000);
  afterAll(() => t.close());

  /** Figures only: ids, timestamps and who/when fields differ between two companies by construction. */
  const SKIP = /^(_?id|.*Id|.*At|.*By|createdBy.*|.*Email|companyName|number|key)$/;
  function figures(v: unknown): unknown {
    if (Array.isArray(v)) return v.map(figures).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
    if (v && typeof v === 'object')
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>)
          .filter(([k]) => !SKIP.test(k))
          .map(([k, x]) => [k, figures(x)]),
      );
    if (typeof v === 'string' && /^[0-9a-f]{24}$/.test(v)) return '<id>';
    return v;
  }
  const get = async (which: 'corrected' | 'direct', path: string) => {
    const res = await t.api(plant[which].tenant.adminToken).get(url(path));
    expect([path, res.status]).toEqual([path, 200]);
    return res.body as unknown;
  };
  const same = async (path: string | ((which: 'corrected' | 'direct') => string)) => {
    const at = (w: 'corrected' | 'direct') => (typeof path === 'string' ? path : path(w));
    const [a, b] = [figures(await get('corrected', at('corrected'))), figures(await get('direct', at('direct')))];
    expect([at('corrected'), a]).toEqual([at('corrected'), b]);
    return a;
  };

  it('production lists, OEE summaries and the latest day are the same', async () => {
    for (const path of ['/production', '/production/summary', '/production/machineaverage', '/production/latest'])
      await same(path);
    // The corrected company really has corrected originals, hidden by default.
    const all = (await get('corrected', '/production?includeCorrected=true')) as { productions: unknown[] };
    expect(all.productions).toHaveLength(7); // 3 runs + 4 corrected originals
  });

  it('product entries, material usage and stock levels are the same', async () => {
    for (const path of ['/productproduction', '/productproduction/productproductionusage?days=30']) await same(path);
    const levels = async (which: 'corrected' | 'direct') => {
      const id = plant[which].tenant.companyId;
      const [products, raws] = await Promise.all([
        t.owner.product.findMany({ where: { companyId: id }, select: { productId: true, currentStock: true } }),
        t.owner.rawMaterial.findMany({
          where: { companyId: id },
          select: { rawMaterialCode: true, currentStockLevel: true },
        }),
      ]);
      return [
        ...products.map((x) => [x.productId, x.currentStock]),
        ...raws.map((x) => [x.rawMaterialCode, x.currentStockLevel]),
      ].sort();
    };
    expect(await levels('corrected')).toEqual(await levels('direct'));
    for (const w of ['corrected', 'direct'] as const)
      expect(((await get(w, '/inventory/reconciliation')) as { mismatches: unknown[] }).mismatches).toEqual([]);
  });

  it('the dashboard is the same', async () => {
    for (const path of ['/dashboard/summary', '/dashboard/inventory']) await same(path);
  });

  it('every report, the KPIs and the data-quality checks are the same', async () => {
    const catalog = (await get('corrected', '/intelligence/catalog')) as {
      sections: Array<{ reports: Array<{ key: string; implemented: boolean; canOpen: boolean }> }>;
    };
    const keys = catalog.sections
      .flatMap((s) => s.reports)
      .filter((r) => r.implemented && r.canOpen)
      .map((r) => r.key);
    expect(keys.length).toBeGreaterThanOrEqual(15);
    for (const k of keys) await same(`/intelligence/reports/${k}`);
    await same('/intelligence/kpis');
    await same('/intelligence/data-quality');
  });

  it('finance suggestions (material cost, volume, inventory value) are the same for each month touched', async () => {
    const periods = [...new Set([-3, -2, -1, 0].map((o) => day(o).slice(0, 7)))];
    for (const period of periods) await same(`/finance/suggest?period=${period}`);
  });

  it('quality and Operations Intelligence measures, FMEA and Poka-Yoke evidence are the same', async () => {
    for (const path of [
      '/operations/overview',
      '/operations/measures',
      '/operations/quality/check-sheet',
      '/operations/quality/p-chart',
      '/operations/smed',
    ])
      await same(path);
    // Every Pareto measure by every dimension it offers.
    const { measures } = (await get('corrected', '/operations/pareto/measures')) as {
      measures: Array<{ key: string; dims: string[]; canOpen: boolean }>;
    };
    const open = measures.filter((m) => m.canOpen);
    expect(open.length).toBeGreaterThanOrEqual(5);
    for (const m of open) for (const by of m.dims) await same(`/operations/pareto?measure=${m.key}&by=${by}`);
    const fmea = (await same((w) => `/operations/fmea/${plant[w].fmea}`)) as {
      evidence: { units: number; defectUnits: number };
    };
    // Only the records in force: preform runs of 4,000 and 2,800 units (the third run became caps), 50 specks.
    expect(fmea.evidence).toMatchObject({ units: 6800, defectUnits: 50 });
    await same((w) => `/operations/poka-yoke/${plant[w].py}`);
  });
});
