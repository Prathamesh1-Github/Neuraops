const express = require("express");
const router = express.Router();
const {
    createManualJobProduction
} = require("../controllers/manualJobProductionController");


// Base routes
router
    .route("/")
    .post(createManualJobProduction)

module.exports = router;
