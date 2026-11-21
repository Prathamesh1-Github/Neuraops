import type { PermissionKey } from '../../access/catalog';
import type { FilterKey } from '../engine/dataset';

/**
 * Report catalogue — every report of the Manufacturing Intelligence brief, with an honest
 * availability status. `implemented` reports have a builder (reports/index.ts); the others are
 * listed so users can see what is coming and which inputs unlock them.
 */
export const SECTIONS = [
  { key: 'executive', title: 'Executive reports' },
  { key: 'production', title: 'Production reports' },
  { key: 'machine', title: 'Machine reports' },
  { key: 'process', title: 'Process parameter reports' },
  { key: 'mould', title: 'Mould reports' },
  { key: 'quality', title: 'Quality reports' },
  { key: 'inventory', title: 'Inventory reports' },
  { key: 'procurement', title: 'Procurement reports' },
  { key: 'costing', title: 'Costing reports' },
  { key: 'sales', title: 'Sales reports' },
  { key: 'energy', title: 'Energy reports' },
  { key: 'maintenance', title: 'Maintenance reports' },
  { key: 'workforce', title: 'Workforce reports' },
  { key: 'cross-module', title: 'Cross-module intelligence' },
  { key: 'forecasting', title: 'Forecasting and scenario analysis' },
] as const;
export type SectionKey = (typeof SECTIONS)[number]['key'];

/**
 * now          runs on existing data
 * now-partial  runs on existing data with stated gaps
 * calc         needs only new calculations (planned)
 * input        needs new user inputs
 * sensor       needs machine or meter integration
 * external     needs external financial or commercial data
 */
export type Availability = 'now' | 'now-partial' | 'calc' | 'input' | 'sensor' | 'external';

export interface ReportOption {
  key: string;
  label: string;
  default: number;
  min: number;
  max: number;
  unit?: string;
}

export interface ReportDefinition {
  id: string;
  key: string;
  section: SectionKey;
  title: string;
  objective: string;
  availability: Availability;
  implemented: boolean;
  /** View permissions of every module the report reads (all required). */
  requires: PermissionKey[];
  /** Shows cost, margin or valuation: also needs `reports.financial`. */
  financial: boolean;
  filters: FilterKey[];
  kpis: string[];
  limits: string[];
  missingInputs: string[];
  decisions: string[];
  options?: ReportOption[];
  /** Other catalogue ids this report also covers. */
  covers?: string[];
}

const PLANNED = {
  implemented: false,
  requires: [] as PermissionKey[],
  financial: false,
  filters: [] as FilterKey[],
  kpis: [] as string[],
};

