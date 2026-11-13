const mongoose = require('mongoose');

const money = { type: Number, min: [0, 'Cannot be negative'], default: 0 };
const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Monthly finance record (one per period "YYYY-MM").
 *
 * Variable costs  = raw material + packaging + labour + utilities + shipping
 * Fixed costs     = overheads + maintenance + depreciation + marketing + warehousing + other fixed
 * Production cost = raw material + packaging + labour + utilities + overheads + maintenance + depreciation
 * COGS            = opening finished-goods inventory + production cost − closing finished-goods inventory
 * Gross profit    = revenue − COGS
 * Operating exp.  = shipping + marketing + warehousing + other fixed
 * Net profit      = gross profit − operating expenses
 * Break-even      = fixed costs ÷ (selling price per unit − variable cost per unit)
 */
const FinanceSchema = new mongoose.Schema(
    {
        period: { type: String, required: [true, 'Period is required'], unique: true, match: [/^\d{4}-\d{2}$/, 'Use YYYY-MM'] },

        // Variable costs (₹ for the month)
        rawMaterialCost: money,
        packagingCost: money,
        laborCost: money,
        utilityCost: money,
        shippingLogisticsCost: money,

        // Fixed costs (₹ for the month)
        overheadCosts: money,
        machineMaintenanceCost: money,
        machineDepreciationCost: money,
        marketingAdvertisingExpense: money,
        warehousingStorageCost: money,
        otherFixedCost: money,

        // Volumes & revenue
        totalRevenue: money, // ex-GST sales for the month
        totalProductionVolume: { type: Number, min: 0, default: 0 }, // units produced
        unitsSold: { type: Number, min: 0, default: 0 },
        openingInventoryValue: money, // finished goods ₹
        closingInventoryValue: money, // finished goods ₹
        leadTimeForMaterialProcurement: { type: Number, min: 0, default: 0 }, // days

        // Cash flow (₹)
        monthlyInflow: money,
        monthlyOutflow: money,

        upcomingPayments: [
            {
                name: { type: String, required: true },
                amount: { type: Number, required: true, min: 0 },
                dueInDays: { type: Number, required: true, min: 0 },
            },
        ],
        costReductionSuggestions: [
            {
                area: { type: String, required: true },
                savingPerUnit: { type: Number, required: true, min: 0 },
                impact: { type: String, enum: ['High', 'Medium', 'Low'], required: true },
                description: { type: String, required: true },
            },
        ],

        // Calculated
        totalVariableCost: { type: Number, default: 0 },
        totalFixedCost: { type: Number, default: 0 },
        productionCost: { type: Number, default: 0 },
        costOfGoodsSold: { type: Number, default: 0 },
        operatingExpenses: { type: Number, default: 0 },
        grossProfit: { type: Number, default: 0 },
        netProfit: { type: Number, default: 0 },
        grossProfitMargin: { type: Number, default: 0 }, // %
        netProfitMargin: { type: Number, default: 0 }, // %
        variableCostPerUnit: { type: Number, default: 0 },
        sellingPricePerUnit: { type: Number, default: 0 },
        costPerUnit: { type: Number, default: 0 }, // production cost ÷ units produced
        breakevenPoint: { type: Number, default: 0 }, // units
        breakevenRevenue: { type: Number, default: 0 },
        averageInventoryValue: { type: Number, default: 0 },
        inventoryTurnover: { type: Number, default: 0 },
        netCashFlow: { type: Number, default: 0 },
    },
    { timestamps: true }
);

FinanceSchema.statics.calculate = function (f) {
    const n = (k) => Number(f[k]) || 0;
    const totalVariableCost = n('rawMaterialCost') + n('packagingCost') + n('laborCost') + n('utilityCost') + n('shippingLogisticsCost');
    const totalFixedCost = n('overheadCosts') + n('machineMaintenanceCost') + n('machineDepreciationCost') +
        n('marketingAdvertisingExpense') + n('warehousingStorageCost') + n('otherFixedCost');
    const productionCost = n('rawMaterialCost') + n('packagingCost') + n('laborCost') + n('utilityCost') +
        n('overheadCosts') + n('machineMaintenanceCost') + n('machineDepreciationCost');
    const costOfGoodsSold = Math.max(n('openingInventoryValue') + productionCost - n('closingInventoryValue'), 0);
    const operatingExpenses = n('shippingLogisticsCost') + n('marketingAdvertisingExpense') + n('warehousingStorageCost') + n('otherFixedCost');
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

    return {
        totalVariableCost: r2(totalVariableCost),
        totalFixedCost: r2(totalFixedCost),
        productionCost: r2(productionCost),
        costOfGoodsSold: r2(costOfGoodsSold),
        operatingExpenses: r2(operatingExpenses),
        grossProfit: r2(grossProfit),
        netProfit: r2(netProfit),
        grossProfitMargin: revenue ? r2((grossProfit / revenue) * 100) : 0,
        netProfitMargin: revenue ? r2((netProfit / revenue) * 100) : 0,
        variableCostPerUnit: Math.round(variableCostPerUnit * 10000) / 10000,
        sellingPricePerUnit: Math.round(sellingPricePerUnit * 10000) / 10000,
        costPerUnit: volume ? Math.round((productionCost / volume) * 10000) / 10000 : 0,
        breakevenPoint,
        breakevenRevenue: r2(breakevenPoint * sellingPricePerUnit),
        averageInventoryValue: r2(averageInventoryValue),
        inventoryTurnover: averageInventoryValue ? r2(costOfGoodsSold / averageInventoryValue) : 0,
        netCashFlow: r2(n('monthlyInflow') - n('monthlyOutflow')),
    };
};

FinanceSchema.pre('validate', function (next) {
    Object.assign(this, this.constructor.calculate(this));
    next();
});

module.exports = mongoose.model('Finance', FinanceSchema);
