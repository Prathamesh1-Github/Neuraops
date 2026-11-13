const mongoose = require('mongoose');

/**
 * Tax invoice raised for each delivery against an order.
 *   subtotal    = Σ items.totalPrice (qty × unit price)
 *   tax         = subtotal × taxRate%   (shown as CGST + SGST halves)
 *   totalAmount = subtotal + tax + deliveryCost   (delivery cost is billed on the final invoice)
 */
const InvoiceSchema = new mongoose.Schema(
    {
        invoiceNumber: { type: String, required: true, unique: true },
        order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true },
        salesLedger: { type: mongoose.Schema.Types.ObjectId, ref: 'SalesLedger', required: true },
        customer: { type: mongoose.Schema.Types.ObjectId, ref: 'BusinessCustomer', required: true },
        type: { type: String, enum: ['Partial', 'Final'], required: true },
        items: [
            {
                product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
                quantity: { type: Number, required: true, min: 1 },
                unitPrice: { type: Number, required: true, min: 0 },
                totalPrice: { type: Number, required: true, min: 0 },
            },
        ],
        subtotal: { type: Number, required: true },
        taxRate: { type: Number, default: 18 },
        tax: { type: Number, required: true },
        deliveryCost: { type: Number, default: 0 },
        totalAmount: { type: Number, required: true },
        status: { type: String, enum: ['Draft', 'Issued', 'Paid', 'Cancelled'], default: 'Issued' },
        issueDate: { type: Date, default: Date.now },
        dueDate: { type: Date, required: true },
        notes: String,
        termsAndConditions: String,
    },
    { timestamps: true }
);

InvoiceSchema.pre('validate', function (next) {
    const r = (n) => Math.round(n * 100) / 100;
    this.items.forEach((i) => { i.totalPrice = r(i.quantity * i.unitPrice); });
    this.subtotal = r(this.items.reduce((s, i) => s + i.totalPrice, 0));
    this.tax = r((this.subtotal * (this.taxRate || 0)) / 100);
    this.totalAmount = r(this.subtotal + this.tax + (this.deliveryCost || 0));
    next();
});

module.exports = mongoose.model('Invoice', InvoiceSchema);
