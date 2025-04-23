// controllers/productionInsightsController.js
const Product = require('../modles/Product');
const ProductProduction = require('../modles/ProductProduction');
const Production = require('../modles/Production');
const Machine = require('../modles/Machine');
const SemiFinishedProduct = require('../modles/SemiFinishedProduct');

const ManualJobProduction = require('../modles/ManualJobProduction');
const ManualJob = require('../modles/ManualJob');


const getProductionInsights = async (req, res) => {
    try {
        const productions = await ProductProduction.find({});
        const insightsByProduct = {};
        let totalUnits = 0, goodUnits = 0, goodUnitsNoRework = 0, scrap = 0;
        const rawMaterialDelta = {};

        for (const prod of productions) {
            // Fetch product or semi-finished product based on type
            let productData;
            if (prod.productType === 'Product') {
                productData = await Product.findById(prod.productId);
            } else if (prod.productType === 'SemiFinishedProduct') {
                productData = await SemiFinishedProduct.findById(prod.productId);
            }

            if (!productData) continue; // skip if product not found

            const productId = prod.productId.toString();

            if (!insightsByProduct[productId]) {
                insightsByProduct[productId] = {
                    product: productData,
                    productType: prod.productType,
                    totalUnitsProduced: 0,
                    goodUnitsProduced: 0,
                    goodUnitsWithoutRework: 0,
                    scrapUnits: 0,
                    actualMaterialUsed: {},
                    estimatedMaterialUsed: {},
                };
            }

            const p = insightsByProduct[productId];
            p.totalUnitsProduced += prod.totalUnitsProduced;
            p.goodUnitsProduced += prod.goodUnitsProduced;
            p.goodUnitsWithoutRework += prod.goodUnitsWithoutRework;
            p.scrapUnits += prod.scrapUnits;

            // Merge material usage
            for (let [key, val] of prod.actualMaterialUsed.entries()) {
                p.actualMaterialUsed[key] = (p.actualMaterialUsed[key] || 0) + val;
                rawMaterialDelta[key] = (rawMaterialDelta[key] || 0) + val;
            }

            for (let [key, val] of prod.estimatedMaterialUsed.entries()) {
                p.estimatedMaterialUsed[key] = (p.estimatedMaterialUsed[key] || 0) + val;
                rawMaterialDelta[key] = (rawMaterialDelta[key] || 0) - val;
            }

            totalUnits += prod.totalUnitsProduced;
            goodUnits += prod.goodUnitsProduced;
            goodUnitsNoRework += prod.goodUnitsWithoutRework;
            scrap += prod.scrapUnits;
        }

        const results = Object.values(insightsByProduct).map(p => {
            const costPerUnit = (p.product.totalMaterialCost + p.product.laborCost + p.product.machineCost + p.product.overheadCost);
            const totalProductionCost = costPerUnit * p.totalUnitsProduced;

            return {
                product: p.product,
                productType: p.productType,
                totalUnitsProduced: p.totalUnitsProduced,
                goodUnitsWithoutRework: p.goodUnitsWithoutRework,
                scrapUnits: p.scrapUnits,
                reworkRatio: ((p.goodUnitsProduced - p.goodUnitsWithoutRework) / p.totalUnitsProduced).toFixed(4),
                yieldPercentage: (p.goodUnitsProduced / p.totalUnitsProduced * 100).toFixed(2),
                rawMaterialEfficiency: p.actualMaterialUsed,
                estimatedMaterial: p.estimatedMaterialUsed,
                productionCost: totalProductionCost.toFixed(2),
            };
        });

        const overall = {
            totalUnitsProduced: totalUnits,
            goodUnitsWithoutRework: goodUnitsNoRework,
            scrapUnits: scrap,
            reworkRatio: ((goodUnits - goodUnitsNoRework) / totalUnits).toFixed(4),
            yieldPercentage: (goodUnits / totalUnits * 100).toFixed(2),
            rawMaterialDifference: rawMaterialDelta,
        };

        return res.json({ overall, insights: results });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    }
};



// const getProductionInsights = async (req, res) => {
//     try {
//         const productions = await ProductProduction.find({}).populate('productId');
//         const insightsByProduct = {};
//         let totalUnits = 0, goodUnits = 0, goodUnitsNoRework = 0, scrap = 0;
//         const rawMaterialDelta = {};

