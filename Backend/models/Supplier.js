const mongoose = require('mongoose');
const { PAYMENT_TERMS, TERM_DAYS } = require('./constants');

const SupplierSchema = new mongoose.Schema(
    {
        supplierName: { type: String, required: [true, 'Supplier name is required'], unique: true, trim: true },
        contactPerson: { type: String, required: [true, 'Contact person is required'], trim: true },
        phoneNumber: { type: String, required: [true, 'Phone number is required'], trim: true },
        email: { type: String, required: [true, 'Email is required'], unique: true, trim: true, lowercase: true },
        address: { type: String, required: [true, 'Address is required'], trim: true },
        gstNumber: { type: String, required: [true, 'GST number is required'], unique: true, trim: true, uppercase: true },
        paymentTerms: { type: String, enum: PAYMENT_TERMS, required: [true, 'Payment terms are required'] },
        // Credit days used to compute purchase-ledger due dates (derived from paymentTerms).
        creditDays: { type: Number, default: 30, min: 0 },
        materialsSupplied: [{ type: String, trim: true }],
    },
    { timestamps: true }
);

SupplierSchema.pre('validate', function (next) {
    if (this.paymentTerms in TERM_DAYS) this.creditDays = TERM_DAYS[this.paymentTerms];
    next();
});

module.exports = mongoose.model('Supplier', SupplierSchema);
