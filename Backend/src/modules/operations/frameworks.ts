import type { Dataset } from '../intelligence/engine/dataset';
import type { ProblemCategory } from './detection';

/**
 * The 26 operational-excellence frameworks, with an honest readiness classification
 * (docs/OPERATIONS_INTELLIGENCE_PLAN.md §9) and deterministic selection rules per problem category.
 */

export type Readiness = 'ready' | 'partial' | 'not-ready';

export interface FrameworkDefinition {
  key: string;
  letter: string;
  name: string;
  readiness: Readiness;
  reason: string;
  usesData: string[];
  missingData: string[];
  /** Where it lives in NeuraOps today (report keys, OI features), empty when not built yet. */
  availableIn: string[];
  phase: number;
  /** Dataset signals that tell whether this company has the data the framework uses. */
  coverage?: (ds: Dataset) => Array<{ label: string; count: number }>;
}

const machineEntries = (ds: Dataset) => ({ label: 'machine entries', count: ds.machineEntries.length });
const productEntries = (ds: Dataset) => ({ label: 'product entries', count: ds.productEntries.length });
const orders = (ds: Dataset) => ({ label: 'orders', count: ds.orders.length });
const receipts = (ds: Dataset) => ({ label: 'goods receipts', count: ds.receipts.length });
const changeovers = (ds: Dataset) => ({
  label: 'entries with changeover time',
  count: ds.machineEntries.filter((e) => e.changeover > 0).length,
});
const defectLines = (ds: Dataset) => ({
  label: 'machine entries with defect lines',
  count: ds.machineEntries.filter((e) => e.defects.length > 0).length,
});
const routings = (ds: Dataset) => ({
  label: 'products with a cycle time',
  count: ds.products.filter((p) => p.cycleTime > 0).length,
});

