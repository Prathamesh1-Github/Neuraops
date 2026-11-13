const notFound = (req, res) => res.status(404).json({ message: `Route ${req.method} ${req.originalUrl} does not exist` });

module.exports = notFound;
