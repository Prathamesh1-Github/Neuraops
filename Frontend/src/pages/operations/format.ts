import { inr, num } from '@/lib/format';

/** Labels and number formatting shared by the Operations pages (kept apart from components for fast refresh). */

export const CATEGORY_LABELS: Record<string, string> = {
  oee: 'OEE',
  quality: 'Quality',
  downtime: 'Downtime',
  'cycle-time': 'Cycle time',
  changeover: 'Changeover',
  material: 'Material',
  'inventory-shortage': 'Stock-out risk',
  'excess-inventory': 'Excess stock',
  dispatch: 'Delivery',
  cost: 'Cost',
  'customer-quality': 'Customer quality',
  'improvement-regression': 'Improvement not holding',
  capacity: 'Capacity',
  'kpi-target': 'KPI off target',
};

export const categoryLabel = (c: string | null | undefined) => (c ? (CATEGORY_LABELS[c] ?? c) : '—');

export const STATUS_LABELS: Record<string, string> = {
  detected: 'Detected',
  validated: 'Validated',
  in_project: 'In a project',
  resolved: 'Resolved',
  dismissed: 'Dismissed',
};

/** A number in its unit (%, h, days, ₹, units…). */
export function fmtUnit(v: number | null | undefined, unit: string | null | undefined, decimals?: number): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  switch (unit) {
    case '%':
      return `${num(v, decimals ?? 2)}%`;
    case 'pp':
      return `${num(v, decimals ?? 2)} pp`;
    case 'INR':
      return inr(v);
    case 'INR/unit':
      return `₹${num(v, decimals ?? 2)}`;
    case 'h':
      return `${num(v, decimals ?? 1)} h`;
    case 'days':
      return `${num(v, decimals ?? 1)} days`;
    case 'units':
      return `${num(v, 0)} units`;
    case 'orders':
    case 'count':
      return num(v, 0);
    default:
      return num(v, decimals ?? 2);
  }
}

/** Deviation with sign, in pp for % KPIs. */
export function fmtDeviation(v: number | null | undefined, unit: string | null | undefined): string {
  if (v === null || v === undefined) return '—';
  const sign = v > 0 ? '+' : '';
  return unit === '%' ? `${sign}${num(v, 2)} pp` : `${sign}${fmtUnit(v, unit)}`;
}

/** Link into an existing report with the same filters and period. */
export function reportLink(d: { report: string; filters: Record<string, string>; from: string; to: string }) {
  const q = new URLSearchParams({ ...d.filters, from: d.from, to: d.to });
  return `/reports/${d.report}?${q.toString()}`;
}

export const STAGE_ORDER = [
  'identified', 'baseline', 'target', 'investigation', 'plan', 'approved', 'implementation', 'measurement', 'evaluation', 'standardised', 'monitoring', 'closed',
];

export const METHODOLOGY_LABELS: Record<string, string> = { pdca: 'PDCA', dmaic: 'DMAIC', a3: 'A3', quick_fix: 'Quick fix' };