export const FRAMEWORKS: readonly FrameworkDefinition[] = [
  {
    key: 'pdca',
    letter: 'A',
    name: 'PDCA — Plan, Do, Check, Act',
    readiness: 'ready',
    reason: 'A workflow over KPIs that already compute, with baselines, targets and re-measurement.',
    usesData: ['Improvement projects', 'Shared KPI measures'],
    missingData: [],
    availableIn: ['Improvement register (methodology PDCA)'],
    phase: 1,
  },
  {
    key: 'dmaic',
    letter: 'B',
    name: 'DMAIC — Define, Measure, Analyse, Improve, Control',
    readiness: 'partial',
    reason:
      'Define, Measure, Improve and Control work on existing KPIs. Analyse can use defect types and downtime reasons where operators record them (both optional).',
    usesData: [
      'Machine and product entries',
      'Defect lines (optional)',
      'Downtime reason lines (optional)',
      'Pareto',
      'Improvement projects',
    ],
    missingData: [],
    availableIn: ['Improvement register (methodology DMAIC)'],
    phase: 1,
    coverage: (ds) => [machineEntries(ds), productEntries(ds), defectLines(ds)],
  },
  {
    key: 'pareto',
    letter: 'C',
    name: 'Pareto analysis',
    readiness: 'partial',
    reason:
      'Scrap, downtime, changeover, OEE losses, material variance, scrap cost, credit notes and late orders can be ranked by product, machine, shift, material, customer or reason; scrap and rework also by defect type, and stop time by downtime reason, where those lines are recorded. Not by mould.',
    usesData: [
      'Machine and product entries',
      'Defect lines (optional)',
      'Downtime reason lines (optional)',
      'Orders and credit notes',
    ],
    missingData: ['Mould on each run'],
    availableIn: ['Operations › Pareto', 'Quality report (scrap Pareto)'],
    phase: 1,
    coverage: (ds) => [machineEntries(ds), productEntries(ds), defectLines(ds), orders(ds)],
  },
  {
    key: 'rca',
    letter: 'D',
    name: 'Root cause analysis (5 Whys, Fishbone)',
    readiness: 'ready',
    reason:
      'Structured user records linked to ERP evidence; each cause is suspected, investigating, verified (by a person, with evidence) or rejected.',
    usesData: ['Project causes', 'ERP evidence from problems'],
    missingData: [],
    availableIn: ['Improvement project › Causes (fishbone categories)'],
    phase: 1,
  },
  {
    key: 'a3',
    letter: 'E',
    name: 'A3 problem solving',
    readiness: 'ready',
    reason:
      'Composed from the project: background, baseline, target, causes, countermeasures, plan, results and follow-up.',
    usesData: ['Improvement projects'],
    missingData: [],
    availableIn: ['Improvement register (methodology A3)'],
    phase: 3,
  },
  {
    key: 'vsm',
    letter: 'F',
    name: 'Value stream mapping',
    readiness: 'not-ready',
    reason:
      'No step timestamps, WIP between steps or production orders. Only macro lead times (order → delivery, stock days of cover) and product workflow steps exist.',
    usesData: ['Product workflow steps', 'Order and delivery dates', 'Stock'],
    missingData: ['Production orders', 'Step start/end times', 'WIP per step'],
    availableIn: [],
    phase: 4,
    coverage: (ds) => [orders(ds)],
  },
  {
    key: 'toc',
    letter: 'G',
    name: 'Theory of Constraints',
    readiness: 'partial',
    reason:
      'Load (open orders × routing cycle) against available hours gives candidate constraints; without queues or WIP a constraint cannot be verified.',
    usesData: ['Routing cycle times', 'Machine available hours', 'Open orders', 'Machine entries'],
    missingData: ['Production orders', 'Queues / WIP'],
    availableIn: ['Capacity analysis (candidate constraints)', 'Capacity overload detection'],
    phase: 4,
    coverage: (ds) => [routings(ds), orders(ds), machineEntries(ds)],
  },
  {
    key: 'capacity',
    letter: 'H',
    name: 'Capacity planning',
    readiness: 'partial',
    reason:
      'Available hours, cavities, routing cycle times and open-order demand exist; no plan, schedule, calendar or moulds. Theoretical and demonstrated capacity can both be shown.',
    usesData: ['Machines', 'Routing', 'Open orders', 'Machine entries'],
    missingData: ['Production plan', 'Shift calendar', 'Moulds'],
    availableIn: ['Capacity analysis report', 'Capacity overload detection', 'Production achievement report'],
    phase: 2,
    coverage: (ds) => [routings(ds), orders(ds)],
  },
  {
    key: 'oee',
    letter: 'I',
    name: 'OEE — Overall Equipment Effectiveness',
    readiness: 'ready',
    reason:
      'Calculated per entry and aggregated from sums; tested. Availability losses can be split by downtime reason and quality losses by defect type where those optional lines are recorded; decision D1 (rework) is open.',
    usesData: ['Machine entries', 'Downtime reason lines (optional)', 'Defect lines (optional)'],
    missingData: [],
    availableIn: ['Machine performance', 'Production losses', 'OEE drop detection'],
    phase: 1,
    coverage: (ds) => [machineEntries(ds)],
  },
  {
    key: 'tpm',
    letter: 'J',
    name: 'TPM — Total Productive Maintenance',
    readiness: 'partial',
    reason:
      'Maintenance jobs are recorded (owner decision D10: breakdown and preventive work orders, approval, release, MTBF/MTTR measured per machine) and stops can carry reasons on machine entries (D9). The TPM metrics themselves — losses by reason set against maintenance history, planned-maintenance compliance — are not built yet (OI-11).',
    usesData: [
      'Downtime minutes and stop reasons on machine entries',
      'Maintenance jobs (Maintenance module)',
      'Maintenance interval and dates on the machine master',
    ],
    missingData: [
      'Maintenance cost per machine',
      'Mould maintenance (mould master, Phase 4)',
      'TPM metrics view (OI-11)',
    ],
    availableIn: [
      'Maintenance › jobs and MTBF/MTTR by machine',
      'Downtime analysis',
      'Pareto of stop time by reason',
      'Downtime increase detection',
    ],
    phase: 4,
    coverage: (ds) => [
      machineEntries(ds),
      { label: 'stop reason lines', count: ds.machineEntries.reduce((s, e) => s + e.stops.length, 0) },
    ],
  },
  {
    key: 'smed',
    letter: 'K',
    name: 'SMED — Single-Minute Exchange of Die',
    readiness: 'partial',
    reason:
      'Changeover detail (from/to product, internal vs external minutes, activities) where operators record it (owner decision D11); SMED view per machine and transition with the gap to the best recorded internal time. Entries with only changeover minutes are not analysed by transition.',
    usesData: ['Changeover minutes on machine entries', 'Changeover detail lines (optional)'],
    missingData: ['Mould on each run (mould master, Phase 4)'],
    availableIn: ['Operations › SMED', 'Changeover increase detection', 'Pareto of changeover hours'],
    phase: 4,
    coverage: (ds) => [
      changeovers(ds),
      {
        label: 'changeovers recorded with detail',
        count: ds.machineEntries.reduce((s, e) => s + e.changeoverLines.length, 0),
      },
    ],
  },
  {
    key: 'lean-5s',
    letter: 'L',
    name: 'Lean, 5S and visual management',
    readiness: 'partial',
    reason:
      '5S audits with a standard checklist and scoring method (owner decision D13), company items, trend per area. Findings are recorded as notes; follow-up actions go through the improvement register. Other lean and visual-management tools are not built.',
    usesData: ['5S audits'],
    missingData: ['Structured findings with owners and due dates per audit'],
    availableIn: ['Operations › 5S audits'],
    phase: 4,
  },
  {
    key: 'kanban',
    letter: 'M',
    name: 'Kanban and pull systems',
    readiness: 'partial',
    reason: 'Consumption, reorder points and lead times exist; no bins, locations or WIP.',
    usesData: ['Stock ledger', 'Reorder points', 'Lead times'],
    missingData: ['Bins / container sizes', 'Locations', 'WIP'],
    availableIn: [],
    phase: 4,
  },
  {
    key: 'mrp',
    letter: 'N',
    name: 'MRP — Material Requirements Planning',
    readiness: 'partial',
    reason:
      'BOM explosion of open orders vs stock and lead time exists; no purchase orders (open supply) or production orders.',
    usesData: ['BOM', 'Open orders', 'Stock', 'Lead times'],
    missingData: ['Purchase orders', 'Production orders'],
    availableIn: ['Material requirements (MRP) report', 'Material shortage detection', 'Replenishment report'],
    phase: 2,
    coverage: (ds) => [orders(ds), receipts(ds)],
  },
  {
    key: 'inventory',
    letter: 'O',
    name: 'Inventory management',
    readiness: 'ready',
    reason: 'Ledger, valuation, ageing (FIFO estimate), reorder and days of cover.',
    usesData: ['Stock ledger', 'Goods receipts', 'Consumption'],
    missingData: [],
    availableIn: [
      'Inventory optimisation report',
      'Inventory valuation',
      'Inventory ageing',
      'Replenishment',
      'Excess stock detection',
    ],
    phase: 2,
    coverage: (ds) => [receipts(ds), productEntries(ds)],
  },
  {
    key: 'sop',
    letter: 'P',
    name: 'S&OP — Sales and Operations Planning',
    readiness: 'partial',
    reason:
      'Demand (orders), production history, stock, capacity estimate and monthly finance exist; no forecast or plan.',
    usesData: ['Orders', 'Machine entries', 'Stock', 'Monthly finance'],
    missingData: ['Demand forecast', 'Production plan'],
    availableIn: ['Order fulfilment (demand vs production)'],
    phase: 4,
    coverage: (ds) => [orders(ds), machineEntries(ds)],
  },
  {
    key: 'quality-tools',
    letter: 'Q',
    name: 'Seven quality tools',
    readiness: 'partial',
    reason:
      'Pareto and the defect check sheet are built (check sheets need the optional defect lines on machine entries); histogram, scatter and flowchart are possible on existing data but not built yet.',
    usesData: ['Product and machine entries', 'Defect lines (optional)', 'Product workflow steps'],
    missingData: [],
    availableIn: ['Operations › Quality (check sheet)', 'Pareto', 'Quality performance report'],
    phase: 3,
    coverage: (ds) => [machineEntries(ds), defectLines(ds)],
  },
  {
    key: 'spc',
    letter: 'R',
    name: 'SPC — Statistical Process Control',
    readiness: 'partial',
    reason:
      'An attribute p-chart of the scrap fraction per entry is valid now; variable charts and capability need measurements and specification limits.',
    usesData: ['Scrap and total units per machine entry', 'Product defect tolerance (as a specification line)'],
    missingData: ['Weight / dimension / parameter measurements', 'Specification limits for measured variables'],
    availableIn: ['Operations › Quality (p-chart, Laney p′, Western Electric rules)'],
    phase: 3,
    coverage: (ds) => [machineEntries(ds)],
  },
  {
    key: 'fmea',
    letter: 'S',
    name: 'FMEA — Failure Mode and Effects Analysis',
    readiness: 'ready',
    reason:
      'User-rated severity, occurrence and detection with the traditional RPN (not AIAG & VDA 2019 Action Priority); append-only, method-versioned assessments; links to problems, projects and defect types, with recorded occurrence shown as evidence.',
    usesData: ['Problems', 'Projects', 'Defect lines (occurrence evidence, optional)'],
    missingData: [],
    availableIn: ['Operations › FMEA'],
    phase: 3,
  },
  {
    key: 'poka-yoke',
    letter: 'T',
    name: 'Poka-Yoke — mistake proofing',
    readiness: 'partial',
    reason:
      'Proposals are recorded, tried and verified by an approver with evidence; recorded defect rates before vs during the trial are shown as evidence. Errors other than defects (loading, SKU, packing, setup) are not recorded.',
    usesData: ['Defect lines (optional)', 'FMEA items', 'Credit note reasons'],
    missingData: ['Error records other than defects (loading, SKU, packing, setup)'],
    availableIn: ['Operations › Poka-Yoke'],
    phase: 3,
  },
  {
    key: 'abc-eoq',
    letter: 'U',
    name: 'ABC, EOQ and safety stock',
    readiness: 'ready',
    reason:
      'EOQ, reorder point and safety stock with a service level; ABC by consumption value. Assumptions are stated.',
    usesData: ['Consumption', 'Prices', 'Lead times'],
    missingData: [],
    availableIn: ['Inventory optimisation report (ABC/XYZ, safety stock, ROP, EOQ)', 'Replenishment report'],
    phase: 2,
    coverage: (ds) => [productEntries(ds), receipts(ds)],
  },
  {
    key: 'costing',
    letter: 'V',
    name: 'Cost accounting and unit economics',
    readiness: 'partial',
    reason:
      'Standard cost, actual material cost, purchase price variance, scrap material cost and contribution exist; no machine-hour rate or packaging in standard cost (D4), no runner/regrind data.',
    usesData: ['Product costs', 'Product entries', 'Goods receipts', 'Invoices'],
    missingData: ['Machine-hour rate (D4)', 'Packaging in standard cost (D4)', 'Regrind flag'],
    availableIn: ['Cost leakage report', 'Product cost sheet', 'Product profitability', 'Purchase price variance'],
    phase: 2,
  },
  {
    key: 'bsc',
    letter: 'W',
    name: 'Balanced Scorecard',
    readiness: 'partial',
    reason: 'Financial, customer and internal-process KPIs exist; learning & growth has no data; targets need a table.',
    usesData: ['KPI registry'],
    missingData: ['KPI targets', 'Learning & growth measures'],
    availableIn: ['Operations › KPI targets (targets per KPI, machine or product)', 'KPI off-target detection'],
    phase: 5,
  },
  {
    key: 'kpi-tree',
    letter: 'X',
    name: 'KPI trees and driver analysis',
    readiness: 'partial',
    reason: 'Trees over registry KPIs (OEE → A/P/Q → machine/shift → entries). No batch level.',
    usesData: ['KPI registry', 'Shared measures'],
    missingData: ['Batch traceability'],
    availableIn: [],
    phase: 5,
  },
  {
    key: 'raci',
    letter: 'Y',
    name: 'RACI and responsibility management',
    readiness: 'ready',
    reason: 'Company users exist; each project records who is responsible, accountable, consulted and informed.',
    usesData: ['Company members'],
    missingData: [],
    availableIn: ['Improvement project › Team (RACI)'],
    phase: 1,
  },
  {
    key: 'project',
    letter: 'Z',
    name: 'Project and change management',
    readiness: 'ready',
    reason: 'Objectives, scope, actions with owners and due dates, stage gates with approvals and history.',
    usesData: ['Improvement projects'],
    missingData: [],
    availableIn: ['Improvement register'],
    phase: 1,
  },
];

