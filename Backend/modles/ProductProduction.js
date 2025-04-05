const mongoose = require('mongoose');

const ProductProductionSchema = new mongoose.Schema({
    totalUnitsProduced: { type: Number, required: true },
    goodUnitsProduced: { type: Number, required: true },
    goodUnitsWithoutRework: { type: Number, required: true },
    scrapUnits: { type: Number, required: true },
    productId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Product',
        required: true,
    },
    actualMaterialUsed: {
        type: Map,
        of: Number,
        default: {}
    },
    estimatedMaterialUsed: {
        type: Map,
        of: Number,
        default: {}
    }
}, { timestamps: true });

module.exports = mongoose.model('ProductProduction', ProductProductionSchema);
