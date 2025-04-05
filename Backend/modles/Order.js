const mongoose = require("mongoose");

const orderSchema = new mongoose.Schema({
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: "BusinessCustomer", required: true },
    productId: { type: mongoose.Schema.Types.ObjectId, ref: "Product", required: true },
    quantityOrdered: { type: Number, required: true },
    quantityDelivered: { type: Number, default: 0 },
    remainingQuantity: { type: Number, required: true },
    orderDate: { type: Date, default: Date.now },
    deliveryDate: { type: Date, required: true },
    sellingPrice: { type: Number, required: true },
    deliveryCost: { type: Number, default: 0 },
    orderCompletionDate: { type: Date }, // optional, set when order is completed
    status: { type: String, enum: ["In Progress", "Completed"], default: "In Progress" }
});

module.exports = mongoose.model("Order", orderSchema);
