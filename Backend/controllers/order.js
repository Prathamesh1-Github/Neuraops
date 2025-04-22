const Order = require("../modles/Order");
const { StatusCodes } = require("http-status-codes");

const Product = require("../modles/Product")
const PackagingRawMaterial = require('../modles/PackagingRawMaterial')

const SalesLedger = require("../modles/SalesLedger")
const Invoice = require("../modles/Invoice")

// 🔹 Create a new order
// const createOrder = async (req, res) => {
//     try {
//         const {
//             customerId,
//             productId,
//             quantityOrdered,
//             deliveryDate,
//             sellingPrice,
//             deliveryCost // optional
//         } = req.body;

//         // Validate required fields manually if needed
//         if (!sellingPrice) {
//             return res.status(StatusCodes.BAD_REQUEST).json({ message: "Selling price is required" });
//         }

//         const newOrder = await Order.create({
//             customerId,
//             productId,
//             quantityOrdered,
//             quantityDelivered: 0,
//             remainingQuantity: quantityOrdered,
//             deliveryDate,
//             sellingPrice,
//             deliveryCost: deliveryCost || 0, // fallback to 0 if undefined
//             status: "In Progress"
//         });

//         res.status(StatusCodes.CREATED).json({ message: "Order created successfully", order: newOrder });
//     } catch (error) {
//         console.error("Error creating order:", error);
//         res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
//             message: "Error creating order",
//             error: error.message
//         });
//     }
// };


