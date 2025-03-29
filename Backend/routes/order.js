const express = require("express");
const router = express.Router();

const { 
    createOrder, 
    getAllOrders, 
    getInProgressOrders, 
    getCompletedOrders, 
    deliverOrder, 
    completeOrder,
    bulkDeliverOrders
} = require("../controllers/order");

router.route("/").post(createOrder).get(getAllOrders);
router.route("/in-progress").get(getInProgressOrders);
router.route("/completed").get(getCompletedOrders);
router.route("/deliver/:id").put(deliverOrder);
router.route("/complete/:id").put(completeOrder);
router.route("/bulk-deliver").put(bulkDeliverOrders);


module.exports = router;
