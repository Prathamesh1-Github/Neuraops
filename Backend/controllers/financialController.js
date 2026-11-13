const { StatusCodes } = require('http-status-codes');
const SalesLedger = require('../models/SalesLedger');
const PurchaseLedger = require('../models/PurchaseLedger');
const Invoice = require('../models/Invoice');
const Order = require('../models/Order');
const { NotFoundError, BadRequestError } = require('../errors');
const { runInTransaction, round2, startOfDay } = require('../utils/helpers');
const orderFinance = require('../services/orderFinance');

const ORDER_POPULATE = {
    path: 'order',
    populate: [
        { path: 'customerId', select: 'customerName' },
        { path: 'productId', select: 'productName productId' },
    ],
};

const ledgerView = (ledger) => {
    const o = ledger.order;
    return {
        ...ledger.toObject(),
        customerName: ledger.customer?.customerName || o?.customerId?.customerName,
        orderInfo: o && {
            orderNumber: o.orderNumber,
            productName: o.productId?.productName,
            quantityOrdered: o.quantityOrdered,
            quantityDelivered: o.quantityDelivered,
            status: o.status,
            deliveredValue: o.deliveredValue,
            advance: o.advancePayment?.amount || 0,
            totalReceived: ledger.totalReceived,
            totalOrderValue: o.totalOrderValue,
            creditNotes: ledger.totalAdjusted,
            overallBalance: ledger.balance,
            // Positive = customer owes us for goods already delivered; negative = paid ahead of delivery.
            totalIngoOutgo: round2(o.deliveredValue - ledger.totalReceived - ledger.totalAdjusted),
        },
    };
};

// ---- Sales ledger ----
const getAllSalesLedgers = async (req, res) => {
    const ledgers = await SalesLedger.find().populate(ORDER_POPULATE).populate('customer', 'customerName').sort({ createdAt: -1 });
    res.json({ success: true, ledgers: ledgers.map(ledgerView) });
};

const getAllActiveSalesLedgers = async (req, res) => {
    const ledgers = await SalesLedger.find().populate(ORDER_POPULATE).populate('customer', 'customerName').sort({ dueDate: 1 });
    res.json({ success: true, ledgers: ledgers.filter((l) => l.balance > 0.5).map(ledgerView) });
};

const getSingleSalesLedger = async (req, res) => {
    const ledger = await SalesLedger.findById(req.params.id).populate(ORDER_POPULATE).populate('customer', 'customerName');
    if (!ledger) throw new NotFoundError('Sales ledger not found');
    res.json({ success: true, ledger: ledgerView(ledger) });
};

// PUT /financial/sales-ledger/:id  { payment: {...} } — records the payment on the order and the ledger.
const updateSalesLedger = async (req, res) => {
    const ledger = await SalesLedger.findById(req.params.id);
    if (!ledger) throw new NotFoundError('Sales ledger not found');
    const payment = req.body.payment || req.body;
    const { order, ledger: updated } = await runInTransaction((s) => orderFinance.recordPayment(ledger.order, payment, s));
    res.json({ success: true, message: `Payment recorded on ${order.orderNumber}`, ledger: updated, order });
};

// ---- Purchase ledger ----
const getAllPurchaseLedgers = async (req, res) => {
    const ledgers = await PurchaseLedger.find().sort({ dueDate: 1 });
    res.json({ success: true, ledgers });
};

const getSinglePurchaseLedger = async (req, res) => {
    const ledger = await PurchaseLedger.findById(req.params.id).populate('grn');
    if (!ledger) throw new NotFoundError('Purchase ledger not found');
    res.json({ success: true, ledger });
};

// PUT /financial/purchase-ledger/:id  { payment: {...} }
const updatePurchaseLedger = async (req, res) => {
    const ledger = await PurchaseLedger.findById(req.params.id);
    if (!ledger) throw new NotFoundError('Purchase ledger not found');
    const p = req.body.payment || req.body;
    const amount = round2(p.amount);
    if (!(amount > 0)) throw new BadRequestError('Payment amount must be greater than 0');
    if (!p.mode) throw new BadRequestError('Payment mode is required');
    if (amount > ledger.balance + 0.5) throw new BadRequestError(`Payment ₹${amount} is more than the balance ₹${ledger.balance}`);
    ledger.paidPayments.push({ amount, mode: p.mode, transactionId: p.transactionId || '', date: p.date || new Date(), notes: p.notes || '' });
    await ledger.save();
    res.json({ success: true, message: `Payment of ₹${amount} recorded for ${ledger.supplier.name}`, ledger });
};

// Manual purchase ledger creation (e.g. services) — GRNs create these automatically.
const createPurchaseLedger = async (req, res) => {
    const ledger = await PurchaseLedger.create(req.body);
    res.status(StatusCodes.CREATED).json({ success: true, ledger });
};

const createSalesLedger = async () => {
    throw new BadRequestError('Sales ledgers are created automatically with each order');
};

