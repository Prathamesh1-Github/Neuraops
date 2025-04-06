const PackagingRawMaterial = require('../modles/PackagingRawMaterial');
const { StatusCodes } = require('http-status-codes');

// Create new packaging material
const createPackagingMaterial = async (req, res) => {
    try {
        const packaging = await PackagingRawMaterial.create(req.body);
        res.status(StatusCodes.CREATED).json({ message: 'Packaging material created', packaging });
    } catch (error) {
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: 'Error creating packaging material', error: error.message });
    }
};

// Get all packaging materials
const getPackagingMaterials = async (req, res) => {
    try {
        const materials = await PackagingRawMaterial.find().populate('productsUsedFor.productId', 'productName');
        res.status(StatusCodes.OK).json({ materials });
    } catch (error) {
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: 'Error fetching materials', error: error.message });
    }
};

module.exports = {
    createPackagingMaterial,
    getPackagingMaterials
};