const createOrder = async (req, res) => {
    try {
        const orderData = req.body;

        // Calculate remaining quantity
        orderData.remainingQuantity = orderData.quantityOrdered;

        // Create order
        const order = await Order.create(orderData);

        // Create sales ledger entry
        const ledger = await SalesLedger.create({
            order: order._id,
            customer: order.customerId,
            totalAmount: order.totalOrderValue,
            dueDate: order.deliveryDate
        });

        // ✅ Link ledger to order
        order.salesLedger = ledger._id;
        await order.save();

        // Handle advance payment
        if (orderData.advancePayment?.amount) {
            await SalesLedger.findByIdAndUpdate(ledger._id, {
                $push: {
                    receivedPayments: {
                        amount: orderData.advancePayment.amount,
                        transactionId: orderData.advancePayment.transactionId,
                        date: orderData.advancePayment.date,
                        mode: orderData.advancePayment.mode
                    }
                }
            });
        }

        res.status(201).json({ success: true, order, ledger });
    } catch (error) {
        res.status(400).json({ success: false, error: error.message });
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

// 🔹 Get a single order by ID (populated)
const getOrderById = async (req, res) => {
    try {
        const { id } = req.params;

        const order = await Order.findById(id)
            .populate("customerId", "customerName")
            .populate("productId", "productName");

        if (!order) {
            return res.status(StatusCodes.NOT_FOUND).json({ message: "Order not found" });
        }

        res.status(StatusCodes.OK).json({ order });
    } catch (error) {
        console.error("Error fetching order by ID:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
            message: "Error fetching order by ID",
            error: error.message
        });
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
// const bulkDeliverOrders = async (req, res) => {
//     try {
//         const { updates } = req.body; // Array of { id, quantityDelivered }

//         for (const update of updates) {
//             // Find the order by ID
//             const order = await Order.findById(update.id);
//             if (!order) continue;

//             // Update the order delivery quantities
//             order.quantityDelivered += update.quantityDelivered;
//             order.remainingQuantity -= update.quantityDelivered;

//             // Check if the order is completed
//             if (order.remainingQuantity <= 0) {
//                 order.status = "Completed";
//                 order.orderCompletionDate = new Date(); // Set today's date
//                 order.remainingQuantity = 0; // Ensure it doesn't go negative
//             }

//             // Save the updated order
//             await order.save();

//             // Now, update the product stock
//             const product = await Product.findById(order.productId); // Assuming `productId` is stored in the Order
//             if (product) {
//                 // Reduce the stock based on the quantity delivered
//                 product.currentStock -= update.quantityDelivered;

//                 // Save the updated product
//                 await product.save();
//             } else {
//                 console.error("Product not found for order ID:", update.id);
//             }
//         }

//         res.status(StatusCodes.OK).json({ message: "Orders and product stock updated successfully" });
//     } catch (error) {
//         console.error("Error updating orders and product stock:", error);
//         res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error updating orders and product stock", error: error.message });
//     }
// };

// const bulkDeliverOrders = async (req, res) => {
//     try {
//         const { updates } = req.body; // Array of { id, quantityDelivered }

//         for (const update of updates) {
//             const order = await Order.findById(update.id);
//             if (!order) continue;

//             const deliveredQty = update.quantityDelivered;

//             // 1️⃣ Update order delivery status
//             order.quantityDelivered += deliveredQty;
//             order.remainingQuantity -= deliveredQty;

//             if (order.remainingQuantity <= 0) {
//                 order.status = "Completed";
//                 order.orderCompletionDate = new Date();
//                 order.remainingQuantity = 0;
//             }

//             await order.save();

//             // 2️⃣ Update product stock
//             const product = await Product.findById(order.productId);
//             if (product) {
//                 product.currentStock -= deliveredQty;
//                 await product.save();
//             }

//             // 3️⃣ Update packaging material stock
//             const packagingMaterials = await PackagingRawMaterial.find({
//                 "productsUsedFor.productId": order.productId
//             });

//             for (const material of packagingMaterials) {
//                 const usageMapping = material.productsUsedFor.find(p =>
//                     p.productId.toString() === order.productId.toString()
//                 );

//                 if (usageMapping) {
//                     const totalUnitsUsed = deliveredQty / usageMapping.unitsPerPackage;
//                     material.currentStockLevel -= totalUnitsUsed;
//                     await material.save();
//                 }
//             }
//         }

//         res.status(StatusCodes.OK).json({
//             message: "Orders, product stock, and packaging materials updated successfully",
//         });
//     } catch (error) {
//         console.error("Bulk update failed:", error);
//         res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
//             message: "Failed to update orders and stocks",
//             error: error.message,
//         });
//     }
// };



const bulkDeliverOrders = async (req, res) => {
    try {
        const { updates } = req.body;

        for (const update of updates) {
            const order = await Order.findById(update.id);
            if (!order) continue;

            const deliveredQty = update.quantityDelivered;
            const newDeliveredQty = order.quantityDelivered + deliveredQty;
            const remainingQty = order.quantityOrdered - newDeliveredQty;

            // 1️⃣ Update order
            order.quantityDelivered = newDeliveredQty;
            order.remainingQuantity = remainingQty;
            order.status = remainingQty <= 0 ? "Completed" : "In Progress";
            if (remainingQty <= 0) {
                order.orderCompletionDate = new Date();
                order.remainingQuantity = 0;
            }
            await order.save();

            // 2️⃣ Update product stock
            const product = await Product.findById(order.productId);
            if (product) {
                product.currentStock -= deliveredQty;
                await product.save();
            }

            // 3️⃣ Update packaging material stock
            const packagingMaterials = await PackagingRawMaterial.find({
                "productsUsedFor.productId": order.productId
            });

            for (const material of packagingMaterials) {
                const usageMapping = material.productsUsedFor.find(p =>
                    p.productId.toString() === order.productId.toString()
                );

                if (usageMapping) {
                    const totalUnitsUsed = deliveredQty / usageMapping.unitsPerPackage;
                    material.currentStockLevel -= totalUnitsUsed;
                    await material.save();
                }
            }

            // 4️⃣ Create invoice (partial or final)
            const unitPrice = order.sellingPrice;
            const deliveryCost = remainingQty <= 0 ? order.deliveryCost : 0;
            const subtotal = deliveredQty * unitPrice;
            const tax = subtotal * 0.18; // Assuming 18% GST
            const totalAmount = subtotal + tax + deliveryCost;

            const randomInvoiceNumber = `INV-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;

            await Invoice.create({
                invoiceNumber: randomInvoiceNumber,
                order: order._id,
                salesLedger: order.salesLedger,
                customer: order.customerId,
                type: remainingQty <= 0 ? 'Final' : 'Partial',
                items: [{
                    product: order.productId,
                    quantity: deliveredQty,
                    unitPrice,
                    totalPrice: subtotal
                }],
                subtotal,
                tax,
                deliveryCost,
                totalAmount,
                dueDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000) // 30-day due date
            });
        }

        res.status(200).json({
            success: true,
            message: "Orders, product stock, packaging materials, and invoices updated successfully"
        });
    } catch (error) {
        console.error("Bulk delivery update failed:", error);
        res.status(500).json({
            success: false,
            message: "Failed to update bulk delivery",
            error: error.message
        });
    }
};




// 🔹 Get orders by product for the current month
const getOrdersByProductCurrentMonth = async (req, res) => {
    try {
        const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
        const endOfMonth = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0);

        const orders = await Order.aggregate([
            {
                $match: {
                    orderDate: { $gte: startOfMonth, $lte: endOfMonth }
                }
            },
            {
                $group: {
                    _id: "$productId",
                    totalOrders: { $sum: 1 },
                    totalQuantity: { $sum: "$quantityOrdered" },
                    totalRevenue: { $sum: { $multiply: ["$quantityOrdered", "$sellingPrice"] } } // 💰 total weighted revenue
                }
            },
            {
                $lookup: {
                    from: "products",
                    localField: "_id",
                    foreignField: "_id",
                    as: "productDetails"
                }
            },
            {
                $unwind: "$productDetails"
            },
            {
                $project: {
                    _id: 0,
                    productId: "$_id",
                    productName: "$productDetails.productName",
                    totalOrders: 1,
                    totalQuantity: 1,
                    sellingPrice: {
                        $round: [
                            { $divide: ["$totalRevenue", "$totalQuantity"] },
                            2
                        ]
                    },
                    totalProductionCost: "$productDetails.totalProductionCost"
                }
            }
        ]);

        res.status(StatusCodes.OK).json({ orders });
    } catch (error) {
        console.error("Error fetching orders by product:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
            message: "Error fetching orders by product",
            error: error.message
        });
    }
};



// 🔹 Get orders by customer for the current month
const getOrdersByCustomerCurrentMonth = async (req, res) => {
    try {
        const startOfMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
        const endOfMonth = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0);

        const orders = await Order.aggregate([
            {
                $match: {
                    orderDate: { $gte: startOfMonth, $lte: endOfMonth }
                }
            },
            {
                $group: {
                    _id: { customerId: "$customerId", productId: "$productId" },
                    totalOrders: { $sum: 1 },
                    totalQuantity: { $sum: "$quantityOrdered" },
                    totalRevenue: { $sum: { $multiply: ["$quantityOrdered", "$sellingPrice"] } } // 💰 weighted revenue
                }
            },
            {
                $lookup: {
                    from: "businesscustomers",
                    localField: "_id.customerId",
                    foreignField: "_id",
                    as: "customerDetails"
                }
            },
            {
                $unwind: "$customerDetails"
            },
            {
                $lookup: {
                    from: "products",
                    localField: "_id.productId",
                    foreignField: "_id",
                    as: "productDetails"
                }
            },
            {
                $unwind: "$productDetails"
            },
            {
                $project: {
                    _id: 0,
                    customerId: "$_id.customerId",
                    customerName: "$customerDetails.customerName",
                    productId: "$_id.productId",
                    productName: "$productDetails.productName",
                    totalOrders: 1,
                    totalQuantity: 1,
                    sellingPrice: {
                        $round: [
                            { $divide: ["$totalRevenue", "$totalQuantity"] },
                            2 // 🎯 round to 2 decimal places
                        ]
                    },
                    totalProductionCost: "$productDetails.totalProductionCost"
                }
            }
        ]);

        res.status(StatusCodes.OK).json({ orders });
    } catch (error) {
        console.error("Error fetching orders by customer:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
            message: "Error fetching orders by customer",
            error: error.message
        });
    }
};



// Function to get orders by status with counts
async function getOrderStatusMetrics(req, res) {
    try {
        const pipeline = [
            { $group: { _id: '$status', count: { $sum: 1 }, orders: { $push: '$$ROOT' } } }
        ];
        const ordersByStatus = await Order.aggregate(pipeline);

        const inProgressOrders = ordersByStatus.find(status => status._id === 'In Progress');
        let avgProcessingTime = 0;

        if (inProgressOrders && inProgressOrders.orders.length > 0) {
            const processingTimes = inProgressOrders.orders.map(order => {
                const orderDate = new Date(order.orderDate);
                return (new Date() - orderDate) / (1000 * 60 * 60 * 24);
            });
            avgProcessingTime = processingTimes.reduce((acc, time) => acc + time, 0) / processingTimes.length;
        }

        const yesterday = new Date();
        yesterday.setDate(yesterday.getDate() - 1);

        const yesterdayCount = await Order.countDocuments({
            orderDate: {
                $gte: new Date(yesterday.setHours(0, 0, 0, 0)),
                $lt: new Date(yesterday.setHours(23, 59, 59, 999))
            }
        });

        const todayCount = await Order.countDocuments({
            orderDate: {
                $gte: new Date(new Date().setHours(0, 0, 0, 0))
            }
        });

        const percentageChange = yesterdayCount ? ((todayCount - yesterdayCount) / yesterdayCount) * 100 : 0;

        res.json({ ordersByStatus, metrics: { avgProcessingTime: avgProcessingTime.toFixed(1), percentageChange: percentageChange.toFixed(1) } });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
}

async function getInProgressOrderMetrics(req, res) {
    try {
        const inProgressOrders = await Order.find({ status: 'In Progress' })
            .populate('customerId', 'customerName')  // optional for richer data
            .populate('productId', 'productName');  // optional for richer data

        const totalOrders = inProgressOrders.length;

        const today = new Date();
        today.setHours(0, 0, 0, 0);

        let totalValue = 0;
        let delayedOrders = 0;
        let onTimeDeliveries = 0;

        inProgressOrders.forEach(order => {
            const orderValue = order.remainingQuantity * order.sellingPrice;
            totalValue += orderValue;

            const deliveryDate = new Date(order.deliveryDate);
            if (deliveryDate < today) {
                delayedOrders++;
            } else {
                onTimeDeliveries++;
            }
        });

        res.json({
            totalOrders,
            totalValue,
            delayedOrders,
            onTimeDeliveries
        });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
}


// Function to get customer insights
// async function getCustomerInsights(req, res) {
//     try {
//         const thirtyDaysAgo = new Date();
//         thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

//         const activeCustomers = await Order.aggregate([
//             { $match: { orderDate: { $gte: thirtyDaysAgo } } },
//             { 
//                 $group: { 
//                     _id: '$customerId', 
//                     totalOrders: { $sum: 1 }, 
//                     totalQuantity: { $sum: '$quantityOrdered' } 
//                 } 
//             }
//         ]);

//         const topCustomers = await Order.aggregate([
//             { 
//                 $lookup: { 
//                     from: 'businesscustomers', // Ensure this matches the actual MongoDB collection name
//                     localField: 'customerId', 
//                     foreignField: '_id', 
//                     as: 'customer' 
//                 } 
//             },
//             { $unwind: '$customer' },
//             { 
//                 $group: { 
//                     _id: '$customerId', 
//                     customerName: { $first: '$customer.customerName' }, // Fixed reference
//                     totalOrders: { $sum: 1 }, 
//                     totalQuantity: { $sum: '$quantityOrdered' } 
//                 } 
//             },
//             { $sort: { totalQuantity: -1 } },
//             { $limit: 3 }
//         ]);

//         const orderValues = await Order.aggregate([
//             { 
//                 $group: { 
//                     _id: null, 
//                     avgQuantity: { $avg: '$quantityOrdered' }, 
//                     totalOrders: { $sum: 1 } 
//                 } 
//             }
//         ]);

//         res.json({ 
//             activeCustomers: activeCustomers.length, 
//             avgOrderValue: orderValues[0]?.avgQuantity || 0, 
//             topCustomers 
//         });

//     } catch (error) {
//         res.status(500).json({ error: error.message });
//     }
// }


// Function to get customer insights
async function getCustomerInsights(req, res) {
    try {
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

        // Get active customers in the last 30 days
        const activeCustomers = await Order.aggregate([
            { $match: { orderDate: { $gte: thirtyDaysAgo } } },
            {
                $group: {
                    _id: '$customerId',
                    totalOrders: { $sum: 1 },
                    totalQuantity: { $sum: '$quantityOrdered' }
                }
            }
        ]);

        // Get top 3 customers based on total quantity ordered
        const topCustomers = await Order.aggregate([
            {
                $lookup: {
                    from: 'businesscustomers', // Ensure correct collection name
                    localField: 'customerId',
                    foreignField: '_id',
                    as: 'customer'
                }
            },
            { $unwind: '$customer' },
            {
                $group: {
                    _id: '$customerId',
                    customerName: { $first: '$customer.customerName' },
                    totalOrders: { $sum: 1 },
                    totalQuantity: { $sum: '$quantityOrdered' }
                }
            },
            { $sort: { totalQuantity: -1 } },
            { $limit: 3 }
        ]);

        // Calculate avgOrderQuantity and avgOrderValue
        const orderValues = await Order.aggregate([
            {
                $lookup: {
                    from: 'products', // Ensure correct collection name
                    localField: 'productId',
                    foreignField: '_id',
                    as: 'product'
                }
            },
            { $unwind: '$product' },
            {
                $group: {
                    _id: null,
                    avgOrderQuantity: { $avg: '$quantityOrdered' },
                    avgOrderValue: { $avg: { $multiply: ['$quantityOrdered', '$product.sellingPrice'] } },
                    totalOrders: { $sum: 1 }
                }
            }
        ]);

        res.json({
            activeCustomers: activeCustomers.length,
            avgOrderQuantity: orderValues[0]?.avgOrderQuantity || 0,
            avgOrderValue: orderValues[0]?.avgOrderValue || 0,
            topCustomers
        });

    } catch (error) {
        res.status(500).json({ error: error.message });
    }
}

// Function to get sales pipeline metrics
// async function getSalesPipeline(req, res) {
//     try {
//         const pipelineMetrics = await Order.aggregate([
//         { $group: { _id: '$status', count: { $sum: 1 }, totalQuantity: { $sum: '$quantityOrdered' } } }
//         ]);

//         const totalPipelineValue = pipelineMetrics.reduce((acc, metric) => acc + (metric.totalQuantity * 100), 0);

//         res.json({ pipelineMetrics, totalPipelineValue });
//     } catch (error) {
//         res.status(500).json({ error: error.message });
//     }
// }
// Function to get sales pipeline metrics
async function getSalesPipeline(req, res) {
    try {
        const pipelineMetrics = await Order.aggregate([
            {
                $lookup: {
                    from: 'products', // Ensure correct collection name
                    localField: 'productId',
                    foreignField: '_id',
                    as: 'product'
                }
            },
            { $unwind: '$product' },
            {
                $group: {
                    _id: '$status',
                    count: { $sum: 1 },
                    totalQuantity: { $sum: '$quantityOrdered' },
                    totalValue: { $sum: { $multiply: ['$quantityOrdered', '$product.sellingPrice'] } } // Dynamic Calculation
                }
            }
        ]);

        const totalPipelineValue = pipelineMetrics.reduce((acc, metric) => acc + metric.totalValue, 0);

        res.json({ pipelineMetrics, totalPipelineValue });

    } catch (error) {
        res.status(500).json({ error: error.message });
    }
}


const updateOrder = async (req, res) => {
    try {
        const updated = await Order.findByIdAndUpdate(req.params.id, req.body, { new: true });
        if (!updated) return res.status(404).json({ message: "Order not found" });
        res.status(200).json({ message: "Order updated", order: updated });
    } catch (err) {
        res.status(500).json({ message: "Failed to update order", error: err.message });
    }
};

const cancelOrder = async (req, res) => {
    console.log('called')
    try {
        const order = await Order.findById(req.params.id);
        if (!order) return res.status(404).json({ message: "Order not found" });

        order.status = "Fully Cancelled";
        await order.save();

        res.status(200).json({ message: "Order cancelled", order });
    } catch (err) {
        res.status(500).json({ message: "Failed to cancel order", error: err.message });
    }
};



module.exports = {
    createOrder,
    getAllOrders,
    getInProgressOrders,
    getCompletedOrders,
    deliverOrder,
    completeOrder,
    bulkDeliverOrders,
    getOrdersByProductCurrentMonth,
    getOrdersByCustomerCurrentMonth,
    getOrderStatusMetrics,
    getCustomerInsights,
    getSalesPipeline,
    getOrderById,
    getInProgressOrderMetrics,
    updateOrder,
    cancelOrder
};
