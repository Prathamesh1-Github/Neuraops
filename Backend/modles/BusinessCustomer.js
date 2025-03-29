const mongoose = require("mongoose");

const BusinessCustomerSchema = new mongoose.Schema(
    {
        customerName: {
        type: String,
        required: [true, "Please provide Customer Name"],
        },
        contactPerson: {
        type: String,
        required: [true, "Please provide Contact Person Name"],
        },
        phoneNumber: {
        type: String,
        required: [true, "Please provide Phone Number"],
        unique: true,
        },
        email: {
        type: String,
        required: [true, "Please provide Email"],
        unique: true,
        },
        companyAddress: {
        type: String,
        required: [true, "Please provide Company Address"],
        },
        gstNumber: {
        type: String,
        unique: true,
        required: [true, "Please provide GST Number"],
        },
        preferredPaymentTerms: {
        type: String,
        enum: ["Net 30", "Net 60", "Advance Payment", "COD"],
        required: true,
        },
        orderFrequency: {
        type: String,
        enum: ["Weekly", "Monthly", "Quarterly", "Yearly"],
        required: true,
        },
        productsOrdered: [
        {
            productId: { type: String, ref: "Product" },
            productName: String,
            averageQuantity: Number,
        },
        ],
    },
    { timestamps: true }
);

module.exports = mongoose.model("BusinessCustomer", BusinessCustomerSchema);
