import { PERMISSION_KEYS, SYSTEM_ROLES } from '../access/catalog';
import { REPORTS } from '../intelligence/catalog/report-catalog';
import { KPI_BY_ID } from '../intelligence/catalog/kpi-registry';
import { resolvePeriod, type Dataset } from '../intelligence/engine/dataset';
import { context, day, fixture, machineEntry, productEntry, TODAY } from '../intelligence/intelligence.fixture';
import { runReport } from '../intelligence/reports';
import { confidenceOf, detect, RULES, RULE_KEYS_WITH_FN, type DetectionInput } from './detection';
import { FRAMEWORKS, SELECTION } from './frameworks';
import { checkTransition, evaluate, type GateFacts } from './lifecycle';
import { MEASURES, measureKpi } from './measures';
import { runPareto } from './pareto';
import { DEFAULT_WEIGHTS, levelOf, scorePriority } from './priority';

const period = resolvePeriod({}, TODAY);

/** A dataset with no records, only the fixture's masters. */
function empty(): Dataset {
  return { ...fixture(), machineEntries: [], productEntries: [], receipts: [], orders: [], invoices: [] };
}

function input(ds: Dataset, over: Partial<DetectionInput> = {}): DetectionInput {
  return { ds, params: {}, enabled: {}, projects: [], targets: [], ...over };
}

/** One machine entry a day on M1 for `days` days back from TODAY, downtime from `dt(k)`. */
function dailyM1(days: number, dt: (k: number) => number, extra: (k: number) => object = () => ({})) {
  return Array.from({ length: days }, (_, k) =>
    machineEntry({
      date: day(-k),
      machine: 'M1',
      planned: 600,
      downtime: dt(k),
      total: 30000,
      scrap: 300,
      ...extra(k),
    }),
  );
}

describe('shared measures', () => {
  it('give exactly the KPI value the reports show for the same period', () => {
    const ds = fixture();
    const fromReports = new Map<string, number | null>();
    for (const def of REPORTS.filter((r) => r.implemented && r.key !== 'executive-overview')) {
      for (const k of runReport(def, ds, context()).kpis) if (!fromReports.has(k.id)) fromReports.set(k.id, k.value);
    }
    let compared = 0;
    for (const m of MEASURES) {
      if (!fromReports.has(m.kpiId)) continue;
      expect([m.kpiId, measureKpi(ds, m.kpiId, {}, period.from, period.toExcl).value]).toEqual([
        m.kpiId,
        fromReports.get(m.kpiId),
      ]);
      compared += 1;
    }
    // OEE (4), cycle deviation, scrap/FPY/rework, material variance, OTD.
    expect(compared).toBeGreaterThanOrEqual(10);
  });

  it('agree with the machine report for a filtered machine', () => {
    const ds = fixture();
    const def = REPORTS.find((r) => r.key === 'machine-performance')!;
    const report = runReport(def, ds, context({ filters: { machine: 'M1' } }));
    const oee = report.kpis.find((k) => k.id === 'oee.oee')!.value;
    expect(measureKpi(ds, 'oee.oee', { machine: 'M1' }, period.from, period.toExcl).value).toBe(oee);
  });

  it('calculate a hand-checked OEE and downtime share', () => {
    const ds = { ...empty(), machineEntries: dailyM1(5, () => 60) };
    const r = (id: string) => measureKpi(ds, id, { machine: 'M1' }, period.from, period.toExcl);
    // run 540 of 600 → A 90%; ideal 30,000 s of 32,400 s → P 92.59%; Q 99% → OEE 82.5%.
    expect(r('oee.availability').value).toBe(90);
    expect(r('oee.performance').value).toBe(92.59);
    expect(r('oee.quality').value).toBe(99);
    expect(r('oee.oee').value).toBe(82.5);
    expect(r('time.downtime_share').value).toBe(10);
    expect(r('oee.oee')).toMatchObject({ completeness: 'complete', kpiVersion: 1, records: { 'machine entries': 5 } });
  });

  it('return null with a reason when there is no data, and partial below the minimum sample', () => {
    const none = measureKpi(empty(), 'oee.oee', { machine: 'M1' }, period.from, period.toExcl);
    expect(none).toMatchObject({ value: null, completeness: 'insufficient' });
    expect(none.notes.join(' ')).toMatch(/No machine entries/);
    const few = measureKpi(
      { ...empty(), machineEntries: dailyM1(2, () => 0) },
      'oee.oee',
      {},
      period.from,
      period.toExcl,
    );
    expect(few.completeness).toBe('partial');
  });

  it('flag unrecorded changeovers and capped performance instead of hiding them', () => {
    const ds = {
      ...empty(),
      machineEntries: dailyM1(
        5,
        () => 0,
        () => ({ idealCycle: 2 }),
      ),
    };
    expect(measureKpi(ds, 'time.changeover_share', {}, period.from, period.toExcl).notes.join(' ')).toMatch(
      /not recorded/,
    );
    expect(measureKpi(ds, 'oee.performance', {}, period.from, period.toExcl).notes.join(' ')).toMatch(/capped/);
  });

  it('only use registry KPIs', () => {
    for (const m of MEASURES) expect(KPI_BY_ID.has(m.kpiId)).toBe(true);
  });
});

