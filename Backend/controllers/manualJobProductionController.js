const ManualJobProduction = require('../modles/ManualJobProduction');

// Create a new manual job production entry
const createManualJobProduction = async (req, res) => {
    try {
        const manualJobProduction = await ManualJobProduction.create(req.body);
        res.status(201).json({
            success: true,
            data: manualJobProduction
        });
    } catch (error) {
        res.status(400).json({
            success: false,
            error: error.message
        });
    }
};

module.exports = { createManualJobProduction };
