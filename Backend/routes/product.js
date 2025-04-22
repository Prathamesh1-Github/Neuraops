const express = require('express');
const router = express.Router();

const {
    saveProduct,
    getProducts,
    updateProductStock,
    getProductsWithManualJobs
} = require('../controllers/product');

router.route('/').post(saveProduct).get(getProducts);
router.route('/update-stock').post(updateProductStock);

// 🔹 Route to get products with manual jobs
router.route('/with-manual-jobs').get(getProductsWithManualJobs);

module.exports = router;
