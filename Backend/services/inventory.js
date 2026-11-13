const Product = require('../models/Product');
const RawMaterial = require('../models/RawMaterial');
const PackagingRawMaterial = require('../models/PackagingRawMaterial');
const ProductProduction = require('../models/ProductProduction');
const RawMaterialStock = require('../models/RawMaterialStock');
const PurchaseLedger = require('../models/PurchaseLedger');
const Supplier = require('../models/Supplier');
const { BadRequestError } = require('../errors');
const { nextNumber, addDays, round2 } = require('../utils/helpers');

const r4 = (n) => Math.round((Number(n) || 0) * 10000) / 10000;

/** Material needed for `totalUnits` of a product (scrap still consumes material). */
function estimateUsage(product, totalUnits) {
    const materials = {};
    for (const l of product.rawMaterials || []) {
        materials[l.rawMaterialId] = r4((materials[l.rawMaterialId] || 0) + l.quantity * totalUnits);
    }
    const components = {};
    for (const c of product.components || []) {
        const id = String(c.productId?._id || c.productId);
        components[id] = Math.ceil((components[id] || 0) + c.quantity * totalUnits);
    }
    return { materials, components };
}

/**
 * Save one product-production entry and move stock:
 *   raw material stock   −= actual usage (defaults to estimate)
 *   component stock      −= component qty × total units
 *   product stock        += good units
 * Throws (and the transaction rolls back) if any stock would go negative.
 */
async function recordProductProduction(input, session) {
    const product = await Product.findById(input.productId).session(session);
    if (!product) throw new BadRequestError('Selected product does not exist');
    const total = Number(input.totalUnitsProduced) || 0;
    const { materials: estimated, components } = estimateUsage(product, total);

    const actual = {};
    const given = input.actualMaterialUsed || {};
    for (const code of Object.keys(estimated)) {
        const v = given[code];
        actual[code] = r4(v === undefined || v === null || v === '' ? estimated[code] : Number(v));
        if (actual[code] < 0) throw new BadRequestError(`Actual usage for ${code} cannot be negative`);
    }

    const raws = await RawMaterial.find({ rawMaterialCode: { $in: Object.keys(actual) } }).session(session);
    let materialCost = 0;
    const shortages = [];
    for (const rm of raws) {
        const used = actual[rm.rawMaterialCode];
        if (rm.currentStockLevel + 1e-9 < used) {
            shortages.push(`${rm.rawMaterialName}: need ${used} ${rm.purchaseUOM}, have ${round2(rm.currentStockLevel)}`);
        }
        rm.currentStockLevel = r4(rm.currentStockLevel - used);
        materialCost += used * rm.pricePerUnit;
    }

    const compDocs = await Product.find({ _id: { $in: Object.keys(components) } }).session(session);
    for (const c of compDocs) {
        const used = components[String(c._id)];
        if (c.currentStock < used) shortages.push(`${c.productName}: need ${used}, have ${c.currentStock}`);
        c.currentStock -= used;
        materialCost += used * (c.totalProductionCost || 0);
    }
    if (shortages.length) {
        throw new BadRequestError(`${product.productName} — not enough stock. ${shortages.join('; ')}`);
    }

    const entry = new ProductProduction({
        productId: product._id,
        machineId: input.machineId || undefined,
        productionDate: input.productionDate || new Date(),
        shift: input.shift || 'General',
        totalUnitsProduced: total,
        scrapUnits: Number(input.scrapUnits) || 0,
        reworkUnits: Number(input.reworkUnits) || 0,
        estimatedMaterialUsed: estimated,
        actualMaterialUsed: actual,
        componentsConsumed: components,
        materialCost: round2(materialCost),
        notes: input.notes,
    });
    await entry.validate();

    for (const rm of raws) await rm.save({ session });
    for (const c of compDocs) await c.save({ session });
    product.currentStock += entry.goodUnitsProduced;
    await product.save({ session });
    await entry.save({ session });
    return entry;
}

/**
 * Record a goods-received note: add stock, update last purchase price,
 * and open a payable in the purchase ledger (due after the supplier's credit days).
 */
async function recordStockIntake(input, session) {
    const Model = input.materialType === 'packaging' ? PackagingRawMaterial : RawMaterial;
    const code = String(input.rawMaterialId || '').toUpperCase();
    const material = await Model.findOne({ rawMaterialCode: code }).session(session);
    if (!material) throw new BadRequestError('Selected material does not exist');
    const supplier = await Supplier.findOne({ supplierName: input.supplierName }).session(session);
    if (!supplier) throw new BadRequestError('Selected supplier does not exist');

    const received = new Date(input.dateReceived || Date.now());
    const prefix = `GRN-${received.getFullYear()}${String(received.getMonth() + 1).padStart(2, '0')}-`;
    const grnNumber = await nextNumber(RawMaterialStock, 'grnNumber', prefix, 3, session);

    const grn = new RawMaterialStock({
        ...input,
        grnNumber,
        rawMaterialId: code,
        materialName: material.rawMaterialName,
        unitOfMeasurement: input.unitOfMeasurement || material.purchaseUOM,
    });
    await grn.validate();

    const ledger = new PurchaseLedger({
        purchaseRef: grnNumber,
        supplierId: supplier._id,
        supplier: {
            name: supplier.supplierName,
            contactPerson: supplier.contactPerson,
            phone: supplier.phoneNumber,
            email: supplier.email,
            gstNumber: supplier.gstNumber,
        },
        grn: grn._id,
        supplierInvoiceNumber: grn.supplierInvoiceNumber,
        totalAmount: grn.grandTotal,
        purchaseDate: received,
        dueDate: addDays(received, supplier.creditDays || 0),
        items: [{
            materialCode: code,
            materialName: material.rawMaterialName,
            quantity: grn.quantityReceived,
            unitPrice: grn.pricePerUnit,
            totalPrice: grn.totalCost,
        }],
    });
    grn.purchaseLedger = ledger._id;

    material.currentStockLevel = r4(material.currentStockLevel + grn.quantityReceived);
    material.lastPurchasePrice = grn.pricePerUnit;

    await material.save({ session });
    await ledger.save({ session });
    await grn.save({ session });
    return { grn, ledger, material };
}

module.exports = { estimateUsage, recordProductProduction, recordStockIntake };
