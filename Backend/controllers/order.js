const { StatusCodes } = require('http-status-codes');
const Order = require('../models/Order');
const Invoice = require('../models/Invoice');
const BusinessCustomer = require('../models/BusinessCustomer');
const { NotFoundError, BadRequestError } = require('../errors');
const { runInTransaction, startOfDay, addDays, round2 } = require('../utils/helpers');
const orderFinance = require('../services/orderFinance');

const POPULATE = [
    { path: 'customerId', select: 'customerName contactPerson phoneNumber email gstNumber companyAddress' },
    { path: 'productId', select: 'productName productId productSKU currentStock totalProductionCost' },
];

const findOrders = (filter) => Order.find(filter).populate(POPULATE).sort({ orderDate: -1, createdAt: -1 });

const createOrder = async (req, res) => {
    const { order, ledger } = await runInTransaction((session) => orderFinance.createOrder(req.body, session));
    res.status(StatusCodes.CREATED).json({ success: true, message: `Order ${order.orderNumber} created`, order, ledger });
};

const getAllOrders = async (req, res) => res.json({ orders: await findOrders({}) });
const getInProgressOrders = async (req, res) => res.json({ orders: await findOrders({ status: 'In Progress' }) });
const getCompletedOrders = async (req, res) =>
    res.json({ orders: await findOrders({ status: { $in: ['Completed', 'Partially Cancelled', 'Fully Cancelled'] } }) });

const getOrderById = async (req, res) => {
    const order = await Order.findById(req.params.id).populate(POPULATE).populate('salesLedger');
    if (!order) throw new NotFoundError('Order not found');
    const invoices = await Invoice.find({ order: order._id }).sort({ issueDate: 1 });
    res.json({ order, invoices });
};

// PUT /orders/deliver/:id  { quantityDelivered }
const deliverOrder = async (req, res) => {
    const qty = req.body.quantityDelivered ?? req.body.quantity;
    const { order, invoice } = await runInTransaction((s) => orderFinance.deliver(req.params.id, qty, s));
    res.json({ message: `Delivered ${qty} units — invoice ${invoice.invoiceNumber} raised`, order, invoice });
};

// PUT /orders/complete/:id — deliver everything that remains.
const completeOrder = async (req, res) => {
    const existing = await Order.findById(req.params.id);
    if (!existing) throw new NotFoundError('Order not found');
    const { order, invoice } = await runInTransaction((s) => orderFinance.deliver(req.params.id, existing.remainingQuantity, s));
    res.json({ message: `Order completed — invoice ${invoice.invoiceNumber} raised`, order });
};

// PUT /orders/cancel/:id  { notes }
const cancelOrder = async (req, res) => {
    const { order } = await runInTransaction((s) => orderFinance.cancel(req.params.id, req.body?.notes, s));
    res.json({ message: `Order ${order.orderNumber} ${order.status.toLowerCase()}`, order });
};

// POST /orders/:id/payments  { amount, mode, transactionId, date, notes }
const addPayment = async (req, res) => {
    const { order } = await runInTransaction((s) => orderFinance.recordPayment(req.params.id, req.body, s));
    res.status(StatusCodes.CREATED).json({ message: `Payment recorded on ${order.orderNumber}`, order });
};

// POST /orders/:id/credit-notes  { amount, reason, notes }
const addCreditNote = async (req, res) => {
    const { order } = await runInTransaction((s) => orderFinance.addCreditNote(req.params.id, req.body, s));
    res.status(StatusCodes.CREATED).json({ message: `Credit note added to ${order.orderNumber}`, order });
};

/**
 * PUT /orders/bulk-deliver
 * { updates: [{ id, quantityDelivered?, payment?: {amount, mode, transactionId}, creditNote?: {amount, reason} }] }
 * Everything is applied in one transaction: if any line fails, nothing is saved.
 */
