// Master-data controllers: machines, raw & packaging materials, suppliers, customers, manual jobs, products.
const crud = require('./crudFactory');
const Machine = require('../models/Machine');
const RawMaterial = require('../models/RawMaterial');
const PackagingRawMaterial = require('../models/PackagingRawMaterial');
const Supplier = require('../models/Supplier');
const BusinessCustomer = require('../models/BusinessCustomer');
const Manualjob = require('../models/ManualJob');
const Product = require('../models/Product');
const Order = require('../models/Order');
const Production = require('../models/Production');
const ProductProduction = require('../models/ProductProduction');
const RawMaterialStock = require('../models/RawMaterialStock');
const { BadRequestError } = require('../errors');
const { computeProductCosts, refreshDependentCosts } = require('../services/productCost');

/** Turn "a, b; c" into ["a","b","c"] — forms may send arrays or comma-separated text. */
const toList = (v) => {
    if (Array.isArray(v)) return v.map((s) => String(s).trim()).filter(Boolean);
    if (typeof v === 'string') return v.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
    return [];
};

const blockIf = async (count, message) => {
    if ((await count) > 0) throw new BadRequestError(message);
};

const machines = crud(Machine, {
    listKey: 'machines',
    itemKey: 'machine',
    label: 'Machine',
    sort: { machineId: 1 },
    beforeDelete: async (m) => {
        await blockIf(Production.countDocuments({ machineId: m.machineId }), `${m.machineName} has production records and cannot be deleted. Set its status to Idle instead.`);
        await blockIf(Product.countDocuments({ 'machines.machineId': m.machineId }), `${m.machineName} is used in a product routing. Remove it from those products first.`);
    },
});

const materialPrepare = async (body) => {
    if ('preferredSuppliers' in body) body.preferredSuppliers = toList(body.preferredSuppliers);
    if ('qualityStandards' in body) body.qualityStandards = toList(body.qualityStandards);
    return body;
};

const rawMaterials = crud(RawMaterial, {
    listKey: 'rawMaterials',
    itemKey: 'rawMaterial',
    label: 'Raw material',
    sort: { rawMaterialCode: 1 },
    prepare: materialPrepare,
    afterSave: async (rm) => {
        // Price changes flow into every product that uses this material.
        const products = await Product.find({ 'rawMaterials.rawMaterialId': rm.rawMaterialCode });
        for (const p of products) {
            p.set(await computeProductCosts(p.toObject(), p._id));
            await p.save();
            await refreshDependentCosts(p._id);
        }
    },
    beforeDelete: async (rm) => {
        await blockIf(Product.countDocuments({ 'rawMaterials.rawMaterialId': rm.rawMaterialCode }), `${rm.rawMaterialName} is used in a product's bill of materials. Remove it there first.`);
        await blockIf(RawMaterialStock.countDocuments({ rawMaterialId: rm.rawMaterialCode }), `${rm.rawMaterialName} has stock intake records and cannot be deleted.`);
    },
});

const packagingMaterials = crud(PackagingRawMaterial, {
    listKey: 'materials',
    itemKey: 'material',
    label: 'Packaging material',
    sort: { rawMaterialCode: 1 },
    populate: { path: 'productsUsedFor.productId', select: 'productName productId' },
    prepare: async (body) => {
        await materialPrepare(body);
        if ('productsUsedFor' in body) {
            body.productsUsedFor = (body.productsUsedFor || [])
                .filter((p) => p && (p.productId?._id || p.productId))
                .map((p) => ({ productId: p.productId?._id || p.productId, unitsPerPackage: Number(p.unitsPerPackage) }));
        }
        return body;
    },
});

const suppliers = crud(Supplier, {
    listKey: 'suppliers',
    itemKey: 'supplier',
    label: 'Supplier',
    sort: { supplierName: 1 },
    prepare: async (body) => {
        if ('materialsSupplied' in body) body.materialsSupplied = toList(body.materialsSupplied);
        return body;
    },
    beforeDelete: async (s) => {
        await blockIf(RawMaterialStock.countDocuments({ supplierName: s.supplierName }), `${s.supplierName} has stock intake records and cannot be deleted.`);
    },
});

const customers = crud(BusinessCustomer, {
    listKey: 'customers',
    itemKey: 'customer',
    label: 'Customer',
    sort: { customerName: 1 },
    beforeDelete: async (c) => {
        await blockIf(Order.countDocuments({ customerId: c._id }), `${c.customerName} has orders and cannot be deleted.`);
    },
});

const manualJobs = crud(Manualjob, {
    listKey: 'jobs',
    itemKey: 'job',
    label: 'Manual job',
    sort: { jobName: 1 },
    beforeDelete: async (j) => {
        await blockIf(Product.countDocuments({ 'manualJobs.jobId': j._id }), `${j.jobName} is used in a product routing. Remove it there first.`);
    },
});

const products = crud(Product, {
    listKey: 'products',
    itemKey: 'product',
    label: 'Product',
    sort: { productId: 1 },
    populate: [
        { path: 'components.productId', select: 'productName productId totalProductionCost currentStock' },
        { path: 'manualJobs.jobId', select: 'jobName expectedTimePerUnit' },
    ],
    prepare: async (body, existing) => {
        const merged = existing ? { ...existing.toObject(), ...body } : body;
        if (Array.isArray(merged.productionWorkflow)) {
            merged.productionWorkflow = merged.productionWorkflow.map((s, i) => ({ ...s, order: i + 1 }));
        }
        const costs = await computeProductCosts(merged, existing?._id);
        return { ...body, productionWorkflow: merged.productionWorkflow, ...costs };
    },
    afterSave: async (p) => refreshDependentCosts(p._id),
    beforeDelete: async (p) => {
        await blockIf(Order.countDocuments({ productId: p._id }), `${p.productName} has orders and cannot be deleted.`);
        await blockIf(ProductProduction.countDocuments({ productId: p._id }), `${p.productName} has production records and cannot be deleted.`);
        await blockIf(Product.countDocuments({ 'components.productId': p._id }), `${p.productName} is a component of another product. Remove it there first.`);
    },
});

/** POST /product/cost-preview — live cost breakdown for the product form. */
const productCostPreview = async (req, res) => {
    const costs = await computeProductCosts(req.body || {}, req.body?._id);
    res.json({ costs });
};

module.exports = { machines, rawMaterials, packagingMaterials, suppliers, customers, manualJobs, products, productCostPreview };
