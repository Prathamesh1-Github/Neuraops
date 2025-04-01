const express = require("express");
const router = express.Router();

const { 
    createFinance,
    getAllFinanceRecords,
    getFinanceById,
    updateFinance,
    deleteFinance,
} = require("../controllers/finance");

// Main finance routes
router.route("/")
    .post(createFinance)          // Create a new finance record
    .get(getAllFinanceRecords);   // Get all finance records

// Single finance record routes
router.route("/:id")
    .get(getFinanceById)          // Get a specific finance record by ID
    .put(updateFinance)           // Update a finance record
    .delete(deleteFinance);       // Delete a finance record

module.exports = router;