//         for (const prod of productions) {
//             const productId = prod.productId._id.toString();

//             if (!insightsByProduct[productId]) {
//                 insightsByProduct[productId] = {
//                     product: prod.productId,
//                     totalUnitsProduced: 0,
//                     goodUnitsProduced: 0,
//                     goodUnitsWithoutRework: 0,
//                     scrapUnits: 0,
//                     actualMaterialUsed: {},
//                     estimatedMaterialUsed: {},
//                 };
//             }

//             const p = insightsByProduct[productId];
//             p.totalUnitsProduced += prod.totalUnitsProduced;
//             p.goodUnitsProduced += prod.goodUnitsProduced;
//             p.goodUnitsWithoutRework += prod.goodUnitsWithoutRework;
//             p.scrapUnits += prod.scrapUnits;

//             // Merge material usage
//             for (let [key, val] of prod.actualMaterialUsed.entries()) {
//                 p.actualMaterialUsed[key] = (p.actualMaterialUsed[key] || 0) + val;
//                 rawMaterialDelta[key] = (rawMaterialDelta[key] || 0) + val;
//             }

//             for (let [key, val] of prod.estimatedMaterialUsed.entries()) {
//                 p.estimatedMaterialUsed[key] = (p.estimatedMaterialUsed[key] || 0) + val;
//                 rawMaterialDelta[key] = (rawMaterialDelta[key] || 0) - val;
//             }

//             totalUnits += prod.totalUnitsProduced;
//             goodUnits += prod.goodUnitsProduced;
//             goodUnitsNoRework += prod.goodUnitsWithoutRework;
//             scrap += prod.scrapUnits;
//         }

//         // Compute metrics
//         const results = Object.values(insightsByProduct).map(p => {
//             const totalProductionCost = (p.product.totalMaterialCost + p.product.laborCost + p.product.machineCost + p.product.overheadCost)*p.totalUnitsProduced;

//             return {
//                 product: p.product,
//                 totalUnitsProduced: p.totalUnitsProduced,
//                 goodUnitsWithoutRework: p.goodUnitsWithoutRework,
//                 scrapUnits: p.scrapUnits,
//                 reworkRatio: ((p.goodUnitsProduced - p.goodUnitsWithoutRework) / p.totalUnitsProduced).toFixed(4),
//                 yieldPercentage: (p.goodUnitsProduced / p.totalUnitsProduced * 100).toFixed(2),
//                 rawMaterialEfficiency: p.actualMaterialUsed,
//                 estimatedMaterial: p.estimatedMaterialUsed,
//                 productionCost: totalProductionCost.toFixed(2),
//             };
//         });

//         const overall = {
//             totalUnitsProduced: totalUnits,
//             goodUnitsWithoutRework: goodUnitsNoRework,
//             scrapUnits: scrap,
//             reworkRatio: ((goodUnits - goodUnitsNoRework) / totalUnits).toFixed(4),
//             yieldPercentage: (goodUnits / totalUnits * 100).toFixed(2),
//             rawMaterialDifference: rawMaterialDelta,
//         };

//         return res.json({ overall, insights: results });
//     } catch (err) {
//         console.error(err);
//         res.status(500).json({ error: "Internal server error" });
//     }
// };



// Helper function to calculate the OEE for a machine or overall
const calculateOEE = (availability, performance, quality) => {
    return (availability * performance * quality) / 10000;
};

