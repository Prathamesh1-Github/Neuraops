const Finance = require("../modles/Finance");
const { StatusCodes } = require("http-status-codes");

// 🔹 Create a new Finance record
const createFinance = async (req, res) => {
    try {
        const newFinance = await Finance.create(req.body);
        res.status(StatusCodes.CREATED).json({ message: "Finance record created successfully", Finance: newFinance });
    } catch (error) {
        console.error("Error creating Finance record:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error creating Finance record", error: error.message });
    }
};

// 🔹 Get all Finance records
const getAllFinanceRecords = async (req, res) => {
    try {
        const Finances = await Finance.find();
        res.status(StatusCodes.OK).json({ Finances });
    } catch (error) {
        console.error("Error fetching Finance records:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error fetching Finance records", error: error.message });
    }
};

// 🔹 Get a single Finance record by ID
const getFinanceById = async (req, res) => {
    try {
        const Finance = await Finance.findById(req.params.id);
        if (!Finance) {
            return res.status(StatusCodes.NOT_FOUND).json({ message: "Finance record not found" });
        }
        res.status(StatusCodes.OK).json({ Finance });
    } catch (error) {
        console.error("Error fetching Finance record:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error fetching Finance record", error: error.message });
    }
};

// 🔹 Update a Finance record
const updateFinance = async (req, res) => {
    try {
        const updatedFinance = await Finance.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true });
        if (!updatedFinance) {
            return res.status(StatusCodes.NOT_FOUND).json({ message: "Finance record not found" });
        }
        res.status(StatusCodes.OK).json({ message: "Finance record updated", Finance: updatedFinance });
    } catch (error) {
        console.error("Error updating Finance record:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error updating Finance record", error: error.message });
    }
};

// 🔹 Delete a Finance record
const deleteFinance = async (req, res) => {
    try {
        const deletedFinance = await Finance.findByIdAndDelete(req.params.id);
        if (!deletedFinance) {
            return res.status(StatusCodes.NOT_FOUND).json({ message: "Finance record not found" });
        }
        res.status(StatusCodes.OK).json({ message: "Finance record deleted successfully" });
    } catch (error) {
        console.error("Error deleting Finance record:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error deleting Finance record", error: error.message });
    }
};

module.exports = {
    createFinance,
    getAllFinanceRecords,
    getFinanceById,
    updateFinance,
    deleteFinance,
};
