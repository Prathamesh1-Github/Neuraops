const ManualJob = require("../modles/ManualJob");
const { StatusCodes } = require("http-status-codes");

// Save Manual Job
const saveManualJob = async (req, res) => {
    try {
        const job = await ManualJob.create(req.body);
        res.status(StatusCodes.CREATED).json({ job });
    } catch (error) {
        console.error("Error saving manual job data:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
            message: "Error saving manual job data.",
        });
    }
};

// Get All Manual Jobs
const getManualJobs = async (req, res) => {
    try {
        const jobs = await ManualJob.find().sort({ createdAt: -1 });
        res.status(StatusCodes.OK).json({ jobs });
    } catch (error) {
        console.error("Error fetching manual job data:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
            message: "Error fetching manual job data.",
        });
    }
};

// Get Single Manual Job by ID
const getManualJobById = async (req, res) => {
    try {
        const job = await ManualJob.findById(req.params.id);
        if (!job) {
            return res.status(StatusCodes.NOT_FOUND).json({ message: "Manual job not found." });
        }
        res.status(StatusCodes.OK).json({ job });
    } catch (error) {
        console.error("Error fetching manual job by ID:", error);
        res.status(StatusCodes.INTERNAL_SERVER_ERROR).json({
            message: "Error fetching manual job by ID.",
        });
    }
};

module.exports = {
    saveManualJob,
    getManualJobs,
    getManualJobById,
};