const bulkDeliverOrders = async (req, res) => {
    const updates = Array.isArray(req.body?.updates) ? req.body.updates : [];
    if (!updates.length) throw new BadRequestError('Nothing to update');
    const summary = await runInTransaction(async (session) => {
        const out = { deliveries: 0, invoices: [], payments: 0, creditNotes: 0 };
        for (const u of updates) {
            const qty = Number(u.quantityDelivered) || 0;
            if (qty > 0) {
                const { invoice } = await orderFinance.deliver(u.id, qty, session);
                out.deliveries += 1;
                out.invoices.push(invoice.invoiceNumber);
            }
            if (u.payment && Number(u.payment.amount) > 0) {
                await orderFinance.recordPayment(u.id, u.payment, session);
                out.payments += 1;
            }
            if (u.creditNote && Number(u.creditNote.amount) > 0) {
                await orderFinance.addCreditNote(u.id, u.creditNote, session);
                out.creditNotes += 1;
            }
        }
        return out;
    });
    const parts = [];
    if (summary.deliveries) parts.push(`${summary.deliveries} deliver${summary.deliveries === 1 ? 'y' : 'ies'} (${summary.invoices.join(', ')})`);
    if (summary.payments) parts.push(`${summary.payments} payment${summary.payments === 1 ? '' : 's'}`);
    if (summary.creditNotes) parts.push(`${summary.creditNotes} credit note${summary.creditNotes === 1 ? '' : 's'}`);
    res.json({ success: true, message: parts.length ? `Saved ${parts.join(', ')}` : 'Nothing to save', summary });
};

const monthRange = () => {
    const now = new Date();
    return { start: new Date(now.getFullYear(), now.getMonth(), 1), end: new Date(now.getFullYear(), now.getMonth() + 1, 1) };
};

// GET /orders/orders-by-product — this month, revenue-weighted average price.
const getOrdersByProductCurrentMonth = async (req, res) => {
    const { start, end } = monthRange();
    const orders = await Order.aggregate([
        { $match: { orderDate: { $gte: start, $lt: end }, status: { $ne: 'Fully Cancelled' } } },
        { $group: { _id: '$productId', totalOrders: { $sum: 1 }, totalQuantity: { $sum: '$quantityOrdered' }, totalRevenue: { $sum: { $multiply: ['$quantityOrdered', '$sellingPrice'] } } } },
        { $lookup: { from: 'products', localField: '_id', foreignField: '_id', as: 'p' } },
        { $unwind: '$p' },
        { $project: {
            _id: 0, productId: '$_id', productName: '$p.productName', totalOrders: 1, totalQuantity: 1,
            totalRevenue: { $round: ['$totalRevenue', 2] },
            sellingPrice: { $round: [{ $divide: ['$totalRevenue', '$totalQuantity'] }, 4] },
            totalProductionCost: '$p.totalProductionCost',
        } },
        { $sort: { totalRevenue: -1 } },
    ]);
    res.json({ orders });
};

// GET /orders/orders-by-customer — this month.
const getOrdersByCustomerCurrentMonth = async (req, res) => {
    const { start, end } = monthRange();
    const orders = await Order.aggregate([
        { $match: { orderDate: { $gte: start, $lt: end }, status: { $ne: 'Fully Cancelled' } } },
        { $group: { _id: { customerId: '$customerId', productId: '$productId' }, totalOrders: { $sum: 1 }, totalQuantity: { $sum: '$quantityOrdered' }, totalRevenue: { $sum: { $multiply: ['$quantityOrdered', '$sellingPrice'] } } } },
        { $lookup: { from: 'businesscustomers', localField: '_id.customerId', foreignField: '_id', as: 'c' } },
        { $unwind: '$c' },
        { $lookup: { from: 'products', localField: '_id.productId', foreignField: '_id', as: 'p' } },
        { $unwind: '$p' },
        { $project: {
            _id: 0, customerId: '$_id.customerId', customerName: '$c.customerName', productId: '$_id.productId', productName: '$p.productName',
            totalOrders: 1, totalQuantity: 1, totalRevenue: { $round: ['$totalRevenue', 2] },
            sellingPrice: { $round: [{ $divide: ['$totalRevenue', '$totalQuantity'] }, 4] },
            totalProductionCost: '$p.totalProductionCost',
        } },
        { $sort: { totalRevenue: -1 } },
    ]);
    res.json({ orders });
};

