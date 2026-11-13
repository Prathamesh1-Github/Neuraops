const mongoose = require('mongoose');
const { SHIFTS } = require('./constants');

/**
 * Daily production of a product. Saving it (via the controller) consumes raw materials and
 * intermediate components from stock and adds good units to the product's stock.
 * Material maps are keyed by raw material CODE; component map is keyed by product _id.
 */
const ProductProductionSchema = new mongoose.Schema(
    {
        productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: [true, 'Product is required'] },
        machineId: { type: String, uppercase: true, trim: true },
        productionDate: { type: Date, required: true, default: Date.now },
        shift: { type: String, enum: SHIFTS, default: 'General' },

        totalUnitsProduced: { type: Number, required: [true, 'Total units is required'], min: [1, 'Enter at least 1 unit'] },
        scrapUnits: { type: Number, required: true, min: 0, default: 0 },
        reworkUnits: { type: Number, min: 0, default: 0 },
        goodUnitsProduced: { type: Number, default: 0 }, // calculated
        goodUnitsWithoutRework: { type: Number, default: 0 }, // calculated

        estimatedMaterialUsed: { type: Map, of: Number, default: {} },
        actualMaterialUsed: { type: Map, of: Number, default: {} },
        componentsConsumed: { type: Map, of: Number, default: {} },
        materialCost: { type: Number, default: 0 }, // ₹ value of actual material + components consumed
        notes: { type: String, trim: true },
    },
    { timestamps: true }
);

ProductProductionSchema.pre('validate', function (next) {
    if (this.scrapUnits > this.totalUnitsProduced) {
        this.invalidate('scrapUnits', 'Scrap cannot exceed total units produced');
    }
    this.goodUnitsProduced = Math.max(this.totalUnitsProduced - this.scrapUnits, 0);
    if (this.reworkUnits > this.goodUnitsProduced) {
        this.invalidate('reworkUnits', 'Rework cannot exceed good units');
    }
    this.goodUnitsWithoutRework = Math.max(this.goodUnitsProduced - (this.reworkUnits || 0), 0);
    next();
});

ProductProductionSchema.index({ productionDate: -1 });

module.exports = mongoose.model('ProductProduction', ProductProductionSchema);
