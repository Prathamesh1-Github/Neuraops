const { getRawMaterialData } = require('../controllers/rawmaterial');
const { getRawMaterialStock } = require('../controllers/rawmaterialstock');
const { getSuppliers } = require('../controllers/supplier');
const { getBusinessCustomers } = require('../controllers/businessCustomer');
const { getChurnData } = require('../controllers/customerInsights');
const { getAllFinanceRecords } = require('../controllers/finance');
const { getAllSalesLedgers, getAllPurchaseLedgers, getAllInvoices } = require('../controllers/financialController');
const { getMachineData } = require('../controllers/machine');
const { getAllOrders } = require('../controllers/order');
const { getPackagingMaterials } = require('../controllers/packagingRawMaterial');
const { getProducts } = require('../controllers/product');
const { getProductionData } = require('../controllers/production');
const { getProductProduction } = require('../controllers/productProduction');
const { StatusCodes } = require("http-status-codes");


const getAllDashboardData = async (req, res) => {
    try {
        const createResWrapper = () => {
            let jsonData;
            return {
                status: () => ({
                    json: (data) => {
                        jsonData = data;
                    }
                }),
                json: (data) => {
                    jsonData = data;
                },
                getData: () => jsonData
            };
        };

        const rawMaterialRes = createResWrapper();
        const rawMaterialStockRes = createResWrapper();
        const supplierRes = createResWrapper();
        const customerRes = createResWrapper();
        const churnRes = createResWrapper();
        const financeRes = createResWrapper();
        const salesLedgerRes = createResWrapper();
        const purchaseLedgerRes = createResWrapper();
        const invoiceRes = createResWrapper();
        const machineRes = createResWrapper();
        const orderRes = createResWrapper();
        const packagingMaterialRes = createResWrapper();
        const productRes = createResWrapper();
        const productionRes = createResWrapper();
        const productProductionRes = createResWrapper();

        await Promise.all([
            getRawMaterialData({}, rawMaterialRes),
            getRawMaterialStock({}, rawMaterialStockRes),
            getSuppliers({}, supplierRes),
            getBusinessCustomers({}, customerRes),
            getChurnData({}, churnRes),
            getAllFinanceRecords({}, financeRes),
            getAllSalesLedgers({}, salesLedgerRes),
            getAllPurchaseLedgers({}, purchaseLedgerRes),
            getAllInvoices({}, invoiceRes),
            getMachineData({}, machineRes),
            getAllOrders({}, orderRes),
            getPackagingMaterials({}, packagingMaterialRes),
            getProducts({}, productRes),
            getProductionData({}, productionRes),
            getProductProduction({}, productProductionRes)
        ]);

        res.status(StatusCodes.OK).json({
            rawMaterials: rawMaterialRes.getData()?.rawMaterials || [],
            rawMaterialStock: rawMaterialStockRes.getData()?.rawMaterialStock || [],
            suppliers: supplierRes.getData()?.suppliers || [],
            customers: customerRes.getData()?.customers || [],
            churn: churnRes.getData()?.churnData || {},
            finance: financeRes.getData()?.finance || [],
            salesLedgers: salesLedgerRes.getData()?.salesLedgers || [],
            purchaseLedgers: purchaseLedgerRes.getData()?.purchaseLedgers || [],
            invoices: invoiceRes.getData()?.invoices || [],
            machines: machineRes.getData()?.machines || [],
            orders: orderRes.getData()?.orders || [],
            packagingMaterials: packagingMaterialRes.getData()?.packagingMaterials || [],
            products: productRes.getData()?.products || [],
            production: productionRes.getData()?.production || [],
            productProduction: productProductionRes.getData()?.productProductions || []
        });

    } catch (error) {
        console.error("Error fetching dashboard data:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error fetching dashboard data." });
    }
};


module.exports = { getAllDashboardData };
