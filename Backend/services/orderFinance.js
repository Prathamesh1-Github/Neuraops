const Order = require('../models/Order');
const SalesLedger = require('../models/SalesLedger');
const Invoice = require('../models/Invoice');
const Product = require('../models/Product');
const PackagingRawMaterial = require('../models/PackagingRawMaterial');
const BusinessCustomer = require('../models/BusinessCustomer');
const { BadRequestError, NotFoundError } = require('../errors');
const { nextNumber, addDays, round2 } = require('../utils/helpers');

/** Keep ledger totals equal to the order's value. */
async function syncLedger(order, session) {
    const ledger = await SalesLedger.findById(order.salesLedger).session(session);
    if (!ledger) return null;
    ledger.totalAmount = order.totalOrderValue;
    ledger.dueDate = order.paymentDueDate || ledger.dueDate;
    await ledger.save({ session });
    return ledger;
}

async function markInvoicesPaidIfSettled(order, session) {
    if (order.pendingAmount <= 0.5) {
        await Invoice.updateMany({ order: order._id, status: 'Issued' }, { status: 'Paid' }, { session });
    }
}

async function createOrder(data, session) {
    const [customer, product] = await Promise.all([
        BusinessCustomer.findById(data.customerId).session(session),
        Product.findById(data.productId).session(session),
    ]);
    if (!customer) throw new BadRequestError('Selected customer does not exist');
    if (!product) throw new BadRequestError('Selected product does not exist');

    const year = new Date(data.orderDate || Date.now()).getFullYear();
    const orderNumber = await nextNumber(Order, 'orderNumber', `SO-${year}-`, 4, session);

    const advance = data.advancePayment && Number(data.advancePayment.amount) > 0 ? data.advancePayment : undefined;
    const order = new Order({
        ...data,
        orderNumber,
        quantityDelivered: 0,
        deliveries: [],
        payments: [],
        creditNotes: [],
        advancePayment: advance ? { ...advance, date: advance.date || new Date() } : { amount: 0 },
    });
    // Default the credit period to the customer's agreed terms when the form didn't set one.
    if (data.paymentTerms?.creditPeriod === undefined || data.paymentTerms?.creditPeriod === null || data.paymentTerms?.creditPeriod === '') {
        order.paymentTerms.creditPeriod = customer.creditDays || 0;
    }
    await order.validate();

    const ledger = new SalesLedger({
        order: order._id,
        customer: order.customerId,
        totalAmount: order.totalOrderValue,
        dueDate: order.paymentDueDate,
        receivedPayments: advance
            ? [{ amount: advance.amount, transactionId: advance.transactionId || '', date: advance.date || new Date(), mode: advance.mode, notes: 'Advance payment' }]
            : [],
    });
    order.salesLedger = ledger._id;
    await ledger.save({ session });
    await order.save({ session });
    return { order, ledger };
}

async function recordPayment(orderId, payment, session) {
    const order = await Order.findById(orderId).session(session);
    if (!order) throw new NotFoundError('Order not found');
    const amount = round2(payment.amount);
    if (!(amount > 0)) throw new BadRequestError('Payment amount must be greater than 0');
    if (!payment.mode) throw new BadRequestError('Payment mode is required');
    if (amount > order.pendingAmount + 0.5) {
        throw new BadRequestError(`Payment ₹${amount} is more than the pending amount ₹${order.pendingAmount} on ${order.orderNumber}`);
    }
    const entry = {
        amount,
        date: payment.date || new Date(),
        transactionId: payment.transactionId || '',
        mode: payment.mode,
        notes: payment.notes || '',
    };
    order.payments.push(entry);
    await order.save({ session });

    const ledger = await SalesLedger.findById(order.salesLedger).session(session);
    if (ledger) {
        ledger.receivedPayments.push(entry);
        await ledger.save({ session });
    }
    await markInvoicesPaidIfSettled(order, session);
    return { order, ledger };
}

async function addCreditNote(orderId, note, session) {
    const order = await Order.findById(orderId).session(session);
    if (!order) throw new NotFoundError('Order not found');
    const amount = round2(note.amount);
    if (!(amount > 0)) throw new BadRequestError('Credit note amount must be greater than 0');
    if (!note.reason) throw new BadRequestError('Credit note reason is required');
    if (amount > order.pendingAmount + 0.5) {
        throw new BadRequestError(`Credit note ₹${amount} is more than the pending amount ₹${order.pendingAmount}`);
    }
    order.creditNotes.push({ amount, reason: note.reason, notes: note.notes || '', status: note.status || 'Adjusted', date: note.date || new Date() });
    await order.save({ session });

    const ledger = await SalesLedger.findById(order.salesLedger).session(session);
    if (ledger) {
        ledger.adjustments.push({ amount, reason: note.reason, notes: note.notes || '', date: note.date || new Date() });
        await ledger.save({ session });
    }
    await markInvoicesPaidIfSettled(order, session);
    return { order, ledger };
}

