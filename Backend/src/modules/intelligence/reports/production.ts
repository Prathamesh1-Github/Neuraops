import { DAY_MS, dayKey, startOfDay } from '../../../common/utils/dates';
import { kpi } from '../catalog/kpi-registry';
import { hours, machineRatios, sumMachine } from '../calc/production';
import type { ReportBuilder } from '../engine/builder';
import type { Dataset, MachineEntry } from '../engine/dataset';
import { groupBy, pareto, pctChange, pctOf, round, sum } from '../engine/stats';
import type { Row } from '../engine/types';
import { dailySeries, fmt, lookups, machineEntries, prevOrNull, productEntries } from './common';

const OEE_METHOD = [
  'Run time = planned − downtime − changeover (minutes, per machine entry).',
  'Availability = Σ run ÷ Σ planned; Performance = min(Σ ideal s × units ÷ Σ run s, 1); Quality = Σ good ÷ Σ total; OEE = A × P × Q. Ratios are taken from sums, never averaged.',
];

function machineRow(label: Record<string, string>, list: MachineEntry[]): Row {
  const s = sumMachine(list);
  const r = machineRatios(s);
  return {
    ...label,
    entries: s.entries,
    total: s.total,
    good: s.good,
    scrap: s.scrap,
    scrapRate: r.scrapRate,
    runHours: hours(s.run),
    unitsPerHour: r.unitsPerHour,
    capacityAttainment: r.capacityAttainment,
    oee: r.oee,
  };
}

const ACHIEVEMENT_COLS = [
  { key: 'entries', label: 'Entries', unit: 'count' as const },
  { key: 'total', label: 'Total units', unit: 'units' as const },
  { key: 'good', label: 'Good units', unit: 'units' as const },
  { key: 'scrap', label: 'Scrap', unit: 'units' as const },
  { key: 'scrapRate', label: 'Rejection', unit: '%' as const },
  { key: 'runHours', label: 'Run time', unit: 'h' as const },
  { key: 'unitsPerHour', label: 'Output rate', unit: 'units/h' as const },
  { key: 'capacityAttainment', label: 'Capacity attainment', unit: '%' as const },
  { key: 'oee', label: 'OEE', unit: '%' as const },
];

/** B1 — Production achievement. */
export function productionAchievement(ds: Dataset, b: ReportBuilder): void {
  const { ctx } = b;
  const L = lookups(ds);
  const cur = machineEntries(ds, ctx);
  const prev = machineEntries(ds, ctx, true);
  const has = prev.length > 0;
  const s = sumMachine(cur);
  const p = sumMachine(prev);
  const r = machineRatios(s);
  const pr = machineRatios(p);
  b.used('machine entries', cur.length).used('comparison entries', prev.length);
  if (!cur.length) b.noData('machine production entries');

  b.kpi(
    kpi('prod.total_units', s.total, prevOrNull(has, p.total), { decimals: 0 }),
    kpi('prod.good_units', s.good, prevOrNull(has, p.good), { decimals: 0 }),
    kpi('prod.scrap_units', s.scrap, prevOrNull(has, p.scrap), { decimals: 0 }),
    kpi('prod.capacity_attainment', r.capacityAttainment, prevOrNull(has, pr.capacityAttainment)),
    kpi('prod.units_per_hour', r.unitsPerHour, prevOrNull(has, pr.unitsPerHour), { decimals: 1 }),
  );

  b.chart({
    id: 'daily',
    title: 'Daily output',
    chart: 'stacked-bar',
    x: 'date',
    series: [
      { key: 'good', label: 'Good units', unit: 'units' },
      { key: 'scrap', label: 'Scrap', unit: 'units' },
    ],
    data: dailySeries(cur, ctx, (l) => ({ good: sum(l.map((e) => e.good)), scrap: sum(l.map((e) => e.scrap)) })),
  });

  const byMachine = groupBy(cur, (e) => e.machine);
  b.table(
    'by-machine',
    'By machine',
    [{ key: 'machine', label: 'Machine' }, ...ACHIEVEMENT_COLS],
    [...byMachine].map(([code, list]) => machineRow({ machine: `${code} · ${L.machineName(code)}` }, list)),
  );
  const byProduct = groupBy(cur, (e) => e.productId ?? '');
  b.table(
    'by-product',
    'By product',
    [{ key: 'product', label: 'Product' }, ...ACHIEVEMENT_COLS],
    [...byProduct].map(([id, list]) => machineRow({ product: L.productName(id || null) }, list)),
  );
  const byShift = groupBy(cur, (e) => e.shift);
  b.table(
    'by-shift',
    'By shift',
    [{ key: 'shift', label: 'Shift' }, ...ACHIEVEMENT_COLS],
    [...byShift].map(([shift, list]) => machineRow({ shift }, list)),
  );

  // DQ1: machine entries and product entries describe the same runs; compare their totals per product.
  const pe = productEntries(ds, ctx);
  const peByProduct = groupBy(pe, (e) => e.productId);
  const mismatches: string[] = [];
  for (const [id, list] of byProduct) {
    if (!id) continue;
    const machineTotal = sum(list.map((e) => e.total));
    const productTotal = sum((peByProduct.get(id) ?? []).map((e) => e.total));
    const diff = pctChange(productTotal, machineTotal);
    if (diff !== null && Math.abs(diff) > 0.5) {
      mismatches.push(
        `${L.productName(id)}: machine entries ${fmt.n(machineTotal)}, product entries ${fmt.n(productTotal)} (${diff > 0 ? '+' : ''}${diff}%)`,
      );
    }
  }
  if (mismatches.length) {
    b.finding({
      severity: 'warning',
      title: 'Machine and product entries disagree',
      observation: 'The same production is recorded twice and the totals differ for some products.',
      evidence: mismatches.slice(0, 10),
      nature: 'fact',
      basis: 'actual',
      recommendation:
        'Reconcile the entries for these products. Linking both forms to a production order (planned) removes the double entry.',
    });
  }
  const unassigned = byProduct.get('');
  if (unassigned?.length) {
    b.note(
      `${unassigned.length} machine entr${unassigned.length === 1 ? 'y has' : 'ies have'} no product, so they are missing from product-level figures.`,
    );
  }

  b.method(
    'Source: machine daily entries in the period (filters applied).',
    'Good = total − scrap (reworked units are good). Output rate = Σ total ÷ Σ run hours.',
    'Capacity attainment = Σ total ÷ Σ (planned minutes × 60 ÷ ideal seconds per unit).',
    ...OEE_METHOD,
  );
}