// Controller function to get production KPIs
const getProductionKPIs = async (req, res) => {
    try {
        const productions = await Production.find();
        const machines = await Machine.find();

        // Group productions by machineId
        const machineGroups = {};

        for (const production of productions) {
            if (!machineGroups[production.machineId]) {
                machineGroups[production.machineId] = [];
            }
            machineGroups[production.machineId].push(production);
        }

        const machineSpecificKPIs = [];
        let overall = {
            oee: 0,
            availability: 0,
            performance: 0,
            quality: 0,
            downtimePercent: 0,
            cycleTimeUtilization: 0,
            energyCostPerUnit: 0
        };

        const machineIds = Object.keys(machineGroups);

        for (const machineId of machineIds) {
            const machine = machines.find(m => m.machineId === machineId);
            const records = machineGroups[machineId];

            let sum = {
                oee: 0,
                availability: 0,
                performance: 0,
                quality: 0,
                downtimePercent: 0,
                cycleTimeUtilization: 0,
                energyCostPerUnit: 0
            };

            for (const production of records) {
                const availability = (production.actualMachineRunTime / machine.availableMachineTime) * 100;
                const performance = (machine.idealCycleTime * production.goodUnitsProduced) / production.actualMachineRunTime;
                const quality = (production.goodUnitsProduced / production.totalUnitsProduced) * 100;
                const downtimePercent = (production.totalDowntime / production.actualProductionTime) * 100;
                const cycleTimeUtilization = production.actualProductionTime / (machine.idealCycleTime * production.totalUnitsProduced);
                const energyCostPerUnit = machine.energyConsumptionPerUnit * machine.materialCostPerUnit;

                const oee = calculateOEE(availability, performance, quality);

                sum.availability += availability;
                sum.performance += performance;
                sum.quality += quality;
                sum.downtimePercent += downtimePercent;
                sum.cycleTimeUtilization += cycleTimeUtilization;
                sum.energyCostPerUnit += energyCostPerUnit;
                sum.oee += oee;
            }

            const count = records.length;
            const avg = {
                machineId,
                oee: sum.oee / count,
                availability: sum.availability / count,
                performance: sum.performance / count,
                quality: sum.quality / count,
                downtimePercent: sum.downtimePercent / count,
                cycleTimeUtilization: sum.cycleTimeUtilization / count,
                energyCostPerUnit: sum.energyCostPerUnit / count
            };

            machineSpecificKPIs.push(avg);

            // Add to overall totals
            overall.oee += avg.oee;
            overall.availability += avg.availability;
            overall.performance += avg.performance;
            overall.quality += avg.quality;
            overall.downtimePercent += avg.downtimePercent;
            overall.cycleTimeUtilization += avg.cycleTimeUtilization;
            overall.energyCostPerUnit += avg.energyCostPerUnit;
        }

        const totalMachines = machineSpecificKPIs.length;
        overall.oee /= totalMachines;
        overall.availability /= totalMachines;
        overall.performance /= totalMachines;
        overall.quality /= totalMachines;
        overall.downtimePercent /= totalMachines;
        overall.cycleTimeUtilization /= totalMachines;
        overall.energyCostPerUnit /= totalMachines;

        return res.json({
            overall,
            machineSpecific: machineSpecificKPIs
        });

    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Internal server error" });
    }
};

const getManualJobKPIs = async (req, res) => {
  try {
    const productions = await ManualJobProduction.find().lean();
    const manualJobs = await ManualJob.find().lean();

    const jobMap = {};
    manualJobs.forEach(job => {
      jobMap[job._id.toString()] = job;
    });

    let overall = {
      totalOutput: 0,
      totalTime: 0,
      totalScrap: 0,
      totalRework: 0,
      totalCost: 0
    };

    const breakdown = {};

    for (const prod of productions) {
      const {
        manualJobId,
        outputQuantity,
        scrapQuantity,
        reworkQuantity,
        actualTimeTaken
      } = prod;

      const job = jobMap[manualJobId?.toString()];
      if (!job) continue;

      // Productivity metrics
      const laborProductivity = outputQuantity / actualTimeTaken;
      const scrapPercent = (scrapQuantity / (outputQuantity + scrapQuantity)) * 100;
      const reworkPercent = (reworkQuantity / outputQuantity) * 100;
      const avgTimePerUnit = actualTimeTaken / outputQuantity;

      // Cost Calculation
      let costImpact = 0;
      if (job.costType === 'Hourly') {
        costImpact = (job.hourlyCostRate || 0) * (actualTimeTaken / 60);
      } else if (job.costType === 'Per Unit') {
        costImpact = (job.costPerUnit || 0) * outputQuantity;
      } else if (job.costType === 'Fixed') {
        costImpact = job.fixedCostPerDay || 0;
      }

      // Aggregate overall
      overall.totalOutput += outputQuantity;
      overall.totalTime += actualTimeTaken;
      overall.totalScrap += scrapQuantity;
      overall.totalRework += reworkQuantity;
      overall.totalCost += costImpact;

      // Per manual job + product breakdown
      const key = `${manualJobId}_${prod.productId}`;
      if (!breakdown[key]) {
        breakdown[key] = {
          manualJobId,
          productId: prod.productId,
          productType: prod.productType,
          totalOutput: 0,
          totalScrap: 0,
          totalRework: 0,
          totalTime: 0,
          totalCost: 0,
        };
      }

      breakdown[key].totalOutput += outputQuantity;
      breakdown[key].totalScrap += scrapQuantity;
      breakdown[key].totalRework += reworkQuantity;
      breakdown[key].totalTime += actualTimeTaken;
      breakdown[key].totalCost += costImpact;
    }

    // Final calculations
    const overallMetrics = {
      manualLaborProductivity: overall.totalOutput / overall.totalTime,
      scrapPercent: (overall.totalScrap / (overall.totalOutput + overall.totalScrap)) * 100,
      reworkPercent: (overall.totalRework / overall.totalOutput) * 100,
      avgTimePerUnit: overall.totalTime / overall.totalOutput,
      totalCostImpact: overall.totalCost
    };

    const detailedBreakdown = Object.values(breakdown).map(item => ({
      ...item,
      manualLaborProductivity: item.totalOutput / item.totalTime,
      scrapPercent: (item.totalScrap / (item.totalOutput + item.totalScrap)) * 100,
      reworkPercent: (item.totalRework / item.totalOutput) * 100,
      avgTimePerUnit: item.totalTime / item.totalOutput,
      costImpact: item.totalCost
    }));

    return res.status(200).json({
      success: true,
      overall: overallMetrics,
      breakdown: detailedBreakdown
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, error: 'Server Error' });
  }
};