describe('problem detection', () => {
  const drop = () => ({
    ...empty(),
    // Baseline days 14..69: downtime 30–50 min; recent days 0..13: 150–170 min.
    machineEntries: dailyM1(70, (k) => (k < 14 ? 150 : 30) + (k % 5) * 5),
  });

  it('raises an OEE drop with baseline, deviation, evidence and statistical confidence', () => {
    const signals = detect(input(drop())).filter((s) => s.ruleKey === 'oee-drop');
    expect(signals).toHaveLength(1);
    const s = signals[0];
    expect(s).toMatchObject({ kind: 'anomaly', kpiId: 'oee.oee', scope: { machine: 'M1' }, confidence: 'high' });
    // A 93.3% → 73.3%; performance hits its 100% cap on the short runs, so OEE falls ≈ 9.8 pp.
    expect(s.deviation!).toBeLessThan(-9);
    expect(s.baseline!.value!).toBeGreaterThan(s.actual!);
    expect(s.evidence.join(' ')).toMatch(/Availability/);
    expect(s.limitations.join(' ')).toMatch(/no reason recorded/);
    expect(s.impact).toMatchObject({ unit: 'units', basis: 'estimate' });
    expect(s.drill).toMatchObject({ report: 'machine-performance', filters: { machine: 'M1' } });
  });

  it('also raises the matching downtime increase, and nothing when performance is steady', () => {
    expect(detect(input(drop())).map((s) => s.ruleKey)).toContain('downtime-rise');
    const steady = { ...empty(), machineEntries: dailyM1(70, (k) => 30 + (k % 5) * 5) };
    expect(detect(input(steady)).filter((s) => s.ruleKey === 'oee-drop' || s.ruleKey === 'downtime-rise')).toEqual([]);
  });

  it('does not raise on too few entries, and respects disabled rules and parameter overrides', () => {
    const few = {
      ...empty(),
      machineEntries: dailyM1(70, (k) => (k < 14 ? 150 : 30)).filter((_, k) => k < 3 || k > 60),
    };
    expect(detect(input(few)).filter((s) => s.ruleKey === 'oee-drop')).toEqual([]);
    expect(detect(input(drop(), { enabled: { 'oee-drop': false } })).some((s) => s.ruleKey === 'oee-drop')).toBe(false);
    expect(
      detect(input(drop(), { params: { 'oee-drop': { minDropPp: 40 } } })).some((s) => s.ruleKey === 'oee-drop'),
    ).toBe(false);
  });

  it('is deterministic', () => {
    expect(detect(input(drop()))).toEqual(detect(input(drop())));
  });

  it('measures confidence against the baseline’s daily variation', () => {
    expect(confidenceOf([1, 2], 5, 10, 2).level).toBe('low');
    expect(confidenceOf([10, 11, 9, 10, 11, 9, 10], 9, 0.1, 2).level).toBe('low');
    expect(confidenceOf([10, 11, 9, 10, 11, 9, 10], 9, 5, 2).level).toBe('high');
  });

  it('raises scrap above the product’s defect tolerance as a deviation', () => {
    const ds = {
      ...empty(),
      productEntries: Array.from({ length: 6 }, (_, k) =>
        productEntry({ date: day(-k), productId: 'P1', total: 1000, scrap: 30 }),
      ),
    };
    const s = detect(input(ds)).find((x) => x.ruleKey === 'scrap-above-tolerance')!;
    expect(s).toMatchObject({ kind: 'deviation', actual: 3, target: 1, deviation: 2, scope: { product: 'P1' } });
  });

  it('raises material usage above the BOM only where actual usage was measured', () => {
    const line = (actual: number) => [{ code: 'R1', estimated: 25, actual }];
    const ds = {
      ...empty(),
      productEntries: Array.from({ length: 6 }, (_, k) =>
        productEntry({ date: day(-k), productId: 'P1', total: 1000, materials: line(27) }),
      ),
    };
    const s = detect(input(ds)).find((x) => x.ruleKey === 'material-variance')!;
    // 6 × 2 kg excess × ₹100 = ₹1,200 at the master price; variance 8% vs 1% allowance.
    expect(s).toMatchObject({ actual: 8, target: 1, impact: { value: 1200, unit: 'INR', basis: 'standard' } });
    const unmeasured = { ...ds, productEntries: ds.productEntries.map((e) => ({ ...e, materials: line(25) })) };
    expect(detect(input(unmeasured)).some((x) => x.ruleKey === 'material-variance')).toBe(false);
  });

  it('raises stock-out risk when cover is shorter than lead time plus buffer', () => {
    const ds = {
      ...empty(),
      // R1: 50 kg in stock, 20 kg/day used → 2.5 days of cover vs 5 + 3 days.
      productEntries: Array.from({ length: 30 }, (_, k) =>
        productEntry({
          date: day(-k),
          productId: 'P1',
          total: 800,
          materials: [{ code: 'R1', estimated: 20, actual: 20 }],
        }),
      ),
    };
    const s = detect(input(ds)).find((x) => x.ruleKey === 'stockout-risk')!;
    expect(s).toMatchObject({ actual: 2.5, target: 8, scope: { material: 'R1' } });
    expect(s.urgency).toBeGreaterThan(0.6);
  });

  it('raises overdue orders per customer with value, and purchase price rises', () => {
    const ds = fixture();
    const overdue = detect(input(ds)).filter((s) => s.ruleKey === 'overdue-orders');
    for (const s of overdue) expect(s.actual!).toBeGreaterThan(0);
    const receipts = [
      ...[-100, -80, -60].map((d, i) => ({ ...ds.receipts[0], id: `old${i}`, date: day(d), price: 100, qty: 100 })),
      { ...ds.receipts[0], id: 'new', date: day(-5), price: 112, qty: 50 },
    ];
    const s = detect(input({ ...ds, receipts })).find((x) => x.ruleKey === 'price-rise')!;
    expect(s).toMatchObject({ actual: 112, baseline: { value: 100 }, impact: { value: 600, basis: 'actual' } });
  });

  it('raises a regression when a standardised improvement loses its gain', () => {
    // The project took downtime share from 20% (baseline) to 5% (best check); it is 15% now: 33% of the gain kept.
    const projects = [
      {
        id: 'p1',
        number: 'CI-0001',
        title: 'Cut downtime',
        kpiId: 'time.downtime_share',
        scope: { machine: 'M1' },
        baseline: 20,
        best: 5,
      },
    ];
    const slipped = { ...empty(), machineEntries: dailyM1(28, () => 90) };
    const s = detect(input(slipped, { projects })).find((x) => x.ruleKey === 'improvement-regression')!;
    expect(s).toMatchObject({ actual: 15, target: 5, kind: 'deviation' });
    // At 10%, 67% of the gain is kept: within the default 50% allowance.
    const holding = { ...empty(), machineEntries: dailyM1(28, () => 60) };
    expect(detect(input(holding, { projects })).some((x) => x.ruleKey === 'improvement-regression')).toBe(false);
  });

  it('has an implementation, parameters within bounds and known permissions for every rule', () => {
    expect(RULE_KEYS_WITH_FN.sort()).toEqual(RULES.map((r) => r.key).sort());
    for (const r of RULES) {
      for (const p of r.params) expect(p.default >= p.min && p.default <= p.max).toBe(true);
      for (const perm of r.requires) expect(PERMISSION_KEYS.has(perm)).toBe(true);
      expect(SELECTION[r.category].length).toBeGreaterThan(0);
    }
  });
});

