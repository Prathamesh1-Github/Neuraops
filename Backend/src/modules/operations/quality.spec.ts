import { addDays } from '../../common/utils/dates';
import type { Dataset } from '../intelligence/engine/dataset';
import { day, fixture, machineEntry } from '../intelligence/intelligence.fixture';
import { defectBreakdown } from './detection';
import { runPareto, UNCLASSIFIED } from './pareto';
import { checkSheet, scrapPChart } from './quality';
import { pChart, westernElectric, type Subgroup } from './spc';

const TYPES: Dataset['defectTypes'] = [
  { id: 't1', code: 'SHORT', name: 'Short shot', category: 'Visual', active: true },
  { id: 't2', code: 'FLASH', name: 'Flash', category: 'Visual', active: true },
  { id: 't3', code: 'OLD', name: 'Retired', category: null, active: false },
];

/** M1: 100 scrap (60 SHORT) + 10 rework (10 FLASH); M2: 50 scrap, no lines. */
function ds(): Dataset {
  return {
    ...fixture(),
    defectTypes: TYPES,
    productEntries: [],
    machineEntries: [
      machineEntry({
        date: day(-1),
        machine: 'M1',
        total: 10_000,
        scrap: 100,
        rework: 10,
        defects: [
          { typeId: 't1', disposition: 'scrap', qty: 60 },
          { typeId: 't2', disposition: 'rework', qty: 10 },
        ],
      }),
      machineEntry({ date: day(-2), machine: 'M2', total: 5_000, scrap: 50 }),
    ],
  };
}

describe('westernElectric', () => {
  const rules = (z: number[]) => westernElectric(z).map((r) => r.join(','));

  it('rule 1: a point beyond 3σ', () => {
    expect(rules([0, 0, 3.5, -3.2])).toEqual(['', '', 'we1', 'we1']);
  });

  it('rule 2: two of three beyond 2σ on the same side, flagged on the completing point', () => {
    expect(rules([2.5, 0.5, 2.1])).toEqual(['', '', 'we2']);
    expect(rules([2.5, -2.5, 0])).toEqual(['', '', '']); // opposite sides
    expect(rules([-2.2, -2.4])).toEqual(['', 'we2']); // start of the series: two of two
  });

  it('rule 3: four of five beyond 1σ on the same side', () => {
    expect(rules([1.5, 1.2, 0.3, 1.1, 1.4])).toEqual(['', '', '', '', 'we3']);
  });

  it('rule 4: eight in a row on one side of the centre line', () => {
    const r = rules(Array(9).fill(0.4));
    expect(r.slice(0, 7).every((x) => x === '')).toBe(true);
    expect(r[7]).toBe('we4');
    expect(r[8]).toBe('we4');
    expect(rules([...Array(7).fill(0.4), 0, 0.4])[8]).toBe(''); // a point on the line breaks the run
  });
});

describe('pChart', () => {
  const sg = (k: number, x: number, n = 1000): Subgroup => ({ id: `s${k}`, date: day(k - 40), label: `s${k}`, n, x });
  /** 20 baseline subgroups with p alternating 1.0% and 1.2%, then one at 3%. */
  const series = () => [...Array.from({ length: 20 }, (_, k) => sg(k, k % 2 ? 12 : 10)), sg(20, 30)];

  it('computes p̄ from the baseline and varying 3σ limits per subgroup', () => {
    const r = pChart(series(), { inBaseline: (s) => s.id !== 's20' });
    expect(r.unavailable).toBeNull();
    expect(r.centreLine).toBeCloseTo(0.011, 6);
    const sigma = Math.sqrt((0.011 * 0.989) / 1000);
    expect(r.points[0].ucl).toBeCloseTo(0.011 + 3 * sigma, 6);
    expect(r.points[0].lcl).toBeCloseTo(0.011 - 3 * sigma, 6);
    expect(r.points[20]).toMatchObject({ p: 0.03, inBaseline: false });
    expect(r.points[20].signals).toContain('we1');
    expect(r.signals.find((s) => s.rule === 'we1')?.points).toBe(1);
    expect(r.baseline).toMatchObject({ subgroups: 20, units: 20_000, nonconforming: 220, provisional: false });
  });

  it('widens limits for a larger subgroup size less than for a smaller one', () => {
    const r = pChart([sg(0, 10), sg(1, 120, 10_000), sg(2, 11)]);
    expect(r.points[1].ucl - r.points[1].lcl).toBeLessThan(r.points[0].ucl - r.points[0].lcl);
  });

  it('marks limits provisional below 20 baseline subgroups', () => {
    const r = pChart(series().slice(0, 5));
    expect(r.baseline.provisional).toBe(true);
    expect(r.notes.join(' ')).toMatch(/provisional/);
  });

  it('reports overdispersion and lets Laney p′ widen the limits by σz', () => {
    // Large subgroups whose scrap swings far more than binomial noise allows.
    const wide = Array.from({ length: 24 }, (_, k) => sg(k, k % 2 ? 150 : 50, 10_000));
    const p = pChart(wide);
    const l = pChart(wide, { method: 'laney' });
    expect(p.sigmaZ).toBeGreaterThan(1.5);
    expect(p.notes.join(' ')).toMatch(/Laney p′ limits widen them/);
    expect(p.points.filter((x) => x.signals.includes('we1')).length).toBe(24);
    const ratio = (l.points[0].ucl - l.centreLine!) / (p.points[0].ucl - p.centreLine!);
    expect(ratio).toBeCloseTo(p.sigmaZ!, 2);
    expect(l.points.filter((x) => x.signals.includes('we1')).length).toBe(0);
  });

  it('says why no chart can be drawn instead of inventing limits', () => {
    expect(pChart([]).unavailable).toMatch(/No machine entries/);
    expect(pChart([sg(0, 0), sg(1, 0)]).unavailable).toMatch(/No scrap/);
    expect(pChart([sg(0, 5)]).unavailable).toMatch(/at least two/);
    expect(pChart([sg(0, 5, 0), sg(1, 5, 0)]).unavailable).toMatch(/No machine entries/);
  });
});

