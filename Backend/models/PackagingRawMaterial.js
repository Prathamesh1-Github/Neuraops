const mongoose = require('mongoose');
const { materialFields, applyMaterialRules } = require('./materialFields');

const PackagingRawMaterialSchema = new mongoose.Schema(
    {
        ...materialFields,
        // Which finished products use this packaging, and how many product units fit in one package.
        // e.g. 1 carton holds 2,000 preforms → unitsPerPackage = 2000.
        productsUsedFor: [
            {
                productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
                unitsPerPackage: { type: Number, required: true, min: [1, 'Units per package must be at least 1'] },
            },
        ],
    },
    { timestamps: true }
);
applyMaterialRules(PackagingRawMaterialSchema);

module.exports = mongoose.model('PackagingRawMaterial', PackagingRawMaterialSchema);