/**
 * Deliver `quantity` units against an order:
 * checks stock, reduces finished-goods and packaging stock, raises an invoice.
 */
async function deliver(orderId, quantity, session, date = new Date()) {
    const qty = Math.floor(Number(quantity));
    const order = await Order.findById(orderId).session(session);
    if (!order) throw new NotFoundError('Order not found');
    if (order.status !== 'In Progress') throw new BadRequestError(`${order.orderNumber} is ${order.status.toLowerCase()} and cannot be delivered`);
    if (!(qty > 0)) throw new BadRequestError('Delivery quantity must be at least 1');
    if (qty > order.remainingQuantity) {
        throw new BadRequestError(`${order.orderNumber}: only ${order.remainingQuantity} units remain to deliver`);
    }

    const product = await Product.findById(order.productId).session(session);
    if (!product) throw new BadRequestError('The product on this order no longer exists');
    if (product.currentStock < qty) {
        throw new BadRequestError(`${order.orderNumber}: not enough ${product.productName} in stock (${product.currentStock} available, ${qty} needed)`);
    }

    // Packaging: whole packages per delivery (e.g. 2,000 preforms per carton → 5,000 units uses 3 cartons).
    const packaging = await PackagingRawMaterial.find({ 'productsUsedFor.productId': order.productId }).session(session);
    for (const mat of packaging) {
        const map = mat.productsUsedFor.find((p) => String(p.productId) === String(order.productId));
        const needed = Math.ceil(qty / map.unitsPerPackage);
        if (mat.currentStockLevel < needed) {
            throw new BadRequestError(`${order.orderNumber}: not enough ${mat.rawMaterialName} (${mat.currentStockLevel} available, ${needed} needed). Record a stock intake first.`);
        }
        mat.currentStockLevel = round2(mat.currentStockLevel - needed);
        await mat.save({ session });
    }

    product.currentStock -= qty;
    await product.save({ session });

    const isFinal = qty === order.remainingQuantity;
    const year = new Date(date).getFullYear();
    const invoiceNumber = await nextNumber(Invoice, 'invoiceNumber', `INV-${year}-`, 4, session);
    const invoice = new Invoice({
        invoiceNumber,
        order: order._id,
        salesLedger: order.salesLedger,
        customer: order.customerId,
        type: isFinal ? 'Final' : 'Partial',
        items: [{ product: order.productId, quantity: qty, unitPrice: order.sellingPrice, totalPrice: qty * order.sellingPrice }],
        subtotal: 0,
        tax: 0,
        totalAmount: 0,
        taxRate: order.gstRate,
        deliveryCost: isFinal ? order.deliveryCost : 0,
        issueDate: date,
        dueDate: addDays(date, order.paymentTerms?.creditPeriod || 0),
    });
    await invoice.save({ session });

    order.quantityDelivered += qty;
    order.deliveries.push({ date, quantity: qty, invoice: invoice._id });
    if (isFinal) order.orderCompletionDate = date;
    await order.save({ session });
    await syncLedger(order, session);
    await markInvoicesPaidIfSettled(order, session);
    return { order, invoice };
}

/** Cancel the undelivered part of an order and credit its value back to the customer. */
async function cancel(orderId, notes, session) {
    const order = await Order.findById(orderId).session(session);
    if (!order) throw new NotFoundError('Order not found');
    if (order.status !== 'In Progress') throw new BadRequestError(`${order.orderNumber} is already ${order.status.toLowerCase()}`);

    const undelivered = order.remainingQuantity;
    const credit = round2(undelivered * order.sellingPrice * (1 + (order.gstRate || 0) / 100) + (order.deliveryCost || 0));
    order.status = order.quantityDelivered > 0 ? 'Partially Cancelled' : 'Fully Cancelled';
    order.remainingQuantity = 0;
    order.orderCompletionDate = new Date();
    if (credit > 0) {
        order.creditNotes.push({ amount: credit, reason: 'Cancellation', status: 'Adjusted', notes: notes || `Cancelled ${undelivered} undelivered units` });
    }
    await order.save({ session });
    const ledger = await SalesLedger.findById(order.salesLedger).session(session);
    if (ledger && credit > 0) {
        ledger.adjustments.push({ amount: credit, reason: 'Cancellation', notes: notes || '' });
        await ledger.save({ session });
    }
    return { order };
}

module.exports = { createOrder, recordPayment, addCreditNote, deliver, cancel, syncLedger };