/** B2 — Production efficiency. */
export function productionEfficiency(ds: Dataset, b: ReportBuilder): void {
  const { ctx } = b;
  const L = lookups(ds);
  const cur = machineEntries(ds, ctx);
  const prev = machineEntries(ds, ctx, true);
  const has = prev.length > 0;
  const s = sumMachine(cur);
  const p = sumMachine(prev);
  const r = machineRatios(s);
  const pr = machineRatios(p);
  b.used('machine entries', cur.length);
  if (!cur.length) b.noData('machine production entries');

  b.kpi(
    kpi('oee.performance', r.performance, prevOrNull(has, pr.performance)),
    kpi('cycle.deviation', r.cycleDeviation, prevOrNull(has, pr.cycleDeviation)),
    kpi('prod.units_per_hour', r.unitsPerHour, prevOrNull(has, pr.unitsPerHour), { decimals: 1 }),
    kpi('time.run_hours', hours(s.run), prevOrNull(has, hours(p.run))),
    kpi('time.changeover_hours', hours(s.changeover), prevOrNull(has, hours(p.changeover))),
    kpi('time.planned_stop_hours', hours(s.available - s.planned), prevOrNull(has, hours(p.available - p.planned))),
  );

  const combos = groupBy(cur, (e) => `${e.machine}|${e.productId ?? ''}`);
  const rows = [...combos].map(([k, list]) => {
    const [machine, productId] = k.split('|');
    const cs = sumMachine(list);
    const cr = machineRatios(cs);
    return {
      machine: `${machine} · ${L.machineName(machine)}`,
      product: L.productName(productId || null),
      entries: cs.entries,
      idealCycle: cr.idealCycle,
      effectiveCycle: cr.effectiveCycle,
      deviation: cr.cycleDeviation,
      targetRate: cr.idealCycle ? round(3600 / cr.idealCycle, 0) : null,
      actualRate: cr.unitsPerHour,
      runHours: hours(cs.run),
      speedLossHours: hours(cs.speedLoss),
      changeoverHours: hours(cs.changeover),
      changeovers: list.filter((e) => e.changeover > 0).length,
      plannedStopHours: hours(cs.available - cs.planned),
      capped: cs.capped,
    };
  });
  rows.sort((a, z) => (z.speedLossHours ?? 0) - (a.speedLossHours ?? 0));
  b.table(
    'cycle',
    'Cycle time and rate by machine and product',
    [
      { key: 'machine', label: 'Machine' },
      { key: 'product', label: 'Product' },
      { key: 'entries', label: 'Entries', unit: 'count' },
      { key: 'idealCycle', label: 'Ideal cycle', unit: 's', basis: 'standard' },
      { key: 'effectiveCycle', label: 'Effective cycle', unit: 's' },
      { key: 'deviation', label: 'Slower than ideal', unit: '%' },
      { key: 'targetRate', label: 'Target rate', unit: 'units/h', basis: 'standard' },
      { key: 'actualRate', label: 'Actual rate', unit: 'units/h' },
      { key: 'runHours', label: 'Run time', unit: 'h' },
      { key: 'speedLossHours', label: 'Speed loss', unit: 'h' },
      { key: 'changeovers', label: 'Changeovers', unit: 'count' },
      { key: 'changeoverHours', label: 'Changeover time', unit: 'h' },
      { key: 'plannedStopHours', label: 'Planned stops', unit: 'h' },
    ],
    rows,
    'Seconds per unit. Effective cycle = run time ÷ units made, so it includes short stops.',
  );

  b.chart({
    id: 'daily-cycle',
    title: 'Daily effective versus ideal cycle (weighted, seconds per unit)',
    chart: 'line',
    x: 'date',
    series: [
      { key: 'effective', label: 'Effective cycle', unit: 's' },
      { key: 'ideal', label: 'Ideal cycle', unit: 's' },
    ],
    data: dailySeries(cur, ctx, (l) => {
      const r2 = machineRatios(sumMachine(l));
      return { effective: r2.effectiveCycle, ideal: r2.idealCycle };
    }),
  });

  for (const row of rows.slice(0, 3)) {
    if ((row.speedLossHours ?? 0) < 1 || (row.deviation ?? 0) <= 0) continue;
    b.finding({
      severity: (row.deviation ?? 0) > 20 ? 'warning' : 'info',
      title: `${row.product} on ${row.machine.split(' · ')[0]} runs ${fmt.pct(row.deviation)} slower than ideal`,
      observation: `Effective cycle ${row.effectiveCycle} s against an ideal of ${row.idealCycle} s per unit, costing ${row.speedLossHours} h of run time.`,
      evidence: [
        `${row.entries} entries`,
        `Actual rate ${fmt.n(row.actualRate)} vs target ${fmt.n(row.targetRate)} units/h`,
      ],
      nature: 'fact',
      basis: 'actual',
      recommendation:
        'Check the moulding cycle against the validated setting and look for short stops not recorded as downtime.',
    });
  }
  if (s.capped) {
    b.finding({
      severity: 'warning',
      title: 'Ideal cycle time may be set too slow',
      observation: `${s.capped} entr${s.capped === 1 ? 'y' : 'ies'} made more units than the ideal cycle allows in the run time, so performance was capped at 100%.`,
      evidence: [`${s.capped} of ${s.entries} entries`],
      nature: 'fact',
      basis: 'actual',
      recommendation: 'Review the shot cycle and cavities on the machine master; a too-slow ideal hides speed losses.',
    });
  }
  b.method(
    'Ideal cycle (s/unit) = shot cycle ÷ cavities, copied onto each entry from the machine master.',
    'Weighted ideal cycle = Σ ideal × units ÷ Σ units; effective cycle = Σ run s ÷ Σ units; slower than ideal = effective ÷ ideal − 1.',
    'Speed loss per entry = max(run − ideal × units, 0); planned stops = available − planned.',
  );
}

