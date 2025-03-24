const Product = require('../modles/Product');
const { StatusCodes } = require('http-status-codes');

// 🔹 Save a new product
const saveProduct = async (req, res) => {
    try {
        const productData = await Product.create(req.body);
        res.status(StatusCodes.CREATED).json({ message: 'Product saved successfully', product: productData });
    } catch (error) {
        console.error('Error saving product:', error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: 'Error saving product', error: error.message });
    }
};

// 🔹 Get all products
const getProducts = async (req, res) => {
    try {
        const products = await Product.find()
            .populate('rawMaterials.rawMaterialId', 'rawMaterialName')
            .populate('machines.machineId', 'machineName');

        res.status(StatusCodes.OK).json({ products });
    } catch (error) {
        console.error('Error fetching products:', error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: 'Error fetching products', error: error.message });
    }
};

module.exports = {
    saveProduct,
    getProducts
};
