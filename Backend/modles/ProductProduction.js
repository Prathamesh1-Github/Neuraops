const mongoose = require('mongoose');

const ProductProductionSchema = new mongoose.Schema({
    totalUnitsProduced: {
        type: Number,
        required: [true, 'Please provide Total Units Produced']
    },
    goodUnitsProduced: {
        type: Number,
        required: [true, 'Please provide Good Units Produced']
    },
    goodUnitsWithoutRework: {
        type: Number,
        required: [true, 'Please provide Good Units Produced without Rework']
    },
    scrapUnits: {
        type: Number,
        required: [true, 'Please provide Scrap Units']
    },
    productId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Product',
        required: [true, 'Please provide MachineId'],
    },
},
{ timestamps: true });

module.exports = mongoose.model('ProductProduction', ProductProductionSchema);
