/**
 * Aggregate OEE over many production entries using SUMS (not averages of percentages),
 * so long shifts weigh more than short ones:
 *   availability = Σ run time ÷ Σ planned time
 *   performance  = Σ(ideal cycle × units) ÷ Σ run time        (capped at 100%)
 *   quality      = Σ good units ÷ Σ total units
 *   OEE          = availability × performance × quality
 */
function aggregateOee(entries) {
    const t = entries.reduce(
        (a, p) => {
            a.planned += p.plannedProductionTime || 0;
            a.available += p.availableMachineTime || 0;
            a.run += p.actualMachineRunTime || 0;
            a.downtime += p.totalDowntime || 0;
            a.changeover += p.changeoverTime || 0;
            a.idealSeconds += (p.idealCycleTime || 0) * (p.totalUnitsProduced || 0);
            a.total += p.totalUnitsProduced || 0;
            a.good += p.goodUnitsProduced || 0;
            a.goodFirstPass += p.goodUnitsWithoutRework || 0;
            a.scrap += p.scrapUnits || 0;
            a.capacity += p.maxProductionCapacity || 0;
            return a;
        },
        { planned: 0, available: 0, run: 0, downtime: 0, changeover: 0, idealSeconds: 0, total: 0, good: 0, goodFirstPass: 0, scrap: 0, capacity: 0 }
    );
    const ratio = (a, b) => (b ? a / b : 0);
    const pct = (n) => Math.round(n * 10000) / 100;
    const availability = ratio(t.run, t.planned);
    const performance = Math.min(ratio(t.idealSeconds, t.run * 60), 1);
    const quality = ratio(t.good, t.total);
    return {
        entries: entries.length,
        plannedMinutes: t.planned,
        availableMinutes: t.available,
        runMinutes: t.run,
        downtimeMinutes: t.downtime,
        changeoverMinutes: t.changeover,
        totalUnits: t.total,
        goodUnits: t.good,
        scrapUnits: t.scrap,
        reworkUnits: t.good - t.goodFirstPass,
        availability: pct(availability),
        performance: pct(performance),
        quality: pct(quality),
        oee: pct(availability * performance * quality),
        defectRate: pct(ratio(t.scrap, t.total)),
        reworkRate: pct(ratio(t.good - t.goodFirstPass, t.total)),
        firstPassYield: pct(ratio(t.goodFirstPass, t.total)),
        capacityUtilization: pct(ratio(t.total, t.capacity)),
        utilization: pct(ratio(t.run, t.available)),
        unitsPerHour: Math.round(ratio(t.total, t.run / 60) * 10) / 10,
    };
}

const dayKey = (d) => {
    const x = new Date(d);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

module.exports = { aggregateOee, dayKey };
