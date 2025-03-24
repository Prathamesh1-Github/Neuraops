const Production = require('../modles/Production');
const { StatusCodes } = require('http-status-codes');
const moment = require('moment');

// Save Production Data
const saveProductionData = async (req, res) => {
    try {
        const productionData = await Production.create(req.body);
        res.status(StatusCodes.CREATED).json({ productionData });
    } catch (error) {
        console.error("Error saving production data:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error saving production data." });
    }
};

// Get All Production Data
const getProductionData = async (req, res) => {
    try {
        const productions = await Production.find().sort({ createdAt: -1 });
        res.status(StatusCodes.OK).json({ productions });
    } catch (error) {
        console.error("Error fetching production data:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error fetching production data." });
    }
};

// Get Production Data by Date Filter
const getFilteredProductionData = async (req, res) => {
    try {
        const { filter } = req.params;
        let startDate, endDate;

        const today = moment().endOf('day'); 

        if (filter === 'daily') {
            startDate = moment().subtract(1, 'days').startOf('day');
            endDate = today;
        } else if (filter === 'weekly') {
            startDate = moment().subtract(2, 'weeks').startOf('week');
            endDate = today;
        } else if (filter === 'monthly') {
            startDate = moment().subtract(2, 'months').startOf('month');
            endDate = today;
        } else if (filter === 'yearly') {
            startDate = moment().subtract(2, 'years').startOf('year');
            endDate = today;
        } else {
            return res.status(StatusCodes.BAD_REQUEST).json({ message: "Invalid filter type." });
        }

        const productions = await Production.find({
            createdAt: { $gte: startDate.toDate(), $lte: endDate.toDate() }
        }).sort({ createdAt: -1 });

        res.status(StatusCodes.OK).json({ productions });
    } catch (error) {
        console.error("Error fetching filtered production data:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error fetching production data." });
    }
};


const getTwoProductionData = async (req, res) => {
    try {
        // Fetch all production data, sorted by createdAt in descending order
        const latestEntries = await Production.find()
            .sort({ createdAt: -1 })
            .select('createdAt')
            .lean();

        if (!latestEntries.length) {
            return res.status(StatusCodes.NOT_FOUND).json({ message: "No production data available." });
        }

        // Extract unique dates (ignoring time)
        const uniqueDates = [...new Set(latestEntries.map(doc => moment(doc.createdAt).startOf('day').toISOString()))];

        if (uniqueDates.length === 0) {
            return res.status(StatusCodes.NOT_FOUND).json({ message: "No distinct production dates available." });
        }

        // Get the latest and second latest unique dates
        const latestDate = uniqueDates[0] ? moment(uniqueDates[0]).startOf('day').toDate() : null;
        const secondLatestDate = uniqueDates[1] ? moment(uniqueDates[1]).startOf('day').toDate() : null;

        console.log("Latest Date:", latestDate);
        console.log("Second Latest Date:", secondLatestDate);

        // Fetch all production data for the latest date
        const latestProductions = latestDate ? await Production.find({
            createdAt: {
                $gte: latestDate,
                $lt: moment(latestDate).add(1, 'days').toDate(),
            },
        }).sort({ createdAt: -1 }) : [];

        // Fetch all production data for the second latest date
        const earlierProductions = secondLatestDate ? await Production.find({
            createdAt: {
                $gte: secondLatestDate,
                $lt: moment(secondLatestDate).add(1, 'days').toDate(),
            },
        }).sort({ createdAt: -1 }) : [];

        res.status(StatusCodes.OK).json({ 
            latest: latestProductions, 
            earlier: earlierProductions 
        });
    } catch (error) {
        console.error("Error fetching production data:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error fetching production data." });
    }
};

