const Order = require('../models/Order');
const BusinessCustomer = require('../models/BusinessCustomer');
const { NotFoundError } = require('../errors');
const { addDays, round2 } = require('../utils/helpers');

// GET /customer-insights/churn
//   churning   = customers with no order in the last 60 days
//   increasing / decreasing = customers whose last-30-day quantity is above / below the 30 days before
const getChurnData = async (req, res) => {
    const now = new Date();
    const d30 = addDays(now, -30);
    const d60 = addDays(now, -60);
    const [customers, orders] = await Promise.all([
        BusinessCustomer.find().lean(),
        Order.find({ orderDate: { $gte: d60 }, status: { $ne: 'Fully Cancelled' } }).lean(),
    ]);
    const current = {};
    const prior = {};
    for (const o of orders) {
        const k = String(o.customerId);
        if (o.orderDate >= d30) current[k] = (current[k] || 0) + o.quantityOrdered;
        else prior[k] = (prior[k] || 0) + o.quantityOrdered;
    }
    const active = new Set(orders.map((o) => String(o.customerId)));
    let increasingVolume = 0;
    let decreasingVolume = 0;
    for (const c of customers) {
        const k = String(c._id);
        const cur = current[k] || 0;
        const pre = prior[k] || 0;
        if (cur > pre) increasingVolume++;
        else if (cur < pre) decreasingVolume++;
    }
    const churningCustomers = customers.filter((c) => !active.has(String(c._id)));
    res.json({
        totalCustomers: customers.length,
        churningCustomers: churningCustomers.length,
        churningList: churningCustomers.map((c) => ({ _id: c._id, customerName: c.customerName })),
        increasingVolume,
        decreasingVolume,
        retentionRate: customers.length ? round2(((customers.length - churningCustomers.length) / customers.length) * 100) : 0,
    });
};

const getCustomerById = async (req, res) => {
    const customer = await BusinessCustomer.findById(req.params.id);
    if (!customer) throw new NotFoundError('Customer not found');
    res.json(customer);
};

const getCustomerOrders = async (req, res) => {
    const orders = await Order.find({ customerId: req.params.id })
        .sort({ orderDate: -1 })
        .populate('productId', 'productName sellingPrice');
    res.json(orders);
};

module.exports = { getChurnData, getCustomerById, getCustomerOrders };
