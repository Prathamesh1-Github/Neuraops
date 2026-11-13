const Production = require('../models/Production');
const ProductProduction = require('../models/ProductProduction');
const Machine = require('../models/Machine');
const RawMaterial = require('../models/RawMaterial');
const PackagingRawMaterial = require('../models/PackagingRawMaterial');
const Product = require('../models/Product');
const Order = require('../models/Order');
const Invoice = require('../models/Invoice');
const SalesLedger = require('../models/SalesLedger');
const PurchaseLedger = require('../models/PurchaseLedger');
const Finance = require('../models/Finance');
const { aggregateOee, dayKey } = require('../services/metrics');
const { round2, startOfDay, addDays } = require('../utils/helpers');

const DEFAULTS = { orderingCost: 2000, setupCost: 5000, holdingRate: 20, windowDays: 30 };

/**
 * GET /dashboard/inventory?orderingCost=2000&setupCost=5000&holdingRate=20&days=30
 *
 * For every material / product:
 *   avgDailyUsage   = consumption over the window ÷ window days
 *   daysOfCover     = current stock ÷ avgDailyUsage
 *   suggestedROP    = avgDailyUsage × lead time + safety stock
 *   EOQ             = √(2 × D × S ÷ H)
 *       D = annual demand (avgDailyUsage × 365), S = cost per order / production setup,
 *       H = annual holding cost per unit (holdingRate% × unit cost)
 */
async function buildInventory(q = {}) {
    const orderingCost = Number(q.orderingCost) || DEFAULTS.orderingCost;
    const setupCost = Number(q.setupCost) || DEFAULTS.setupCost;
    const holdingRate = Number(q.holdingRate) || DEFAULTS.holdingRate;
    const days = Number(q.days) || DEFAULTS.windowDays;
    const since = addDays(startOfDay(), -days);

    const [raws, packaging, products, productions, invoices] = await Promise.all([
        RawMaterial.find().lean(),
        PackagingRawMaterial.find().populate('productsUsedFor.productId', 'productName').lean(),
        Product.find().lean(),
        ProductProduction.find({ productionDate: { $gte: since } }).lean(),
        Invoice.find({ issueDate: { $gte: since }, status: { $ne: 'Cancelled' } }).lean(),
    ]);

    const rawUse = {};
    const compUse = {};
    for (const p of productions) {
        for (const [code, qty] of Object.entries(p.actualMaterialUsed || {})) rawUse[code] = (rawUse[code] || 0) + qty;
        for (const [id, qty] of Object.entries(p.componentsConsumed || {})) compUse[id] = (compUse[id] || 0) + qty;
    }
    const delivered = {};
    for (const inv of invoices) for (const it of inv.items) delivered[String(it.product)] = (delivered[String(it.product)] || 0) + it.quantity;

    const eoq = (annualDemand, perOrder, unitCost) => {
        const H = (holdingRate / 100) * unitCost;
        return annualDemand > 0 && H > 0 ? Math.round(Math.sqrt((2 * annualDemand * perOrder) / H)) : null;
    };
    const status = (stock, rop, safety) => (stock <= safety ? 'Critical' : stock <= rop ? 'Reorder' : 'Healthy');

    const materialRow = (m, type, used) => {
        const avgDaily = used / days;
        return {
            _id: m._id,
            type,
            code: m.rawMaterialCode,
            name: m.rawMaterialName,
            category: m.category,
            uom: m.purchaseUOM,
            currentStock: round2(m.currentStockLevel),
            reorderPoint: m.reorderPoint,
            safetyStock: m.safetyStockLevel,
            unitCost: m.pricePerUnit,
            stockValue: round2(m.currentStockLevel * m.pricePerUnit),
            leadTime: m.leadTime,
            minimumOrderQuantity: m.minimumOrderQuantity,
            avgDailyUsage: round2(avgDaily),
            daysOfCover: avgDaily > 0 ? Math.floor(m.currentStockLevel / avgDaily) : null,
            suggestedReorderPoint: avgDaily > 0 ? Math.ceil(avgDaily * m.leadTime + (m.safetyStockLevel || 0)) : null,
            eoq: (() => {
                const e = eoq(avgDaily * 365, orderingCost, m.pricePerUnit);
                return e === null ? null : Math.max(e, m.minimumOrderQuantity || 0);
            })(),
            status: status(m.currentStockLevel, m.reorderPoint || 0, m.safetyStockLevel || 0),
        };
    };

    const packagingUse = (m) => (m.productsUsedFor || []).reduce((s, u) => {
        const id = String(u.productId?._id || u.productId);
        return s + Math.ceil((delivered[id] || 0) / u.unitsPerPackage);
    }, 0);

    const materials = [
        ...raws.map((m) => materialRow(m, 'raw', rawUse[m.rawMaterialCode] || 0)),
        ...packaging.map((m) => materialRow(m, 'packaging', packagingUse(m))),
    ];

    const productRows = products.map((p) => {
        const demand = (delivered[String(p._id)] || 0) + (compUse[String(p._id)] || 0);
        const avgDaily = demand / days;
        return {
            _id: p._id,
            type: 'product',
            code: p.productId,
            name: p.productName,
            category: p.productCategory,
            uom: 'Pieces',
            currentStock: p.currentStock,
            reorderPoint: p.reorderPoint,
            safetyStock: p.minimumStockLevel,
            unitCost: p.totalProductionCost,
            stockValue: round2(p.currentStock * p.totalProductionCost),
            leadTime: p.leadTime,
            avgDailyUsage: round2(avgDaily),
            daysOfCover: avgDaily > 0 ? Math.floor(p.currentStock / avgDaily) : null,
            suggestedReorderPoint: avgDaily > 0 ? Math.ceil(avgDaily * p.leadTime + (p.minimumStockLevel || 0)) : null,
            eoq: eoq(avgDaily * 365, setupCost, p.totalProductionCost), // economic production batch
            batchSize: p.batchSize,
            status: status(p.currentStock, p.reorderPoint || 0, p.minimumStockLevel || 0),
        };
    });

    const all = [...materials, ...productRows];
    return {
        assumptions: { orderingCost, setupCost, holdingRate, windowDays: days },
        materials,
        products: productRows,
        totals: {
            items: all.length,
            healthy: all.filter((r) => r.status === 'Healthy').length,
            reorder: all.filter((r) => r.status === 'Reorder').length,
            critical: all.filter((r) => r.status === 'Critical').length,
            materialValue: round2(materials.reduce((s, r) => s + r.stockValue, 0)),
            finishedGoodsValue: round2(productRows.reduce((s, r) => s + r.stockValue, 0)),
        },
    };
}

