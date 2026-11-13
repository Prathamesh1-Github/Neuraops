import { round2 } from '../../common/utils/math';

/** Monthly inputs used by the P&L calculation (₹ for the month unless noted). */
export const FINANCE_INPUT_FIELDS = [
  'rawMaterialCost',
  'packagingCost',
  'laborCost',
  'utilityCost',
  'shippingLogisticsCost',
  'overheadCosts',
  'machineMaintenanceCost',
  'machineDepreciationCost',
  'marketingAdvertisingExpense',
  'warehousingStorageCost',
  'otherFixedCost',
  'totalRevenue',
  'totalProductionVolume',
  'unitsSold',
  'openingInventoryValue',
  'closingInventoryValue',
  'leadTimeForMaterialProcurement',
  'monthlyInflow',
  'monthlyOutflow',
] as const;

export type FinanceInputField = (typeof FINANCE_INPUT_FIELDS)[number];
export type FinanceInputs = Partial<Record<FinanceInputField, number | null>>;

export interface FinanceCalculated {
  totalVariableCost: number;
  totalFixedCost: number;
  productionCost: number;
  costOfGoodsSold: number;
  operatingExpenses: number;
  grossProfit: number;
  netProfit: number;
  grossProfitMargin: number;
  netProfitMargin: number;
  variableCostPerUnit: number;
  sellingPricePerUnit: number;
  costPerUnit: number;
  breakevenPoint: number;
  breakevenRevenue: number;
  averageInventoryValue: number;
  inventoryTurnover: number;
  netCashFlow: number;
}

/**
 * Monthly P&L (unchanged from the legacy model):
 *   Variable costs  = raw material + packaging + labour + utilities + shipping
 *   Fixed costs     = overheads + maintenance + depreciation + marketing + warehousing + other fixed
 *   Production cost = raw material + packaging + labour + utilities + overheads + maintenance + depreciation
 *   COGS            = opening finished-goods inventory + production cost − closing inventory (≥ 0)
 *   Gross profit    = revenue − COGS;  Operating expenses = shipping + marketing + warehousing + other fixed
 *   Net profit      = gross profit − operating expenses
 *   Break-even      = fixed costs ÷ (selling price per unit − variable cost per unit)
 */
export function calculateFinance(f: FinanceInputs): FinanceCalculated {
  const n = (k: FinanceInputField) => Number(f[k]) || 0;
  const totalVariableCost =
    n('rawMaterialCost') + n('packagingCost') + n('laborCost') + n('utilityCost') + n('shippingLogisticsCost');
  const totalFixedCost =
    n('overheadCosts') +
    n('machineMaintenanceCost') +
    n('machineDepreciationCost') +
    n('marketingAdvertisingExpense') +
    n('warehousingStorageCost') +
    n('otherFixedCost');
  const productionCost =
    n('rawMaterialCost') +
    n('packagingCost') +
    n('laborCost') +
    n('utilityCost') +
    n('overheadCosts') +
    n('machineMaintenanceCost') +
    n('machineDepreciationCost');
  const costOfGoodsSold = Math.max(n('openingInventoryValue') + productionCost - n('closingInventoryValue'), 0);
  const operatingExpenses =
    n('shippingLogisticsCost') + n('marketingAdvertisingExpense') + n('warehousingStorageCost') + n('otherFixedCost');
  const revenue = n('totalRevenue');
  const grossProfit = revenue - costOfGoodsSold;
  const netProfit = grossProfit - operatingExpenses;
  const volume = n('totalProductionVolume');
  const sold = n('unitsSold');
  const variableCostPerUnit = volume ? totalVariableCost / volume : 0;
  const sellingPricePerUnit = sold ? revenue / sold : 0;
  const contribution = sellingPricePerUnit - variableCostPerUnit;
  const breakevenPoint = contribution > 0 ? Math.ceil(totalFixedCost / contribution) : 0;
  const averageInventoryValue = (n('openingInventoryValue') + n('closingInventoryValue')) / 2;
  const r4 = (x: number) => Math.round(x * 10000) / 10000;

  return {
    totalVariableCost: round2(totalVariableCost),
    totalFixedCost: round2(totalFixedCost),
    productionCost: round2(productionCost),
    costOfGoodsSold: round2(costOfGoodsSold),
    operatingExpenses: round2(operatingExpenses),
    grossProfit: round2(grossProfit),
    netProfit: round2(netProfit),
    grossProfitMargin: revenue ? round2((grossProfit / revenue) * 100) : 0,
    netProfitMargin: revenue ? round2((netProfit / revenue) * 100) : 0,
    variableCostPerUnit: r4(variableCostPerUnit),
    sellingPricePerUnit: r4(sellingPricePerUnit),
    costPerUnit: volume ? r4(productionCost / volume) : 0,
    breakevenPoint,
    breakevenRevenue: round2(breakevenPoint * sellingPricePerUnit),
    averageInventoryValue: round2(averageInventoryValue),
    inventoryTurnover: averageInventoryValue ? round2(costOfGoodsSold / averageInventoryValue) : 0,
    netCashFlow: round2(n('monthlyInflow') - n('monthlyOutflow')),
  };
}
