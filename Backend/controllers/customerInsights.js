const Order = require("../modles/Order");
const BusinessCustomer = require("../modles/BusinessCustomer");
const { StatusCodes } = require("http-status-codes");

// Get customer churn data
const getChurnData = async (req, res) => {
    try {
        const sixtyDaysAgo = new Date();
        sixtyDaysAgo.setDate(sixtyDaysAgo.getDate() - 60);
        
        // Get all customers
        const allCustomers = await BusinessCustomer.find();
        
        // Get customers with orders in last 60 days
        const activeCustomers = await Order.distinct('customerId', {
            orderDate: { $gte: sixtyDaysAgo }
        });
        
        // Calculate churning customers (no orders in 60 days)
        const churningCustomers = allCustomers.length - activeCustomers.length;
        
        // Calculate volume trends
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        
        const customerVolumes = await Order.aggregate([
            {
                $match: {
                    orderDate: { $gte: thirtyDaysAgo }
                }
            },
            {
                $group: {
                    _id: '$customerId',
                    currentMonthQuantity: { $sum: '$quantityOrdered' }
                }
            }
        ]);
        
        const previousCustomerVolumes = await Order.aggregate([
            {
                $match: {
                    orderDate: {
                        $gte: new Date(thirtyDaysAgo.getTime() - (30 * 24 * 60 * 60 * 1000)),
                        $lt: thirtyDaysAgo
                    }
                }
            },
            {
                $group: {
                    _id: '$customerId',
                    previousMonthQuantity: { $sum: '$quantityOrdered' }
                }
            }
        ]);
        
        // Create a map of previous month quantities
        const previousQuantities = {};
        previousCustomerVolumes.forEach(item => {
            previousQuantities[item._id] = item.previousMonthQuantity;
        });
        
        // Compare volumes
        let increasingVolume = 0;
        let decreasingVolume = 0;
        
        customerVolumes.forEach(customer => {
            const previousQuantity = previousQuantities[customer._id] || 0;
            if (customer.currentMonthQuantity > previousQuantity) {
                increasingVolume++;
            } else if (customer.currentMonthQuantity < previousQuantity) {
                decreasingVolume++;
            }
        });
        
        res.status(StatusCodes.OK).json({
            churningCustomers,
            increasingVolume,
            decreasingVolume
        });
    } catch (error) {
        console.error('Error getting churn data:', error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
            message: 'Error getting churn data',
            error: error.message
        });
    }
};

// Get customer details by ID
const getCustomerById = async (req, res) => {
    try {
        const { id } = req.params;
        const customer = await BusinessCustomer.findById(id);
        
        if (!customer) {
            return res.status(StatusCodes.NOT_FOUND).json({
                message: 'Customer not found'
            });
        }
        
        res.status(StatusCodes.OK).json(customer);
    } catch (error) {
        console.error('Error getting customer details:', error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
            message: 'Error getting customer details',
            error: error.message
        });
    }
};

// Get customer orders
const getCustomerOrders = async (req, res) => {
    try {
        const { id } = req.params;
        const orders = await Order.find({ customerId: id })
            .sort({ orderDate: -1 })
            .populate('productId', 'productName sellingPrice');
            
        res.status(StatusCodes.OK).json(orders);
    } catch (error) {
        console.error('Error getting customer orders:', error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
            message: 'Error getting customer orders',
            error: error.message
        });
    }
};

module.exports = {
    getChurnData,
    getCustomerById,
    getCustomerOrders
};