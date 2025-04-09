const SalesLedger = require('../modles/SalesLedger');
const PurchaseLedger = require('../modles/PurchaseLedge');
const Invoice = require('../modles/Invoice');

// Sales Ledger Controllers
const createSalesLedger = async (req, res) => {
    try {
        const ledger = await SalesLedger.create(req.body);
        res.status(201).json({ success: true, ledger });
    } catch (error) {
        res.status(400).json({ success: false, error: error.message });
    }
};

// const updateSalesLedger = async (req, res) => {
//     try {
//         const ledger = await SalesLedger.findByIdAndUpdate(
//             req.params.id,
//             { $push: { receivedPayments: req.body.payment } },
//             { new: true, runValidators: true }
//         );
//         res.status(200).json({ success: true, ledger });
//     } catch (error) {
//         res.status(400).json({ success: false, error: error.message });
//     }
// };

const updateSalesLedger = async (req, res) => {
    try {
        const payment = req.body.payment;

        // Update SalesLedger with new payment
        const ledger = await SalesLedger.findByIdAndUpdate(
            req.params.id,
            { $push: { receivedPayments: payment } },
            { new: true, runValidators: true }
        ).populate('order');

        if (!ledger) {
            return res.status(404).json({ success: false, error: "Ledger not found" });
        }

        // Update the corresponding Order's payments
        const order = await Order.findById(ledger.order._id);

        if (!order) {
            return res.status(404).json({ success: false, error: "Order not found" });
        }

        order.payments.push({
            amount: payment.amount,
            date: payment.date || new Date(),
            transactionId: payment.transactionId,
            mode: payment.mode,
            notes: payment.notes || ""
        });

        // This triggers recalculation via virtuals and updates financialStatus via pre-save
        await order.save();

        res.status(200).json({ success: true, ledger, order });
    } catch (error) {
        res.status(400).json({ success: false, error: error.message });
    }
};


// Purchase Ledger Controllers
const createPurchaseLedger = async (req, res) => {
    try {
        const ledger = await PurchaseLedger.create(req.body);
        res.status(201).json({ success: true, ledger });
    } catch (error) {
        res.status(400).json({ success: false, error: error.message });
    }
};

const updatePurchaseLedger = async (req, res) => {
    try {
        const ledger = await PurchaseLedger.findByIdAndUpdate(
            req.params.id,
            { $push: { paidPayments: req.body.payment } },
            { new: true, runValidators: true }
        );
        res.status(200).json({ success: true, ledger });
    } catch (error) {
        res.status(400).json({ success: false, error: error.message });
    }
};

// Invoice Controllers
const createInvoice = async (req, res) => {
    try {
        const invoice = await Invoice.create(req.body);
        res.status(201).json({ success: true, invoice });
    } catch (error) {
        res.status(400).json({ success: false, error: error.message });
    }
};

const getInvoicesByOrder = async (req, res) => {
    try {
        const invoices = await Invoice.find({ order: req.params.orderId })
            .populate('customer')
            .populate('items.product');
        res.status(200).json({ success: true, invoices });
    } catch (error) {
        res.status(400).json({ success: false, error: error.message });
    }
};

const updateInvoiceStatus = async (req, res) => {
    try {
        const invoice = await Invoice.findByIdAndUpdate(
            req.params.id,
            { status: req.body.status },
            { new: true, runValidators: true }
        );
        res.status(200).json({ success: true, invoice });
    } catch (error) {
        res.status(400).json({ success: false, error: error.message });
    }
};

// --- SALES LEDGER ---

const getAllSalesLedgers = async (req, res) => {
    try {
        const ledgers = await SalesLedger.find()
            .populate('order')
            .populate('customer');
        res.status(200).json({ success: true, ledgers });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
};

const getSingleSalesLedger = async (req, res) => {
    try {
        const ledger = await SalesLedger.findById(req.params.id)
            .populate('order')
            .populate('customer');
        if (!ledger) return res.status(404).json({ success: false, message: 'Sales ledger not found' });
        res.status(200).json({ success: true, ledger });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
};

const getAllActiveSalesLedgers = async (req, res) => {
    try {
        const ledgers = await SalesLedger.find()
            .populate({
                path: 'order',
                populate: [
                    { path: 'customerId', select: 'customerName' },
                    { path: 'productId', select: 'productName' }
                ]
            })
            .populate('customer');

        const activeLedgers = ledgers
            .map(ledger => {
                const order = ledger.order;
                const totalReceived = ledger.receivedPayments.reduce((sum, p) => sum + p.amount, 0);
                const advance = order.advancePayment?.amount || 0;
                const deliveredValue = order.quantityDelivered * order.sellingPrice;
                const creditNotes = order.creditNotes?.reduce((sum, note) => sum + (note.status !== 'Adjusted' ? note.amount : 0), 0) || 0;

                const totalOrderValue = (order.quantityOrdered * order.sellingPrice) + order.deliveryCost;
                const totalPaid = totalReceived;
                const overallBalance = totalOrderValue - totalPaid - creditNotes;
                const totalIngoOutgo = deliveredValue - (totalPaid + creditNotes);

                return {
                    ...ledger.toObject(),
                    customerName: ledger.customer?.customerName,
                    orderInfo: {
                        productName: order.productId?.productName,
                        quantityOrdered: order.quantityOrdered,
                        quantityDelivered: order.quantityDelivered,
                        deliveredValue,
                        advance,
                        totalReceived,
                        totalOrderValue,
                        creditNotes,
                        overallBalance,
                        totalIngoOutgo
                    }
                };
            })
            .filter(ledger => ledger.orderInfo.overallBalance > 0);

        res.status(200).json({ success: true, ledgers: activeLedgers });
    } catch (error) {
        console.error(error);
        res.status(500).json({ success: false, error: error.message });
    }
};



// --- PURCHASE LEDGER ---

const getAllPurchaseLedgers = async (req, res) => {
    try {
        const ledgers = await PurchaseLedger.find();
        res.status(200).json({ success: true, ledgers });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
};

const getSinglePurchaseLedger = async (req, res) => {
    try {
        const ledger = await PurchaseLedger.findById(req.params.id)
            .populate('items.rawMaterial');
        if (!ledger) return res.status(404).json({ success: false, message: 'Purchase ledger not found' });
        res.status(200).json({ success: true, ledger });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
};

// --- INVOICES ---

const getAllInvoices = async (req, res) => {
    try {
        const invoices = await Invoice.find()
            .populate('order')
            .populate('salesLedger')
            .populate('customer')
            .populate('items.product');
        res.status(200).json({ success: true, invoices });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
};

const getSingleInvoice = async (req, res) => {
    try {
        const invoice = await Invoice.findById(req.params.id)
            .populate('order')
            .populate('salesLedger')
            .populate('customer')
            .populate('items.product');
        if (!invoice) return res.status(404).json({ success: false, message: 'Invoice not found' });
        res.status(200).json({ success: true, invoice });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
};


// Export All
module.exports = {
    createSalesLedger,
    updateSalesLedger,
    getAllSalesLedgers,
    getSingleSalesLedger,

    createPurchaseLedger,
    updatePurchaseLedger,
    getAllPurchaseLedgers,
    getSinglePurchaseLedger,

    createInvoice,
    getInvoicesByOrder,
    getAllInvoices,
    getSingleInvoice,
    updateInvoiceStatus,

    getAllActiveSalesLedgers,
};

