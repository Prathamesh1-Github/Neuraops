const mongoose = require('mongoose');

const ManualJobSchema = new mongoose.Schema(
    {
        jobName: {
            type: String,
            required: true,
            trim: true,
        },
        department: {
            type: String,
            required: true,
            trim: true, // e.g., "Finishing", "Assembly"
        },
        jobType: {
            type: String,
            enum: ['Process', 'Quality Check', 'Packaging', 'Other'],
            required: true,
        },
        jobDescription: {
            type: String,
        },
        expectedTimePerUnit: {
            type: Number, // in minutes
            required: true,
        },
        rawMaterials: [
            {
                rawMaterialId: { type: mongoose.Schema.Types.ObjectId,
                                    ref: 'RawMaterial', 
                                    required: true 
                                }, 
                rawMaterialName: { type: String, required: true }, 
            }
        ],
        toolRequirement: {
            type: [String], // e.g., ["Welding Torch", "Buffing Machine"]
            default: []
        },
        costType: {
            type: String,
            enum: ['Fixed', 'Per Unit', 'Hourly'],
            required: true,
        }
    },
    {
        timestamps: true
    }
);

module.exports = mongoose.model('Manualjob', ManualJobSchema);