// GET /orders/status-metrics
const getOrderStatusMetrics = async (req, res) => {
    const all = await Order.find().lean({ virtuals: false });
    const ordersByStatus = ['In Progress', 'Completed', 'Partially Cancelled', 'Fully Cancelled'].map((s) => ({
        _id: s, count: all.filter((o) => o.status === s).length,
    }));
    const open = all.filter((o) => o.status === 'In Progress');
    const avgProcessingTime = open.length
        ? open.reduce((s, o) => s + (Date.now() - new Date(o.orderDate)) / 86400000, 0) / open.length : 0;
    const today = startOfDay();
    const todayCount = all.filter((o) => new Date(o.orderDate) >= today).length;
    const yesterdayCount = all.filter((o) => new Date(o.orderDate) >= addDays(today, -1) && new Date(o.orderDate) < today).length;
    const percentageChange = yesterdayCount ? ((todayCount - yesterdayCount) / yesterdayCount) * 100 : 0;
    res.json({ ordersByStatus, metrics: { avgProcessingTime: avgProcessingTime.toFixed(1), percentageChange: percentageChange.toFixed(1), todayCount, yesterdayCount } });
};

// GET /orders/in-progress-metrics
const getInProgressOrderMetrics = async (req, res) => {
    const open = await Order.find({ status: 'In Progress' });
    const today = startOfDay();
    const totalValue = open.reduce((s, o) => s + o.remainingQuantity * o.sellingPrice * (1 + (o.gstRate || 0) / 100), 0);
    const delayedOrders = open.filter((o) => new Date(o.deliveryDate) < today).length;
    res.json({ totalOrders: open.length, totalValue: round2(totalValue), delayedOrders, onTimeDeliveries: open.length - delayedOrders });
};

// GET /orders/customer-insights — uses each order's own price (not the product list price).
const getCustomerInsights = async (req, res) => {
    const since = addDays(new Date(), -30);
    const orders = await Order.find({ status: { $ne: 'Fully Cancelled' } }).populate('customerId', 'customerName');
    const active = new Set(orders.filter((o) => o.orderDate >= since).map((o) => String(o.customerId?._id)));
    const byCustomer = {};
    for (const o of orders) {
        if (!o.customerId) continue;
        const k = String(o.customerId._id);
        byCustomer[k] ||= { _id: k, customerName: o.customerId.customerName, totalOrders: 0, totalQuantity: 0, totalValue: 0 };
        byCustomer[k].totalOrders += 1;
        byCustomer[k].totalQuantity += o.quantityOrdered;
        byCustomer[k].totalValue = round2(byCustomer[k].totalValue + o.totalOrderValue);
    }
    const topCustomers = Object.values(byCustomer).sort((a, b) => b.totalValue - a.totalValue).slice(0, 5);
    const n = orders.length;
    res.json({
        activeCustomers: active.size,
        totalCustomers: await BusinessCustomer.countDocuments(),
        avgOrderQuantity: n ? Math.round(orders.reduce((s, o) => s + o.quantityOrdered, 0) / n) : 0,
        avgOrderValue: n ? round2(orders.reduce((s, o) => s + o.totalOrderValue, 0) / n) : 0,
        topCustomers,
    });
};

// GET /orders/sales-pipeline — value by status, using order prices incl. GST.
const getSalesPipeline = async (req, res) => {
    const orders = await Order.find();
    const by = {};
    for (const o of orders) {
        by[o.status] ||= { _id: o.status, count: 0, totalQuantity: 0, totalValue: 0 };
        by[o.status].count += 1;
        by[o.status].totalQuantity += o.quantityOrdered;
        by[o.status].totalValue = round2(by[o.status].totalValue + o.totalOrderValue);
    }
    const pipelineMetrics = Object.values(by);
    const open = orders.filter((o) => o.status === 'In Progress');
    res.json({
        pipelineMetrics,
        totalPipelineValue: round2(pipelineMetrics.reduce((s, m) => s + m.totalValue, 0)),
        openValue: round2(open.reduce((s, o) => s + o.remainingQuantity * o.sellingPrice * (1 + (o.gstRate || 0) / 100), 0)),
    });
};

module.exports = {
    createOrder,
    getAllOrders,
    getInProgressOrders,
    getCompletedOrders,
    getOrderById,
    deliverOrder,
    completeOrder,
    cancelOrder,
    addPayment,
    addCreditNote,
    bulkDeliverOrders,
    getOrdersByProductCurrentMonth,
    getOrdersByCustomerCurrentMonth,
    getOrderStatusMetrics,
    getInProgressOrderMetrics,
    getCustomerInsights,
    getSalesPipeline,
};
