const mongoose = require('mongoose');
const { PAYMENT_MODES } = require('./constants');

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Sales order.
 *   subtotal          = quantityOrdered × sellingPrice
 *   taxAmount         = subtotal × gstRate%
 *   totalOrderValue   = subtotal + taxAmount + deliveryCost      (this is what the customer owes)
 *   totalPaidAmount   = advance + all later payments
 *   totalCredits      = sum of credit notes
 *   pendingAmount     = totalOrderValue − totalPaidAmount − totalCredits
 */
const orderSchema = new mongoose.Schema(
    {
        orderNumber: { type: String, unique: true },
        customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'BusinessCustomer', required: [true, 'Customer is required'] },
        productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: [true, 'Product is required'] },
        salesLedger: { type: mongoose.Schema.Types.ObjectId, ref: 'SalesLedger' },

        quantityOrdered: { type: Number, required: [true, 'Quantity is required'], min: [1, 'Quantity must be at least 1'] },
        quantityDelivered: { type: Number, default: 0, min: 0 },
        remainingQuantity: { type: Number, default: 0, min: 0 },
        orderDate: { type: Date, default: Date.now },
        deliveryDate: { type: Date, required: [true, 'Delivery date is required'] },
        sellingPrice: { type: Number, required: [true, 'Selling price is required'], min: [0.01, 'Selling price must be greater than 0'] },
        gstRate: { type: Number, min: 0, max: 28, default: 18 },
        deliveryCost: { type: Number, default: 0, min: 0 },
        orderCompletionDate: { type: Date },
        status: {
            type: String,
            enum: ['In Progress', 'Completed', 'Partially Cancelled', 'Fully Cancelled'],
            default: 'In Progress',
        },
        deliveries: [
            {
                date: { type: Date, default: Date.now },
                quantity: { type: Number, required: true, min: 1 },
                invoice: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice' },
            },
        ],
        advancePayment: {
            amount: { type: Number, default: 0, min: 0 },
            date: { type: Date },
            transactionId: String,
            mode: { type: String, enum: PAYMENT_MODES },
        },
        payments: [
            {
                amount: { type: Number, required: true, min: [0.01, 'Payment must be greater than 0'] },
                date: { type: Date, required: true, default: Date.now },
                transactionId: String,
                mode: { type: String, enum: PAYMENT_MODES, required: true },
                notes: String,
            },
        ],
        creditNotes: [
            {
                amount: { type: Number, required: true, min: [0.01, 'Credit note must be greater than 0'] },
                reason: { type: String, enum: ['Cancellation', 'Return', 'Rate Difference', 'Quality Issue'], required: true },
                adjustmentOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
                date: { type: Date, default: Date.now },
                status: { type: String, enum: ['Pending', 'Adjusted', 'Refunded'], default: 'Adjusted' },
                notes: String,
            },
        ],
        financialStatus: {
            type: String,
            enum: ['Pending', 'Advance Received', 'Partially Paid', 'Fully Paid', 'Overdue', 'Credit Note Pending'],
            default: 'Pending',
        },
        paymentTerms: {
            creditPeriod: { type: Number, default: 0, min: 0 }, // days after delivery
            advanceRequired: { type: Boolean, default: false },
            advancePercentage: { type: Number, default: 0, min: 0, max: 100 },
        },
        notes: { type: String, trim: true },
    },
    { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

orderSchema.virtual('subtotal').get(function () {
    return r2(this.quantityOrdered * this.sellingPrice);
});
orderSchema.virtual('taxAmount').get(function () {
    return r2((this.subtotal * (this.gstRate || 0)) / 100);
});
orderSchema.virtual('totalOrderValue').get(function () {
    return r2(this.subtotal + this.taxAmount + (this.deliveryCost || 0));
});
orderSchema.virtual('totalPaidAmount').get(function () {
    const regular = (this.payments || []).reduce((s, p) => s + p.amount, 0);
    return r2((this.advancePayment?.amount || 0) + regular);
});
orderSchema.virtual('totalCredits').get(function () {
    return r2((this.creditNotes || []).reduce((s, n) => s + (n.status === 'Refunded' ? 0 : n.amount), 0));
});
orderSchema.virtual('pendingAmount').get(function () {
    return r2(this.totalOrderValue - this.totalPaidAmount - this.totalCredits);
});
orderSchema.virtual('deliveredValue').get(function () {
    return r2(this.quantityDelivered * this.sellingPrice * (1 + (this.gstRate || 0) / 100));
});
// Payment is due creditPeriod days after the order is completed (or the promised delivery date).
orderSchema.virtual('paymentDueDate').get(function () {
    const base = this.orderCompletionDate || this.deliveryDate;
    if (!base) return null;
    const d = new Date(base);
    d.setDate(d.getDate() + (this.paymentTerms?.creditPeriod || 0));
    return d;
});
orderSchema.virtual('isDeliveryOverdue').get(function () {
    return this.status === 'In Progress' && this.deliveryDate && new Date(this.deliveryDate) < new Date(new Date().setHours(0, 0, 0, 0));
});

orderSchema.methods.computeFinancialStatus = function () {
    const pending = this.pendingAmount;
    const regularPaid = (this.payments || []).reduce((s, p) => s + p.amount, 0);
    if (pending <= 0.5) return 'Fully Paid';
    const due = this.paymentDueDate;
    if (this.quantityDelivered > 0 && due && new Date() > due) return 'Overdue';
    if ((this.creditNotes || []).some((n) => n.status === 'Pending')) return 'Credit Note Pending';
    if (regularPaid > 0) return 'Partially Paid';
    if ((this.advancePayment?.amount || 0) > 0) return 'Advance Received';
    return 'Pending';
};

orderSchema.pre('validate', function (next) {
    if (this.quantityDelivered > this.quantityOrdered) {
        this.invalidate('quantityDelivered', 'Delivered quantity cannot exceed ordered quantity');
    }
    if (!['Partially Cancelled', 'Fully Cancelled'].includes(this.status)) {
        this.remainingQuantity = Math.max(this.quantityOrdered - this.quantityDelivered, 0);
        if (this.remainingQuantity === 0) {
            this.status = 'Completed';
            if (!this.orderCompletionDate) this.orderCompletionDate = new Date();
        } else {
            this.status = 'In Progress';
        }
    }
    if (this.advancePayment?.amount > this.totalOrderValue) {
        this.invalidate('advancePayment.amount', 'Advance cannot exceed the order value');
    }
    this.financialStatus = this.computeFinancialStatus();
    next();
});

orderSchema.index({ status: 1, orderDate: -1 });

module.exports = mongoose.model('Order', orderSchema);
