const mongoose = require('mongoose');
const { materialFields, applyMaterialRules } = require('./materialFields');

const RawMaterialSchema = new mongoose.Schema({ ...materialFields }, { timestamps: true });
applyMaterialRules(RawMaterialSchema);

module.exports = mongoose.model('RawMaterial', RawMaterialSchema);
