const ProductProduction = require('../modles/ProductProduction');
const Product = require('../modles/Product');
const RawMaterial = require('../modles/RawMaterial');
const SemiFinishedProduct = require('../modles/SemiFinishedProduct');
const { StatusCodes } = require('http-status-codes');

const saveProductProduction = async (req, res) => {
    try {
        const productionData = req.body;

        // Save the production entry
        const savedProduction = await ProductProduction.create(productionData);

        // Try to find in finished or semi-finished
        let product = await Product.findById(productionData.productId);
        let isSemiFinished = false;
        
        if (!product) {
            product = await SemiFinishedProduct.findById(productionData.productId);
            isSemiFinished = true;
        }

        if (!product) {
            return res.status(StatusCodes.NOT_FOUND).json({ message: "Product not found" });
        }

        // Handle raw materials and semi-finished products from actualMaterialUsed
        if (productionData.actualMaterialUsed) {
            for (const [materialId, quantity] of Object.entries(productionData.actualMaterialUsed)) {
                if (!quantity || quantity <= 0) continue;

                // First try to find as raw material
                const rawMaterial = await RawMaterial.findOne({ rawMaterialCode: materialId });
                if (rawMaterial) {
                    // Update raw material stock using updateOne to avoid validation
                    await RawMaterial.updateOne(
                        { rawMaterialCode: materialId },
                        { $inc: { currentStockLevel: -quantity } }
                    );
                    continue;
                }

                // If not a raw material, try to find as semi-finished product
                const semiFinishedProduct = await SemiFinishedProduct.findById(materialId);
                if (semiFinishedProduct) {
                    semiFinishedProduct.currentStock -= quantity;
                    await semiFinishedProduct.save();
                }
            }
        }

        // Update the produced product's stock
        if (isSemiFinished) {
            // Update semi-finished product stock
            await SemiFinishedProduct.updateOne(
                { _id: productionData.productId },
                { $inc: { currentStock: productionData.goodUnitsProduced } }
            );
        } else {
            // Update finished product stock
            await Product.updateOne(
                { _id: productionData.productId },
                { $inc: { currentStock: productionData.goodUnitsProduced } }
            );
        }

        return res.status(StatusCodes.CREATED).json({ 
            message: "Production data saved successfully", 
            savedProduction 
        });

    } catch (error) {
        console.error("Error saving production:", error);
        return res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ 
            message: "Failed to save production data",
            error: error.message 
        });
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


// CONTROLLER: Estimate material usage from production input (without saving)
const getEstimatedMaterialUsage = async (req, res) => {
    try {
        const productionData = req.body;
        const materialUsage = {};
        const semiFinishedUsage = {};

        for (const data of productionData) {
            // Find the product (either finished or semi-finished)
            let product = await Product.findById(data.productId);
            if (!product) {
                product = await SemiFinishedProduct.findById(data.productId);
            }

            if (!product) continue;

            const multiplier = data.totalUnitsProduced;

            // Calculate raw material usage
            if (product.rawMaterials && Array.isArray(product.rawMaterials)) {
                for (const mat of product.rawMaterials) {
                    const qty = mat.quantity * multiplier;
                    if (!materialUsage[mat.rawMaterialId]) materialUsage[mat.rawMaterialId] = 0;
                    materialUsage[mat.rawMaterialId] += qty;
                }
            }

            // Calculate semi-finished product usage
            if (product.semiFinishedComponents && Array.isArray(product.semiFinishedComponents)) {
                for (const semi of product.semiFinishedComponents) {
                    const qty = semi.quantity * multiplier;
                    if (!semiFinishedUsage[semi.productId]) semiFinishedUsage[semi.productId] = 0;
                    semiFinishedUsage[semi.productId] += qty;
                }
            }
        }

        res.status(200).json({
            estimatedMaterialUsage: materialUsage,
            estimatedSemiFinishedUsage: semiFinishedUsage
        });
    } catch (error) {
        console.error("Error estimating usage:", error);
        res.status(500).json({ message: "Error calculating estimated usage." });
    }
};

// CONTROLLER: Aggregate actual material used from submitted production data
const getActualMaterialUsage = async (req, res) => {
    try {
        const productionData = req.body; // Array of production entries with actualMaterialUsed field
        const usage = {};

        for (const data of productionData) {
            if (!data.actualMaterialUsed) continue;

            for (const [matId, qty] of Object.entries(data.actualMaterialUsed)) {
                if (!usage[matId]) usage[matId] = 0;
                usage[matId] += qty;
            }
        }

        res.status(StatusCodes.OK).json({ actualMaterialUsage: usage });
    } catch (error) {
        console.error("Error extracting actual usage:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error extracting actual usage." });
    }
};



module.exports = {
    saveProductProduction,
    getProductProduction,
    getProductProductionUsage,
    getEstimatedMaterialUsage,
    getActualMaterialUsage
};
