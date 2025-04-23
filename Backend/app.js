require('dotenv').config();
require('express-async-errors');
const express = require('express');

const app = express();

const cors = require('cors')
const corsOptions ={
    origin:'*'
}

// connectDB
const connectDB = require('./db/connect')

// routers
const productionRouter = require('./routes/production')
const machineRouter = require('./routes/machine')
const rawmaterialRouter = require('./routes/rawmaterial')
const packagingRawmaterialRouter = require('./routes/packaginRawMaterial')
const productRouter = require('./routes/product')
const supplierRouter = require('./routes/supplier')
const rawmaterialstockRouter = require('./routes/rawmaterialstock')
const businessCustomerRouter = require('./routes/businessCustomer')
const orderRouter = require('./routes/order')
const productProductionRouter = require('./routes/productProduction')
const financeRouter = require('./routes/finance')
const customerInsights = require('./routes/customerInsights')
const financialRouter = require('./routes/financialRoutes')
const getAllDashboardData = require('./routes/getAllDashboardData')
const manualJobRouter = require('./routes/manualJob')
const manualJobProductionRoutes = require('./routes/manualJobProductionRoutes')

const productionPlanRouter = require('./routes/productionPlan')

const productionOutputs = require('./routes/productionOutputs')
const semiFinishedProduct = require('./routes/semiFinishedProductRoutes')

const productionInsights = require('./routes/productionInsights')


app.use(express.json());

// extra packages

// routes

app.use(cors(corsOptions))

app.use('/api/v1/production', productionRouter)
app.use('/api/v1/machine', machineRouter)
app.use('/api/v1/rawmaterial', rawmaterialRouter)
app.use('/api/v1/product', productRouter)
app.use('/api/v1/rawmaterialstock', rawmaterialstockRouter)
app.use('/api/v1/packaging-materials', packagingRawmaterialRouter)
app.use('/api/v1/suppliers', supplierRouter)
app.use('/api/v1/businessCustomer', businessCustomerRouter)
app.use("/api/v1/orders", orderRouter);
app.use("/api/v1/productproduction", productProductionRouter);
app.use("/api/v1/finance", financeRouter);
app.use("/api/v1/financial", financialRouter);
app.use("/api/v1/manualjob", manualJobRouter);
app.use("/api/v1/", customerInsights);


app.use("/api/v1/production-plan", productionPlanRouter);

app.use("/api/v1/getalldatadashboard", getAllDashboardData);


app.use("/api/v1/productionoutput", productionOutputs);
app.use("/api/v1/semifinished", semiFinishedProduct);   

app.use('/api/v1/manual-job-productions', manualJobProductionRoutes);

app.use('/api/v1/production-insights', productionInsights);


const port = process.env.PORT || 3000;

const start = async () => {
    try {
        await connectDB(process.env.MONGO_URI)
        app.listen(port, () => {
            console.log(`Server is listening on port: ${port}......`)
        })
    } catch (error) {
        console.log(error)
    }
}

start();
