const mongoose = require('mongoose');
const { SHIFTS } = require('./constants');

const minutes = (label) => ({ type: Number, required: [true, `${label} is required`], min: [0, 'Must be zero or more'] });
const units = (label) => ({ type: Number, required: [true, `${label} is required`], min: [0, 'Must be zero or more'] });

/**
 * Daily machine production entry (one document per machine per shift).
 * All times are in MINUTES except idealCycleTime (SECONDS per unit).
 *
 * Inputs:     availableMachineTime, plannedProductionTime, totalDowntime, changeoverTime,
 *             totalUnitsProduced, scrapUnits, reworkUnits, idealCycleTime
 * Calculated: actualMachineRunTime, actualProductionTime, totalTimeTaken, goodUnitsProduced,
 *             goodUnitsWithoutRework, maxProductionCapacity, availability, performance, quality, oee
 */
const ProductionSchema = new mongoose.Schema(
    {
        machineId: { type: String, required: [true, 'Machine is required'], uppercase: true, trim: true },
        productId: { type: mongoose.Schema.Types.ObjectId, ref: 'Product' },
        productionDate: { type: Date, required: true, default: Date.now },
        shift: { type: String, enum: SHIFTS, default: 'General' },
        operatorName: { type: String, trim: true },

        availableMachineTime: minutes('Available machine time'),
        plannedProductionTime: minutes('Planned production time'),
        totalDowntime: minutes('Downtime'),
        changeoverTime: minutes('Changeover time'),
        idealCycleTime: { type: Number, required: [true, 'Ideal cycle time is required'], min: [0.01, 'Must be greater than 0'] },

        totalUnitsProduced: units('Total units produced'),
        scrapUnits: units('Scrap units'),
        reworkUnits: { type: Number, min: 0, default: 0 },

        // Calculated
        actualMachineRunTime: { type: Number, default: 0 },
        actualProductionTime: { type: Number, default: 0 },
        totalTimeTaken: { type: Number, default: 0 },
        goodUnitsProduced: { type: Number, default: 0 },
        goodUnitsWithoutRework: { type: Number, default: 0 },
        maxProductionCapacity: { type: Number, default: 0 },
        availability: { type: Number, default: 0 }, // %
        performance: { type: Number, default: 0 }, // %
        quality: { type: Number, default: 0 }, // %
        oee: { type: Number, default: 0 }, // %
    },
    { timestamps: true }
);

ProductionSchema.statics.calculate = function (p) {
    const planned = Number(p.plannedProductionTime) || 0;
    const runTime = Math.max(planned - (Number(p.totalDowntime) || 0) - (Number(p.changeoverTime) || 0), 0);
    const total = Number(p.totalUnitsProduced) || 0;
    const scrap = Number(p.scrapUnits) || 0;
    const rework = Number(p.reworkUnits) || 0;
    const good = Math.max(total - scrap, 0);
    const ideal = Number(p.idealCycleTime) || 0;

    const availability = planned > 0 ? runTime / planned : 0;
    // Performance can't exceed 100% — if it would, the ideal cycle time entered is too slow.
    const performance = runTime > 0 && ideal > 0 ? Math.min((ideal * total) / (runTime * 60), 1) : 0;
    const quality = total > 0 ? good / total : 0;

    const r = (n) => Math.round(n * 10000) / 100; // ratio → % with 2 decimals
    return {
        actualMachineRunTime: runTime,
        actualProductionTime: runTime,
        totalTimeTaken: planned,
        goodUnitsProduced: good,
        goodUnitsWithoutRework: Math.max(good - rework, 0),
        maxProductionCapacity: ideal > 0 ? Math.floor((planned * 60) / ideal) : 0,
        availability: r(availability),
        performance: r(performance),
        quality: r(quality),
        oee: r(availability * performance * quality),
    };
};

ProductionSchema.pre('validate', function (next) {
    if (this.plannedProductionTime > this.availableMachineTime) {
        this.invalidate('plannedProductionTime', 'Planned time cannot exceed available machine time');
    }
    if (this.totalDowntime + this.changeoverTime > this.plannedProductionTime) {
        this.invalidate('totalDowntime', 'Downtime + changeover cannot exceed planned production time');
    }
    if (this.scrapUnits > this.totalUnitsProduced) {
        this.invalidate('scrapUnits', 'Scrap cannot exceed total units produced');
    }
    if (this.reworkUnits > this.totalUnitsProduced - this.scrapUnits) {
        this.invalidate('reworkUnits', 'Rework cannot exceed good units');
    }
    Object.assign(this, this.constructor.calculate(this));
    next();
});

ProductionSchema.index({ productionDate: -1 });
ProductionSchema.index({ machineId: 1, productionDate: -1 });

module.exports = mongoose.model('Production', ProductionSchema);
