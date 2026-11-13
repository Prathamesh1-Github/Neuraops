// Fields shared by RawMaterial and PackagingRawMaterial so both forms and both stock flows behave identically.
const { UOMS } = require('./constants');

const nonNeg = { type: Number, min: [0, 'Must be zero or more'], default: 0 };

const materialFields = {
    rawMaterialName: { type: String, required: [true, 'Material name is required'], trim: true },
    rawMaterialCode: { type: String, required: [true, 'Material code is required'], unique: true, trim: true, uppercase: true },
    category: { type: String, required: [true, 'Category is required'], trim: true },

    // Procurement
    preferredSuppliers: [{ type: String, trim: true }],
    supplierPartNumber: { type: String, trim: true },
    purchaseUOM: { type: String, enum: UOMS, required: [true, 'Unit of measure is required'] },
    leadTime: { ...nonNeg, required: [true, 'Lead time is required'] }, // days
    minimumOrderQuantity: { ...nonNeg, required: [true, 'Minimum order quantity is required'] },

    // Costing (₹ per purchase UOM)
    pricePerUnit: { ...nonNeg, required: [true, 'Price per unit is required'] },
    lastPurchasePrice: nonNeg,

    // Inventory
    stockLocation: { type: String, trim: true },
    currentStockLevel: { ...nonNeg, required: [true, 'Current stock is required'] },
    reorderPoint: nonNeg,
    safetyStockLevel: nonNeg,
    shelfLife: { type: String, trim: true }, // e.g. "24 months"
    storageConditions: { type: String, trim: true },
    scrapWastageRate: { type: Number, min: 0, max: 100, default: 0 }, // %

    // Quality
    qualityStandards: [{ type: String, trim: true }],
    testingRequirements: { type: Boolean, default: false },
    msds: { type: String, trim: true },
};

/** Adds validation shared by both material schemas. */
const applyMaterialRules = (schema) => {
    schema.pre('validate', function (next) {
        if (this.safetyStockLevel > this.reorderPoint && this.reorderPoint > 0) {
            this.invalidate('reorderPoint', 'Reorder point should be at or above the safety stock level');
        }
        next();
    });
    schema.virtual('stockValue').get(function () {
        return Math.round((this.currentStockLevel || 0) * (this.pricePerUnit || 0) * 100) / 100;
    });
    schema.virtual('stockStatus').get(function () {
        if ((this.currentStockLevel || 0) <= (this.safetyStockLevel || 0)) return 'Critical';
        if ((this.currentStockLevel || 0) <= (this.reorderPoint || 0)) return 'Reorder';
        return 'Healthy';
    });
    schema.set('toJSON', { virtuals: true });
    schema.set('toObject', { virtuals: true });
};

module.exports = { materialFields, applyMaterialRules };
