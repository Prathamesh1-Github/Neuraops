const mongoose = require('mongoose');
const { UOMS } = require('./constants');

/**
 * Goods Received Note (stock intake). Saving one (via the controller) increases the material's
 * stock, updates its last purchase price and opens a payable in the purchase ledger.
 */
const RawMaterialStockSchema = new mongoose.Schema(
    {
        grnNumber: { type: String, unique: true },
        materialType: { type: String, enum: ['raw', 'packaging'], default: 'raw' },
        rawMaterialId: { type: String, required: [true, 'Material is required'], uppercase: true, trim: true }, // material code
        materialName: { type: String, trim: true },
        batchNumber: { type: String, required: [true, 'Batch number is required'], trim: true },
        dateReceived: { type: Date, required: [true, 'Date received is required'] },
        expiryDate: { type: Date },
        quantityReceived: { type: Number, required: [true, 'Quantity is required'], min: [0.001, 'Quantity must be greater than 0'] },
        unitOfMeasurement: { type: String, enum: UOMS, required: [true, 'Unit is required'] },
        pricePerUnit: { type: Number, required: [true, 'Price is required'], min: [0, 'Price cannot be negative'] },
        gstRate: { type: Number, min: 0, max: 28, default: 18 }, // %
        totalCost: { type: Number, default: 0 }, // qty × price (ex-GST) — calculated
        taxAmount: { type: Number, default: 0 }, // calculated
        grandTotal: { type: Number, default: 0 }, // calculated
        stockLocation: { type: String, required: [true, 'Stock location is required'], trim: true },
        supplierName: { type: String, required: [true, 'Supplier is required'], trim: true },
        supplierInvoiceNumber: { type: String, trim: true },
        purchaseLedger: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseLedger' },
    },
    { timestamps: true }
);

RawMaterialStockSchema.pre('validate', function (next) {
    const r = (n) => Math.round(n * 100) / 100;
    this.totalCost = r(this.quantityReceived * this.pricePerUnit);
    this.taxAmount = r((this.totalCost * (this.gstRate || 0)) / 100);
    this.grandTotal = r(this.totalCost + this.taxAmount);
    if (this.expiryDate && this.dateReceived && this.expiryDate < this.dateReceived) {
        this.invalidate('expiryDate', 'Expiry date must be after the date received');
    }
    next();
});

module.exports = mongoose.model('RawMaterialStock', RawMaterialStockSchema);
