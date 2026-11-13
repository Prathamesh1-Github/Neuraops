const mongoose = require('mongoose');
const { PAYMENT_TERMS, TERM_DAYS } = require('./constants');

const BusinessCustomerSchema = new mongoose.Schema(
    {
        customerName: { type: String, required: [true, 'Customer name is required'], trim: true },
        contactPerson: { type: String, required: [true, 'Contact person is required'], trim: true },
        phoneNumber: { type: String, required: [true, 'Phone number is required'], unique: true, trim: true },
        email: { type: String, required: [true, 'Email is required'], unique: true, trim: true, lowercase: true },
        companyAddress: { type: String, required: [true, 'Company address is required'], trim: true },
        gstNumber: { type: String, required: [true, 'GST number is required'], unique: true, trim: true, uppercase: true },
        // FSSAI / CIN are only relevant for some customers (e.g. beverage bottlers), so they are optional.
        fssaiNumber: { type: String, trim: true, unique: true, sparse: true, set: (v) => v || undefined },
        cinNumber: { type: String, trim: true, uppercase: true, unique: true, sparse: true, set: (v) => v || undefined },
        preferredPaymentTerms: { type: String, enum: PAYMENT_TERMS, required: [true, 'Payment terms are required'] },
        creditOfPayment: {
            type: String,
            enum: ['In Advance', 'Within 15 Days', 'Within 30 Days', 'Within 45 Days', 'Within 60 Days', 'Custom'],
            required: [true, 'Credit of payment is required'],
        },
        // Credit period in days, derived from the payment terms; used as the default for new orders.
        creditDays: { type: Number, default: 30, min: 0 },
        orderFrequency: {
            type: String,
            enum: ['Weekly', 'Fortnightly', 'Monthly', 'Quarterly', 'Yearly'],
            required: [true, 'Order frequency is required'],
        },
        productsOrdered: [
            {
                productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
                productName: String,
                averageQuantity: { type: Number, min: 0 },
            },
        ],
    },
    { timestamps: true }
);

BusinessCustomerSchema.pre('validate', function (next) {
    if (this.preferredPaymentTerms in TERM_DAYS) this.creditDays = TERM_DAYS[this.preferredPaymentTerms];
    next();
});

module.exports = mongoose.model('BusinessCustomer', BusinessCustomerSchema);