/** B5 — Production loss analysis. */
export function productionLosses(ds: Dataset, b: ReportBuilder): void {
  const { ctx } = b;
  const L = lookups(ds);
  const cur = machineEntries(ds, ctx);
  const prev = machineEntries(ds, ctx, true);
  const has = prev.length > 0;
  const s = sumMachine(cur);
  const p = sumMachine(prev);
  b.used('machine entries', cur.length);
  if (!cur.length) b.noData('machine production entries');

  b.kpi(
    kpi('time.planned_stop_hours', hours(s.available - s.planned), prevOrNull(has, hours(p.available - p.planned))),
    kpi('time.downtime_hours', hours(s.downtime), prevOrNull(has, hours(p.downtime))),
    kpi('time.changeover_hours', hours(s.changeover), prevOrNull(has, hours(p.changeover))),
    kpi('loss.speed_hours', hours(s.speedLoss), prevOrNull(has, hours(p.speedLoss))),
    kpi('loss.quality_hours', hours(s.qualityLoss), prevOrNull(has, hours(p.qualityLoss))),
  );

  const valueAdding = s.run - s.speedLoss - s.qualityLoss;
  b.chart({
    id: 'waterfall',
    title: 'From available time to value-adding time (hours)',
    chart: 'waterfall',
    x: 'stage',
    series: [{ key: 'hours', label: 'Hours', unit: 'h' }],
    data: [
      { stage: 'Available', hours: hours(s.available), kind: 'total' },
      { stage: 'Planned stops', hours: -hours(s.available - s.planned), kind: 'loss' },
      { stage: 'Downtime', hours: -hours(s.downtime), kind: 'loss' },
      { stage: 'Changeover', hours: -hours(s.changeover), kind: 'loss' },
      { stage: 'Speed loss', hours: -hours(s.speedLoss), kind: 'loss' },
      { stage: 'Quality loss', hours: -hours(s.qualityLoss), kind: 'loss' },
      { stage: 'Value-adding', hours: hours(valueAdding), kind: 'total' },
    ],
  });

  // Units and contribution lost per category, per entry (each entry's own ideal cycle and product).
  type Cat = 'plannedStop' | 'downtime' | 'changeover' | 'speed' | 'quality';
  const cats: Array<{ key: Cat; label: string; minutes: (e: MachineEntry) => number; oee: boolean }> = [
    {
      key: 'plannedStop',
      label: 'Planned stops (not an OEE loss)',
      minutes: (e) => e.available - e.planned,
      oee: false,
    },
    { key: 'downtime', label: 'Downtime (reason not recorded)', minutes: (e) => e.downtime, oee: true },
    { key: 'changeover', label: 'Setup and changeover', minutes: (e) => e.changeover, oee: true },
    {
      key: 'speed',
      label: 'Speed loss (slow cycles, short stops)',
      minutes: (e) => Math.max(e.run - (e.idealCycle * e.total) / 60, 0),
      oee: true,
    },
    { key: 'quality', label: 'Quality loss (scrap)', minutes: (e) => (e.idealCycle * e.scrap) / 60, oee: true },
  ];
  let unpriced = 0;
  const rows = cats.map((c) => {
    let minutes = 0;
    let units = 0;
    let contribution = 0;
    let affected = 0;
    for (const e of cur) {
      const m = c.minutes(e);
      if (m <= 0) continue;
      affected += 1;
      minutes += m;
      const u = c.key === 'quality' ? e.scrap : e.idealCycle > 0 ? (m * 60) / e.idealCycle : 0;
      units += u;
      const cpu = L.contributionPerUnit(e.productId);
      if (cpu === null) unpriced += 1;
      else contribution += u * cpu;
    }
    return {
      category: c.label,
      hours: hours(minutes),
      shareOfAvailable: pctOf(minutes, s.available),
      entries: affected,
      unitsLost: Math.round(units),
      ...(ctx.financial ? { contributionAtRisk: round(contribution, 0) } : {}),
    };
  });
  b.table(
    'categories',
    'Loss categories',
    [
      { key: 'category', label: 'Category' },
      { key: 'hours', label: 'Hours', unit: 'h' },
      { key: 'shareOfAvailable', label: 'Share of available time', unit: '%' },
      { key: 'entries', label: 'Entries affected', unit: 'count' },
      { key: 'unitsLost', label: 'Units not made (estimate)', unit: 'units', basis: 'estimate' },
      ...(ctx.financial
        ? [
            {
              key: 'contributionAtRisk',
              label: 'Contribution at risk (estimate)',
              unit: 'INR' as const,
              basis: 'estimate' as const,
            },
          ]
        : []),
    ],
    rows,
    'Units not made = lost minutes × 60 ÷ ideal seconds per unit of that entry. Contribution at risk uses list price − standard cost and is only realisable if there was demand for those units.',
  );
  if (ctx.financial && unpriced)
    b.note(
      'Some entries have products without a selling price or standard cost; their contribution at risk is not counted.',
    );

  const byMachine = groupBy(cur, (e) => e.machine);
  b.chart({
    id: 'by-machine',
    title: 'Losses by machine (hours)',
    chart: 'stacked-bar',
    x: 'machine',
    series: [
      { key: 'downtime', label: 'Downtime', unit: 'h' },
      { key: 'changeover', label: 'Changeover', unit: 'h' },
      { key: 'speed', label: 'Speed loss', unit: 'h' },
      { key: 'quality', label: 'Quality loss', unit: 'h' },
    ],
    data: [...byMachine].map(([code, list]) => {
      const ms = sumMachine(list);
      return {
        machine: code,
        downtime: hours(ms.downtime),
        changeover: hours(ms.changeover),
        speed: hours(ms.speedLoss),
        quality: hours(ms.qualityLoss),
      };
    }),
  });

  const oeeLosses = rows
    .slice(1)
    .filter((x) => x.hours > 0)
    .sort((a, z) => z.hours - a.hours);
  if (oeeLosses.length) {
    const top = oeeLosses[0];
    b.finding({
      severity: 'info',
      title: `Largest OEE loss: ${top.category}`,
      observation: `${top.hours} h (${fmt.pct(top.shareOfAvailable)} of available time) in ${top.entries} entries.`,
      evidence: oeeLosses.map((x) => `${x.category}: ${x.hours} h`),
      nature: 'fact',
      basis: 'actual',
      recommendation: top.category.startsWith('Downtime')
        ? 'Record downtime reasons on the machine entries (optional) and rank them in Operations › Pareto › Stop time by reason.'
        : undefined,
    });
  }
  b.method(
    ...OEE_METHOD,
    'Value-adding time = run − speed loss − quality loss. If an entry made more units than its ideal cycle allows, its speed loss is 0 (see DQ6).',
  );
}

