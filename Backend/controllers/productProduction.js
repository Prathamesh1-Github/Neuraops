const { StatusCodes } = require('http-status-codes');
const ProductProduction = require('../models/ProductProduction');
const Product = require('../models/Product');
const RawMaterial = require('../models/RawMaterial');
const { BadRequestError, NotFoundError } = require('../errors');
const { runInTransaction, startOfDay, addDays, round2 } = require('../utils/helpers');
const { estimateUsage, recordProductProduction } = require('../services/inventory');
const { dayKey } = require('../services/metrics');

// GET /productproduction?from&to&productId
const getProductProduction = async (req, res) => {
    const filter = {};
    if (req.query.productId) filter.productId = req.query.productId;
    if (req.query.from || req.query.to) {
        filter.productionDate = {};
        if (req.query.from) filter.productionDate.$gte = startOfDay(req.query.from);
        if (req.query.to) filter.productionDate.$lt = addDays(startOfDay(req.query.to), 1);
    }
    const productions = await ProductProduction.find(filter)
        .populate('productId', 'productName productId productCategory')
        .sort({ productionDate: -1, createdAt: -1 });
    res.json({ productions });
};

// POST /productproduction  — one entry (kept for compatibility)
const saveProductProduction = async (req, res) => {
    const productionData = await runInTransaction((session) => recordProductProduction(req.body, session));
    res.status(StatusCodes.CREATED).json({ message: 'Production saved and stock updated', productionData });
};

// POST /productproduction/batch  { entries: [...] } — the whole day's entry, all-or-nothing.
const saveProductProductionBatch = async (req, res) => {
    const entries = (Array.isArray(req.body?.entries) ? req.body.entries : []).filter((e) => Number(e.totalUnitsProduced) > 0);
    if (!entries.length) throw new BadRequestError('Enter units produced for at least one product');
    const saved = await runInTransaction(async (session) => {
        const out = [];
        for (const e of entries) out.push(await recordProductProduction(e, session));
        return out;
    });
    res.status(StatusCodes.CREATED).json({ message: `Saved production for ${saved.length} product${saved.length === 1 ? '' : 's'}`, productions: saved });
};

// POST /productproduction/estimated  [{ productId, totalUnitsProduced }] → material needs per product + totals
const getEstimatedMaterialUsage = async (req, res) => {
    const entries = Array.isArray(req.body) ? req.body : req.body?.entries || [];
    const products = await Product.find({ _id: { $in: entries.map((e) => e.productId).filter(Boolean) } })
        .populate('components.productId', 'productName currentStock').lean();
    const byId = Object.fromEntries(products.map((p) => [String(p._id), p]));
    const raws = await RawMaterial.find().lean();
    const rawByCode = Object.fromEntries(raws.map((r) => [r.rawMaterialCode, r]));

    const perProduct = {};
    const totals = {};
    for (const e of entries) {
        const p = byId[String(e.productId)];
        const units = Number(e.totalUnitsProduced ?? (Number(e.goodUnitsProduced || 0) + Number(e.scrapUnits || 0))) || 0;
        if (!p || units <= 0) continue;
        const { materials, components } = estimateUsage(p, units);
        perProduct[String(p._id)] = {
            materials: Object.entries(materials).map(([code, qty]) => ({
                code, qty, name: rawByCode[code]?.rawMaterialName || code, uom: rawByCode[code]?.purchaseUOM, inStock: rawByCode[code]?.currentStockLevel ?? 0,
            })),
            components: (p.components || []).map((c) => ({
                productId: String(c.productId?._id || c.productId), name: c.productId?.productName, qty: components[String(c.productId?._id || c.productId)], inStock: c.productId?.currentStock ?? 0,
            })),
        };
        for (const [code, qty] of Object.entries(materials)) totals[code] = round2((totals[code] || 0) + qty);
    }
    res.json({ perProduct, estimatedMaterialUsage: totals });
};

// GET /productproduction/productproductionusage?days=30 — material consumption per day and daily average.
const getProductProductionUsage = async (req, res) => {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 30, 1), 365);
    const from = addDays(startOfDay(), -(days - 1));
    const productions = await ProductProduction.find({ productionDate: { $gte: from } }).lean();
    const raws = await RawMaterial.find().lean();
    const nameOf = Object.fromEntries(raws.map((r) => [r.rawMaterialCode, r]));

    const rawMaterialUsage = {};
    const totals = {};
    for (const p of productions) {
        const date = dayKey(p.productionDate);
        rawMaterialUsage[date] ||= {};
        for (const [code, qty] of Object.entries(p.actualMaterialUsed || {})) {
            rawMaterialUsage[date][code] ||= { totalUsed: 0, rawMaterialName: nameOf[code]?.rawMaterialName || code };
            rawMaterialUsage[date][code].totalUsed = round2(rawMaterialUsage[date][code].totalUsed + qty);
            totals[code] = (totals[code] || 0) + qty;
        }
    }
    // Average per calendar day over the window (days with no production count as zero).
    const dailyRawMaterialUsage = Object.fromEntries(Object.entries(totals).map(([code, total]) => [code, {
        rawMaterialName: nameOf[code]?.rawMaterialName || code,
        uom: nameOf[code]?.purchaseUOM,
        totalUsed: round2(total),
        averageUsed: round2(total / days),
    }]));
    res.json({ days, rawMaterialUsage, dailyRawMaterialUsage });
};

// DELETE /productproduction/:id — reverses the stock movements of that entry.
const deleteProductProduction = async (req, res) => {
    await runInTransaction(async (session) => {
        const entry = await ProductProduction.findById(req.params.id).session(session);
        if (!entry) throw new NotFoundError('Production entry not found');
        const product = await Product.findById(entry.productId).session(session);
        if (product) {
            if (product.currentStock < entry.goodUnitsProduced) {
                throw new BadRequestError(`Cannot undo: ${entry.goodUnitsProduced} units of ${product.productName} were produced but only ${product.currentStock} remain in stock`);
            }
            product.currentStock -= entry.goodUnitsProduced;
            await product.save({ session });
        }
        for (const [code, qty] of entry.actualMaterialUsed || []) {
            await RawMaterial.updateOne({ rawMaterialCode: code }, { $inc: { currentStockLevel: qty } }, { session });
        }
        for (const [id, qty] of entry.componentsConsumed || []) {
            await Product.updateOne({ _id: id }, { $inc: { currentStock: qty } }, { session });
        }
        await entry.deleteOne({ session });
    });
    res.json({ message: 'Production entry deleted and stock restored' });
};

module.exports = {
    getProductProduction,
    saveProductProduction,
    saveProductProductionBatch,
    getEstimatedMaterialUsage,
    getProductProductionUsage,
    deleteProductProduction,
    // kept for the old route
    getActualMaterialUsage: async (req, res) => {
        const usage = {};
        for (const d of Array.isArray(req.body) ? req.body : []) {
            for (const [k, v] of Object.entries(d.actualMaterialUsed || {})) usage[k] = (usage[k] || 0) + Number(v);
        }
        res.json({ actualMaterialUsage: usage });
    },
};
