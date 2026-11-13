const mongoose = require('mongoose');
const { PAYMENT_MODES } = require('./constants');

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Payable to a supplier, opened automatically for every stock intake (GRN). */
const PurchaseLedgerSchema = new mongoose.Schema(
    {
        purchaseRef: { type: String, required: true, unique: true }, // GRN number
        supplierId: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier' },
        supplier: {
            name: { type: String, required: true },
            contactPerson: String,
            phone: String,
            email: String,
            gstNumber: String,
        },
        grn: { type: mongoose.Schema.Types.ObjectId, ref: 'RawMaterialStock' },
        supplierInvoiceNumber: String,
        totalAmount: { type: Number, required: true, min: 0 },
        paidPayments: [
            {
                amount: { type: Number, required: true, min: 0.01 },
                transactionId: { type: String, default: '' },
                date: { type: Date, default: Date.now },
                mode: { type: String, enum: PAYMENT_MODES, required: true },
                notes: String,
            },
        ],
        status: { type: String, enum: ['Pending', 'Partially Paid', 'Paid'], default: 'Pending' },
        purchaseDate: { type: Date, default: Date.now },
        dueDate: { type: Date, required: true },
        items: [
            {
                materialCode: String,
                materialName: String,
                quantity: Number,
                unitPrice: Number,
                totalPrice: Number,
            },
        ],
    },
    { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

PurchaseLedgerSchema.virtual('totalPaid').get(function () {
    return r2((this.paidPayments || []).reduce((s, p) => s + p.amount, 0));
});
PurchaseLedgerSchema.virtual('balance').get(function () {
    return r2(this.totalAmount - this.totalPaid);
});
PurchaseLedgerSchema.virtual('paymentStatus').get(function () {
    if (this.balance <= 0.5) return 'Paid';
    if (this.totalPaid > 0) return 'Partially Paid';
    return 'Pending';
});

PurchaseLedgerSchema.pre('save', function (next) {
    this.status = this.paymentStatus;
    next();
});

module.exports = mongoose.model('PurchaseLedger', PurchaseLedgerSchema);