/** C1 + C4 — Machine performance and comparison. */
export function machinePerformance(ds: Dataset, b: ReportBuilder): void {
  const { ctx } = b;
  const L = lookups(ds);
  const cur = machineEntries(ds, ctx);
  const prev = machineEntries(ds, ctx, true);
  const has = prev.length > 0;
  const s = sumMachine(cur);
  const r = machineRatios(s);
  const pr = machineRatios(sumMachine(prev));
  b.used('machine entries', cur.length).used('machines', ds.machines.length);
  if (!cur.length) b.noData('machine production entries');

  const kwhOf = (list: MachineEntry[]) => {
    let kwh = 0;
    let unknown = 0;
    for (const e of list) {
      const kw = L.machines.get(e.machine)?.powerKw;
      if (kw) kwh += (kw * e.run) / 60;
      else unknown += 1;
    }
    return { kwh, unknown };
  };
  const ek = kwhOf(cur);
  const pk = kwhOf(prev);
  b.kpi(
    kpi('oee.oee', r.oee, prevOrNull(has, pr.oee)),
    kpi('oee.availability', r.availability, prevOrNull(has, pr.availability)),
    kpi('oee.performance', r.performance, prevOrNull(has, pr.performance)),
    kpi('oee.quality', r.quality, prevOrNull(has, pr.quality)),
    kpi('machine.utilization', r.utilization, prevOrNull(has, pr.utilization)),
    kpi('energy.estimated_kwh', round(ek.kwh, 0), prevOrNull(has, round(pk.kwh, 0)), { decimals: 0 }),
  );
  if (ek.unknown)
    b.note(`${ek.unknown} entries are on machines without a connected load, so their energy is not estimated.`);

  const prevByMachine = groupBy(prev, (e) => e.machine);
  const byMachine = groupBy(cur, (e) => e.machine);
  const today = startOfDay(ds.today);
  const rows = ds.machines
    .filter((m) => !ctx.filters.machine || m.code === ctx.filters.machine)
    .map((m) => {
      const list = byMachine.get(m.code) ?? [];
      const ms = sumMachine(list);
      const mr = machineRatios(ms);
      const prevR = machineRatios(sumMachine(prevByMachine.get(m.code) ?? []));
      const kwh = m.powerKw ? (m.powerKw * ms.run) / 60 : null;
      return {
        machine: `${m.code} · ${m.name}`,
        status: m.status,
        entries: ms.entries,
        availableHours: hours(ms.available),
        runHours: hours(ms.run),
        downtimeHours: hours(ms.downtime),
        utilization: mr.utilization,
        availability: mr.availability,
        performance: mr.performance,
        quality: mr.quality,
        oee: mr.oee,
        oeeChange: mr.oee !== null && prevR.oee !== null ? round(mr.oee - prevR.oee, 2) : null,
        total: ms.total,
        scrapRate: mr.scrapRate,
        unitsPerHour: mr.unitsPerHour,
        kwh: round(kwh, 0),
        kwhPer1000Good: kwh !== null && ms.good ? round((kwh / ms.good) * 1000, 2) : null,
        nextMaintenance: m.nextMaintenance ? dayKey(m.nextMaintenance) : null,
        maintenanceDueDays: m.nextMaintenance
          ? Math.ceil((startOfDay(m.nextMaintenance).getTime() - today.getTime()) / DAY_MS)
          : null,
      };
    });
  b.table(
    'machines',
    'Machine performance',
    [
      { key: 'machine', label: 'Machine' },
      { key: 'status', label: 'Status now' },
      { key: 'entries', label: 'Entries', unit: 'count' },
      { key: 'availableHours', label: 'Available', unit: 'h' },
      { key: 'runHours', label: 'Run', unit: 'h' },
      { key: 'downtimeHours', label: 'Downtime', unit: 'h' },
      { key: 'utilization', label: 'Utilisation', unit: '%' },
      { key: 'availability', label: 'Availability', unit: '%' },
      { key: 'performance', label: 'Performance', unit: '%' },
      { key: 'quality', label: 'Quality', unit: '%' },
      { key: 'oee', label: 'OEE', unit: '%' },
      { key: 'oeeChange', label: 'OEE change', unit: 'pp' },
      { key: 'total', label: 'Units', unit: 'units' },
      { key: 'scrapRate', label: 'Rejection', unit: '%' },
      { key: 'unitsPerHour', label: 'Output rate', unit: 'units/h' },
      { key: 'kwh', label: 'Energy (estimate)', unit: 'kWh', basis: 'estimate' },
      { key: 'kwhPer1000Good', label: 'kWh per 1,000 good (estimate)', unit: 'kWh', basis: 'estimate' },
      { key: 'nextMaintenance', label: 'Next maintenance', unit: 'date', basis: 'declared' },
    ],
    rows,
  );
  b.chart({
    id: 'oee-components',
    title: 'OEE components by machine',
    chart: 'bar',
    x: 'machine',
    series: [
      { key: 'availability', label: 'Availability', unit: '%' },
      { key: 'performance', label: 'Performance', unit: '%' },
      { key: 'quality', label: 'Quality', unit: '%' },
      { key: 'oee', label: 'OEE', unit: '%' },
    ],
    data: rows
      .filter((x) => x.entries)
      .map((x) => ({
        machine: x.machine.split(' · ')[0],
        availability: x.availability,
        performance: x.performance,
        quality: x.quality,
        oee: x.oee,
      })),
  });

  // C4: like-for-like — the same product on different machines.
  const byProduct = groupBy(
    cur.filter((e) => e.productId),
    (e) => e.productId!,
  );
  const fair: Row[] = [];
  for (const [productId, list] of byProduct) {
    const perMachine = groupBy(list, (e) => e.machine);
    if (perMachine.size < 2) continue;
    const stats = [...perMachine].map(([code, l]) => ({ code, s: sumMachine(l), r: machineRatios(sumMachine(l)) }));
    for (const x of stats) {
      fair.push({
        product: L.productName(productId),
        machine: `${x.code} · ${L.machineName(x.code)}`,
        entries: x.s.entries,
        effectiveCycle: x.r.effectiveCycle,
        scrapRate: x.r.scrapRate,
        oee: x.r.oee,
        unitsPerHour: x.r.unitsPerHour,
      });
    }
    const eligible = stats.filter((x) => x.s.entries >= 3);
    if (eligible.length >= 2) {
      const best = [...eligible].sort((a, z) => (a.r.scrapRate ?? 0) - (z.r.scrapRate ?? 0))[0];
      const worst = [...eligible].sort((a, z) => (z.r.scrapRate ?? 0) - (a.r.scrapRate ?? 0))[0];
      if (
        best.code !== worst.code &&
        (worst.r.scrapRate ?? 0) > (best.r.scrapRate ?? 0) * 1.25 &&
        (worst.r.scrapRate ?? 0) - (best.r.scrapRate ?? 0) > 0.2
      ) {
        b.finding({
          severity: 'warning',
          title: `${L.productName(productId)}: higher rejection on ${worst.code} than on ${best.code}`,
          observation: `Same product, different machines: rejection ${fmt.pct(worst.r.scrapRate, 2)} on ${worst.code} vs ${fmt.pct(best.r.scrapRate, 2)} on ${best.code}; effective cycle ${worst.r.effectiveCycle} s vs ${best.r.effectiveCycle} s.`,
          evidence: [`${worst.s.entries} entries on ${worst.code}`, `${best.s.entries} entries on ${best.code}`],
          nature: 'association',
          basis: 'actual',
          recommendation:
            'Compare process settings, machine condition and setup between the two machines. Mould and material batch are not recorded, so they cannot be ruled out.',
        });
      }
    }
  }
  if (fair.length) {
    b.table(
      'like-for-like',
      'Same product on different machines',
      [
        { key: 'product', label: 'Product' },
        { key: 'machine', label: 'Machine' },
        { key: 'entries', label: 'Entries', unit: 'count' },
        { key: 'effectiveCycle', label: 'Effective cycle', unit: 's' },
        { key: 'scrapRate', label: 'Rejection', unit: '%' },
        { key: 'oee', label: 'OEE', unit: '%' },
        { key: 'unitsPerHour', label: 'Output rate', unit: 'units/h' },
      ],
      fair,
      'Fair comparison: only products run on more than one machine. Different machines often run different products, so the main table alone is not like for like.',
    );
  } else {
    b.note(
      'No product ran on more than one machine in the period, so a like-for-like machine comparison is not possible.',
    );
  }

  for (const row of rows) {
    if (row.maintenanceDueDays !== null && row.maintenanceDueDays < 0) {
      b.finding({
        severity: 'warning',
        title: `${row.machine.split(' · ')[0]} maintenance overdue`,
        observation: `Scheduled maintenance was due ${-row.maintenanceDueDays} days ago according to the machine master.`,
        evidence: [`Next maintenance ${row.nextMaintenance}`],
        nature: 'fact',
        basis: 'declared',
        recommendation: 'Confirm whether the maintenance was done and update the machine record.',
      });
    }
  }
  b.method(
    ...OEE_METHOD,
    'Utilisation = Σ run ÷ Σ available (entry time).',
    'Energy (estimate) = connected load kW × run hours — an upper bound, machines rarely draw full rated load.',
  );
}