describe('prioritisation', () => {
  const signal = {
    category: 'quality' as const,
    impact: { value: 500_000, unit: 'INR' as const, basis: 'estimate' as const, note: '' },
    deviation: 3,
    threshold: 1,
    confidence: 'high' as const,
    urgency: 0.3,
    trend: 'n/a' as const,
  };

  it('is a transparent weighted mean of its factors', () => {
    const p = scorePriority({ signal, occurrences: 1, isRecurrence: false });
    // financial 1×25 + magnitude 1×20 + quality 1×15 + customer 0 + recurrence 0 + urgency 0.3×10 + confidence 1×5 = 68 of 100.
    expect(p.score).toBe(68);
    expect(p.level).toBe(2);
    expect(p.factors.reduce((s, f) => s + f.points, 0)).toBeCloseTo(68, 0);
  });

  it('leaves out factors without data and rescales the rest', () => {
    const p = scorePriority({ signal: { ...signal, impact: null }, occurrences: 1, isRecurrence: false });
    expect(p.factors.find((f) => f.key === 'financial')!.value).toBeNull();
    expect(p.score).toBe(57.3); // 43 ÷ 75
  });

  it('raises recurring problems and follows the company weights', () => {
    const once = scorePriority({ signal, occurrences: 1, isRecurrence: false }).score;
    expect(scorePriority({ signal, occurrences: 6, isRecurrence: true }).score).toBeGreaterThan(once);
    const onlyCustomer = { ...Object.fromEntries(Object.keys(DEFAULT_WEIGHTS).map((k) => [k, 0])), customer: 1 };
    expect(
      scorePriority({ signal, occurrences: 1, isRecurrence: false }, onlyCustomer as typeof DEFAULT_WEIGHTS).score,
    ).toBe(0);
    expect([levelOf(70), levelOf(50), levelOf(30), levelOf(29.9)]).toEqual([1, 2, 3, 4]);
  });
});

