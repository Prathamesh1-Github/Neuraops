const { StatusCodes } = require('http-status-codes');
const Production = require('../models/Production');
const Machine = require('../models/Machine');
const { NotFoundError, BadRequestError } = require('../errors');
const { runInTransaction, startOfDay, addDays } = require('../utils/helpers');
const { aggregateOee, dayKey } = require('../services/metrics');

const buildFilter = (q) => {
    const filter = {};
    if (q.machineId) filter.machineId = String(q.machineId).toUpperCase();
    if (q.from || q.to) {
        filter.productionDate = {};
        if (q.from) filter.productionDate.$gte = startOfDay(q.from);
        if (q.to) filter.productionDate.$lt = addDays(startOfDay(q.to), 1);
    }
    return filter;
};

const assertMachine = async (machineId, session = null) => {
    const m = await Machine.findOne({ machineId: String(machineId || '').toUpperCase() }).session(session);
    if (!m) throw new BadRequestError(`Machine ${machineId || ''} does not exist`);
    return m;
};

// GET /production?from&to&machineId
const getProductionData = async (req, res) => {
    const productions = await Production.find(buildFilter(req.query))
        .populate('productId', 'productName productId')
        .sort({ productionDate: -1, createdAt: -1 });
    res.json({ productions });
};

// POST /production  (single entry)
const saveProductionData = async (req, res) => {
    await assertMachine(req.body.machineId);
    const productionData = await Production.create(req.body);
    res.status(StatusCodes.CREATED).json({ message: 'Production entry saved', productionData });
};

// POST /production/batch  { entries: [...] } — all machines for a shift, saved together or not at all.
const saveProductionBatch = async (req, res) => {
    const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
    if (!entries.length) throw new BadRequestError('Enter data for at least one machine');
    const saved = await runInTransaction(async (session) => {
        const docs = [];
        for (const e of entries) {
            const m = await assertMachine(e.machineId, session);
            const doc = new Production(e);
            try {
                await doc.validate();
            } catch (err) {
                if (err.name === 'ValidationError') {
                    const first = Object.values(err.errors)[0];
                    throw new BadRequestError(`${m.machineName}: ${first.message}`);
                }
                throw err;
            }
            await doc.save({ session });
            docs.push(doc);
        }
        return docs;
    });
    res.status(StatusCodes.CREATED).json({ message: `Saved ${saved.length} machine entr${saved.length === 1 ? 'y' : 'ies'}`, productions: saved });
};

const updateProduction = async (req, res) => {
    const doc = await Production.findById(req.params.id);
    if (!doc) throw new NotFoundError('Production entry not found');
    if (req.body.machineId) await assertMachine(req.body.machineId);
    doc.set(req.body);
    await doc.save();
    res.json({ message: 'Production entry updated', productionData: doc });
};

const deleteProduction = async (req, res) => {
    const doc = await Production.findByIdAndDelete(req.params.id);
    if (!doc) throw new NotFoundError('Production entry not found');
    res.json({ message: 'Production entry deleted' });
};

// GET /production/summary?days=14 — daily trend + per-machine + latest vs previous day.
const getProductionSummary = async (req, res) => {
    const days = Math.min(Math.max(parseInt(req.query.days, 10) || 14, 1), 365);
    const from = addDays(startOfDay(), -(days - 1));
    const entries = await Production.find({ productionDate: { $gte: from } }).lean();
    const machines = await Machine.find().lean();

    const byDay = {};
    const byMachine = {};
    for (const e of entries) {
        (byDay[dayKey(e.productionDate)] ||= []).push(e);
        (byMachine[e.machineId] ||= []).push(e);
    }
    const trend = Object.keys(byDay).sort().map((date) => ({ date, ...aggregateOee(byDay[date]) }));
    const machineName = Object.fromEntries(machines.map((m) => [m.machineId, m.machineName]));
    const perMachine = machines.map((m) => ({
        machineId: m.machineId,
        machineName: m.machineName,
        status: m.status,
        ...aggregateOee(byMachine[m.machineId] || []),
        lastEntry: (byMachine[m.machineId] || []).reduce((d, e) => (!d || e.productionDate > d ? e.productionDate : d), null),
    }));
    Object.keys(byMachine).filter((id) => !machineName[id]).forEach((id) => perMachine.push({ machineId: id, machineName: id, ...aggregateOee(byMachine[id]) }));

    const latest = trend[trend.length - 1] || null;
    const previous = trend[trend.length - 2] || null;
    res.json({ days, overall: aggregateOee(entries), trend, perMachine, latest, previous });
};

// Legacy: GET /production/latest — every entry from the most recent production day.
const getLatestProductionData = async (req, res) => {
    const last = await Production.findOne().sort({ productionDate: -1 }).lean();
    if (!last) return res.json({ latestProductions: [] });
    const day = startOfDay(last.productionDate);
    const latestProductions = await Production.find({ productionDate: { $gte: day, $lt: addDays(day, 1) } });
    res.json({ latestProductions });
};

// Legacy: GET /production/machineaverage — aggregated metrics per machine (all time).
const getAveragedProductionDataByMachine = async (req, res) => {
    const entries = await Production.find().lean();
    const by = {};
    entries.forEach((e) => (by[e.machineId] ||= []).push(e));
    res.json(Object.entries(by).map(([machineId, list]) => ({ machineId, ...aggregateOee(list) })));
};

module.exports = {
    getProductionData,
    saveProductionData,
    saveProductionBatch,
    updateProduction,
    deleteProduction,
    getProductionSummary,
    getLatestProductionData,
    getAveragedProductionDataByMachine,
};
