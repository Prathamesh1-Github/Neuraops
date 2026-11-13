const mongoose = require('mongoose');
const { PAYMENT_MODES } = require('./constants');

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/**
 * Receivable for one order. Kept in sync with the Order by services/orderFinance.js:
 *   totalAmount  = order.totalOrderValue
 *   balance      = totalAmount − receivedPayments − adjustments (credit notes)
 */
const SalesLedgerSchema = new mongoose.Schema(
    {
        order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true },
        customer: { type: mongoose.Schema.Types.ObjectId, ref: 'BusinessCustomer', required: true },
        totalAmount: { type: Number, required: true, min: 0 },
        receivedPayments: [
            {
                amount: { type: Number, required: true, min: 0.01 },
                transactionId: { type: String, default: '' },
                date: { type: Date, default: Date.now },
                mode: { type: String, enum: PAYMENT_MODES, required: true },
                notes: String,
            },
        ],
        adjustments: [
            {
                amount: { type: Number, required: true, min: 0.01 },
                reason: String,
                date: { type: Date, default: Date.now },
                notes: String,
            },
        ],
        status: { type: String, enum: ['Pending', 'Partially Paid', 'Paid'], default: 'Pending' },
        dueDate: { type: Date, required: true },
    },
    { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

SalesLedgerSchema.virtual('totalReceived').get(function () {
    return r2((this.receivedPayments || []).reduce((s, p) => s + p.amount, 0));
});
SalesLedgerSchema.virtual('totalAdjusted').get(function () {
    return r2((this.adjustments || []).reduce((s, a) => s + a.amount, 0));
});
SalesLedgerSchema.virtual('balance').get(function () {
    return r2(this.totalAmount - this.totalReceived - this.totalAdjusted);
});
SalesLedgerSchema.virtual('paymentStatus').get(function () {
    if (this.balance <= 0.5) return 'Paid';
    if (this.totalReceived + this.totalAdjusted > 0) return 'Partially Paid';
    return 'Pending';
});

SalesLedgerSchema.pre('save', function (next) {
    this.status = this.paymentStatus;
    next();
});

module.exports = mongoose.model('SalesLedger', SalesLedgerSchema);
