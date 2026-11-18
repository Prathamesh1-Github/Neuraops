/**
 * Shapes shared by every intelligence report. A report is plain data: KPIs, tables, charts and
 * findings, each labelled with the basis of its numbers so actuals, standards and estimates are
 * never mixed up on screen or in exports.
 */

/** Where a number comes from. */
export type Basis =
  /** Recorded transactions (entries, receipts, invoices). */
  | 'actual'
  /** Standards from master data (BOM, standard cost, ideal cycle time). */
  | 'standard'
  /** Derived with a stated assumption (e.g. energy from rated load, ages assuming FIFO issue). */
  | 'estimate'
  /** Typed into a master record as a summary figure, not measured (e.g. MTBF on the machine form). */
  | 'declared';

export type Unit =
  | '%'
  | 'pp'
  | 'INR'
  | 'INR/unit'
  | 'units'
  | 'units/h'
  | 'min'
  | 'h'
  | 's'
  | 'kWh'
  | 'days'
  | 'count'
  | 'qty'
  | 'ratio'
  | 'text'
  | 'date';

export type KpiStatus = 'on-target' | 'warning' | 'critical' | 'no-target' | 'insufficient-data';
export type Trend = 'improving' | 'declining' | 'stable' | 'n/a';
export type Direction = 'higher-better' | 'lower-better' | 'neutral';

export interface KpiValue {
  id: string;
  name: string;
  unit: Unit;
  value: number | null;
  previous: number | null;
  /** Percentage points for % KPIs, relative % for the rest. */
  change: number | null;
  changeUnit: 'pp' | '%' | null;
  trend: Trend;
  status: KpiStatus;
  target: number | null;
  basis: Basis;
  note?: string;
}

export interface Column {
  key: string;
  label: string;
  unit?: Unit;
  basis?: Basis;
}

export type Cell = string | number | null;
export type Row = Record<string, Cell>;

export interface TableSection {
  kind: 'table';
  id: string;
  title: string;
  description?: string;
  columns: Column[];
  rows: Row[];
}

export interface ChartSection {
  kind: 'chart';
  id: string;
  title: string;
  description?: string;
  chart: 'bar' | 'line' | 'pareto' | 'waterfall' | 'stacked-bar';
  /** Key of the category / date field in each datum. */
  x: string;
  series: Array<{ key: string; label: string; unit?: Unit }>;
  data: Row[];
}

export type Section = TableSection | ChartSection;

export interface Finding {
  severity: 'critical' | 'warning' | 'info';
  title: string;
  observation: string;
  /** Numbers and records behind the observation. */
  evidence: string[];
  /** `fact`: directly measured. `association`: values move together — not proof of cause. */
  nature: 'fact' | 'association';
  basis: Basis;
  recommendation?: string;
}

export interface Completeness {
  /** complete: all inputs present · partial: report runs with stated gaps · insufficient: no data in period */
  status: 'complete' | 'partial' | 'insufficient';
  notes: string[];
  missingInputs: string[];
  recordsUsed: Record<string, number>;
}

export interface ReportResult {
  key: string;
  catalogId: string;
  title: string;
  section: string;
  objective: string;
  period: { from: string; to: string; days: number };
  comparison: { from: string; to: string; label: string } | null;
  generatedAt: string;
  filters: Record<string, string>;
  kpis: KpiValue[];
  sections: Section[];
  findings: Finding[];
  completeness: Completeness;
  methodology: string[];
}