export const REPORTS: readonly ReportDefinition[] = [
  // ── A. Executive ──
  {
    id: 'A1',
    key: 'executive-overview',
    section: 'executive',
    title: 'Executive manufacturing overview',
    objective:
      'One page of plant performance for the period against the comparison period, with the exceptions that need attention.',
    availability: 'now-partial',
    implemented: true,
    requires: [],
    financial: false,
    filters: [],
    kpis: [
      'prod.total_units',
      'prod.good_units',
      'oee.oee',
      'machine.utilization',
      'time.downtime_hours',
      'quality.scrap_rate',
      'quality.fpy',
      'quality.claims_value',
      'mat.consumption_value',
      'mat.variance_value',
      'inv.material_value',
      'inv.fg_value',
      'inv.below_reorder',
      'inv.needs_order',
      'proc.spend',
      'sales.revenue',
      'sales.orders_received',
      'profit.contribution',
      'profit.margin',
      'fulfil.otd_orders',
      'fulfil.delayed_orders',
      'energy.estimated_kwh',
    ],
    limits: [
      'Sections appear only for modules your role can view; cost figures need the financial reports permission.',
      'No targets or budgets are configured yet, so most KPIs show trend but not target status.',
      'Gross profit comes only from monthly finance records; energy is a rated-load estimate.',
    ],
    missingInputs: ['KPI targets and budgets', 'Metered energy'],
    decisions: ['Where to focus management attention this period', 'Whether performance is improving or declining'],
  },
  {
    id: 'A2',
    key: 'plant-scorecard',
    section: 'executive',
    title: 'Plant performance scorecard',
    objective:
      'Score production, quality, maintenance, inventory, procurement, cost, energy, delivery and workforce against targets.',
    availability: 'calc',
    ...PLANNED,
    limits: ['Needs per-company KPI targets.'],
    missingInputs: ['KPI targets'],
    decisions: ['Which area is below target'],
  },
  {
    id: 'A3',
    key: 'management-exceptions',
    section: 'executive',
    title: 'Management exception report',
    objective:
      'Prioritised list of abnormal downtime, cost increases, consumption, supplier issues, delivery risk and stock exceptions.',
    availability: 'now-partial',
    ...PLANNED,
    limits: ['Part of the insights engine (Phase 8). The executive overview already lists current exceptions.'],
    missingInputs: ['Purchase orders (supplier delays)'],
    decisions: ['What to act on first'],
  },
  {
    id: 'A4',
    key: 'management-decision',
    section: 'executive',
    title: 'Management decision report',
    objective: 'What happened, why, impact, likely contributing factors, recommended action and how to measure it.',
    availability: 'calc',
    ...PLANNED,
    limits: ['Built on persisted insights with evidence (Phase 8).'],
    missingInputs: [],
    decisions: ['Approve corrective actions'],
  },

  // ── B. Production ──
  {
    id: 'B1',
    key: 'production-achievement',
    section: 'production',
    title: 'Production achievement',
    objective: 'Output, good output and scrap by day, machine, product and shift, against theoretical capacity.',
    availability: 'now-partial',
    implemented: true,
    requires: ['production.view'],
    financial: false,
    filters: ['machine', 'product', 'shift'],
    kpis: [
      'prod.total_units',
      'prod.good_units',
      'prod.scrap_units',
      'prod.capacity_attainment',
      'prod.units_per_hour',
    ],
    limits: [
      'Achievement is against theoretical capacity at planned time — there are no production plan quantities yet.',
    ],
    missingInputs: ['Production orders with planned quantities'],
    decisions: ['Which machines and products are under-delivering', 'Whether shifts deliver comparable output'],
  },
  {
    id: 'B2',
    key: 'production-efficiency',
    section: 'production',
    title: 'Production efficiency',
    objective: 'Ideal versus effective cycle time, output rate, changeover, idle and run time per machine and product.',
    availability: 'now',
    implemented: true,
    requires: ['production.view'],
    financial: false,
    filters: ['machine', 'product', 'shift'],
    kpis: [
      'oee.performance',
      'cycle.deviation',
      'prod.units_per_hour',
      'time.changeover_hours',
      'time.planned_stop_hours',
      'time.run_hours',
    ],
    limits: [
      'Effective cycle time is run time ÷ units, so it includes short stops; the actual moulding cycle is not recorded.',
      'Setup and changeover are recorded together.',
    ],
    missingInputs: ['Measured shot cycle time (machine integration or manual sampling)'],
    decisions: ['Where cycle time is drifting from the validated ideal', 'Whether changeovers need SMED work'],
  },
  {
    id: 'B3',
    key: 'plan-vs-actual',
    section: 'production',
    title: 'Production plan versus actual',
    objective:
      'Planned, completed, pending and delayed production orders; under and over production; deviation reasons.',
    availability: 'input',
    ...PLANNED,
    limits: [],
    missingInputs: ['Production orders'],
    decisions: ['Schedule recovery'],
  },
  {
    id: 'B4',
    key: 'capacity-analysis',
    section: 'production',
    title: 'Production scheduling and capacity analysis',
    objective:
      'Required versus available machine hours for the open order book, overloaded and under-used machines, candidate constraints and orders at risk of missing their date.',
    availability: 'now-partial',
    implemented: true,
    requires: ['production.view', 'machines.view', 'products.view', 'sales.view'],
    financial: false,
    filters: ['machine'],
    kpis: [
      'cap.available_hours',
      'cap.required_hours',
      'cap.peak_utilisation',
      'cap.overloaded_machines',
      'cap.orders_at_risk',
    ],
    limits: [
      'No production plan or shift calendar: demand is the open order book, and available hours come from the machine master (hours/day) × working days per week.',
      'No mould master: a product can run on any machine in its routing; split by recent output share.',
      'An overloaded machine is a candidate constraint. Verifying it needs queue and WIP data, which NeuraOps does not record.',
      'Order feasibility checks the order’s own machine; component capacity (e.g. preforms for bottles) is in the machine load table.',
    ],
    missingInputs: ['Production orders and schedule', 'Shift calendar', 'Mould master and compatibility'],
    decisions: ['Overtime or extra shifts', 'Moving work between machines', 'Promise dates'],
    options: [
      { key: 'horizonDays', label: 'Planning horizon', default: 28, min: 7, max: 120, unit: 'days' },
      { key: 'workingDaysPerWeek', label: 'Working days per week', default: 6, min: 1, max: 7, unit: 'days' },
      { key: 'historyDays', label: 'History for demonstrated rates', default: 60, min: 14, max: 365, unit: 'days' },
    ],
  },
  {
    id: 'B5',
    key: 'production-losses',
    section: 'production',
    title: 'Production loss analysis',
    objective:
      'Where planned time is lost: planned stops, downtime, changeover, speed and quality — in hours, units and estimated contribution.',
    availability: 'now-partial',
    implemented: true,
    requires: ['production.view'],
    financial: false,
    filters: ['machine', 'product', 'shift'],
    kpis: [
      'time.planned_stop_hours',
      'time.downtime_hours',
      'time.changeover_hours',
      'loss.speed_hours',
      'loss.quality_hours',
    ],
    limits: [
      'Losses are classified by OEE category; downtime causes (breakdown, material shortage, mould, operator…) are not recorded.',
      'Contribution at risk is an estimate and only realisable if demand exists for the lost units.',
    ],
    missingInputs: ['Downtime events with reason codes'],
    decisions: ['Which loss category to attack first'],
  },
  {
    id: 'B6',
    key: 'production-cost-variance',
    section: 'production',
    title: 'Production cost variance',
    objective:
      'Expected versus actual production cost split into material, cycle time, utilisation, energy, rejection, labour, overhead and setup.',
    availability: 'input',
    ...PLANNED,
    limits: ['Material and cycle-time variances are in the product cost sheet (H1).'],
    missingInputs: ['Production orders', 'Actual labour and energy'],
    decisions: [],
  },

  // ── C. Machine and process ──
  {
    id: 'C1',
    key: 'machine-performance',
    section: 'machine',
    title: 'Machine performance and comparison',
    objective:
      'Time, OEE, output, rejection, output rate and estimated energy per machine, with like-for-like comparison on shared products.',
    availability: 'now-partial',
    implemented: true,
    covers: ['C4'],
    requires: ['production.view', 'machines.view'],
    financial: false,
    filters: ['machine', 'product', 'shift'],
    kpis: [
      'oee.oee',
      'oee.availability',
      'oee.performance',
      'oee.quality',
      'machine.utilization',
      'prod.units_per_hour',
      'energy.estimated_kwh',
      'energy.kwh_per_1000_good',
    ],
    limits: [
      'Energy is estimated from connected load × run hours (an upper bound), not metered.',
      'Operating and maintenance cost per machine need a machine-hour-rate policy and a maintenance log.',
    ],
    missingInputs: ['Energy meter readings', 'Maintenance log with costs'],
    decisions: ['Which machine to prioritise for improvement', 'Where to run a product'],
  },
  {
    id: 'C2',
    key: 'process-parameters',
    section: 'process',
    title: 'Injection moulding process parameter report',
    objective:
      'Setpoints versus measured barrel and melt temperature, pressures, speeds, times, cushion, V/P switchover, clamp force and mould temperature.',
    availability: 'input',
    ...PLANNED,
    limits: ['No process parameters are recorded today.'],
    missingInputs: [
      'Process windows per machine and product',
      'Parameter measurements (manual or machine integration)',
    ],
    decisions: ['Process window compliance'],
  },
  {
    id: 'C3',
    key: 'process-stability',
    section: 'process',
    title: 'Process stability and SPC',
    objective: 'Trend, X-bar/R or I-MR charts, control-limit violations, Cp/Cpk where valid.',
    availability: 'sensor',
    ...PLANNED,
    limits: ['Needs rational subgroups of measurements; specification limits are kept separate from control limits.'],
    missingInputs: ['Parameter measurements', 'Specification limits'],
    decisions: ['Process capability'],
  },
  {
    id: 'C5',
    key: 'downtime-analysis',
    section: 'machine',
    title: 'Machine downtime analysis',
    objective: 'Downtime and changeover by machine and day, frequency, Pareto and estimated production loss.',
    availability: 'now-partial',
    implemented: true,
    requires: ['production.view', 'machines.view'],
    financial: false,
    filters: ['machine', 'product', 'shift'],
    kpis: ['time.downtime_hours', 'time.changeover_hours', 'oee.availability'],
    limits: [
      'Only minutes per entry are recorded: no reasons, no planned/unplanned split, no individual stop events.',
      'MTBF and MTTR shown are the values typed on the machine form, not measured.',
    ],
    missingInputs: ['Downtime events (start, duration, reason, planned/unplanned)'],
    decisions: ['Which machine loses the most time'],
  },
  {
    id: 'C6',
    key: 'machine-operating-cost',
    section: 'machine',
    title: 'Machine operating cost',
    objective:
      'Cost per operating hour, cycle and good part from energy, labour, maintenance, depreciation and overhead.',
    availability: 'calc',
    ...PLANNED,
    limits: ['Needs a machine-hour-rate policy that avoids double counting with product standard costs.'],
    missingInputs: ['Costing policy', 'Maintenance costs', 'Metered energy'],
    decisions: [],
  },

  // ── D. Mould ──
  ...(['D1', 'D2', 'D3', 'D4'] as const).map((id, i): ReportDefinition => ({
    id,
    key: ['mould-performance', 'cavity-performance', 'mould-life', 'mould-profitability'][i],
    section: 'mould' as const,
    title: ['Mould performance', 'Cavity performance', 'Mould life and maintenance', 'Mould and product profitability'][
      i
    ],
    objective: [
      'Cycles, parts, rejection, active cavities, downtime and maintenance per mould.',
      'Output, defects and weight variation per cavity.',
      'Cycles against expected life, maintenance history and upcoming maintenance.',
      'Operating cost of each mould and the products it makes.',
    ][i],
    availability: 'input' as const,
    ...PLANNED,
    limits: ['Moulds are not recorded; cavities are a machine attribute.'],
    missingInputs: [
      'Mould master',
      'Mould on each production run',
      ...(i === 1 ? ['Cavity-level inspection data'] : []),
    ],
    decisions: ['Mould refurbishment and replacement'],
  })),

  // ── E. Quality ──
  {
    id: 'E1',
    key: 'quality-performance',
    section: 'quality',
    title: 'Quality performance and rejection Pareto',
    objective:
      'Rejection, first-pass yield and rework with Pareto by product, machine and shift, trend, tolerance check and quality cost.',
    availability: 'now-partial',
    implemented: true,
    covers: ['E2', 'E4', 'E5'],
    requires: ['production.view'],
    financial: false,
    filters: ['machine', 'product', 'shift'],
    kpis: [
      'quality.scrap_rate',
      'quality.fpy',
      'quality.rework_rate',
      'quality.scrap_material_cost',
      'quality.claims_value',
    ],
    limits: [
      'Defect types are not recorded, so the Pareto is by product, machine and shift — not by defect.',
      'DPMO is not calculated: defect opportunities per part are not defined.',
      'Inspection and rework labour cost are not recorded.',
    ],
    missingInputs: ['Defect records (type, quantity)', 'Inspection cost'],
    decisions: ['Which product–machine combination drives rejection'],
  },
  {
    id: 'E3',
    key: 'quality-root-cause',
    section: 'quality',
    title: 'Quality root cause investigation',
    objective: 'Associations between defects and machine, mould, batch, parameters, operator, shift and downtime.',
    availability: 'input',
    ...PLANNED,
    limits: ['Associations will be labelled as such — never as causes.'],
    missingInputs: ['Defect records', 'Material batch on consumption', 'Process parameters'],
    decisions: [],
  },

  // ── F. Inventory ──
  {
    id: 'F1',
    key: 'inventory-valuation',
    section: 'inventory',
    title: 'Inventory valuation and movement',
    objective: 'Opening stock, receipts, consumption and closing stock with value by category, type and location.',
    availability: 'now-partial',
    implemented: true,
    requires: ['inventory.view'],
    financial: true,
    filters: ['material'],
    kpis: ['inv.material_value', 'inv.fg_value', 'inv.below_reorder'],
    limits: [
      'Valued at the material master price and product standard cost; FIFO or weighted average needs a stock ledger.',
      'Opening and closing stock are rebuilt from transactions; direct stock edits are not recorded and show up as a reconciliation difference.',
    ],
    missingInputs: ['Stock movement ledger with adjustments', 'Valuation method setting'],
    decisions: ['Working capital tied up in stock'],
  },
  {
    id: 'F2',
    key: 'material-consumption',
    section: 'inventory',
    title: 'Raw material consumption and variance',
    objective:
      'Received, standard (BOM) and actual consumption per material and product, variance and consumption per good part.',
    availability: 'now',
    implemented: true,
    requires: ['production.view', 'inventory.view'],
    financial: false,
    filters: ['product', 'material', 'machine', 'shift'],
    kpis: ['mat.consumption_value', 'mat.variance_value', 'mat.variance_pct'],
    limits: [
      'Actual usage left blank on the entry form is stored equal to the BOM estimate; such entries are counted and flagged.',
      'Regrind use is not recorded.',
    ],
    missingInputs: ['Regrind quantities'],
    decisions: ['Where material usage exceeds the BOM allowance'],
  },
  {
    id: 'F3',
    key: 'inventory-ageing',
    section: 'inventory',
    title: 'Inventory ageing and expiry',
    objective: 'Age buckets, expired and expiring batches, slow- and non-moving materials.',
    availability: 'now-partial',
    implemented: true,
    requires: ['inventory.view', 'grn.view'],
    financial: false,
    filters: ['material'],
    kpis: ['inv.expired_value', 'inv.aged_value'],
    limits: [
      'Batches are not tracked into consumption, so current stock is assigned to the most recent receipts (FIFO issue assumed). Ages are estimates.',
      'Finished goods have no batch or receipt date and are not aged.',
    ],
    missingInputs: ['Batch on consumption', 'Finished goods lots'],
    decisions: ['What to use first, return or write off'],
    options: [
      { key: 'ageLimit', label: 'Ageing limit', default: 180, min: 30, max: 720, unit: 'days' },
      { key: 'nonMovingDays', label: 'Non-moving after', default: 90, min: 14, max: 365, unit: 'days' },
    ],
  },
  {
    id: 'F4',
    key: 'replenishment',
    section: 'inventory',
    title: 'Stock reorder and replenishment',
    objective:
      'Consumption rate, lead time, safety stock, reorder point, projected stock-out and recommended quantity, including open sales order requirements.',
    availability: 'now-partial',
    implemented: true,
    covers: ['G5'],
    requires: ['inventory.view'],
    financial: false,
    filters: ['material'],
    kpis: ['inv.needs_order', 'inv.below_reorder'],
    limits: [
      'There are no purchase orders, so material already on order is unknown — confirm before ordering.',
      'EOQ uses the ordering-cost and holding-rate assumptions shown; change them to your own.',
    ],
    missingInputs: ['Purchase orders (open quantities and promised dates)'],
    decisions: ['What to order, how much and by when'],
    options: [
      {
        key: 'serviceLevel',
        label: 'Service level for statistical safety stock',
        default: 95,
        min: 90,
        max: 99,
        unit: '%',
      },
      { key: 'orderingCost', label: 'Ordering cost', default: 2000, min: 0, max: 1_000_000, unit: '₹ / order' },
      { key: 'holdingRate', label: 'Holding cost', default: 20, min: 1, max: 100, unit: '% / year' },
    ],
  },
  {
    id: 'F5',
    key: 'inventory-optimisation',
    section: 'inventory',
    title: 'Inventory optimisation',
    objective:
      'ABC by consumption value, XYZ by demand variability, safety stock, reorder point and EOQ against the master settings, excess and slow-moving stock, stock-out risk.',
    availability: 'now-partial',
    implemented: true,
    requires: ['inventory.view'],
    financial: false,
    filters: ['material'],
    kpis: ['invopt.stock_value', 'invopt.excess_value', 'invopt.slow_value', 'invopt.at_risk'],
    limits: [
      'Consumption is the stock-ledger issues in the period (production use and packaging with deliveries); demand forecasts do not exist.',
      'EOQ and safety stock depend on the ordering cost, holding rate and service level shown; set them to your own.',
      'Values are at the master price (standard), not the price paid.',
    ],
    missingInputs: ['Purchase orders (stock on order)'],
    decisions: ['Reorder settings to change', 'Stock to run down or stop buying'],
    options: [
      { key: 'serviceLevel', label: 'Service level for safety stock', default: 95, min: 90, max: 99, unit: '%' },
      { key: 'orderingCost', label: 'Ordering cost', default: 2000, min: 0, max: 1_000_000, unit: '₹ / order' },
      { key: 'holdingRate', label: 'Holding cost', default: 20, min: 1, max: 100, unit: '% / year' },
      { key: 'nonMovingDays', label: 'Slow-moving after', default: 60, min: 14, max: 365, unit: 'days' },
    ],
  },
  {
    id: 'F6',
    key: 'batch-traceability',
    section: 'inventory',
    title: 'Batch and lot traceability',
    objective: 'Supplier → receipt → batch → production → finished product → customer, forward and backward.',
    availability: 'input',
    ...PLANNED,
    limits: ['Batches stop at goods receipt today.'],
    missingInputs: ['Batch on material issue', 'Lot on finished goods and deliveries'],
    decisions: ['Recall scope'],
  },
  {
    id: 'F7',
    key: 'inventory-accuracy',
    section: 'inventory',
    title: 'Inventory accuracy',
    objective: 'System versus physical stock, adjustments and reasons.',
    availability: 'input',
    ...PLANNED,
    limits: [],
    missingInputs: ['Physical counts', 'Stock adjustments with reasons'],
    decisions: [],
  },
  {
    id: 'F8',
    key: 'material-requirements',
    section: 'inventory',
    title: 'Material requirements (MRP)',
    objective:
      'Open orders exploded through the BOM in due-date order: gross and net material requirement, projected shortage date, order-by date, planned versus actual consumption and blend composition.',
    availability: 'now-partial',
    implemented: true,
    requires: ['inventory.view', 'sales.view', 'products.view'],
    financial: false,
    filters: ['material'],
    kpis: ['mrp.materials_short', 'mrp.below_safety', 'mrp.requirement_value'],
    limits: [
      'No purchase orders: material already ordered is not counted as supply.',
      'No production plan: material is assumed needed at the order due date minus the product lead time.',
      'Planned consumption is the BOM quantity of what was produced; actual is what was recorded on product entries.',
    ],
    missingInputs: ['Purchase orders', 'Production orders'],
    decisions: ['What to order and by when'],
    options: [{ key: 'usageDays', label: 'Consumption window', default: 30, min: 7, max: 180, unit: 'days' }],
  },

  // ── G. Procurement ──
  {
    id: 'G1',
    key: 'procurement-spend',
    section: 'procurement',
    title: 'Procurement spend analysis',
    objective: 'Spend by supplier, material and month with price trends and ABC classification.',
    availability: 'now',
    implemented: true,
    requires: ['grn.view'],
    financial: false,
    filters: ['supplier', 'material'],
    kpis: ['proc.spend', 'proc.receipts', 'proc.top_supplier_share'],
    limits: ['Spend is goods received; orders placed but not received are not recorded.'],
    missingInputs: ['Purchase orders'],
    decisions: ['Where to negotiate', 'Supplier concentration'],
  },
  {
    id: 'G2',
    key: 'supplier-scorecard',
    section: 'procurement',
    title: 'Supplier scorecard',
    objective:
      'Spend, price consistency, price against other suppliers of the same material, and single-source dependency.',
    availability: 'now-partial',
    implemented: true,
    covers: ['G4'],
    requires: ['grn.view', 'suppliers.view'],
    financial: false,
    filters: ['supplier', 'material'],
    kpis: ['proc.spend', 'proc.receipts'],
    limits: [
      'On-time delivery needs purchase orders with promised dates.',
      'Supplier quality needs incoming inspection results (accepted / rejected quantity).',
      'No composite score: weights would be a policy decision.',
    ],
    missingInputs: ['Purchase orders', 'Incoming inspection results', 'Supplier complaints'],
    decisions: ['Supplier development or replacement'],
  },
  {
    id: 'G3',
    key: 'purchase-price-variance',
    section: 'procurement',
    title: 'Purchase price variance',
    objective:
      'Each receipt against the master price and the previous receipt of the same material, with financial impact.',
    availability: 'now-partial',
    implemented: true,
    requires: ['grn.view', 'inventory.view'],
    financial: false,
    filters: ['supplier', 'material'],
    kpis: ['proc.ppv_standard', 'proc.ppv_previous'],
    limits: [
      'The master price is today’s value — its history is not kept. Negotiated contract prices are not recorded.',
    ],
    missingInputs: ['Price history / contract prices'],
    decisions: ['Price escalations to challenge'],
  },

  // ── H. Costing ──
  {
    id: 'H1',
    key: 'product-cost-sheet',
    section: 'costing',
    title: 'Product cost sheet — standard versus actual',
    objective: 'Standard cost per unit by element, actual material per good unit, material and cycle-time variances.',
    availability: 'now-partial',
    implemented: true,
    covers: ['H2', 'H4'],
    requires: ['products.view', 'production.view'],
    financial: true,
    filters: ['product', 'machine', 'shift'],
    kpis: [
      'cost.standard_cost_of_output',
      'cost.material_cost_variance',
      'mat.variance_value',
      'cost.material_per_good',
    ],
    limits: [
      'Labour, machine and overhead are the per-unit standards typed on the product; no actual is recorded at product level.',
      'Machine cost at actual cycle time is an estimate assuming machine cost is proportional to time.',
      'Energy, packaging, mould, inspection and setup are not separately allocated.',
    ],
    missingInputs: ['Costing policy (machine hour rate, overhead basis)', 'Metered energy', 'Labour hours'],
    decisions: ['Which products cost more than their standard and why'],
  },
  {
    id: 'H3',
    key: 'machine-hour-rate',
    section: 'costing',
    title: 'Machine hour rate',
    objective: 'Allocated machine operating cost ÷ applicable machine hours with a documented allocation basis.',
    availability: 'calc',
    ...PLANNED,
    limits: [],
    missingInputs: ['Costing policy'],
    decisions: [],
  },
  {
    id: 'H5',
    key: 'product-profitability',
    section: 'costing',
    title: 'Product profitability',
    objective:
      'Net revenue, standard cost of sales, contribution and margin per product — and high-revenue, low-margin products.',
    availability: 'now',
    implemented: true,
    covers: ['I4'],
    requires: ['sales.view', 'products.view'],
    financial: true,
    filters: ['product', 'customer'],
    kpis: ['profit.net_revenue', 'profit.contribution', 'profit.margin', 'sales.units'],
    limits: ['Cost of sales uses current standard cost.'],
    missingInputs: [],
    decisions: ['Pricing reviews', 'Product mix'],
  },
  {
    id: 'H6',
    key: 'customer-profitability',
    section: 'costing',
    title: 'Customer profitability',
    objective: 'Revenue, credit notes, standard cost of sales and contribution by customer.',
    availability: 'now',
    implemented: true,
    requires: ['sales.view', 'customers.view', 'products.view'],
    financial: true,
    filters: ['customer', 'product'],
    kpis: ['profit.net_revenue', 'profit.contribution', 'profit.margin', 'sales.units', 'quality.claims_value'],
    limits: [
      'Our delivery cost per customer is not recorded (the delivery charge on invoices is excluded from revenue).',
    ],
    missingInputs: ['Freight cost per delivery'],
    decisions: ['Commercial terms per customer'],
  },
  {
    id: 'H7',
    key: 'production-order-profitability',
    section: 'costing',
    title: 'Production order profitability',
    objective:
      'Planned and actual quantity, material, machine hours, energy, labour, rejection and cost variance per production order.',
    availability: 'input',
    ...PLANNED,
    limits: [],
    missingInputs: ['Production orders'],
    decisions: [],
  },
  {
    id: 'H8',
    key: 'cost-leakage',
    section: 'costing',
    title: 'Cost leakage analysis',
    objective:
      'Money lost to material above BOM, scrapped material, prices above standard and quality claims, without double counting; machine time lost is shown in hours.',
    availability: 'now-partial',
    implemented: true,
    requires: ['production.view', 'inventory.view'],
    financial: true,
    filters: ['product', 'machine'],
    kpis: [
      'leak.valued_total',
      'leak.excess_material',
      'leak.scrap_material',
      'leak.price_variance',
      'leak.quality_claims',
      'leak.unvalued_hours',
    ],
    limits: [
      'Downtime, changeover and speed losses are not valued: that needs a machine-hour rate policy (decision D4).',
      'Material is valued at the master price (standard costing, decision D4).',
      'Rework labour and inspection cost are not recorded.',
      'Price variance and claims need view access to goods receipts and sales; they are left out otherwise.',
    ],
    missingInputs: ['Machine-hour rate policy (D4)', 'Rework labour'],
    decisions: ['Where to focus cost reduction'],
  },

  // ── I. Sales ──
  {
    id: 'I1',
    key: 'sales-performance',
    section: 'sales',
    title: 'Sales performance',
    objective: 'Invoiced sales, units and average price by product, customer and day; order intake.',
    availability: 'now',
    implemented: true,
    requires: ['sales.view'],
    financial: false,
    filters: ['customer', 'product'],
    kpis: ['sales.revenue', 'sales.units', 'sales.asp', 'sales.orders_received', 'sales.order_intake_value'],
    limits: [],
    missingInputs: [],
    decisions: ['Sales focus by customer and product'],
  },
  {
    id: 'I2',
    key: 'order-fulfilment',
    section: 'sales',
    title: 'Order fulfilment and demand versus supply',
    objective:
      'On-time delivery, backlog, late and at-risk orders, and open demand against finished stock and recent output.',
    availability: 'now-partial',
    implemented: true,
    covers: ['I3'],
    requires: ['sales.view', 'inventory.view'],
    financial: false,
    filters: ['customer', 'product'],
    kpis: [
      'fulfil.otd_orders',
      'fulfil.otd_qty',
      'fulfil.backlog_units',
      'fulfil.delayed_orders',
      'fulfil.at_risk_orders',
    ],
    limits: ['Expected completion uses the recent daily output rate — there is no production schedule.'],
    missingInputs: ['Production orders / schedule'],
    decisions: ['Which orders to expedite', 'Customer communication'],
  },

  // ── J. Energy ──
  {
    id: 'J1',
    key: 'energy-consumption',
    section: 'energy',
    title: 'Energy consumption',
    objective: 'Energy by machine, order, product and shift; per hour, cycle and good part; idle energy and cost.',
    availability: 'sensor',
    ...PLANNED,
    limits: ['Rated-load estimates appear in the machine performance report until meters are connected.'],
    missingInputs: ['Energy meter readings per machine'],
    decisions: [],
  },
  {
    id: 'J2',
    key: 'energy-efficiency',
    section: 'energy',
    title: 'Energy efficiency analysis',
    objective: 'Actual against a validated baseline; abnormal consumption.',
    availability: 'sensor',
    ...PLANNED,
    limits: [],
    missingInputs: ['Energy meter readings', 'Validated baselines'],
    decisions: [],
  },
  {
    id: 'J3',
    key: 'environmental-metrics',
    section: 'energy',
    title: 'Environmental metrics',
    objective: 'Estimated emissions, emissions per good part, waste and recycled material use.',
    availability: 'external',
    ...PLANNED,
    limits: ['Emission factors must come from a documented source.'],
    missingInputs: ['Emission factors', 'Regrind / recycled quantities', 'Metered energy'],
    decisions: [],
  },

  // ── K. Maintenance ──
  ...(['K1', 'K2', 'K3', 'K4'] as const).map((id, i): ReportDefinition => ({
    id,
    key: ['maintenance-performance', 'machine-reliability', 'maintenance-cost-vs-performance', 'predictive-readiness'][
      i
    ],
    section: 'maintenance' as const,
    title: [
      'Maintenance performance',
      'Machine reliability',
      'Maintenance cost versus machine performance',
      'Predictive maintenance readiness',
    ][i],
    objective: [
      'Planned, completed and pending maintenance, breakdowns, cost, MTBF, MTTR and PM compliance.',
      'Frequently failing machines, repeated causes and machines approaching service intervals.',
      'Maintenance spend against availability, output, rejection and operating cost.',
      'Patterns in machine measurements before failures — rule-based first, probabilities only with validated history.',
    ][i],
    availability: i === 3 ? 'sensor' : 'input',
    ...PLANNED,
    limits: ['Only last/next maintenance dates exist on the machine master.'],
    missingInputs: [
      'Maintenance log (planned / breakdown, start, end, cost)',
      ...(i === 3 ? ['Machine condition data'] : []),
    ],
    decisions: ['Preventive maintenance plan'],
  })),

  // ── L. Workforce ──
  {
    id: 'L1',
    key: 'shift-performance',
    section: 'workforce',
    title: 'Shift performance',
    objective: 'Output, rejection, downtime and OEE per shift with the product and machine mix behind each shift.',
    availability: 'now',
    implemented: true,
    requires: ['production.view'],
    financial: false,
    filters: ['machine', 'product'],
    kpis: ['oee.oee', 'prod.total_units', 'quality.scrap_rate', 'time.downtime_hours'],
    limits: [
      'Shifts run different product and machine mixes; compare like for like using the mix table, not the totals alone.',
    ],
    missingInputs: ['Shift calendar and roster'],
    decisions: ['Shift support and training needs'],
  },
  {
    id: 'L2',
    key: 'workforce-productivity',
    section: 'workforce',
    title: 'Workforce productivity',
    objective: 'Labour hours, output per labour hour, labour cost per good part and overtime.',
    availability: 'input',
    ...PLANNED,
    limits: [],
    missingInputs: ['Attendance and labour hours'],
    decisions: [],
  },
  {
    id: 'L3',
    key: 'operational-accountability',
    section: 'workforce',
    title: 'Operational accountability',
    objective: 'Who recorded downtime, inspections, maintenance and approvals.',
    availability: 'input',
    ...PLANNED,
    limits: ['ERP entries do not record who entered them; ERP edits are not in the audit log.'],
    missingInputs: ['Entered-by on ERP records', 'Audit of ERP edits'],
    decisions: [],
  },

  // ── Cross-module and forecasting ──
  {
    id: 'X1',
    key: 'cross-module-insights',
    section: 'cross-module',
    title: 'Cross-module intelligence',
    objective: 'Reusable rules connecting consumption, quality, cycle time, cost, procurement, inventory and delivery.',
    availability: 'now-partial',
    ...PLANNED,
    limits: [
      'Phase 8. Several reports already include cross-module findings (cost sheet, replenishment, profitability).',
    ],
    missingInputs: [],
    decisions: [],
  },
  {
    id: 'X2',
    key: 'abc-xyz',
    section: 'forecasting',
    title: 'ABC / XYZ analysis',
    objective: 'Value and variability classes for materials, products, suppliers and customers.',
    availability: 'calc',
    ...PLANNED,
    limits: ['ABC classes already appear in spend and profitability reports.'],
    missingInputs: [],
    decisions: [],
  },
  {
    id: 'X3',
    key: 'forecasting',
    section: 'forecasting',
    title: 'Forecasting',
    objective:
      'Material demand, depletion, production completion, energy and cost forecasts with confidence and assumptions.',
    availability: 'calc',
    ...PLANNED,
    limits: ['Needs enough history per series; confidence will be shown.'],
    missingInputs: [],
    decisions: [],
  },
  {
    id: 'X4',
    key: 'scenario-analysis',
    section: 'forecasting',
    title: 'Scenario analysis',
    objective:
      'What-if on rejection, cycle time, material price, utilisation, tariff and volume — kept separate from actuals.',
    availability: 'calc',
    ...PLANNED,
    limits: [],
    missingInputs: [],
    decisions: [],
  },
];

export const REPORT_BY_KEY = new Map(REPORTS.map((r) => [r.key, r]));
