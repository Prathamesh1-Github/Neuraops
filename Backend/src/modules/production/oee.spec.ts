import { aggregateOee, calculateProduction, groupBy, type OeeEntry } from './oee';

describe('calculateProduction', () => {
  it('computes run time, good units and OEE components', () => {
    const r = calculateProduction({
      plannedProductionTime: 690,
      totalDowntime: 23,
      changeoverTime: 40,
      idealCycleTime: 0.5,
      totalUnitsProduced: 69796,
      scrapUnits: 810,
      reworkUnits: 351,
    });
    expect(r).toEqual({
      actualMachineRunTime: 627,
      actualProductionTime: 627,
      totalTimeTaken: 690,
      goodUnitsProduced: 68986,
      goodUnitsWithoutRework: 68635,
      maxProductionCapacity: 82800,
      availability: 90.87,
      performance: 92.76,
      quality: 98.84,
      oee: 83.32,
    });
  });

  it('caps performance at 100% and never goes negative', () => {
    const r = calculateProduction({
      plannedProductionTime: 10,
      totalDowntime: 20,
      idealCycleTime: 100,
      totalUnitsProduced: 5,
    });
    expect(r.actualMachineRunTime).toBe(0);
    expect(r.performance).toBe(0);
    const fast = calculateProduction({ plannedProductionTime: 60, idealCycleTime: 120, totalUnitsProduced: 1000 });
    expect(fast.performance).toBe(100);
  });

  it('treats missing inputs as zero', () => {
    expect(calculateProduction({})).toMatchObject({
      availability: 0,
      performance: 0,
      quality: 0,
      oee: 0,
      maxProductionCapacity: 0,
    });
  });
});

describe('aggregateOee', () => {
  const entry = (o: Partial<OeeEntry>): OeeEntry => ({
    plannedProductionTime: 0,
    availableMachineTime: 0,
    actualMachineRunTime: 0,
    totalDowntime: 0,
    changeoverTime: 0,
    idealCycleTime: 0,
    totalUnitsProduced: 0,
    goodUnitsProduced: 0,
    goodUnitsWithoutRework: 0,
    scrapUnits: 0,
    maxProductionCapacity: 0,
    ...o,
  });

  it('weights by time and units (sums, not averages of percentages)', () => {
    const a = entry({
      plannedProductionTime: 600,
      availableMachineTime: 720,
      actualMachineRunTime: 540,
      idealCycleTime: 0.5,
      totalUnitsProduced: 60000,
      goodUnitsProduced: 59000,
      goodUnitsWithoutRework: 58500,
      scrapUnits: 1000,
      maxProductionCapacity: 72000,
    });
    const b = entry({
      plannedProductionTime: 60,
      availableMachineTime: 720,
      actualMachineRunTime: 30,
      idealCycleTime: 0.5,
      totalUnitsProduced: 3000,
      goodUnitsProduced: 2900,
      goodUnitsWithoutRework: 2900,
      scrapUnits: 100,
      maxProductionCapacity: 7200,
    });
    const agg = aggregateOee([a, b]);
    expect(agg.entries).toBe(2);
    expect(agg.availability).toBe(86.36); // 570 / 660
    expect(agg.quality).toBe(98.25); // 61900 / 63000
    expect(agg.reworkUnits).toBe(500);
    expect(agg.unitsPerHour).toBe(6631.6);
  });

  it('returns zeros for no entries', () => {
    expect(aggregateOee([])).toMatchObject({ entries: 0, oee: 0, unitsPerHour: 0 });
  });
});

describe('groupBy', () => {
  it('keeps first-seen key order', () => {
    const g = groupBy(['b1', 'a1', 'b2'], (x) => x[0]);
    expect([...g.keys()]).toEqual(['b', 'a']);
    expect(g.get('b')).toEqual(['b1', 'b2']);
  });
});
