const mongoose = require('mongoose');

/** Round to 2 decimals (money / quantities) without float noise. */
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Safe division: returns 0 instead of NaN/Infinity. */
const safeDiv = (a, b) => (Number(b) ? Number(a) / Number(b) : 0);

const startOfDay = (d = new Date()) => {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
};

const addDays = (d, days) => {
    const x = new Date(d);
    x.setDate(x.getDate() + Number(days || 0));
    return x;
};

/** "YYYY-MM" for a date. */
const periodOf = (d = new Date()) => {
    const x = new Date(d);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`;
};

/** Start (inclusive) and end (exclusive) dates for a "YYYY-MM" period. */
const periodRange = (period) => {
    const [y, m] = period.split('-').map(Number);
    return { start: new Date(y, m - 1, 1), end: new Date(y, m, 1) };
};

/**
 * Generate the next sequential document number, e.g. SO-2026-0007.
 * Looks at the highest existing number with the same prefix.
 */
const nextNumber = async (Model, field, prefix, pad = 4, session = null) => {
    const last = await Model.findOne({ [field]: new RegExp(`^${prefix}`) })
        .sort({ [field]: -1 })
        .select(field)
        .session(session)
        .lean();
    const lastSeq = last ? parseInt(String(last[field]).slice(prefix.length), 10) || 0 : 0;
    return `${prefix}${String(lastSeq + 1).padStart(pad, '0')}`;
};

/**
 * Run `fn(session)` inside a MongoDB transaction when the server supports it
 * (Atlas / replica set). Falls back to running without a session on a standalone server.
 */
const runInTransaction = async (fn) => {
    const session = await mongoose.startSession();
    try {
        let result;
        await session.withTransaction(async () => {
            result = await fn(session);
        });
        return result;
    } catch (err) {
        const unsupported =
            err && (err.code === 20 || /replica set|Transaction numbers/i.test(err.message || ''));
        if (!unsupported) throw err;
        return fn(null);
    } finally {
        await session.endSession();
    }
};

module.exports = { round2, safeDiv, startOfDay, addDays, periodOf, periodRange, nextNumber, runInTransaction };
