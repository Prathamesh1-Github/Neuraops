const express = require('express');
const router = express.Router();

const { saveProduct, getProducts } = require('../controllers/product');

router.route('/').post(saveProduct).get(getProducts);

module.exports = router;
