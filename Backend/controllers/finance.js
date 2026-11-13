const { StatusCodes } = require('http-status-codes');
const Finance = require('../models/Finance');
const Invoice = require('../models/Invoice');
const ProductProduction = require('../models/ProductProduction');
const RawMaterial = require('../models/RawMaterial');
const PackagingRawMaterial = require('../models/PackagingRawMaterial');
const Product = require('../models/Product');
const SalesLedger = require('../models/SalesLedger');
const PurchaseLedger = require('../models/PurchaseLedger');
const RawMaterialStock = require('../models/RawMaterialStock');
const { NotFoundError, BadRequestError } = require('../errors');
const { round2, periodOf, periodRange, startOfDay, addDays } = require('../utils/helpers');

const withPrevious = async (record) => {
    if (!record) return null;
    const previous = await Finance.findOne({ period: { $lt: record.period } }).sort({ period: -1 });
    return { ...record.toObject(), previous: previous ? previous.toObject() : null };
};

// GET /finance — newest period first
const getAllFinanceRecords = async (req, res) => {
    const records = await Finance.find().sort({ period: -1 });
    res.json({ Finances: records, records });
};

// GET /finance/latest — latest record + previous period for comparisons
const getLatestFinance = async (req, res) => {
    const latest = await Finance.findOne().sort({ period: -1 });
    res.json({ record: await withPrevious(latest) });
};

const getFinanceById = async (req, res) => {
    const record = await Finance.findById(req.params.id);
    if (!record) throw new NotFoundError('Finance record not found');
    res.json({ Finance: record, record: await withPrevious(record) });
};

// POST /finance — creates, or updates if the period already exists (one record per month).
const createFinance = async (req, res) => {
    if (!req.body?.period) throw new BadRequestError('Period is required');
    let record = await Finance.findOne({ period: req.body.period });
    const isNew = !record;
    if (!record) record = new Finance(req.body);
    else record.set(req.body);
    await record.save();
    res.status(isNew ? StatusCodes.CREATED : StatusCodes.OK).json({
        message: `Finance for ${record.period} ${isNew ? 'saved' : 'updated'}`,
        Finance: record,
        record,
    });
};

const updateFinance = async (req, res) => {
    const record = await Finance.findById(req.params.id);
    if (!record) throw new NotFoundError('Finance record not found');
    const body = { ...req.body };
    delete body._id;
    record.set(body);
    await record.save();
    res.json({ message: 'Finance record updated', Finance: record, record });
};

const deleteFinance = async (req, res) => {
    const record = await Finance.findByIdAndDelete(req.params.id);
    if (!record) throw new NotFoundError('Finance record not found');
    res.json({ message: 'Finance record deleted' });
};

/**
 * Finished-goods inventory value (₹) as it stood at `date`, rebuilt from today's stock by
 * undoing every movement after that date:
 *   stock(date) = stock(now) − produced after + consumed as component after + delivered after
 * Valued at each product's current production cost.
 */
async function inventoryValueAt(date) {
    const [products, laterProduction, laterInvoices] = await Promise.all([
        Product.find().lean(),
        ProductProduction.find({ productionDate: { $gte: date } }).lean(),
        Invoice.find({ issueDate: { $gte: date }, status: { $ne: 'Cancelled' } }).lean(),
    ]);
    const stock = Object.fromEntries(products.map((p) => [String(p._id), p.currentStock || 0]));
    for (const pp of laterProduction) {
        stock[String(pp.productId)] -= pp.goodUnitsProduced || 0;
        for (const [id, qty] of Object.entries(pp.componentsConsumed || {})) stock[id] = (stock[id] || 0) + qty;
    }
    for (const inv of laterInvoices) for (const it of inv.items) stock[String(it.product)] = (stock[String(it.product)] || 0) + it.quantity;
    return round2(products.reduce((s, p) => s + Math.max(stock[String(p._id)], 0) * (p.totalProductionCost || 0), 0));
}