/** C5 — Downtime analysis. */
export function downtimeAnalysis(ds: Dataset, b: ReportBuilder): void {
  const { ctx } = b;
  const L = lookups(ds);
  const cur = machineEntries(ds, ctx);
  const prev = machineEntries(ds, ctx, true);
  const has = prev.length > 0;
  const s = sumMachine(cur);
  const p = sumMachine(prev);
  b.used('machine entries', cur.length);
  if (!cur.length) b.noData('machine production entries');

  b.kpi(
    kpi('time.downtime_hours', hours(s.downtime), prevOrNull(has, hours(p.downtime))),
    kpi('time.changeover_hours', hours(s.changeover), prevOrNull(has, hours(p.changeover))),
    kpi('oee.availability', machineRatios(s).availability, prevOrNull(has, machineRatios(p).availability)),
  );

  const byMachine = groupBy(cur, (e) => e.machine);
  const prevByMachine = groupBy(prev, (e) => e.machine);
  const rows = [...byMachine].map(([code, list]) => {
    const ms = sumMachine(list);
    const m = L.machines.get(code);
    const unitsLost = sum(list.map((e) => (e.idealCycle > 0 ? (e.downtime * 60) / e.idealCycle : 0)));
    const prevHours = hours(sumMachine(prevByMachine.get(code) ?? []).downtime);
    return {
      code,
      machine: `${code} · ${L.machineName(code)}`,
      downtimeHours: hours(ms.downtime),
      previousHours: has ? prevHours : null,
      changeoverHours: hours(ms.changeover),
      entries: ms.entries,
      withDowntime: ms.withDowntime,
      frequency: pctOf(ms.withDowntime, ms.entries),
      avgMinutes: ms.withDowntime ? round(ms.downtime / ms.withDowntime, 0) : null,
      share: pctOf(ms.downtime, s.downtime),
      unitsLost: Math.round(unitsLost),
      mtbf: m?.mtbf ?? null,
      mttr: m?.mttr ?? null,
      inherentAvailability: m?.mtbf && m?.mttr ? round((m.mtbf / (m.mtbf + m.mttr)) * 100, 1) : null,
    };
  });
  rows.sort((a, z) => z.downtimeHours - a.downtimeHours);
  b.table(
    'machines',
    'Downtime by machine',
    [
      { key: 'machine', label: 'Machine' },
      { key: 'downtimeHours', label: 'Downtime', unit: 'h' },
      { key: 'previousHours', label: 'Previous period', unit: 'h' },
      { key: 'share', label: 'Share of downtime', unit: '%' },
      { key: 'withDowntime', label: 'Entries with downtime', unit: 'count' },
      { key: 'frequency', label: 'Frequency', unit: '%' },
      { key: 'avgMinutes', label: 'Avg per affected entry', unit: 'min' },
      { key: 'changeoverHours', label: 'Changeover', unit: 'h' },
      { key: 'unitsLost', label: 'Units not made (estimate)', unit: 'units', basis: 'estimate' },
      { key: 'mtbf', label: 'MTBF (declared)', unit: 'h', basis: 'declared' },
      { key: 'mttr', label: 'MTTR (declared)', unit: 'h', basis: 'declared' },
      { key: 'inherentAvailability', label: 'Inherent availability (declared)', unit: '%', basis: 'declared' },
    ],
    rows,
    'Frequency = entries with any downtime ÷ entries. MTBF and MTTR are typed on the machine form; measured values need downtime events.',
  );
  const par = pareto(
    rows,
    (x) => x.code,
    (x) => x.downtimeHours,
  );
  b.chart({
    id: 'pareto',
    title: 'Downtime Pareto by machine',
    chart: 'pareto',
    x: 'machine',
    series: [
      { key: 'hours', label: 'Downtime', unit: 'h' },
      { key: 'cumulative', label: 'Cumulative share', unit: '%' },
    ],
    data: par.map((x) => ({ machine: x.key, hours: x.value, cumulative: x.cumulativeShare })),
  });
  b.chart({
    id: 'daily',
    title: 'Daily downtime and changeover (hours)',
    chart: 'stacked-bar',
    x: 'date',
    series: [
      { key: 'downtime', label: 'Downtime', unit: 'h' },
      { key: 'changeover', label: 'Changeover', unit: 'h' },
    ],
    data: dailySeries(cur, ctx, (l) => ({
      downtime: hours(sum(l.map((e) => e.downtime))),
      changeover: hours(sum(l.map((e) => e.changeover))),
    })),
  });

  for (const row of rows) {
    if (row.previousHours !== null && row.downtimeHours >= 2 && row.downtimeHours > row.previousHours * 1.25) {
      b.finding({
        severity: 'warning',
        title: `${row.code} downtime up ${fmt.pct(pctChange(row.downtimeHours, row.previousHours))}`,
        observation: `${row.downtimeHours} h this period against ${row.previousHours} h in the comparison period.`,
        evidence: [
          `${row.withDowntime} of ${row.entries} entries had downtime`,
          `Average ${row.avgMinutes} min per affected entry`,
        ],
        nature: 'fact',
        basis: 'actual',
        recommendation:
          'Review what stopped this machine; without recorded reasons the cause cannot be identified from the data.',
      });
    }
  }
  b.method(
    'Downtime and changeover in minutes from machine entries; hours = minutes ÷ 60.',
    'Units not made = downtime minutes × 60 ÷ ideal seconds per unit of each entry.',
  );
}

