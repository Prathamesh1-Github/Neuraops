const mongoose = require('mongoose');

const FinanceSchema = new mongoose.Schema({
  // Existing fields
  rawMaterialCost: { type: Number, required: true },
  laborCost: { type: Number, required: true },
  overheadCosts: { type: Number, required: true },
  packagingCost: { type: Number, required: true },
  shippingLogisticsCost: { type: Number, required: true },
  utilityCost: { type: Number, required: true },
  machineMaintenanceCost: { type: Number, required: true },
  machineDepreciationCost: { type: Number, required: true },
  marketingAdvertisingExpense: { type: Number, required: true },
  totalProductionVolume: { type: Number, required: true },
  totalFixedCost: { type: Number, required: true },
  totalVariableCost: { type: Number, required: true },
  breakevenPoint: { type: Number, required: true },
  variableCostPerUnit: { type: Number, required: true },
  sellingPricePerUnit: { type: Number, required: true },
  currentProductionVolume: { type: Number, required: true },
  totalRawMaterialCost: { type: Number, required: true },
  finishedGoodsInventoryValue: { type: Number, required: true },
  leadTimeForMaterialProcurement: { type: Number, required: true },
  averageMonthlySalesVolume: { type: Number, required: true },
  warehousingStorageCost: { type: Number, required: true },
  costOfGoodsSold: { type: Number, required: true },
  averageInventoryValue: { type: Number, required: true },
  totalRevenue: { type: Number, required: true },
  
  // New fields for cash flow
  monthlyInflow: { type: Number, required: true },
  monthlyOutflow: { type: Number, required: true },
  previousMonthInflow: { type: Number, required: true },
  previousMonthOutflow: { type: Number, required: true },
  
  // Upcoming payments
  upcomingPayments: [{
    name: { type: String, required: true },
    amount: { type: Number, required: true },
    dueInDays: { type: Number, required: true }
  }],
  
  // Cost reduction suggestions
  costReductionSuggestions: [{
    area: { type: String, required: true },
    savingPerUnit: { type: Number, required: true },
    impact: { type: String, enum: ['High', 'Medium', 'Low'], required: true },
    description: { type: String, required: true }
  }]
}, { timestamps: true });

module.exports = mongoose.model('Finance', FinanceSchema);