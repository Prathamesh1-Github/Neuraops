const RawMaterial = require('../modles/RawMaterial'); // Ensure the correct path
const { StatusCodes } = require('http-status-codes');

const saveRawMaterialData = async (req, res) => {
    try {
        const rawMaterial = await RawMaterial.create(req.body);
        res.status(StatusCodes.CREATED).json({ rawMaterial });
    } catch (error) {
        console.error("Error saving raw material data:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error saving raw material data." });
    }
};

const getRawMaterialData = async (req, res) => {
    try {
        const rawMaterials = await RawMaterial.find().sort({ createdAt: -1 });
        res.status(StatusCodes.OK).json({ rawMaterials });
    } catch (error) {
        console.error("Error fetching raw material data:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error fetching raw material data." });
    }
};

const updateRawMaterialStock = async (req, res) => {
    try {
        const { rawMaterialCode, quantityReceived } = req.body;

        // Find the raw material by its unique code
        const rawMaterial = await RawMaterial.findOne({ rawMaterialCode });

        if (!rawMaterial) {
            return res.status(StatusCodes.NOT_FOUND).json({ message: "Raw Material not found." });
        }

        // Update the stock level by adding the received quantity
        rawMaterial.currentStockLevel += quantityReceived;
        await rawMaterial.save();

        res.status(StatusCodes.OK).json({ message: "Stock updated successfully", rawMaterial });
    } catch (error) {
        console.error("Error updating raw material stock:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error updating stock level." });
    }
};

const getLowStockMaterials = async (req, res) => {
    try {
        const lowStockMaterials = await RawMaterial.find({
            $expr: { $lt: ["$currentStockLevel", "$safetyStockLevel"] }
        });

        res.status(StatusCodes.OK).json({ lowStockMaterials });
    } catch (error) {
        console.error("Error fetching low-stock materials:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error fetching low-stock materials." });
    }
};



module.exports = {
    saveRawMaterialData,
    getRawMaterialData,
    updateRawMaterialStock,
    getLowStockMaterials
};
