import { PERMISSION_KEYS } from '../access/catalog';
import { aggregateOee } from '../production/oee';
import { KPI_BY_ID, KPIS, kpi, kpiDef, statusOf } from './catalog/kpi-registry';
import { REPORT_BY_KEY, REPORTS } from './catalog/report-catalog';
import { explodeDemand, fifoLayers, materialMovements, stockAt } from './calc/inventory';
import { machineRatios, sumMachine } from './calc/production';
import { runDataQuality } from './data-quality';
import { resolvePeriod } from './engine/dataset';
import { pareto, pctChange, slope, stdev } from './engine/stats';
import type { ReportResult, TableSection } from './engine/types';
import { reportToCsv } from './export';
import { context, day, fixture, TODAY } from './intelligence.fixture';
import { BUILDERS, canOpen, runReport } from './reports';

const run = (key: string, ctx = context()) => runReport(REPORT_BY_KEY.get(key)!, fixture(), ctx);
const kpiOf = (r: ReportResult, id: string) => r.kpis.find((k) => k.id === id);
const table = (r: ReportResult, id: string) => r.sections.find((s) => s.id === id) as TableSection;

describe('statistics', () => {
  it('classifies Pareto items so the item crossing 80% is still class A', () => {
    const items = [
      { k: 'a', v: 70 },
      { k: 'b', v: 20 },
      { k: 'c', v: 6 },
      { k: 'd', v: 4 },
      { k: 'zero', v: 0 },
    ];
    const p = pareto(
      items,
      (x) => x.k,
      (x) => x.v,
    );
    expect(p.map((x) => [x.key, x.abcClass, x.cumulativeShare])).toEqual([
      ['a', 'A', 70],
      ['b', 'A', 90],
      ['c', 'B', 96],
      ['d', 'C', 100],
    ]);
  });

  it('classifies ABC by cumulative share, not by cumulative amount', () => {
    // ₹ amounts: the old code compared the running ₹ total with the 80/95 cut-offs, so only the first
    // item could be A and every later item was C.
    const p = pareto(
      [
        { k: 'a', v: 7000 },
        { k: 'b', v: 2000 },
        { k: 'c', v: 600 },
        { k: 'd', v: 400 },
      ],
      (x) => x.k,
      (x) => x.v,
    );
    expect(p.map((x) => [x.key, x.abcClass, x.cumulativeShare])).toEqual([
      ['a', 'A', 70],
      ['b', 'A', 90],
      ['c', 'B', 96],
      ['d', 'C', 100],
    ]);
  });

  it('computes sample standard deviation, slope and relative change safely', () => {
    expect(stdev([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(2.138, 3);
    expect(stdev([1])).toBeNull();
    expect(slope([1, 2, 3, 4])).toBeCloseTo(1);
    expect(slope([1, 2])).toBeNull();
    expect(pctChange(110, 100)).toBe(10);
    expect(pctChange(5, 0)).toBeNull();
  });
});

describe('periods', () => {
  it('defaults to the last 30 days with an equal previous period', () => {
    const p = resolvePeriod({}, TODAY);
    expect(p.days).toBe(30);
    expect(p.from).toEqual(day(-29));
    expect(p.prevFrom).toEqual(day(-59));
    expect(p.prevToExcl).toEqual(day(-29));
  });

  it('supports same period last year and rejects bad input', () => {
    const p = resolvePeriod({ from: '2026-10-01', to: '2026-10-31', compare: 'last-year' }, TODAY);
    expect(p.prevFrom).toEqual(new Date(2025, 9, 1));
    expect(p.prevToExcl).toEqual(new Date(2025, 10, 1));
    expect(() => resolvePeriod({ from: '2026-11-10', to: '2026-11-01' }, TODAY)).toThrow();
    expect(() => resolvePeriod({ from: '10/11/2026' }, TODAY)).toThrow();
    expect(() => resolvePeriod({ compare: 'yesterday' }, TODAY)).toThrow();
  });
});

describe('production calculations', () => {
  it('match the OEE aggregation used by the production module', () => {
    const entries = fixture().machineEntries;
    const ours = machineRatios(sumMachine(entries));
    const theirs = aggregateOee(
      entries.map((e) => ({
        plannedProductionTime: e.planned,
        availableMachineTime: e.available,
        actualMachineRunTime: e.run,
        totalDowntime: e.downtime,
        changeoverTime: e.changeover,
        idealCycleTime: e.idealCycle,
        totalUnitsProduced: e.total,
        goodUnitsProduced: e.good,
        goodUnitsWithoutRework: e.good - e.rework,
        scrapUnits: e.scrap,
        maxProductionCapacity: e.capacity,
      })),
    );
    expect(ours.availability).toBe(theirs.availability);
    expect(ours.performance).toBe(theirs.performance);
    expect(ours.quality).toBe(theirs.quality);
    expect(ours.oee).toBe(theirs.oee);
    expect(ours.utilization).toBe(theirs.utilization);
    expect(ours.fpy).toBe(theirs.firstPassYield);
  });

  it('reports period totals and compares with the previous period', () => {
    const r = run('production-achievement');
    expect(kpiOf(r, 'prod.total_units')).toMatchObject({ value: 169_000, previous: 31_000 });
    expect(kpiOf(r, 'prod.scrap_units')?.value).toBe(2750);
    // Machine entries for P1 on days −4…−8 have no product entries.
    expect(r.findings.some((f) => f.title === 'Machine and product entries disagree')).toBe(true);
  });

  it('breaks losses into OEE categories that add up from available to value-adding time', () => {
    const r = run('production-losses');
    const w = r.sections.find((s) => s.id === 'waterfall');
    expect(w?.kind).toBe('chart');
    const data = w?.kind === 'chart' ? w.data : [];
    const total = Number(data[0].hours) + data.slice(1, -1).reduce((s, x) => s + Number(x.hours), 0);
    expect(total).toBeCloseTo(Number(data[data.length - 1].hours), 0);
  });

  it('flags higher rejection for the same product on another machine as an association', () => {
    const r = run('machine-performance');
    const f = r.findings.find((x) => x.title.includes('higher rejection on M2'));
    expect(f?.nature).toBe('association');
    expect(r.findings.some((x) => x.title === 'M1 maintenance overdue')).toBe(true);
    // Energy only for machines with a connected load (M1: 100 kW × 29 h of run time).
    expect(kpiOf(r, 'energy.estimated_kwh')?.value).toBe(2900);
    expect(kpiOf(r, 'energy.estimated_kwh')?.basis).toBe('estimate');
  });
});

describe('inventory calculations', () => {
  it('rebuilds stock at a date by reversing later movements', () => {
    const ds = fixture();
    const mv = materialMovements(ds).get('R1');
    // Today 50 kg; after day −29: +40 received (day −10), −780 used (day −3).
    expect(stockAt(50, mv, day(-29))).toBe(50 - 40 + 780);
  });

  it('assigns stock to the newest receipts first (FIFO issue)', () => {
    const layers = fifoLayers(50, fixture().receipts);
    expect(layers.map((l) => [l.batch, l.qty])).toEqual([
      ['B2', 40],
      ['B1', 10],
    ]);
    expect(fifoLayers(100, fixture().receipts).at(-1)).toMatchObject({ batch: null, qty: 30 });
  });

  it('explodes open demand through components, netting stock once', () => {
    const ds = fixture();
    const { materials, products } = explodeDemand(
      ds.products,
      new Map([
        ['P1', 1500],
        ['P3', 5000],
      ]),
    );
    // P1: 1,500 − 1,000 stock = 500; P3 needs 5,000 P1 more (no stock left) → 5,500 × 0.025 kg.
    expect(materials.get('R1')).toBeCloseTo(137.5);
    expect(products.get('P2')).toEqual({ gross: 5000, net: 5000 });
  });

  it('values expired and aged batches and recommends orders against open-order demand', () => {
    const ageing = run('inventory-ageing');
    expect(kpiOf(ageing, 'inv.expired_value')?.value).toBe(1000);
    expect(kpiOf(ageing, 'inv.aged_value')?.value).toBe(1000);
    expect(ageing.findings[0].severity).toBe('critical');

    const rep = run('replenishment');
    const row = table(rep, 'materials').rows[0];
    expect(row.openOrderNeed).toBeCloseTo(137.5);
    expect(row.status).toMatch(/Order now/);
    expect(Number(row.recommendedQty)).toBeGreaterThanOrEqual(25);
  });

  it('measures material variance against the BOM', () => {
    const r = run('material-consumption');
    expect(kpiOf(r, 'mat.variance_value')?.value).toBe(3000);
    expect(kpiOf(r, 'mat.variance_pct')?.value).toBe(4);
  });

  it('splits material cost variance into usage and price, with usage equal to the consumption report', () => {
    const r = run('product-cost-sheet');
    // 78,000 actual − 2.5 × 30,000 standard = 3,000; all of it usage (30 kg × ₹100).
    expect(kpiOf(r, 'cost.material_cost_variance')?.value).toBe(3000);
    expect(kpiOf(r, 'mat.variance_value')?.value).toBe(kpiOf(run('material-consumption'), 'mat.variance_value')?.value);
    expect(table(r, 'cost-sheet').rows[0]).toMatchObject({ usageVariance: 3000, priceVariance: 0 });
  });
});

describe('procurement, sales and profitability', () => {
  it('computes price variance against master price and the previous receipt', () => {
    const r = run('purchase-price-variance');
    expect(kpiOf(r, 'proc.ppv_standard')?.value).toBe(400);
    expect(kpiOf(r, 'proc.ppv_previous')?.value).toBe(400);
  });

  it('measures on-time delivery, late and at-risk orders', () => {
    const r = run('order-fulfilment');
    expect(kpiOf(r, 'fulfil.otd_orders')?.value).toBe(50);
    expect(kpiOf(r, 'fulfil.otd_qty')?.value).toBe(33.33);
    expect(kpiOf(r, 'fulfil.delayed_orders')?.value).toBe(1);
    expect(kpiOf(r, 'fulfil.at_risk_orders')?.value).toBe(1);
    expect(kpiOf(r, 'fulfil.backlog_units')?.value).toBe(6500);
  });

  it('computes contribution net of credit notes and excludes cancelled invoices', () => {
    const r = run('product-profitability');
    expect(kpiOf(r, 'profit.net_revenue')?.value).toBe(5650);
    expect(kpiOf(r, 'profit.contribution')?.value).toBe(1150);
    expect(kpiOf(r, 'profit.margin')?.value).toBe(20.35);
  });
});

describe('production order progress (B7, D8 slice 5)', () => {
  it('counts open, overdue and over-produced orders; completion over open orders; OEE from the shared sums', () => {
    const r = run('production-order-progress');
    expect(kpiOf(r, 'porder.open')?.value).toBe(2);
    expect(kpiOf(r, 'porder.overdue')?.value).toBe(1);
    expect(kpiOf(r, 'porder.overproduced')?.value).toBe(1);
    // (min(29,700, 25,000) + 0) ÷ (25,000 + 10,000) × 100
    expect(kpiOf(r, 'porder.completion')?.value).toBe(71.43);
    const table = r.sections.find((x) => x.kind === 'table' && x.id === 'orders') as {
      rows: Array<Record<string, unknown>>;
    };
    const po1 = table.rows.find((x) => x.order === 'PO-2026-0001')!;
    const expected = machineRatios(sumMachine(fixture().machineEntries.filter((e) => e.orderId === 'PO1'))).oee;
    expect(po1).toMatchObject({ good: 29_700, overproduction: 4_700, periodRuns: 1, oee: expected });
    expect(table.rows.find((x) => x.order === 'PO-2026-0002')).toMatchObject({
      periodRuns: 0,
      oee: null,
      remaining: 10_000,
    });
  });
});

describe('catalogue and KPI registry', () => {
  it('has a builder for exactly the implemented reports', () => {
    expect(Object.keys(BUILDERS).sort()).toEqual(
      REPORTS.filter((r) => r.implemented)
        .map((r) => r.key)
        .sort(),
    );
  });

  it('uses unique ids and keys, valid permissions and registered KPIs', () => {
    expect(new Set(REPORTS.map((r) => r.id)).size).toBe(REPORTS.length);
    expect(new Set(REPORTS.map((r) => r.key)).size).toBe(REPORTS.length);
    expect(new Set(KPIS.map((k) => k.id)).size).toBe(KPIS.length);
    for (const r of REPORTS) {
      for (const p of r.requires) expect(PERMISSION_KEYS.has(p)).toBe(true);
      for (const k of r.kpis) expect(KPI_BY_ID.has(k)).toBe(true);
    }
    for (const k of KPIS) expect(k.formula && k.unit && k.version).toBeTruthy();
    expect(() => kpiDef('nope')).toThrow();
  });

  it('runs every implemented report on the fixture with consistent output', () => {
    for (const def of REPORTS.filter((r) => r.implemented)) {
      const r = runReport(def, fixture(), context());
      expect(r.sections.length).toBeGreaterThan(0);
      expect(r.methodology.length).toBeGreaterThan(0);
      expect(['complete', 'partial', 'insufficient']).toContain(r.completeness.status);
      // The catalogue lists every KPI a report can show (the UI and docs rely on it).
      for (const k of r.kpis) expect(def.kpis).toContain(k.id);
      for (const s of r.sections) {
        if (s.kind === 'table') for (const row of s.rows) for (const c of s.columns) expect(row).toHaveProperty(c.key);
      }
    }
  });

  it('says so when there is no data instead of showing zeros as facts', () => {
    const ds = fixture();
    ds.machineEntries = [];
    const r = runReport(REPORT_BY_KEY.get('production-achievement')!, ds, context());
    expect(r.completeness.status).toBe('insufficient');
    expect(kpiOf(r, 'oee.oee')).toBeUndefined();
    expect(kpiOf(r, 'prod.capacity_attainment')?.status).toBe('insufficient-data');
  });

  it('rates KPI status in the KPI’s own direction', () => {
    const oee = kpiDef('oee.oee');
    expect(statusOf(90, oee)).toBe('on-target');
    expect(statusOf(70, oee)).toBe('warning');
    expect(statusOf(50, oee)).toBe('critical');
    expect(statusOf(2, kpiDef('quality.scrap_rate'), 1)).toBe('warning');
    expect(statusOf(0.5, kpiDef('quality.scrap_rate'), 1)).toBe('on-target');
    expect(statusOf(null, oee)).toBe('insufficient-data');
    expect(kpi('quality.scrap_rate', 2, 1).trend).toBe('declining');
    expect(kpi('oee.oee', 80, 70)).toMatchObject({ change: 10, changeUnit: 'pp', trend: 'improving' });
  });
});

describe('access', () => {
  const perms = (...p: string[]) => new Set(p);

  it('needs every source module and the financial permission for cost reports', () => {
    const def = REPORT_BY_KEY.get('product-profitability')!;
    const can = (s: Set<string>) => (p: string) => s.has(p);
    expect(canOpen(def, { can: can(perms('sales.view', 'products.view')), financial: false })).toBe(false);
    expect(canOpen(def, { can: can(perms('sales.view', 'products.view')), financial: true })).toBe(true);
    expect(canOpen(def, { can: can(perms('sales.view')), financial: true })).toBe(false);
  });

  it('builds the executive overview only from blocks the role may see', () => {
    const r = run('executive-overview', context({}, perms('reports.view', 'production.view', 'machines.view')));
    const ids = r.kpis.map((k) => k.id);
    expect(ids).toContain('oee.oee');
    expect(ids).not.toContain('sales.revenue');
    expect(ids).not.toContain('profit.contribution');
    expect(r.completeness.notes.join(' ')).toMatch(/Not shown for your role/);
  });

  it('hides money in non-financial reports without the financial permission', () => {
    const r = run('quality-performance', context({}, perms('reports.view', 'production.view')));
    expect(kpiOf(r, 'quality.scrap_material_cost')).toBeUndefined();
    expect(table(r, 'products').columns.some((c) => c.unit === 'INR')).toBe(false);
  });

  it('limits data quality checks to modules the role can view', () => {
    const issues = runDataQuality(fixture(), day(-89), (p) => p === 'production.view');
    expect(issues.every((i) => i.requires.every((p) => p === 'production.view'))).toBe(true);
    expect(issues.find((i) => i.id === 'production-entry-mismatch')?.count).toBe(5);
  });
});

describe('CSV export', () => {
  it('includes the header block and neutralises spreadsheet formulas', () => {
    const r = run('purchase-price-variance');
    r.findings.push({
      severity: 'info',
      title: '=HYPERLINK("x")',
      observation: 'a, b',
      evidence: [],
      nature: 'fact',
      basis: 'actual',
    });
    const csv = reportToCsv(r, 'Acme, Ltd');
    expect(csv.startsWith('﻿Report,Purchase price variance')).toBe(true);
    expect(csv).toContain('Company,"Acme, Ltd"');
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(csv).toContain('"a, b"');
    expect(csv).toContain('Methodology');
  });
});