/** L1 — Shift performance. */
export function shiftPerformance(ds: Dataset, b: ReportBuilder): void {
  const { ctx } = b;
  const L = lookups(ds);
  const cur = machineEntries(ds, ctx);
  const prev = machineEntries(ds, ctx, true);
  const has = prev.length > 0;
  const s = sumMachine(cur);
  const p = sumMachine(prev);
  b.used('machine entries', cur.length);
  if (!cur.length) b.noData('machine production entries');

  b.kpi(
    kpi('oee.oee', machineRatios(s).oee, prevOrNull(has, machineRatios(p).oee)),
    kpi('prod.total_units', s.total, prevOrNull(has, p.total), { decimals: 0 }),
    kpi('quality.scrap_rate', machineRatios(s).scrapRate, prevOrNull(has, machineRatios(p).scrapRate)),
    kpi('time.downtime_hours', hours(s.downtime), prevOrNull(has, hours(p.downtime))),
  );

  const byShift = groupBy(cur, (e) => e.shift);
  const prevByShift = groupBy(prev, (e) => e.shift);
  b.table(
    'shifts',
    'Shift performance',
    [
      { key: 'shift', label: 'Shift' },
      { key: 'entries', label: 'Entries', unit: 'count' },
      { key: 'machines', label: 'Machines', unit: 'count' },
      { key: 'runHours', label: 'Run', unit: 'h' },
      { key: 'total', label: 'Units', unit: 'units' },
      { key: 'good', label: 'Good', unit: 'units' },
      { key: 'scrapRate', label: 'Rejection', unit: '%' },
      { key: 'downtimeHours', label: 'Downtime', unit: 'h' },
      { key: 'availability', label: 'Availability', unit: '%' },
      { key: 'performance', label: 'Performance', unit: '%' },
      { key: 'quality', label: 'Quality', unit: '%' },
      { key: 'oee', label: 'OEE', unit: '%' },
      { key: 'previousOee', label: 'OEE previous', unit: '%' },
    ],
    [...byShift].map(([shift, list]) => {
      const ss = sumMachine(list);
      const sr = machineRatios(ss);
      return {
        shift,
        entries: ss.entries,
        machines: new Set(list.map((e) => e.machine)).size,
        runHours: hours(ss.run),
        total: ss.total,
        good: ss.good,
        scrapRate: sr.scrapRate,
        downtimeHours: hours(ss.downtime),
        availability: sr.availability,
        performance: sr.performance,
        quality: sr.quality,
        oee: sr.oee,
        previousOee: machineRatios(sumMachine(prevByShift.get(shift) ?? [])).oee,
      };
    }),
  );

  const mix: Row[] = [];
  for (const [shift, list] of byShift) {
    const total = sum(list.map((e) => e.total));
    for (const [key, l] of groupBy(list, (e) => `${e.machine}|${e.productId ?? ''}`)) {
      const [machine, productId] = key.split('|');
      const ms = sumMachine(l);
      mix.push({
        shift,
        machine,
        product: L.productName(productId || null),
        share: pctOf(ms.total, total),
        scrapRate: machineRatios(ms).scrapRate,
        oee: machineRatios(ms).oee,
      });
    }
  }
  b.table(
    'mix',
    'Machine and product mix per shift',
    [
      { key: 'shift', label: 'Shift' },
      { key: 'machine', label: 'Machine' },
      { key: 'product', label: 'Product' },
      { key: 'share', label: 'Share of shift output', unit: '%' },
      { key: 'scrapRate', label: 'Rejection', unit: '%' },
      { key: 'oee', label: 'OEE', unit: '%' },
    ],
    mix,
    'Compare shifts on the same machine and product; totals differ because shifts run different work.',
  );
  if (byShift.size === 1) {
    b.note(`Only one shift (${[...byShift.keys()][0]}) is recorded in the period, so there is nothing to compare.`);
  }
  b.method(
    ...OEE_METHOD,
    'No operator ranking: output depends on machine, product, mould and material as much as on people.',
  );
}

