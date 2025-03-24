const express = require('express');
const router = express.Router();

const { saveRawMaterialData, getRawMaterialData } = require('../controllers/rawmaterial');

router.route('/').post(saveRawMaterialData).get(getRawMaterialData);

module.exports = router;
