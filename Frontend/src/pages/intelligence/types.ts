/** Shapes returned by /intelligence/* (see Backend/src/modules/intelligence/engine/types.ts). */

export type Basis = 'actual' | 'standard' | 'estimate' | 'declared';
export type Unit = '%' | 'pp' | 'INR' | 'INR/unit' | 'units' | 'units/h' | 'min' | 'h' | 's' | 'kWh' | 'days' | 'count' | 'qty' | 'ratio' | 'text' | 'date';
export type KpiStatus = 'on-target' | 'warning' | 'critical' | 'no-target' | 'insufficient-data';
export type Trend = 'improving' | 'declining' | 'stable' | 'n/a';
export type Cell = string | number | null;
export type Row = Record<string, Cell>;

export interface KpiValue {
  id: string;
  name: string;
  unit: Unit;
  value: number | null;
  previous: number | null;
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
  x: string;
  series: Array<{ key: string; label: string; unit?: Unit }>;
  data: Row[];
}

export type Section = TableSection | ChartSection;

export interface Finding {
  severity: 'critical' | 'warning' | 'info';
  title: string;
  observation: string;
  evidence: string[];
  nature: 'fact' | 'association';
  basis: Basis;
  recommendation?: string;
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
  completeness: { status: 'complete' | 'partial' | 'insufficient'; notes: string[]; missingInputs: string[]; recordsUsed: Record<string, number> };
  methodology: string[];
}

export type Availability = 'now' | 'now-partial' | 'calc' | 'input' | 'sensor' | 'external';
export type FilterKey = 'machine' | 'product' | 'shift' | 'customer' | 'supplier' | 'material';

export interface ReportDefinition {
  id: string;
  key: string;
  section: string;
  title: string;
  objective: string;
  availability: Availability;
  implemented: boolean;
  requires: string[];
  financial: boolean;
  filters: FilterKey[];
  kpis: string[];
  limits: string[];
  missingInputs: string[];
  decisions: string[];
  options?: Array<{ key: string; label: string; default: number; min: number; max: number; unit?: string }>;
  covers?: string[];
  canOpen: boolean;
  blockedBy: string[];
}

export interface Catalog {
  sections: Array<{ key: string; title: string; reports: ReportDefinition[] }>;
  summary: { total: number; implemented: number; byAvailability: Record<string, number> };
}

export interface KpiDefinition {
  id: string;
  name: string;
  description: string;
  formula: string;
  unit: Unit;
  direction: 'higher-better' | 'lower-better' | 'neutral';
  inputs: string[];
  frequency: string;
  aggregation: string;
  dimensions: string[];
  basis: Basis;
  thresholds?: { target: number; warning: number; critical: number; source: string };
  reference?: string;
  version: number;
}

export interface DataQualityIssue {
  id: string;
  title: string;
  module: string;
  severity: 'high' | 'medium' | 'low';
  count: number;
  checked: number;
  description: string;
  impact: string;
  fix: string;
  samples: string[];
}