/** B7 — Production order progress (D8 slice 5). Quantities from the orders' rule; OEE from the shared sums. */
export function productionOrderProgress(ds: Dataset, b: ReportBuilder): void {
  const { ctx } = b;
  const L = lookups(ds);
  const today = startOfDay(ds.today);
  const f = ctx.filters;
  const orders = (ds.productionOrders ?? []).filter(
    (o) => (!f.product || o.productId === f.product) && (!f.customer || o.customerId === f.customer),
  );
  b.used('production orders', orders.length);
  if (!orders.length) {
    b.noData('production orders');
    b.note(
      'Production orders exist for pilot and unified companies (D8); legacy daily entries are never linked to orders.',
    );
  }
  const OPEN = ['released', 'in_progress'];
  const CLOSED = ['completed', 'partially_completed', 'cancelled'];
  const open = orders.filter((o) => OPEN.includes(o.status));
  const overdue = orders.filter(
    (o) => o.plannedEnd && !CLOSED.includes(o.status) && o.status !== 'draft' && o.plannedEnd < today,
  );
  const over = orders.filter((o) => o.progress.overproduction > 0);
  const orderedOpen = sum(open.map((o) => o.quantity));
  const goodOpen = sum(open.map((o) => Math.min(o.progress.good, o.quantity)));
  b.kpi(
    kpi('porder.open', open.length, null, { decimals: 0, note: 'Today' }),
    kpi('porder.overdue', overdue.length, null, { decimals: 0, note: 'Today' }),
    kpi('porder.completion', orderedOpen ? round((goodOpen / orderedOpen) * 100, 2) : null, null, {
      note: 'Open orders',
    }),
    kpi('porder.overproduced', over.length, null, { decimals: 0 }),
  );

  // OEE of each order's runs in the period, from the same sums as every production report.
  const runs = groupBy(
    machineEntries(ds, { ...ctx, filters: {} }).filter((e) => e.orderId),
    (e) => e.orderId!,
  );
  const rows: Row[] = orders
    .sort(
      (a, z) =>
        (a.plannedEnd?.getTime() ?? Infinity) - (z.plannedEnd?.getTime() ?? Infinity) ||
        a.number.localeCompare(z.number),
    )
    .map((o) => {
      const list = runs.get(o.id) ?? [];
      const r = machineRatios(sumMachine(list));
      return {
        order: o.number,
        status: o.status.replace('_', ' '),
        product: L.productName(o.productId),
        customer: o.customerId ? L.customerName(o.customerId) : '—',
        ordered: o.quantity,
        planned: o.plannedQuantity,
        good: o.progress.good,
        remaining: o.progress.remaining,
        overproduction: o.progress.overproduction,
        completion: o.progress.completion,
        due: o.plannedEnd ? dayKey(o.plannedEnd) : '—',
        periodRuns: list.length,
        oee: list.length ? r.oee : null,
      };
    });
  b.table(
    'orders',
    'Production orders',
    [
      { key: 'order', label: 'Order' },
      { key: 'status', label: 'Status' },
      { key: 'product', label: 'Product' },
      { key: 'customer', label: 'Customer' },
      { key: 'ordered', label: 'Ordered', unit: 'units' },
      { key: 'planned', label: 'Planned', unit: 'units' },
      { key: 'good', label: 'Good made', unit: 'units' },
      { key: 'remaining', label: 'Remaining', unit: 'units' },
      { key: 'overproduction', label: 'Over-production', unit: 'units' },
      { key: 'completion', label: 'Completion', unit: '%' },
      { key: 'due', label: 'Planned end', unit: 'date' },
      { key: 'periodRuns', label: 'Runs in period', unit: 'count' },
      { key: 'oee', label: 'OEE of period runs', unit: '%' },
    ],
    rows,
    'Good made, remaining and completion count every active run of the order (a corrected run counts once, with its corrected figures).',
  );
  if (overdue.length)
    b.finding({
      severity: 'warning',
      title: `${overdue.length} production order(s) past their planned end date`,
      observation: `${fmt.n(sum(overdue.map((o) => o.progress.remaining)))} good units are still to make on them.`,
      evidence: overdue
        .slice(0, 6)
        .map(
          (o) =>
            `${o.number}: ${fmt.n(o.progress.remaining)} of ${fmt.n(o.quantity)} left, due ${dayKey(o.plannedEnd!)}`,
        ),
      nature: 'fact',
      basis: 'actual',
      recommendation: 'Re-plan or expedite these orders.',
    });
  if (over.length)
    b.finding({
      severity: 'info',
      title: `${over.length} production order(s) over-produced`,
      observation: 'Each run above the order quantity was authorised with a reason (production.override).',
      evidence: over
        .slice(0, 6)
        .map((o) => `${o.number}: ${fmt.n(o.progress.overproduction)} units over ${fmt.n(o.quantity)}`),
      nature: 'fact',
      basis: 'actual',
      recommendation: 'Review the reasons on each order and whether the surplus stock is needed.',
    });
  b.method(
    "Good = Σ good units of the order's active stock records; remaining = max(ordered − good, 0); over-production = max(good − ordered, 0); completion = good ÷ ordered.",
    ...OEE_METHOD,
  );
}