// ---- Invoices ----
const INVOICE_POPULATE = [
    { path: 'order', select: 'orderNumber quantityOrdered quantityDelivered status paymentTerms gstRate' },
    { path: 'customer' },
    { path: 'items.product', select: 'productName productId productSKU' },
];

const getAllInvoices = async (req, res) => {
    const invoices = await Invoice.find().populate(INVOICE_POPULATE).sort({ issueDate: -1, createdAt: -1 });
    res.json({ success: true, invoices });
};

const getSingleInvoice = async (req, res) => {
    const invoice = await Invoice.findById(req.params.id).populate(INVOICE_POPULATE).populate('salesLedger');
    if (!invoice) throw new NotFoundError('Invoice not found');
    res.json({ success: true, invoice });
};

const getInvoicesByOrder = async (req, res) => {
    const invoices = await Invoice.find({ order: req.params.orderId }).populate(INVOICE_POPULATE).sort({ issueDate: 1 });
    res.json({ success: true, invoices });
};

const updateInvoiceStatus = async (req, res) => {
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) throw new NotFoundError('Invoice not found');
    invoice.status = req.body.status;
    await invoice.save();
    res.json({ success: true, invoice });
};

const createInvoice = async () => {
    throw new BadRequestError('Invoices are raised automatically when a delivery is recorded');
};

// ---- Overview for the financial dashboard ----
const getFinancialOverview = async (req, res) => {
    const [sales, purchases, invoices, orders] = await Promise.all([
        SalesLedger.find().populate('customer', 'customerName'),
        PurchaseLedger.find(),
        Invoice.find().lean(),
        Order.find({ status: { $ne: 'Fully Cancelled' } }),
    ]);
    const today = startOfDay();
    const ageBucket = (due) => {
        const days = Math.floor((today - startOfDay(due)) / 86400000);
        if (days <= 0) return 'current';
        if (days <= 30) return '1-30';
        if (days <= 60) return '31-60';
        return '60+';
    };
    const aging = (list) => list.filter((l) => l.balance > 0.5).reduce((a, l) => {
        const b = ageBucket(l.dueDate);
        a[b] = round2((a[b] || 0) + l.balance);
        return a;
    }, { current: 0, '1-30': 0, '31-60': 0, '60+': 0 });

    // Monthly invoiced revenue (ex-GST) and receipts for the last 6 months.
    const months = [];
    for (let i = 5; i >= 0; i--) {
        const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
        months.push({ key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, start: d, end: new Date(d.getFullYear(), d.getMonth() + 1, 1) });
    }
    const inRange = (d, m) => d >= m.start && d < m.end;
    const monthly = months.map((m) => ({
        period: m.key,
        invoiced: round2(invoices.filter((i) => inRange(new Date(i.issueDate), m)).reduce((s, i) => s + i.subtotal, 0)),
        received: round2(sales.flatMap((l) => l.receivedPayments).filter((p) => inRange(new Date(p.date), m)).reduce((s, p) => s + p.amount, 0)),
        paid: round2(purchases.flatMap((l) => l.paidPayments).filter((p) => inRange(new Date(p.date), m)).reduce((s, p) => s + p.amount, 0)),
        purchased: round2(purchases.filter((l) => inRange(new Date(l.purchaseDate), m)).reduce((s, l) => s + l.totalAmount, 0)),
    }));

    const receivable = round2(sales.reduce((s, l) => s + Math.max(l.balance, 0), 0));
    const payable = round2(purchases.reduce((s, l) => s + Math.max(l.balance, 0), 0));
    res.json({
        receivable,
        payable,
        netPosition: round2(receivable - payable),
        overdueReceivable: round2(sales.filter((l) => l.balance > 0.5 && new Date(l.dueDate) < today).reduce((s, l) => s + l.balance, 0)),
        overduePayable: round2(purchases.filter((l) => l.balance > 0.5 && new Date(l.dueDate) < today).reduce((s, l) => s + l.balance, 0)),
        totalInvoiced: round2(invoices.reduce((s, i) => s + i.totalAmount, 0)),
        invoiceCount: invoices.length,
        openOrderValue: round2(orders.filter((o) => o.status === 'In Progress').reduce((s, o) => s + o.totalOrderValue, 0)),
        receivableAging: aging(sales),
        payableAging: aging(purchases),
        monthly,
        topDebtors: sales.filter((l) => l.balance > 0.5).sort((a, b) => b.balance - a.balance).slice(0, 5)
            .map((l) => ({ ledgerId: l._id, customerName: l.customer?.customerName, balance: l.balance, dueDate: l.dueDate })),
    });
};

module.exports = {
    createSalesLedger,
    updateSalesLedger,
    getAllSalesLedgers,
    getSingleSalesLedger,
    getAllActiveSalesLedgers,
    createPurchaseLedger,
    updatePurchaseLedger,
    getAllPurchaseLedgers,
    getSinglePurchaseLedger,
    createInvoice,
    getAllInvoices,
    getSingleInvoice,
    getInvoicesByOrder,
    updateInvoiceStatus,
    getFinancialOverview,
};
