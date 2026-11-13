const { StatusCodes } = require('http-status-codes');
const { CustomAPIError } = require('../errors');

/**
 * Central error handler. Always responds with:
 *   { message: string, fields?: { [field]: string } }
 * so the frontend can show a clear toast and highlight the exact fields.
 */
// eslint-disable-next-line no-unused-vars
const errorHandlerMiddleware = (err, req, res, next) => {
    if (err instanceof CustomAPIError) {
        return res.status(err.statusCode || StatusCodes.BAD_REQUEST).json({ message: err.message });
    }

    // Mongoose schema validation
    if (err.name === 'ValidationError' && err.errors) {
        const fields = {};
        for (const [path, e] of Object.entries(err.errors)) {
            // Schema messages are written for people ("Service contact is required"); use them as-is.
            fields[path] = e.kind === 'enum' ? `Choose one of: ${(e.properties?.enumValues || []).join(', ')}` : e.message;
        }
        const first = Object.values(fields)[0];
        return res.status(StatusCodes.BAD_REQUEST).json({ message: first || 'Validation failed', fields });
    }

    // Duplicate unique key
    if (err.code === 11000) {
        const field = Object.keys(err.keyValue || err.keyPattern || {})[0] || 'value';
        const value = err.keyValue ? err.keyValue[field] : '';
        return res.status(StatusCodes.CONFLICT).json({
            message: `A record with ${field} "${value}" already exists`,
            fields: { [field]: 'Must be unique — this value is already used' },
        });
    }

    // Bad ObjectId etc.
    if (err.name === 'CastError') {
        return res.status(StatusCodes.BAD_REQUEST).json({ message: `Invalid value for ${err.path}` });
    }

    console.error(err);
    return res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: err.message || 'Something went wrong' });
};

module.exports = errorHandlerMiddleware;
