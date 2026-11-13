const { StatusCodes } = require('http-status-codes');
const RawMaterialStock = require('../models/RawMaterialStock');
const { runInTransaction } = require('../utils/helpers');
const { recordStockIntake } = require('../services/inventory');

// POST /rawmaterialstock — record a GRN: adds stock + opens a supplier payable.
const saveRawMaterialStock = async (req, res) => {
    const { grn, ledger, material } = await runInTransaction((session) => recordStockIntake(req.body, session));
    res.status(StatusCodes.CREATED).json({
        message: `${grn.grnNumber} recorded — ${material.rawMaterialName} stock is now ${material.currentStockLevel} ${material.purchaseUOM}`,
        stockEntry: grn,
        purchaseLedger: ledger,
    });
};

// GET /rawmaterialstock
const getRawMaterialStock = async (req, res) => {
    const stockEntries = await RawMaterialStock.find().sort({ dateReceived: -1, createdAt: -1 });
    res.json({ stockEntries });
};

module.exports = { saveRawMaterialStock, getRawMaterialStock };
