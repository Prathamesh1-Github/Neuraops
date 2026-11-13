const express = require('express');

const { machines, rawMaterials, packagingMaterials, suppliers, customers, manualJobs, products, productCostPreview } = require('../controllers/masters');
const production = require('../controllers/production');
const productProduction = require('../controllers/productProduction');
const stock = require('../controllers/rawmaterialstock');
const order = require('../controllers/order');
const financial = require('../controllers/financialController');
const finance = require('../controllers/finance');
const dashboard = require('../controllers/dashboard');
const insights = require('../controllers/customerInsights');

const router = express.Router();

/** Mounts list/create on `path` and get/update/delete on `path/:id`. */
const resource = (path, c) => {
    router.route(path).get(c.list).post(c.create);
    router.route(`${path}/:id`).get(c.get).put(c.update).patch(c.update).delete(c.remove);
};

// ---- Master data ----
resource('/machine', machines);
router.get('/rawmaterial/low-stock', async (req, res) => {
    const RawMaterial = require('../models/RawMaterial');
    const lowStockMaterials = await RawMaterial.find({ $expr: { $lte: ['$currentStockLevel', '$reorderPoint'] } });
    res.json({ lowStockMaterials });
});
resource('/rawmaterial', rawMaterials);
resource('/packaging-materials', packagingMaterials);
resource('/suppliers', suppliers);
resource('/businessCustomer', customers);
resource('/manualjob', manualJobs);
router.post('/product/cost-preview', productCostPreview);
resource('/product', products);

// ---- Production ----
router.get('/production/summary', production.getProductionSummary);
router.get('/production/latest', production.getLatestProductionData);
router.get('/production/machineaverage', production.getAveragedProductionDataByMachine);
router.post('/production/batch', production.saveProductionBatch);
router.route('/production').get(production.getProductionData).post(production.saveProductionData);
router.route('/production/:id').put(production.updateProduction).delete(production.deleteProduction);

router.get('/productproduction/productproductionusage', productProduction.getProductProductionUsage);
router.post('/productproduction/estimated', productProduction.getEstimatedMaterialUsage);
router.post('/productproduction/actual', productProduction.getActualMaterialUsage);
router.post('/productproduction/batch', productProduction.saveProductProductionBatch);
router.route('/productproduction').get(productProduction.getProductProduction).post(productProduction.saveProductProduction);
router.delete('/productproduction/:id', productProduction.deleteProductProduction);

// ---- Stock intake (GRN) ----
router.route('/rawmaterialstock').get(stock.getRawMaterialStock).post(stock.saveRawMaterialStock);

// ---- Orders ----
router.get('/orders/in-progress', order.getInProgressOrders);
router.get('/orders/completed', order.getCompletedOrders);
router.get('/orders/orders-by-product', order.getOrdersByProductCurrentMonth);
router.get('/orders/orders-by-customer', order.getOrdersByCustomerCurrentMonth);
router.get('/orders/status-metrics', order.getOrderStatusMetrics);
router.get('/orders/in-progress-metrics', order.getInProgressOrderMetrics);
router.get('/orders/customer-insights', order.getCustomerInsights);
router.get('/orders/sales-pipeline', order.getSalesPipeline);
router.put('/orders/bulk-deliver', order.bulkDeliverOrders);
router.put('/orders/deliver/:id', order.deliverOrder);
router.put('/orders/complete/:id', order.completeOrder);
router.put('/orders/cancel/:id', order.cancelOrder);
router.post('/orders/:id/payments', order.addPayment);
router.post('/orders/:id/credit-notes', order.addCreditNote);
router.get('/orders/customer/:id', insights.getCustomerOrders);
router.get('/orders/:id', order.getOrderById);
router.route('/orders').get(order.getAllOrders).post(order.createOrder);

// ---- Customer insights ----
router.get('/customer-insights/churn', insights.getChurnData);
router.get('/customers/:id', insights.getCustomerById);

// ---- Ledgers & invoices ----
router.get('/financial/overview', financial.getFinancialOverview);
router.get('/financial/sales-ledger/active', financial.getAllActiveSalesLedgers);
router.route('/financial/sales-ledger').get(financial.getAllSalesLedgers).post(financial.createSalesLedger);
router.route('/financial/sales-ledger/:id').get(financial.getSingleSalesLedger).put(financial.updateSalesLedger);
router.route('/financial/purchase-ledger').get(financial.getAllPurchaseLedgers).post(financial.createPurchaseLedger);
router.route('/financial/purchase-ledger/:id').get(financial.getSinglePurchaseLedger).put(financial.updatePurchaseLedger);
router.get('/financial/invoice/order/:orderId', financial.getInvoicesByOrder);
router.put('/financial/invoice/:id/status', financial.updateInvoiceStatus);
router.route('/financial/invoice').get(financial.getAllInvoices).post(financial.createInvoice);
router.get('/financial/invoice/:id', financial.getSingleInvoice);

// ---- Monthly finance ----
router.get('/finance/suggest', finance.suggestFinance);
router.get('/finance/latest', finance.getLatestFinance);
router.route('/finance').get(finance.getAllFinanceRecords).post(finance.createFinance);
router.route('/finance/:id').get(finance.getFinanceById).put(finance.updateFinance).delete(finance.deleteFinance);

// ---- Dashboard ----
router.get('/dashboard/summary', dashboard.getDashboardSummary);
router.get('/dashboard/inventory', dashboard.getInventoryOverview);

router.get('/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

module.exports = router;