const getAveragedTwoProductionData = async (req, res) => {
    try {
        // Fetch all production data, sorted by createdAt in descending order
        const latestEntries = await Production.find()
            .sort({ createdAt: -1 })
            .select('createdAt')
            .lean();

        if (!latestEntries.length) {
            return res.status(StatusCodes.NOT_FOUND).json({ message: "No production data available." });
        }

        // Extract unique dates (ignoring time)
        const uniqueDates = [...new Set(latestEntries.map(doc => moment(doc.createdAt).startOf('day').toISOString()))];

        if (uniqueDates.length === 0) {
            return res.status(StatusCodes.NOT_FOUND).json({ message: "No distinct production dates available." });
        }

        // Get the latest and second latest unique dates
        const latestDate = uniqueDates[0] ? moment(uniqueDates[0]).startOf('day').toDate() : null;
        const secondLatestDate = uniqueDates[1] ? moment(uniqueDates[1]).startOf('day').toDate() : null;

        console.log("Latest Date:", latestDate);
        console.log("Second Latest Date:", secondLatestDate);

        // Fetch all production data for the latest date
        const latestProductions = latestDate ? await Production.find({
            createdAt: {
                $gte: latestDate,
                $lt: moment(latestDate).add(1, 'days').toDate(),
            },
        }).lean() : [];

        // Fetch all production data for the second latest date
        const earlierProductions = secondLatestDate ? await Production.find({
            createdAt: {
                $gte: secondLatestDate,
                $lt: moment(secondLatestDate).add(1, 'days').toDate(),
            },
        }).lean() : [];

        // Function to calculate average of an array of objects
        const calculateAverage = (data) => {
            if (!data.length) return null;

            const keys = Object.keys(data[0]).filter(key => typeof data[0][key] === 'number'); // Get numerical keys
            let averagedData = {};

            keys.forEach(key => {
                averagedData[key] = data.reduce((sum, item) => sum + item[key], 0) / data.length;
            });

            return averagedData;
        };

        const latestAveraged = calculateAverage(latestProductions);
        const earlierAveraged = calculateAverage(earlierProductions);

        // res.status(StatusCodes.OK).json({ 
        //     latest: latestAveraged, 
        //     earlier: earlierAveraged 
        // });

        const productions = [];
        if (latestAveraged) productions.push(latestAveraged);
        if (earlierAveraged) productions.push(earlierAveraged);

        res.status(StatusCodes.OK).json({productions});

    } catch (error) {
        console.error("Error fetching production data:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error fetching production data." });
    }
};



// Get Latest Production Data
const getLatestProductionData = async (req, res) => {
    try {
        // Find the latest date in the production data
        const latestEntry = await Production.findOne().sort({ createdAt: -1 });

        if (!latestEntry) {
            return res.status(StatusCodes.NOT_FOUND).json({ message: "No production data available." });
        }

        // Extract the date part from the latest entry
        const latestDate = moment(latestEntry.createdAt).startOf('day').toDate();

        // Fetch all records from that latest date
        const latestProductions = await Production.find({
            createdAt: {
                $gte: latestDate,
                $lt: moment(latestDate).add(1, 'days').toDate(),
            },
        }).sort({ createdAt: -1 });

        res.status(StatusCodes.OK).json({ latestProductions });
    } catch (error) {
        console.error("Error fetching latest production data:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error fetching latest production data." });
    }
};

const getAveragedProductionDataByMachine = async (req, res) => {
    try {
        // Fetch all production data
        const allProductions = await Production.find().lean();

        if (!allProductions.length) {
            return res.status(StatusCodes.NOT_FOUND).json({ message: "No production data available." });
        }

        // Group data by machineId
        const groupedByMachine = {};
        allProductions.forEach((entry) => {
            const machineId = entry.machineId;
            if (!groupedByMachine[machineId]) {
                groupedByMachine[machineId] = [];
            }
            groupedByMachine[machineId].push(entry);
        });

        // Function to calculate average of numerical fields
        const calculateAverage = (data) => {
            if (!data.length) return null;
            
            const keys = Object.keys(data[0]).filter(key => typeof data[0][key] === 'number'); // Get numerical keys
            let averagedData = { machineId: data[0].machineId }; // Keep machineId

            keys.forEach(key => {
                averagedData[key] = data.reduce((sum, item) => sum + item[key], 0) / data.length;
            });

            return averagedData;
        };

        // Compute average for each machineId
        const averagedProductions = Object.values(groupedByMachine).map(calculateAverage);

        res.status(StatusCodes.OK).json(averagedProductions);

    } catch (error) {
        console.error("Error fetching production data:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({ message: "Error fetching production data." });
    }
};



module.exports = {
    saveProductionData,
    getProductionData,
    getFilteredProductionData,
    getLatestProductionData,
    getTwoProductionData,
    getAveragedTwoProductionData,
    getAveragedProductionDataByMachine
};
