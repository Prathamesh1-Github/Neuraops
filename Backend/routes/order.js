const express = require("express");
const router = express.Router();

const { 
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
    getSalesPipeline
} = require("../controllers/order");

router.route("/").post(createOrder).get(getAllOrders);
router.route("/in-progress").get(getInProgressOrders);
router.route("/completed").get(getCompletedOrders);
router.route("/deliver/:id").put(deliverOrder);
router.route("/complete/:id").put(completeOrder);
router.route("/bulk-deliver").put(bulkDeliverOrders);

router.route("/orders-by-product").get(getOrdersByProductCurrentMonth);
router.route("/orders-by-customer").get(getOrdersByCustomerCurrentMonth);

router.get('/status-metrics', getOrderStatusMetrics);
router.get('/customer-insights', getCustomerInsights);
router.get('/sales-pipeline', getSalesPipeline);


module.exports = router;
