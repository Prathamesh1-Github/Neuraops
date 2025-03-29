const Supplier = require("../modles/Supplier");
const { StatusCodes } = require("http-status-codes");

const saveSupplier = async (req, res) => {
    try {
        const supplier = await Supplier.create(req.body);
        res.status(StatusCodes.CREATED).json({ message: "Supplier added successfully", supplier });
    } catch (error) {
        console.error("Error saving supplier:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error saving supplier." });
    }
};

const getSuppliers = async (req, res) => {
    try {
        const suppliers = await Supplier.find();
        res.status(StatusCodes.OK).json({ suppliers });
    } catch (error) {
        console.error("Error fetching suppliers:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error fetching suppliers." });
    }
};

module.exports = {
    saveSupplier,
    getSuppliers,
};