const getInventoryOverview = async (req, res) => res.json(await buildInventory(req.query));

// GET /dashboard/summary — everything the overview page needs, all calculated from live data.
const getDashboardSummary = async (req, res) => {
    const today = startOfDay();
    const since14 = addDays(today, -13);
    const [productions, machines, inventory, openOrders, monthInvoices, sales, purchases, finances] = await Promise.all([
        Production.find({ productionDate: { $gte: since14 } }).lean(),
        Machine.find().sort({ machineId: 1 }).lean(),
        buildInventory(req.query),
        Order.find({ status: 'In Progress' }).populate('customerId', 'customerName').populate('productId', 'productName'),
        Invoice.find({ issueDate: { $gte: new Date(today.getFullYear(), today.getMonth(), 1) } }).lean(),
        SalesLedger.find().populate('customer', 'customerName'),
        PurchaseLedger.find(),
        Finance.find().sort({ period: -1 }).limit(2).lean(),
    ]);

    // Production: compare the latest production day with the one before it.
    const byDay = {};
    productions.forEach((p) => (byDay[dayKey(p.productionDate)] ||= []).push(p));
    const dayKeys = Object.keys(byDay).sort();
    const trend = dayKeys.map((d) => ({ date: d, ...aggregateOee(byDay[d]) }));
    const latest = trend[trend.length - 1] || null;
    const previous = trend[trend.length - 2] || null;
    const pctChange = (a, b) => (a !== undefined && b ? round2(((a - b) / b) * 100) : null);

    const byMachine = {};
    productions.forEach((p) => (byMachine[p.machineId] ||= []).push(p));
    const machineStatus = machines.map((m) => {
        const agg = aggregateOee(byMachine[m.machineId] || []);
        const nextMaint = m.nextScheduledMaintenanceDate ? new Date(m.nextScheduledMaintenanceDate) : null;
        return {
            machineId: m.machineId,
            machineName: m.machineName,
            machineType: m.machineType,
            status: m.status,
            oee: agg.oee,
            availability: agg.availability,
            utilization: agg.utilization,
            entries: agg.entries,
            nextMaintenance: nextMaint,
            maintenanceDueInDays: nextMaint ? Math.ceil((nextMaint - today) / 86400000) : null,
        };
    });

    const [fin, finPrev] = finances;
    const receivable = round2(sales.reduce((s, l) => s + Math.max(l.balance, 0), 0));
    const payable = round2(purchases.reduce((s, l) => s + Math.max(l.balance, 0), 0));

    const alerts = [];
    inventory.materials.concat(inventory.products).filter((r) => r.status !== 'Healthy').forEach((r) => alerts.push({
        type: 'stock', severity: r.status === 'Critical' ? 'high' : 'medium',
        title: `${r.name} ${r.status === 'Critical' ? 'below safety stock' : 'at reorder point'}`,
        detail: `${r.currentStock.toLocaleString('en-IN')} ${r.uom} left (reorder at ${r.reorderPoint.toLocaleString('en-IN')})`,
        link: r.type === 'product' ? '/productproduction-entry' : '/rawmaterialstock-entry',
    }));
    openOrders.filter((o) => new Date(o.deliveryDate) < today).forEach((o) => alerts.push({
        type: 'delivery', severity: 'high',
        title: `${o.orderNumber} delivery overdue`,
        detail: `${o.customerId?.customerName || 'Customer'} · ${o.remainingQuantity.toLocaleString('en-IN')} ${o.productId?.productName || 'units'} pending`,
        link: `/orders/${o._id}`,
    }));
    sales.filter((l) => l.balance > 0.5 && new Date(l.dueDate) < today).forEach((l) => alerts.push({
        type: 'payment', severity: 'medium',
        title: `Payment overdue from ${l.customer?.customerName || 'customer'}`,
        detail: `₹${l.balance.toLocaleString('en-IN')} was due ${new Date(l.dueDate).toLocaleDateString('en-IN')}`,
        link: '/ledgermanagement',
    }));
    machineStatus.filter((m) => m.maintenanceDueInDays !== null && m.maintenanceDueInDays <= 7).forEach((m) => alerts.push({
        type: 'maintenance', severity: m.maintenanceDueInDays < 0 ? 'high' : 'low',
        title: `${m.machineName} maintenance ${m.maintenanceDueInDays < 0 ? 'overdue' : 'due'}`,
        detail: m.maintenanceDueInDays < 0 ? `${-m.maintenanceDueInDays} days overdue` : `Due in ${m.maintenanceDueInDays} day${m.maintenanceDueInDays === 1 ? '' : 's'}`,
        link: '/machines',
    }));
    const rank = { high: 0, medium: 1, low: 2 };
    alerts.sort((a, b) => rank[a.severity] - rank[b.severity]);

    const totalItems = inventory.totals.items || 1;
    res.json({
        production: {
            latest,
            previous,
            oeeChange: latest && previous ? round2(latest.oee - previous.oee) : null, // percentage points
            rateChange: latest && previous ? pctChange(latest.unitsPerHour, previous.unitsPerHour) : null,
            trend,
            fourteenDay: aggregateOee(productions),
        },
        inventory: {
            healthPct: round2((inventory.totals.healthy / totalItems) * 100),
            ...inventory.totals,
        },
        cost: {
            period: fin?.period || null,
            costPerUnit: fin?.costPerUnit ?? null,
            previousCostPerUnit: finPrev?.costPerUnit ?? null,
            change: fin && finPrev ? pctChange(fin.costPerUnit, finPrev.costPerUnit) : null,
            // Fallback when no finance record exists: average production cost across products, weighted by stock.
            weightedProductCost: round2(
                inventory.products.reduce((s, p) => s + p.unitCost * p.currentStock, 0) /
                (inventory.products.reduce((s, p) => s + p.currentStock, 0) || 1)
            ),
        },
        sales: {
            openOrders: openOrders.length,
            delayedOrders: openOrders.filter((o) => new Date(o.deliveryDate) < today).length,
            openOrderValue: round2(openOrders.reduce((s, o) => s + o.remainingQuantity * o.sellingPrice * (1 + (o.gstRate || 0) / 100), 0)),
            monthRevenue: round2(monthInvoices.reduce((s, i) => s + i.subtotal, 0)),
            receivable,
            payable,
        },
        machines: machineStatus,
        alerts,
    });
};

module.exports = { getDashboardSummary, getInventoryOverview };
