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

module.exports = {
    saveRawMaterialData,
    getRawMaterialData
};
