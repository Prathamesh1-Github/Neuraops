const express = require('express');
const router = express.Router();

const { saveProductProduction, getProductProduction, getProductProductionUsage } = require('../controllers/productProduction');

router.route('/').post(saveProductProduction).get(getProductProduction);
router.route('/productproductionusage').get(getProductProductionUsage);

module.exports = router;