// GET /finance/suggest?period=YYYY-MM — values computed from orders, invoices, production and ledgers.
const suggestFinance = async (req, res) => {
    const period = req.query.period || periodOf();
    if (!/^\d{4}-\d{2}$/.test(period)) throw new BadRequestError('Period must be YYYY-MM');
    const { start, end } = periodRange(period);
    const inPeriod = { $gte: start, $lt: end };

    const [invoices, productions, raws, packaging, sales, purchases, grns, previous] = await Promise.all([
        Invoice.find({ issueDate: inPeriod, status: { $ne: 'Cancelled' } }).lean(),
        ProductProduction.find({ productionDate: inPeriod }).lean(),
        RawMaterial.find().lean(),
        PackagingRawMaterial.find().lean(),
        SalesLedger.find().lean(),
        PurchaseLedger.find().lean(),
        RawMaterialStock.find({ dateReceived: inPeriod }).lean(),
        Finance.findOne({ period: { $lt: period } }).sort({ period: -1 }).lean(),
    ]);

    const priceOf = Object.fromEntries(raws.map((r) => [r.rawMaterialCode, r.pricePerUnit]));
    const rawMaterialCost = productions.reduce(
        (s, p) => s + Object.entries(p.actualMaterialUsed || {}).reduce((t, [code, qty]) => t + qty * (priceOf[code] || 0), 0), 0);

    // Packaging consumed by deliveries invoiced this period.
    let packagingCost = 0;
    for (const inv of invoices) {
        for (const item of inv.items) {
            for (const mat of packaging) {
                const map = (mat.productsUsedFor || []).find((u) => String(u.productId) === String(item.product));
                if (map) packagingCost += Math.ceil(item.quantity / map.unitsPerPackage) * mat.pricePerUnit;
            }
        }
    }

    const sum = (arr, f) => arr.reduce((s, x) => s + f(x), 0);
    const inP = (d) => d && new Date(d) >= start && new Date(d) < end;
    const today = startOfDay();
    // Net saleable output: good units produced minus units consumed as components (e.g. preforms blown into bottles).
    const produced = sum(productions, (p) => p.goodUnitsProduced || 0);
    const consumedAsComponents = sum(productions, (p) => sum(Object.values(p.componentsConsumed || {}), (q) => q));
    const [openingInventoryValue, closingInventoryValue] = await Promise.all([
        inventoryValueAt(start),
        inventoryValueAt(end < new Date() ? end : new Date()),
    ]);

    res.json({
        period,
        suggestion: {
            totalRevenue: round2(sum(invoices, (i) => i.subtotal)),
            unitsSold: sum(invoices, (i) => sum(i.items, (x) => x.quantity)),
            totalProductionVolume: Math.max(produced - consumedAsComponents, 0),
            rawMaterialCost: round2(rawMaterialCost),
            packagingCost: round2(packagingCost),
            monthlyInflow: round2(sum(sales.flatMap((l) => l.receivedPayments || []).filter((p) => inP(p.date)), (p) => p.amount)),
            monthlyOutflow: round2(sum(purchases.flatMap((l) => l.paidPayments || []).filter((p) => inP(p.date)), (p) => p.amount)),
            openingInventoryValue,
            closingInventoryValue,
            leadTimeForMaterialProcurement: raws.length ? Math.round(sum(raws, (r) => r.leadTime || 0) / raws.length) : 0,
            upcomingPayments: purchases
                .filter((l) => l.totalAmount - sum(l.paidPayments || [], (p) => p.amount) > 0.5 && new Date(l.dueDate) <= addDays(today, 30))
                .map((l) => ({
                    name: `${l.supplier.name} (${l.purchaseRef})`,
                    amount: round2(l.totalAmount - sum(l.paidPayments || [], (p) => p.amount)),
                    dueInDays: Math.max(Math.ceil((new Date(l.dueDate) - today) / 86400000), 0),
                }))
                .sort((a, b) => a.dueInDays - b.dueInDays),
        },
        sources: {
            invoices: invoices.length,
            productionEntries: productions.length,
            stockIntakes: grns.length,
            purchasesValue: round2(sum(grns, (g) => g.grandTotal)),
            previousPeriod: previous?.period || null,
            grossUnitsProduced: produced,
            unitsConsumedAsComponents: consumedAsComponents,
        },
    });
};

module.exports = {
    createFinance,
    getAllFinanceRecords,
    getLatestFinance,
    getFinanceById,
    updateFinance,
    deleteFinance,
    suggestFinance,
};
