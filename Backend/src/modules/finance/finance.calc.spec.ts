import { calculateFinance } from './finance.calc';

describe('calculateFinance', () => {
  const month = {
    rawMaterialCost: 100000,
    packagingCost: 5000,
    laborCost: 20000,
    utilityCost: 8000,
    shippingLogisticsCost: 3000,
    overheadCosts: 7000,
    machineMaintenanceCost: 2000,
    machineDepreciationCost: 4000,
    marketingAdvertisingExpense: 1000,
    warehousingStorageCost: 1500,
    otherFixedCost: 500,
    totalRevenue: 250000,
    totalProductionVolume: 50000,
    unitsSold: 48000,
    openingInventoryValue: 30000,
    closingInventoryValue: 35000,
    monthlyInflow: 200000,
    monthlyOutflow: 150000,
  };

  it('derives the P&L', () => {
    const r = calculateFinance(month);
    expect(r.totalVariableCost).toBe(136000);
    expect(r.totalFixedCost).toBe(16000);
    expect(r.productionCost).toBe(146000);
    expect(r.costOfGoodsSold).toBe(141000);
    expect(r.operatingExpenses).toBe(6000);
    expect(r.grossProfit).toBe(109000);
    expect(r.netProfit).toBe(103000);
    expect(r.grossProfitMargin).toBe(43.6);
    expect(r.netProfitMargin).toBe(41.2);
    expect(r.variableCostPerUnit).toBe(2.72);
    expect(r.sellingPricePerUnit).toBe(5.2083);
    expect(r.costPerUnit).toBe(2.92);
    expect(r.breakevenPoint).toBe(6431);
    expect(r.averageInventoryValue).toBe(32500);
    expect(r.inventoryTurnover).toBe(4.34);
    expect(r.netCashFlow).toBe(50000);
  });

  it('never divides by zero and floors COGS at zero', () => {
    const r = calculateFinance({ openingInventoryValue: 0, closingInventoryValue: 500 });
    expect(r).toMatchObject({
      costOfGoodsSold: 0,
      grossProfitMargin: 0,
      costPerUnit: 0,
      breakevenPoint: 0,
      inventoryTurnover: 0,
    });
  });

  it('treats null inputs as zero', () => {
    expect(calculateFinance({ totalRevenue: null, laborCost: null }).grossProfit).toBe(0);
  });
});
