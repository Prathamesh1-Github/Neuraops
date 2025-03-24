const express = require('express');
const router = express.Router();

const { saveMachineData, getMachineData } = require('../controllers/machine');

router.route('/').post(saveMachineData).get(getMachineData);

module.exports = router;
