const mongoose = require('mongoose');

const ManualJobSchema = new mongoose.Schema(
    {
        jobName: { type: String, required: [true, 'Job name is required'], trim: true },
        department: { type: String, required: [true, 'Department is required'], trim: true },
        jobType: { type: String, enum: ['Process', 'Quality Check', 'Packaging', 'Other'], required: true },
        jobDescription: { type: String, trim: true },
        expectedTimePerUnit: { type: Number, required: [true, 'Expected time per unit is required'], min: 0 }, // minutes
        rawMaterials: [
            {
                rawMaterialId: { type: mongoose.Schema.Types.ObjectId, ref: 'RawMaterial', required: true },
                rawMaterialName: { type: String, required: true },
            },
        ],
        toolRequirement: { type: [String], default: [] },
        costType: { type: String, enum: ['Fixed', 'Per Unit', 'Hourly'], required: true },
        costRate: { type: Number, min: 0, default: 0 }, // ₹ per job / per unit / per hour depending on costType
    },
    { timestamps: true }
);

module.exports = mongoose.model('Manualjob', ManualJobSchema);