export const FRAMEWORK_BY_KEY = new Map(FRAMEWORKS.map((f) => [f.key, f]));

/** Deterministic framework sequences per problem category, with the reason each applies (brief §11). */
export const SELECTION: Record<ProblemCategory, Array<{ key: string; why: string }>> = {
  oee: [
    { key: 'oee', why: 'Locate the loss: availability, performance or quality.' },
    { key: 'pareto', why: 'Rank OEE losses by machine, shift and product.' },
    { key: 'rca', why: 'Ask why the dominant loss grew; record suspected causes and verify them.' },
    { key: 'pdca', why: 'Run and check the countermeasure.' },
  ],
  quality: [
    { key: 'pareto', why: 'Rank scrap by product, machine and shift.' },
    { key: 'spc', why: 'A p-chart separates a real shift from normal variation.' },
    { key: 'rca', why: 'Fishbone and 5 Whys over man, machine, method, material, measurement and environment.' },
    { key: 'fmea', why: 'Rate how the failure can recur and how it would be detected.' },
    { key: 'poka-yoke', why: 'Prevent recurring human errors.' },
    { key: 'dmaic', why: 'Structured improvement for a measurable quality KPI.' },
  ],
  downtime: [
    { key: 'tpm', why: 'Breakdowns and maintenance drive availability.' },
    { key: 'pareto', why: 'Rank downtime hours by machine and shift.' },
    { key: 'fmea', why: 'Assess failure modes of the machine.' },
    { key: 'rca', why: 'Find and verify the cause of the increase.' },
  ],
  'cycle-time': [
    { key: 'oee', why: 'Speed loss is the performance part of OEE.' },
    { key: 'rca', why: 'Check process settings, material and the ideal cycle itself.' },
    { key: 'pdca', why: 'Trial and check a corrected cycle.' },
  ],
  changeover: [
    { key: 'smed', why: 'Separate and shorten internal setup work.' },
    { key: 'pdca', why: 'Standardise the faster changeover and check it holds.' },
    { key: 'project', why: 'Changeover reduction is usually a multi-step project.' },
  ],
  material: [
    { key: 'pareto', why: 'Rank material variance by material and product.' },
    { key: 'rca', why: 'Weighing, dosing, purging, regrind or BOM error?' },
    { key: 'dmaic', why: 'Measured, controlled reduction of consumption per unit.' },
    { key: 'costing', why: 'Value the excess and the saving.' },
  ],
  'inventory-shortage': [
    { key: 'mrp', why: 'Explode open demand through the BOM against stock and lead time.' },
    { key: 'abc-eoq', why: 'Check reorder point and safety stock.' },
    { key: 'sop', why: 'Balance demand, supply and capacity.' },
  ],
  'excess-inventory': [
    { key: 'abc-eoq', why: 'Classify by value and right-size order quantities.' },
    { key: 'inventory', why: 'Ageing and non-moving stock.' },
  ],
  dispatch: [
    { key: 'capacity', why: 'Is there capacity for the open orders?' },
    { key: 'sop', why: 'Align demand with production and stock.' },
    { key: 'vsm', why: 'Where does lead time accumulate between order and dispatch?' },
  ],
  cost: [
    { key: 'costing', why: 'Effect of the price on product cost and margin.' },
    { key: 'pareto', why: 'Which materials drive the spend increase.' },
  ],
  'customer-quality': [
    { key: 'rca', why: 'Trace the claim to production evidence.' },
    { key: 'pareto', why: 'Rank claims by customer, product and reason.' },
    { key: 'fmea', why: 'Prevent escapes to customers.' },
    { key: 'poka-yoke', why: 'Mistake-proof packing and identification.' },
  ],
  capacity: [
    { key: 'toc', why: 'An overloaded machine is a candidate constraint: exploit it before adding capacity.' },
    { key: 'capacity', why: 'Required versus available hours, and where work could move.' },
    { key: 'sop', why: 'Agree dates and volumes with sales when capacity is short.' },
    { key: 'smed', why: 'Shorter changeovers give the constraint more running time.' },
  ],
  'kpi-target': [
    { key: 'bsc', why: 'The KPI belongs to the company’s targets.' },
    { key: 'kpi-tree', why: 'Find which driver of the KPI moved.' },
    { key: 'pdca', why: 'Act on the driver and check the KPI returns to target.' },
  ],
  'improvement-regression': [
    { key: 'pdca', why: 'Re-check and act: re-standardise or revise the change.' },
    { key: 'rca', why: 'Why did the standard not hold?' },
  ],
};

export function frameworksFor(category: string): Array<{
  key: string;
  name: string;
  why: string;
  readiness: Readiness;
  availableIn: string[];
}> {
  return (SELECTION[category as ProblemCategory] ?? []).map((s) => {
    const f = FRAMEWORK_BY_KEY.get(s.key)!;
    return { key: f.key, name: f.name, why: s.why, readiness: f.readiness, availableIn: f.availableIn };
  });
}
