import {
  changedFields,
  correctionPeriods,
  financeFiguresToReview,
  previousPeriodMessage,
  stockEffect,
  type RunSnapshot,
} from './production-correction.rules';

const run = (over: Partial<RunSnapshot> = {}): RunSnapshot => ({
  productionId: 'm1',
  productEntryId: 'p1',
  productId: 'prod',
  productCode: 'PF',
  productName: 'Preform',
  machineId: 'IMM-1',
  productionDate: '2026-11-20',
  shift: 'Day',
  totalUnitsProduced: 4000,
  scrapUnits: 40,
  reworkUnits: 10,
  goodUnitsProduced: 3960,
  idealCycleTime: 0.25,
  availability: 90,
  performance: 80,
  quality: 99,
  oee: 71,
  materialCost: 10000,
  materials: { 'RM-PET': 100 },
  components: {},
  ...over,
});

describe('production correction rules (D8 slice 4)', () => {
  it('lists the corrected fields, and the material when what was issued differs', () => {
    expect(changedFields(run(), run())).toEqual([]);
    expect(changedFields(run(), run({ productionId: 'm2', productEntryId: 'p2', oee: 60 }))).toEqual([]);
    expect(changedFields(run(), run({ totalUnitsProduced: 3000, scrapUnits: 30, shift: 'Night' }))).toEqual([
      'shift',
      'totalUnitsProduced',
      'scrapUnits',
    ]);
    expect(changedFields(run(), run({ materials: { 'RM-PET': 75 } }))).toEqual(['materials']);
    expect(changedFields(run(), run({ materials: { 'RM-PET': 100.00001 } }))).toEqual([]);
    // Without actual usage sent, the material follows the corrected quantity and is not a corrected field.
    expect(changedFields(run(), run({ totalUnitsProduced: 3000, materials: { 'RM-PET': 75 } }), false)).toEqual([
      'totalUnitsProduced',
    ]);
  });

  it('needs confirmation only when the original or the corrected run is in a previous month', () => {
    const now = new Date(2026, 10, 22);
    expect(correctionPeriods(new Date(2026, 10, 3), new Date(2026, 10, 4), now)).toMatchObject({
      original: '2026-11',
      replacement: '2026-11',
      previous: [],
      confirmationRequired: false,
    });
    const moved = correctionPeriods(new Date(2026, 9, 31), new Date(2026, 10, 1), now);
    expect(moved).toMatchObject({
      original: '2026-10',
      replacement: '2026-11',
      previous: ['2026-10'],
      confirmationRequired: true,
    });
    expect(previousPeriodMessage(moved)).toMatch(
      /2026-10 reporting period \(original run\).*2026-11 reporting period \(corrected run\)/,
    );
    const same = correctionPeriods(new Date(2026, 8, 10), new Date(2026, 8, 11), now);
    expect(previousPeriodMessage(same)).toMatch(
      /the 2026-09 reporting period, which is before the current period \(2026-11\)/,
    );
  });

  it('lists the saved finance figures to review, never later than the current month', () => {
    const p = correctionPeriods(new Date(2026, 8, 10), new Date(2026, 9, 2), new Date(2026, 10, 22));
    expect(financeFiguresToReview(p, ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12'])).toEqual([
      { period: '2026-09', figures: ['rawMaterialCost', 'totalProductionVolume', 'closingInventoryValue'] },
      {
        period: '2026-10',
        figures: ['rawMaterialCost', 'totalProductionVolume', 'openingInventoryValue', 'closingInventoryValue'],
      },
      { period: '2026-11', figures: ['openingInventoryValue', 'closingInventoryValue'] },
    ]);
    expect(financeFiguresToReview(p, [])).toEqual([]);
  });

  it('reports the net stock effect of the items that moved', () => {
    const before = [
      { itemType: 'PRODUCT' as const, id: 'a', code: 'PF', name: 'Preform', level: 3960 },
      { itemType: 'RAW_MATERIAL' as const, id: 'r', code: 'RM-PET', name: 'PET', uom: 'Kg', level: 900 },
      { itemType: 'PRODUCT' as const, id: 'c', code: 'CAP', name: 'Cap', level: 10 },
    ];
    const after = [
      { ...before[0], level: 2970 },
      { ...before[1], level: 925 },
      { ...before[2], level: 10 },
    ];
    expect(stockEffect(before, after)).toEqual([
      { itemType: 'product', id: 'a', code: 'PF', name: 'Preform', before: 3960, after: 2970, change: -990 },
      { itemType: 'raw', id: 'r', code: 'RM-PET', name: 'PET', uom: 'Kg', before: 900, after: 925, change: 25 },
    ]);
  });
});
