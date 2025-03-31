const Machine = require('../modles/Machine');

const { StatusCodes } = require('http-status-codes');

const moment = require('moment');

const saveMachineData = async (req, res) => {
    try {
        const machineData = await Machine.create(req.body);
        res.status(StatusCodes.CREATED).json({ machineData });
    } catch (error) {
        console.error("Error saving machine data:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error saving machine data." });
    }
};

const getMachineData = async (req, res) => {
    try {
        const machines = await Machine.find().sort({ createdAt: -1 });
        res.status(StatusCodes.OK).json({ machines });
    } catch (error) {
        console.error("Error fetching machine data:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error fetching machine data." });
    }
};


module.exports = {
    saveMachineData,
    getMachineData
};

