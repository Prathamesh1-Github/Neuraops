const ProductProduction = require('../modles/ProductProduction');
const Product = require('../modles/Product');
const RawMaterial = require('../modles/RawMaterial');
const { StatusCodes } = require('http-status-codes');

const saveProductProduction = async (req, res) => {
    try {
        const productionData = await ProductProduction.create(req.body);

        // Get the product details to adjust stock
        const product = await Product.findById(req.body.productId);
        if (!product) {
            return res.status(StatusCodes.NOT_FOUND).json({ message: "Product not found" });
        }

        // Reduce raw material stock
        for (const material of product.rawMaterials) {
            const rawMaterial = await RawMaterial.findOne({ rawMaterialCode: material.rawMaterialId });
            console.log(rawMaterial)
            if (rawMaterial) {
                rawMaterial.currentStockLevel -= material.quantity * req.body.goodUnitsProduced; // Adjust stock based on production
                await rawMaterial.save();
            }
        }

        // Increase product stock
        product.currentStock += req.body.goodUnitsProduced;
        await product.save();

        res.status(StatusCodes.CREATED).json({ message: "Production data saved and inventory updated successfully", productionData });
    } catch (error) {
        console.error("Error saving production data:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error saving production data.", error: error.message });
    }
};

const getProductProduction = async (req, res) => {
    try {
        const productions = await ProductProduction.find().sort({ createdAt: -1 });
        res.status(StatusCodes.OK).json({ productions });
    } catch (error) {
        console.error("Error fetching production data:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error fetching production data." });
    }
};

const getProductProductionUsage = async (req, res) => {
    try {
        // Fetch all production records
        const productions = await ProductProduction.find().sort({ createdAt: -1 });

        // Group production data by date
        const rawMaterialUsage = {};

        for (const production of productions) {
            const date = new Date(production.createdAt).toISOString().split('T')[0]; // Extract only the date (YYYY-MM-DD)

            // Fetch the product details to get raw material requirements
            const product = await Product.findById(production.productId);
            if (!product) continue; // Skip if the product is not found

            // Initialize the date in the object
            if (!rawMaterialUsage[date]) {
                rawMaterialUsage[date] = {};
            }

            // Calculate raw material usage for this production entry
            for (const material of product.rawMaterials) {
                const totalUsed = material.quantity * production.goodUnitsProduced;

                if (!rawMaterialUsage[date][material.rawMaterialId]) {
                    rawMaterialUsage[date][material.rawMaterialId] = { totalUsed: 0, rawMaterialName: null };
                }

                rawMaterialUsage[date][material.rawMaterialId].totalUsed += totalUsed;
            }
        }

        // Fetch all raw material details for names
        const rawMaterialIds = [...new Set(Object.values(rawMaterialUsage).flatMap(dateData => Object.keys(dateData)))];
        const rawMaterials = await RawMaterial.find({ rawMaterialCode: { $in: rawMaterialIds } });

        // Create a lookup for material names
        const rawMaterialMap = {};
        rawMaterials.forEach(material => {
            rawMaterialMap[material.rawMaterialCode] = material.rawMaterialName;
        });

        // Attach material names and calculate daily average usage
        const dailyRawMaterialUsage = {};
        const totalDays = Object.keys(rawMaterialUsage).length;

        for (const date in rawMaterialUsage) {
            for (const materialId in rawMaterialUsage[date]) {
                rawMaterialUsage[date][materialId].rawMaterialName = rawMaterialMap[materialId] || "Unknown";

                if (!dailyRawMaterialUsage[materialId]) {
                    dailyRawMaterialUsage[materialId] = { averageUsed: 0, rawMaterialName: rawMaterialUsage[date][materialId].rawMaterialName };
                }
                dailyRawMaterialUsage[materialId].averageUsed += rawMaterialUsage[date][materialId].totalUsed;
            }
        }

        for (const materialId in dailyRawMaterialUsage) {
            dailyRawMaterialUsage[materialId].averageUsed /= totalDays; // Average usage per day
        }

        res.status(StatusCodes.OK).json({ rawMaterialUsage, dailyRawMaterialUsage });
    } catch (error) {
        console.error("Error fetching production data:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error fetching production data." });
    }
};

module.exports = {
    saveProductProduction,
    getProductProduction,
    getProductProductionUsage
};
