const mongoose = require('mongoose');

const nonNeg = { type: Number, min: [0, 'Must be zero or more'], default: 0 };

const ProductSchema = new mongoose.Schema(
    {
        // Details
        productId: { type: String, required: [true, 'Product code is required'], unique: true, trim: true, uppercase: true },
        productName: { type: String, required: [true, 'Product name is required'], trim: true },
        productCategory: { type: String, required: [true, 'Category is required'], trim: true },
        productSKU: { type: String, required: [true, 'SKU is required'], unique: true, trim: true, uppercase: true },
        productVariant: { type: String, trim: true },
        sellingPrice: { ...nonNeg, required: [true, 'Selling price is required'] }, // ₹ per unit (ex-GST)
        batchSize: { ...nonNeg, required: [true, 'Batch size is required'] },
        productWeight: { ...nonNeg, required: [true, 'Weight is required'] }, // grams

        // Bill of materials. rawMaterialId holds the raw material CODE (e.g. "RM-PET-001");
        // quantity is per finished unit in the material's purchase UOM (e.g. 0.0255 Kg).
        rawMaterials: [
            {
                rawMaterialId: { type: String, required: true, uppercase: true, trim: true },
                quantity: { type: Number, required: true, min: [0, 'Quantity must be positive'] },
            },
        ],
        // Intermediate products consumed per unit (e.g. 1 preform + 1 cap per bottle).
        components: [
            {
                productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
                quantity: { type: Number, required: true, min: [0, 'Quantity must be positive'] },
            },
        ],
        machines: [
            {
                machineId: { type: String, required: true, uppercase: true, trim: true },
                cycleTime: { type: Number, required: true, min: 0 }, // seconds per unit
            },
        ],
        cycleTime: { ...nonNeg }, // total seconds per unit (calculated from machines + manual jobs)
        manualJobs: [
            {
                jobId: { type: mongoose.Schema.Types.ObjectId, ref: 'Manualjob', required: true },
                expectedTimePerUnit: { type: Number, min: 0 }, // minutes
            },
        ],
        productionWorkflow: [
            {
                type: { type: String, enum: ['machine', 'manual'], required: true },
                refId: { type: String, required: true }, // machineId code or manual job _id
                stepName: { type: String },
                order: { type: Number, required: true },
            },
        ],

        // Costing (₹ per unit). totalMaterialCost / totalProductionCost / finalSellingPrice are
        // calculated on the server from the BOM — see services/productCost.js.
        totalMaterialCost: nonNeg,
        laborCost: nonNeg,
        machineCost: nonNeg,
        overheadCost: nonNeg,
        totalProductionCost: nonNeg,
        profitMargin: { ...nonNeg, required: [true, 'Target markup is required'] }, // markup % on cost
        finalSellingPrice: nonNeg, // suggested price = cost × (1 + markup%)

        // Inventory
        currentStock: nonNeg,
        minimumStockLevel: { ...nonNeg, required: [true, 'Minimum stock level is required'] },
        reorderPoint: { ...nonNeg, required: [true, 'Reorder point is required'] },
        leadTime: { ...nonNeg, required: [true, 'Lead time is required'] }, // days

        // Quality
        qualityCheckRequired: { type: Boolean, default: false },
        inspectionCriteria: { type: String, trim: true },
        defectTolerance: { type: Number, min: 0, max: 100, default: 0 }, // %
    },
    { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

// Actual margin on the entered selling price (as % of selling price).
ProductSchema.virtual('actualMargin').get(function () {
    if (!this.sellingPrice) return 0;
    return Math.round(((this.sellingPrice - (this.totalProductionCost || 0)) / this.sellingPrice) * 10000) / 100;
});

ProductSchema.virtual('stockValue').get(function () {
    return Math.round((this.currentStock || 0) * (this.totalProductionCost || 0) * 100) / 100;
});

ProductSchema.pre('validate', function (next) {
    if (this.minimumStockLevel > this.reorderPoint && this.reorderPoint > 0) {
        this.invalidate('reorderPoint', 'Reorder point should be at or above the minimum stock level');
    }
    next();
});

module.exports = mongoose.model('Product', ProductSchema);
