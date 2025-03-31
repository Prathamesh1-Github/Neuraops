const express = require('express');
const router = express.Router();

const { saveProduct, getProducts, updateProductStock } = require('../controllers/product');

router.route('/').post(saveProduct).get(getProducts);
router.route('/update-stock').post(updateProductStock);

module.exports = router;