describe('project lifecycle', () => {
  const facts: GateFacts = {
    problemStatement: 'Scrap on PF rose to 3%',
    kpiId: 'quality.scrap_rate',
    hasBaseline: false,
    targetValue: null,
    targetDate: null,
    causes: 0,
    hypothesis: null,
    actions: 0,
    openActions: 0,
    hasCheck: false,
    decision: null,
    standardisation: null,
    lessonsLearned: null,
  };

  it('enforces the gates in order', () => {
    expect(checkTransition('identified', 'baseline', facts, null).allowed).toBe(true);
    expect(checkTransition('identified', 'baseline', { ...facts, problemStatement: ' ' }, null).allowed).toBe(false);
    expect(checkTransition('baseline', 'target', facts, null).problems).toContain(
      'Record the baseline measurement of the KPI.',
    );
    expect(checkTransition('baseline', 'target', { ...facts, hasBaseline: true }, null).allowed).toBe(true);
    expect(checkTransition('identified', 'plan', facts, null).problems.join(' ')).toMatch(/one stage at a time/);
    expect(checkTransition('plan', 'approved', { ...facts, actions: 1 }, null)).toMatchObject({
      allowed: true,
      needsApproval: true,
    });
    expect(checkTransition('measurement', 'evaluation', facts, null).allowed).toBe(false);
    expect(checkTransition('evaluation', 'standardised', { ...facts, decision: 'adopt' }, null).allowed).toBe(false);
    expect(
      checkTransition(
        'evaluation',
        'standardised',
        { ...facts, decision: 'adopt', standardisation: 'SOP-12 rev 3' },
        null,
      ),
    ).toMatchObject({ allowed: true, needsApproval: true });
  });

  it('allows going back with a note, abandoning from evaluation, cancelling and reopening', () => {
    expect(checkTransition('plan', 'investigation', facts, null).allowed).toBe(false);
    expect(checkTransition('plan', 'investigation', facts, 'Cause not confirmed').allowed).toBe(true);
    expect(checkTransition('evaluation', 'closed', { ...facts, decision: 'abandon' }, null).allowed).toBe(true);
    expect(checkTransition('plan', 'cancelled', facts, 'Superseded')).toMatchObject({
      allowed: true,
      needsApproval: true,
    });
    expect(checkTransition('closed', 'monitoring', facts, 'Scrap back up')).toMatchObject({
      allowed: true,
      needsApproval: true,
    });
    expect(checkTransition('cancelled', 'plan', facts, 'x').allowed).toBe(false);
  });

  it('evaluates a check against the baseline and target without deciding', () => {
    const b = { value: 3, kpiVersion: 1, records: 40 };
    const met = evaluate({
      baseline: b,
      check: { value: 1.5, kpiVersion: 1, records: 38 },
      target: 2,
      direction: 'lower-better',
    });
    expect(met).toMatchObject({
      outcome: 'target-met',
      change: -1.5,
      changePct: -50,
      targetAchievement: 150,
      comparable: true,
    });
    expect(met.notes.join(' ')).toMatch(/decided by an approver/);
    expect(
      evaluate({ baseline: b, check: { value: 2.5, kpiVersion: 1, records: 40 }, target: 1, direction: 'lower-better' })
        .outcome,
    ).toBe('improved');
    expect(
      evaluate({ baseline: b, check: { value: 4, kpiVersion: 1, records: 40 }, target: 1, direction: 'lower-better' })
        .outcome,
    ).toBe('worse');
    const changed = evaluate({
      baseline: b,
      check: { value: 2, kpiVersion: 2, records: 5 },
      target: 1,
      direction: 'lower-better',
    });
    expect(changed.comparable).toBe(false);
    expect(changed.notes.join(' ')).toMatch(/volumes differ/);
    expect(evaluate({ baseline: null, check: null, target: 1, direction: 'lower-better' }).outcome).toBe(
      'insufficient-data',
    );
  });
});

