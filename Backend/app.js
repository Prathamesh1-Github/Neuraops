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
const productRouter = require('./routes/product')

app.use(express.json());

// extra packages

// routes

app.use(cors(corsOptions))

app.use('/api/v1/production', productionRouter)
app.use('/api/v1/machine', machineRouter)
app.use('/api/v1/rawmaterial', rawmaterialRouter)
app.use('/api/v1/product', productRouter)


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
