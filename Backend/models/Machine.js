const mongoose = require('mongoose');
const { MACHINE_STATUS } = require('./constants');

const num = { type: Number, min: [0, 'Must be zero or more'] };

const MachineSchema = new mongoose.Schema(
    {
        // General
        machineId: { type: String, required: [true, 'Machine ID is required'], unique: true, trim: true, uppercase: true },
        machineName: { type: String, required: [true, 'Machine name is required'], trim: true },
        machineType: { type: String, required: [true, 'Machine type is required'], trim: true },
        manufacturer: { type: String, required: [true, 'Manufacturer is required'], trim: true },
        modelNumber: { type: String, required: [true, 'Model number is required'], trim: true },
        yearOfManufacture: { type: Number, min: 1950, max: 2100 },
        machineLocation: { type: String, required: [true, 'Location is required'], trim: true },
        status: { type: String, enum: MACHINE_STATUS, default: 'Running' },

        // Specifications
        powerRequirement: num, // kW
        voltagePhase: { type: String, required: [true, 'Voltage / phase is required'], trim: true },
        operatingPressure: num, // bar
        numberOfCavities: { type: Number, min: 1, default: 1 },
        idealCycleTime: num, // seconds per unit (shot cycle ÷ cavities)
        maxProductionCapacity: num, // units per day (calculated)
        availableMachineTime: num, // hours per day
        chillerRequirement: num, // TR
        compressedAirRequirement: num, // CFM
        coolingSystemType: { type: String, required: [true, 'Cooling system type is required'], trim: true },

        // Maintenance
        lastMaintenanceDate: { type: Date, required: [true, 'Last maintenance date is required'] },
        nextScheduledMaintenanceDate: { type: Date, required: [true, 'Next maintenance date is required'] },
        maintenanceFrequency: { type: String, required: [true, 'Maintenance frequency is required'] },
        mtbf: num, // hours
        mttr: num, // hours
        supplierContact: { type: String, required: [true, 'Service contact is required'], trim: true },

        // Utilisation
        oee: { type: Number, min: 0, max: 100 },
        machineDowntime: num, // hrs / month
        unplannedDowntime: num, // hrs / month
        predictiveMaintenanceSystem: { type: Boolean, default: false },

        // Costing (₹)
        initialMachineCost: num,
        annualMaintenanceCost: num,
        energyConsumptionPerUnit: num, // kWh / unit
        totalEnergyCostPerMonth: num,
        materialCostPerUnit: num,

        additionalNotes: { type: String, trim: true },
    },
    { timestamps: true }
);

MachineSchema.pre('validate', function (next) {
    // Theoretical capacity per day = available seconds ÷ ideal seconds per unit.
    if (this.idealCycleTime > 0 && this.availableMachineTime > 0) {
        this.maxProductionCapacity = Math.floor((this.availableMachineTime * 3600) / this.idealCycleTime);
    }
    if (this.nextScheduledMaintenanceDate && this.lastMaintenanceDate &&
        this.nextScheduledMaintenanceDate < this.lastMaintenanceDate) {
        this.invalidate('nextScheduledMaintenanceDate', 'Next maintenance must be after the last maintenance date');
    }
    next();
});

module.exports = mongoose.model('Machine', MachineSchema);