describe('scrapPChart', () => {
  it('adds the product defect tolerance as a separate specification line and warns about mixed scope', () => {
    const d = ds();
    const from = day(-5);
    const toExcl = day(1);
    const one = scrapPChart(d, { from, toExcl, product: 'P1', method: 'p' });
    const tol = d.products.find((p) => p.id === 'P1')!.defectTolerance;
    expect(one.specification?.upper).toBe(tol / 100);
    expect(one.specification?.source).toMatch(/not a control limit/);
    expect(one.notes.join(' ')).toMatch(/2 machines/);
    const m1 = scrapPChart(d, { from, toExcl, machine: 'M1', method: 'p' });
    expect(m1.points).toHaveLength(1);
    expect(m1.specification).toBeNull();
    expect(() => scrapPChart(d, { from, toExcl, method: 'x' as 'p' })).toThrow(/method/);
  });
});

describe('checkSheet', () => {
  it('tallies defect lines per column and keeps unclassified units separate', () => {
    const r = checkSheet(ds(), { from: day(-3), toExcl: day(0), by: 'machine', disposition: 'scrap' });
    expect(r.columns.map((c) => c.key)).toEqual(['M1', 'M2']);
    expect(r.rows.map((x) => [x.code, x.cells, x.total])).toEqual([
      ['SHORT', [60, 0], 60],
      ['FLASH', [0, 0], 0], // active types are listed even with no tallies
    ]);
    expect(r.unclassified).toEqual({ cells: [40, 50], total: 90 });
    expect(r.columnTotals).toEqual([100, 50]);
    expect(r).toMatchObject({ total: 150, entries: 2, entriesWithLines: 1, classifiedShare: 40 });
  });

  it('counts rework lines against rework units, and both for all', () => {
    const rework = checkSheet(ds(), { from: day(-3), toExcl: day(0), by: 'shift', disposition: 'rework' });
    expect(rework.rows.find((x) => x.code === 'FLASH')!.total).toBe(10);
    expect(rework.unclassified.total).toBe(0);
    const all = checkSheet(ds(), { from: day(-3), toExcl: day(0), by: 'shift', disposition: 'all' });
    expect(all).toMatchObject({ total: 160, classifiedShare: 43.8 });
  });

  it('has one column per day and refuses unreadably wide sheets', () => {
    const r = checkSheet(ds(), { from: day(-3), toExcl: day(0), by: 'day', disposition: 'scrap' });
    expect(r.columns).toHaveLength(3);
    expect(r.rows[0].cells).toEqual([0, 0, 60]);
    expect(() =>
      checkSheet(ds(), { from: addDays(day(0), -70), toExcl: day(0), by: 'day', disposition: 'scrap' }),
    ).toThrow(/at most 62 days/);
  });

  it('lists an inactive type only when it occurs', () => {
    const d = ds();
    d.machineEntries[1].defects = [{ typeId: 't3', disposition: 'scrap', qty: 5 }];
    const r = checkSheet(d, { from: day(-3), toExcl: day(0), by: 'machine', disposition: 'scrap' });
    expect(r.rows.map((x) => x.code)).toEqual(['SHORT', 'FLASH', 'OLD']);
  });
});

describe('defect Pareto', () => {
  const q = { from: day(-3), toExcl: day(0), prevFrom: null, prevToExcl: null, compareLabel: null };

  it('ranks scrap by defect type with "Not classified" as its own bar', () => {
    const r = runPareto(ds(), { measure: 'scrap-by-defect', by: 'defect', ...q });
    expect(r.items.map((i) => [i.key, i.value])).toEqual([
      [UNCLASSIFIED, 90],
      ['t1', 60],
    ]);
    expect(r.total).toBe(150);
    expect(r.limits.join(' ')).toMatch(/40% of the units are classified/);
  });

  it('ranks by category and rework separately', () => {
    expect(runPareto(ds(), { measure: 'scrap-by-defect', by: 'category', ...q }).items.map((i) => i.label)).toEqual([
      'Not classified',
      'Visual',
    ]);
    expect(runPareto(ds(), { measure: 'rework-by-defect', by: 'defect', ...q }).items).toEqual([
      expect.objectContaining({ key: 't2', value: 10, share: 100 }),
    ]);
  });
});

describe('defectBreakdown (scrap-rise evidence)', () => {
  it('summarises recorded defects without naming a cause', () => {
    const r = defectBreakdown(ds(), 'P1', day(-3), day(0));
    expect(r.evidence[0]).toBe('Recorded defects on machine entries: SHORT 60 (40%); not classified 90 (60%).');
    expect(r.limitation).toMatch(/not necessarily the cause/);
  });

  it('says plainly when nothing is classified', () => {
    const r = defectBreakdown(ds(), 'P1', day(-30), day(-10));
    expect(r.evidence).toEqual([]);
    expect(r.limitation).toMatch(/No defect lines/);
  });
});
