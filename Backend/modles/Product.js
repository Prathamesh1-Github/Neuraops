const mongoose = require('mongoose');

const ProductSchema = new mongoose.Schema(
    {
        productId: {
            type: String,
            required: true,
            unique: true
        },
        productName: {
            type: String,
            required: true
        },
        productCategory: {
            type: String,
            required: true
        },
        productSKU: {
            type: String,
            required: true,
            unique: true
        },
        productVariant: {
            type: String
        },
        sellingPrice: {
            type: Number,
            required: true
        },
        batchSize: {
            type: Number,
            required: true
        },
        productWeight: {
            type: Number,
            required: true
        },
        totalMaterialCost: {
            type: Number,
            default: 0
        },
        laborCost: {
            type: Number,
            default: 0
        },
        machineCost: {
            type: Number,
            default: 0
        },
        overheadCost: {
            type: Number,
            default: 0
        },
        totalProductionCost: {
            type: Number,
            default: function () {
                return this.totalMaterialCost + this.laborCost + this.machineCost + this.overheadCost;
            }
        },
        profitMargin: {
            type: Number,
            required: true
        },
        finalSellingPrice: {
            type: Number,
            default: function () {
                return this.totalProductionCost * (1 + this.profitMargin / 100);
            }
        },
        currentStock: {
            type: Number,
            default: 0
        },
        minimumStockLevel: {
            type: Number,
            required: true
        },
        reorderPoint: {
            type: Number,
            required: true
        },
        leadTime: {
            type: Number,
            required: true
        },
        qualityCheckRequired: {
            type: Boolean,
            default: false
        },
        inspectionCriteria: {
            type: String
        },
        defectTolerance: {
            type: Number,
            default: 0
        },
        rawMaterials: [
            {
                rawMaterialId: {
                    type: String,
                    ref: 'RawMaterial',
                    required: true
                },
                quantity: {
                    type: Number,
                    required: true
                }
            }
        ],
        machines: [
            {
                machineId: {
                    type: String,
                    ref: 'Machine',
                    required: true
                },
                cycleTime: {
                    type: Number,
                    required: true
                }
            }
        ],
        cycleTime: {
            type: Number,
            required: true
        }
    },
    { timestamps: true }
);

module.exports = mongoose.model('Product', ProductSchema);