describe('Pareto explorer', () => {
  const ds = () => ({
    ...empty(),
    machineEntries: [
      machineEntry({ date: day(-1), machine: 'M1', downtime: 120, total: 30000, scrap: 300 }),
      machineEntry({ date: day(-2), machine: 'M1', downtime: 60, total: 30000, scrap: 300 }),
      machineEntry({ date: day(-1), machine: 'M2', downtime: 60, changeover: 30, total: 30000, scrap: 0 }),
    ],
  });
  const q = (measure: string, by: string) => runPareto(ds(), { measure, by, ...period });

  it('ranks with shares, cumulative shares and ABC classes from real values', () => {
    const r = q('downtime-hours', 'machine');
    expect(r.total).toBe(4);
    expect(r.items.map((i) => [i.key, i.value, i.share, i.cumulativeShare, i.abcClass])).toEqual([
      ['M1', 3, 75, 75, 'A'],
      ['M2', 1, 25, 100, 'A'],
    ]);
  });

  it('counts each OEE loss minute once, whatever the dimension', () => {
    expect(q('oee-loss-hours', 'loss').total).toBe(q('oee-loss-hours', 'machine').total);
  });

  it('refuses dimensions a measure cannot be ranked by', () => {
    expect(() => q('downtime-hours', 'customer')).toThrow(/can be ranked by/);
    expect(() => q('nope', 'machine')).toThrow(/Unknown measure/);
  });
});

