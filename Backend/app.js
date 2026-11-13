require('dotenv').config();
require('express-async-errors');
const express = require('express');
const cors = require('cors');

const connectDB = require('./db/connect');
const apiRouter = require('./routes');
const notFound = require('./middleware/not-found');
const errorHandler = require('./middleware/error-handler');

const app = express();

app.use(cors({ origin: process.env.CORS_ORIGIN || '*' }));
app.use(express.json({ limit: '1mb' }));

app.use('/api/v1', apiRouter);

app.use(notFound);
app.use(errorHandler);

const port = process.env.PORT || 3000;

const start = async () => {
    try {
        await connectDB(process.env.MONGO_URI);
        app.listen(port, () => console.log(`Server is listening on port: ${port}......`));
    } catch (error) {
        console.error('Failed to start server:', error.message);
        process.exit(1);
    }
};

if (require.main === module) start();

module.exports = app;
