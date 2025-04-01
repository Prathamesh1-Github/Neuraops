const Order = require("../modles/Order");
const { StatusCodes } = require("http-status-codes");

const Product = require("../modles/Product")

// 🔹 Create a new order
const createOrder = async (req, res) => {
    try {
        const { customerId, productId, quantityOrdered, deliveryDate } = req.body;

        const newOrder = await Order.create({
            customerId,
            productId,
            quantityOrdered,
            quantityDelivered: 0,
            remainingQuantity: quantityOrdered,
            deliveryDate,
            status: "In Progress",
        });

        res.status(StatusCodes.CREATED).json({ message: "Order created successfully", order: newOrder });
    } catch (error) {
        console.error("Error creating order:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error creating order", error: error.message });
    }
};
// 🔹 Get all orders (populated with customer & product names)
const getAllOrders = async (req, res) => {
    try {
        const orders = await Order.find()
            .populate("customerId", "customerName")
            .populate("productId", "productName");

        res.status(StatusCodes.OK).json({ orders });
    } catch (error) {
        console.error("Error fetching orders:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error fetching orders", error: error.message });
    }
};

// 🔹 Get only "In Progress" orders (populated)
const getInProgressOrders = async (req, res) => {
    try {
        const orders = await Order.find({ status: "In Progress" })
            .populate("customerId", "customerName")
            .populate("productId", "productName");

        res.status(StatusCodes.OK).json({ orders });
    } catch (error) {
        console.error("Error fetching in-progress orders:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error fetching in-progress orders", error: error.message });
    }
};

// 🔹 Get only "Completed" orders (populated)
const getCompletedOrders = async (req, res) => {
    try {
        const orders = await Order.find({ status: "Completed" })
            .populate("customerId", "customerName")
            .populate("productId", "productName");

        res.status(StatusCodes.OK).json({ orders });
    } catch (error) {
        console.error("Error fetching completed orders:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error fetching completed orders", error: error.message });
    }
};

// 🔹 Partially fulfill an order (deliver in shifts)
const deliverOrder = async (req, res) => {
    try {
        const { quantityDelivered } = req.body;
        const order = await Order.findById(req.params.id);

        if (!order) {
            return res.status(StatusCodes.NOT_FOUND).json({ message: "Order not found" });
        }

        order.quantityDelivered += quantityDelivered;
        order.remainingQuantity -= quantityDelivered;

        if (order.remainingQuantity <= 0) {
            order.status = "Completed";
        }

        await order.save();
        res.status(StatusCodes.OK).json({ message: "Delivery updated", order });
    } catch (error) {
        console.error("Error updating delivery:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error updating delivery", error: error.message });
    }
};

// 🔹 Mark order as completed
const completeOrder = async (req, res) => {
    try {
        const order = await Order.findById(req.params.id);

        if (!order) {
            return res.status(StatusCodes.NOT_FOUND).json({ message: "Order not found" });
        }

        order.status = "Completed";
        order.remainingQuantity = 0;
        order.quantityDelivered = order.quantityOrdered;

        await order.save();
        res.status(StatusCodes.OK).json({ message: "Order marked as completed", order });
    } catch (error) {
        console.error("Error completing order:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error completing order", error: error.message });
    }
};



// 🔹 Bulk update order deliveries and update product stock
const bulkDeliverOrders = async (req, res) => {
    try {
        const { updates } = req.body; // Array of { id, quantityDelivered }

        for (const update of updates) {
            // Find the order by ID
            const order = await Order.findById(update.id);
            if (!order) continue;

            // Update the order delivery quantities
            order.quantityDelivered += update.quantityDelivered;
            order.remainingQuantity -= update.quantityDelivered;

            // Check if the order is completed
            if (order.remainingQuantity <= 0) {
                order.status = "Completed";
            }

            // Save the updated order
            await order.save();

            // Now, update the product stock
            const product = await Product.findById(order.productId); // Assuming `productId` is stored in the Order
            if (product) {
                // Reduce the stock based on the quantity delivered
                product.currentStock -= update.quantityDelivered;

                // Save the updated product
                await product.save();
            } else {
                console.error("Product not found for order ID:", update.id);
            }
        }

        res.status(StatusCodes.OK).json({ message: "Orders and product stock updated successfully" });
    } catch (error) {
        console.error("Error updating orders and product stock:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error updating orders and product stock", error: error.message });
    }
};



module.exports = {
    createOrder,
    getAllOrders,
    getInProgressOrders,
    getCompletedOrders,
    deliverOrder,
    completeOrder,
    bulkDeliverOrders
};
