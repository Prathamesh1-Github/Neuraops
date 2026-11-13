const RawMaterial = require('../models/RawMaterial');
const Product = require('../models/Product');
const Machine = require('../models/Machine');
const Manualjob = require('../models/ManualJob');
const { BadRequestError } = require('../errors');

const r4 = (n) => Math.round((Number(n) || 0) * 10000) / 10000;

/**
 * Validates a product's BOM references and returns the calculated cost fields.
 *   totalMaterialCost   = Σ(raw qty × raw price) + Σ(component qty × component production cost)
 *   totalProductionCost = material + labour + machine + overhead
 *   finalSellingPrice   = production cost × (1 + markup%)
 *   cycleTime           = Σ machine seconds/unit + Σ manual minutes/unit × 60
 */
async function computeProductCosts(data, selfId = null, session = null) {
    const rawLines = (data.rawMaterials || []).filter((l) => l && l.rawMaterialId);
    const compLines = (data.components || []).filter((l) => l && l.productId);
    const machineLines = (data.machines || []).filter((l) => l && l.machineId);
    const jobLines = (data.manualJobs || []).filter((l) => l && l.jobId);

    const codes = rawLines.map((l) => String(l.rawMaterialId).toUpperCase());
    const raws = await RawMaterial.find({ rawMaterialCode: { $in: codes } }).session(session).lean();
    const rawByCode = Object.fromEntries(raws.map((r) => [r.rawMaterialCode, r]));
    const missing = codes.filter((c) => !rawByCode[c]);
    if (missing.length) throw new BadRequestError(`Unknown raw material code(s): ${missing.join(', ')}`);

    const compIds = compLines.map((l) => String(l.productId));
    if (selfId && compIds.includes(String(selfId))) throw new BadRequestError('A product cannot be a component of itself');
    const comps = await Product.find({ _id: { $in: compIds } }).session(session).lean();
    const compById = Object.fromEntries(comps.map((p) => [String(p._id), p]));
    const missingComp = compIds.filter((id) => !compById[id]);
    if (missingComp.length) throw new BadRequestError('One or more component products no longer exist');

    const mCodes = machineLines.map((l) => String(l.machineId).toUpperCase());
    const machineCount = await Machine.countDocuments({ machineId: { $in: mCodes } }).session(session);
    if (machineCount !== new Set(mCodes).size) throw new BadRequestError('One or more selected machines no longer exist');

    const jobs = await Manualjob.find({ _id: { $in: jobLines.map((j) => j.jobId) } }).session(session).lean();
    const jobById = Object.fromEntries(jobs.map((j) => [String(j._id), j]));

    const rawCost = rawLines.reduce((s, l) => s + l.quantity * rawByCode[String(l.rawMaterialId).toUpperCase()].pricePerUnit, 0);
    const compCost = compLines.reduce((s, l) => s + l.quantity * (compById[String(l.productId)].totalProductionCost || 0), 0);
    const totalMaterialCost = rawCost + compCost;
    const totalProductionCost = totalMaterialCost + (Number(data.laborCost) || 0) + (Number(data.machineCost) || 0) + (Number(data.overheadCost) || 0);
    const markup = Number(data.profitMargin) || 0;

    const machineSeconds = machineLines.reduce((s, l) => s + (Number(l.cycleTime) || 0), 0);
    const manualSeconds = jobLines.reduce((s, l) => {
        const mins = l.expectedTimePerUnit ?? jobById[String(l.jobId)]?.expectedTimePerUnit ?? 0;
        return s + Number(mins) * 60;
    }, 0);

    return {
        rawMaterials: rawLines.map((l) => ({ rawMaterialId: String(l.rawMaterialId).toUpperCase(), quantity: Number(l.quantity) })),
        components: compLines.map((l) => ({ productId: l.productId, quantity: Number(l.quantity) })),
        totalMaterialCost: r4(totalMaterialCost),
        totalProductionCost: r4(totalProductionCost),
        finalSellingPrice: r4(totalProductionCost * (1 + markup / 100)),
        cycleTime: r4(machineSeconds + manualSeconds),
    };
}

/** Recalculate cost of every product that uses the given product as a component (one level). */
async function refreshDependentCosts(productId, session = null) {
    const dependents = await Product.find({ 'components.productId': productId }).session(session);
    for (const p of dependents) {
        const costs = await computeProductCosts(p.toObject(), p._id, session);
        p.set(costs);
        await p.save({ session });
    }
}

module.exports = { computeProductCosts, refreshDependentCosts };