describe('frameworks and access', () => {
  it('lists the 26 frameworks A–Z with a readiness reason, and selection only names known frameworks', () => {
    expect(FRAMEWORKS.map((f) => f.letter).join('')).toBe('ABCDEFGHIJKLMNOPQRSTUVWXYZ');
    for (const f of FRAMEWORKS) expect(f.reason.length).toBeGreaterThan(20);
    const keys = new Set(FRAMEWORKS.map((f) => f.key));
    for (const list of Object.values(SELECTION)) for (const s of list) expect(keys.has(s.key)).toBe(true);
  });

  it('grants Operations Intelligence permissions as designed', () => {
    const role = (k: string) => new Set<string>(SYSTEM_ROLES.find((r) => r.key === k)!.permissions);
    for (const p of ['operations.view', 'operations.manage', 'operations.approve', 'operations.configure'])
      expect(role('COMPANY_ADMIN').has(p)).toBe(true);
    expect(role('PRODUCTION_MANAGER').has('operations.manage')).toBe(true);
    expect(role('PRODUCTION_MANAGER').has('operations.approve')).toBe(false);
    expect(role('VIEWER').has('operations.view')).toBe(true);
    expect(role('VIEWER').has('operations.manage')).toBe(false);
    expect(role('PRODUCTION_OPERATOR').has('operations.view')).toBe(false);
  });
});

describe('phase 2 detection rules', () => {
  const openOrder = (id: string, productId: string, remaining: number, due: number) => ({
    id,
    number: id,
    customerId: 'C1',
    productId,
    qty: remaining,
    delivered: 0,
    remaining,
    orderDate: day(-20),
    dueDate: day(due),
    completedAt: null,
    price: 4,
    status: 'In Progress' as const,
    deliveries: [],
    creditNotes: [],
  });

  it('raises capacity overload from the same plan as the capacity report', () => {
    // 2,000,000 preforms at 1 s on M1 = 555.6 h theoretical against 288 h available.
    const ds = { ...empty(), orders: [openOrder('BIG', 'P1', 2_000_000, 20)] };
    const s = detect(input(ds)).find((x) => x.ruleKey === 'capacity-overload')!;
    expect(s).toMatchObject({ category: 'capacity', scope: { machine: 'M1' }, target: 100, kind: 'deviation' });
    expect(s.actual!).toBeGreaterThan(100);
    expect(s.limitations.join(' ')).toMatch(/candidate constraint/);
  });

  it('raises an MRP shortage and drops the consumption-based stock-out signal for the same material', () => {
    const ds = {
      ...empty(),
      orders: [openOrder('O1', 'P1', 10000, 4)],
      productEntries: Array.from({ length: 30 }, (_, k) =>
        productEntry({
          date: day(-k),
          productId: 'P1',
          total: 800,
          materials: [{ code: 'R1', estimated: 20, actual: 20 }],
        }),
      ),
    };
    const rules = detect(input(ds)).map((x) => `${x.ruleKey}:${x.scope.material ?? ''}`);
    expect(rules).toContain('mrp-shortage:R1');
    expect(rules).not.toContain('stockout-risk:R1');
    const without = detect(input(ds, { enabled: { 'mrp-shortage': false } })).map((x) => x.ruleKey);
    expect(without).toContain('stockout-risk');
  });

  it('raises a KPI off its company target beyond the tolerance only', () => {
    const ds = { ...empty(), machineEntries: dailyM1(14, () => 60) }; // downtime share 10%
    const target = (t: number) => [{ kpiId: 'time.downtime_share', scope: { machine: 'M1' }, target: t, label: 'M1' }];
    const s = detect(input(ds, { targets: target(8) })).find((x) => x.ruleKey === 'kpi-off-target')!;
    expect(s).toMatchObject({
      actual: 10,
      target: 8,
      deviation: 2,
      kpiId: 'time.downtime_share',
      category: 'kpi-target',
    });
    expect(detect(input(ds, { targets: target(9.6) })).some((x) => x.ruleKey === 'kpi-off-target')).toBe(false);
  });
});
