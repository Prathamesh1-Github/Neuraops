const Product = require('../modles/Product');
const RawMaterial = require('../modles/RawMaterial')
const Machine = require('../modles/Machine')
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

// 🔹 Update product stock
const updateProductStock = async (req, res) => {
    try {
        const { productId, quantity } = req.body;

        const product = await Product.findById(productId);
        if (!product) {
            return res.status(StatusCodes.NOT_FOUND).json({ message: 'Product not found' });
        }

        product.currentStock += quantity; // Increase stock based on production
        await product.save();

        res.status(StatusCodes.OK).json({ message: 'Product stock updated successfully', product });
    } catch (error) {
        console.error('Error updating product stock:', error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: 'Error updating product stock', error: error.message });
    }
};

// 🔹 Get products that have manual jobs
const getProductsWithManualJobs = async (req, res) => {
    try {
        const products = await Product.find({ manualJobs: { $exists: true, $not: { $size: 0 } } })
            .populate('manualJobs.jobId', 'jobName')
            .populate('rawMaterials.rawMaterialId', 'rawMaterialName')
            .populate('machines.machineId', 'machineName');

        res.status(StatusCodes.OK).json({ products });
    } catch (error) {
        console.error('Error fetching products with manual jobs:', error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
            message: 'Error fetching products with manual jobs',
            error: error.message
        });
    }
};


// 🔹 Get products that use machines
const getProductsWithMachines = async (req, res) => {
    try {
        const products = await Product.find({ machines: { $exists: true, $not: { $size: 0 } } })
            .populate('machines.machineId', 'machineName')
            .populate('rawMaterials.rawMaterialId', 'rawMaterialName')
            .populate('manualJobs.jobId', 'jobName');

        res.status(StatusCodes.OK).json({ products });
    } catch (error) {
        console.error('Error fetching products with machines:', error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
            message: 'Error fetching products with machines',
            error: error.message
        });
    }
};



module.exports = {
    saveProduct,
    getProducts,
    updateProductStock,
    getProductsWithManualJobs,
    getProductsWithMachines
};

