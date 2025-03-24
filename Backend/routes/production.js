const express = require('express');
const router = express.Router();

const { saveProductionData, getProductionData, getFilteredProductionData, getLatestProductionData, getTwoProductionData, getAveragedTwoProductionData, getAveragedProductionDataByMachine } = require('../controllers/production');

router.route('/').post(saveProductionData).get(getProductionData);
router.route('/latest').get(getLatestProductionData);
router.route('/filter/:filter').get(getFilteredProductionData);
router.route('/filter').get(getTwoProductionData);
router.route('/average').get(getAveragedTwoProductionData);
router.route('/machineaverage').get(getAveragedProductionDataByMachine);

module.exports = router;