const getManualJobProductionKPI = async (req, res) => {
    try {
        const productions = await ManualJobProduction.find({});

        if (productions.length === 0) {
            return res.status(200).json({ success: true, data: [], message: 'No production records found' });
        }

        let totalOutput = 0;
        let totalRework = 0;
        let totalScrap = 0;
        let totalTime = 0;

        const groupedData = {};

        // Loop through all entries
        productions.forEach(p => {
            const key = `${p.manualJobId}_${p.productId}`;

            totalOutput += p.outputQuantity;
            totalRework += p.reworkQuantity;
            totalScrap += p.scrapQuantity;
            totalTime += p.actualTimeTaken;

            if (!groupedData[key]) {
                groupedData[key] = {
                    manualJobId: p.manualJobId,
                    productId: p.productId,
                    productType: p.productType,
                    outputQuantity: 0,
                    reworkQuantity: 0,
                    scrapQuantity: 0,
                    actualTimeTaken: 0
                };
            }

            groupedData[key].outputQuantity += p.outputQuantity;
            groupedData[key].reworkQuantity += p.reworkQuantity;
            groupedData[key].scrapQuantity += p.scrapQuantity;
            groupedData[key].actualTimeTaken += p.actualTimeTaken;
        });

        // Overall KPIs
        const overall = {
            manualLaborProductivity: totalOutput / totalTime || 0,
            scrapPercentage: totalScrap / (totalOutput + totalScrap) * 100 || 0,
            reworkPercentage: totalRework / totalOutput * 100 || 0,
            avgManualTimePerUnit: totalTime / totalOutput || 0
        };

        // Specific KPIs
        const specifics = Object.values(groupedData).map(item => {
            return {
                manualJobId: item.manualJobId,
                productId: item.productId,
                productType: item.productType,
                manualLaborProductivity: item.outputQuantity / item.actualTimeTaken || 0,
                scrapPercentage: item.scrapQuantity / (item.outputQuantity + item.scrapQuantity) * 100 || 0,
                reworkPercentage: item.reworkQuantity / item.outputQuantity * 100 || 0,
                avgManualTimePerUnit: item.actualTimeTaken / item.outputQuantity || 0,
                totalOutput: item.outputQuantity,
                totalTime: item.actualTimeTaken
            };
        });

        return res.status(200).json({
            success: true,
            overall,
            specifics
        });

    } catch (err) {
        console.error(err);
        return res.status(500).json({ success: false, message: 'Server error' });
    }
};


module.exports = { getProductionKPIs, getProductionInsights, getManualJobProductionKPI, getManualJobKPIs };
