import type { ReactNode } from 'react';
import { AlertOctagon, AlertTriangle, ArrowDownRight, ArrowUpRight, CheckCircle2, CircleDashed, HelpCircle, Info, Minus } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Availability, Basis, Cell, KpiStatus, Trend, Unit } from './types';

const nf = (d: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: d });

/** Format a value by its unit. Money stays whole rupees except per-unit costs. */
export function formatValue(v: Cell | undefined, unit?: Unit): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'string') return v;
  switch (unit) {
    case '%':
      return `${v.toFixed(Math.abs(v) < 10 ? 2 : 1)}%`;
    case 'pp':
      return `${v > 0 ? '+' : ''}${v.toFixed(1)} pp`;
    case 'INR':
      return `₹${nf(0).format(v)}`;
    case 'INR/unit':
      return `₹${nf(4).format(v)}`;
    case 'h':
      return `${nf(1).format(v)} h`;
    case 'min':
      return `${nf(0).format(v)} min`;
    case 's':
      return `${nf(3).format(v)} s`;
    case 'kWh':
      return `${nf(0).format(v)} kWh`;
    case 'days':
      return `${nf(0).format(v)} d`;
    case 'units/h':
      return nf(1).format(v);
    case 'ratio':
      return nf(1).format(v);
    case 'qty':
      return nf(2).format(v);
    default:
      return nf(Math.abs(v) < 100 ? 2 : 0).format(v);
  }
}

/** Short axis label (₹12.4L, 1.2M …). */
export function compact(v: number, unit?: Unit): string {
  const abs = Math.abs(v);
  const prefix = unit === 'INR' || unit === 'INR/unit' ? '₹' : '';
  if (unit === '%') return `${v}%`;
  if (abs >= 1e7) return `${prefix}${(v / 1e7).toFixed(1)}Cr`;
  if (abs >= 1e5) return `${prefix}${(v / 1e5).toFixed(1)}L`;
  if (abs >= 1e3) return `${prefix}${(v / 1e3).toFixed(1)}k`;
  return `${prefix}${Number.isInteger(v) ? v : v.toFixed(2)}`;
}

/* Status, trend and basis are always icon + words — never colour alone. */

const STATUS: Record<KpiStatus, { label: string; icon: typeof Info; cls: string }> = {
  'on-target': { label: 'On target', icon: CheckCircle2, cls: 'text-success' },
  warning: { label: 'Below target', icon: AlertTriangle, cls: 'text-warning' },
  critical: { label: 'Critical', icon: AlertOctagon, cls: 'text-destructive' },
  'no-target': { label: 'No target set', icon: CircleDashed, cls: 'text-muted-foreground' },
  'insufficient-data': { label: 'Insufficient data', icon: HelpCircle, cls: 'text-muted-foreground' },
};

export function StatusLabel({ status, className }: { status: KpiStatus; className?: string }) {
  const s = STATUS[status];
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs font-medium', s.cls, className)}>
      <s.icon className="h-3.5 w-3.5" aria-hidden />
      {s.label}
    </span>
  );
}

export function TrendLabel({ trend, change, changeUnit }: { trend: Trend; change: number | null; changeUnit: 'pp' | '%' | null }) {
  if (change === null) return <span className="text-xs text-muted-foreground">No comparison</span>;
  const Icon = Math.abs(change) < 0.05 ? Minus : change > 0 ? ArrowUpRight : ArrowDownRight;
  const cls = trend === 'improving' ? 'text-success' : trend === 'declining' ? 'text-destructive' : 'text-muted-foreground';
  const word = trend === 'improving' ? 'improving' : trend === 'declining' ? 'declining' : trend === 'stable' ? 'stable' : '';
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs font-medium tabular-nums', cls)}>
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {change > 0 ? '+' : ''}
      {change}
      {changeUnit === 'pp' ? ' pp' : '%'}
      {word && <span className="font-normal">· {word}</span>}
    </span>
  );
}

const BASIS: Record<Basis, { label: string; title: string; cls: string }> = {
  actual: { label: 'Actual', title: 'From recorded transactions', cls: 'border-border text-muted-foreground' },
  standard: { label: 'Standard', title: 'From master data (BOM, standard cost, ideal cycle)', cls: 'border-primary/40 text-primary' },
  estimate: { label: 'Estimate', title: 'Derived with a stated assumption', cls: 'border-warning/50 text-warning border-dashed' },
  declared: { label: 'Declared', title: 'Typed into a master record, not measured', cls: 'border-border text-muted-foreground border-dashed' },
};

export function BasisTag({ basis, className }: { basis: Basis; className?: string }) {
  const b = BASIS[basis];
  return (
    <span title={b.title} className={cn('inline-flex items-center rounded border px-1.5 py-px text-[10px] font-medium uppercase tracking-wide', b.cls, className)}>
      {b.label}
    </span>
  );
}

export const AVAILABILITY: Record<Availability, { label: string; description: string; cls: string }> = {
  now: { label: 'Available', description: 'Runs on data NeuraOps already records', cls: 'bg-success/10 text-success border-success/30' },
  'now-partial': { label: 'Available · partial', description: 'Runs on existing data with stated gaps', cls: 'bg-primary/10 text-primary border-primary/30' },
  calc: { label: 'Planned', description: 'Needs new calculations only', cls: 'bg-muted text-muted-foreground border-border' },
  input: { label: 'Needs new inputs', description: 'Needs data NeuraOps does not collect yet', cls: 'bg-warning/10 text-warning border-warning/30' },
  sensor: { label: 'Needs machine data', description: 'Needs machine or meter integration', cls: 'bg-warning/10 text-warning border-warning/30' },
  external: { label: 'Needs external data', description: 'Needs external financial or reference data', cls: 'bg-warning/10 text-warning border-warning/30' },
};

export function AvailabilityBadge({ availability }: { availability: Availability }) {
  const a = AVAILABILITY[availability];
  return (
    <span title={a.description} className={cn('inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-medium', a.cls)}>
      {a.label}
    </span>
  );
}

export function SeverityIcon({ severity, className }: { severity: 'critical' | 'warning' | 'info' | 'high' | 'medium' | 'low'; className?: string }) {
  const map = {
    critical: [AlertOctagon, 'text-destructive'],
    high: [AlertOctagon, 'text-destructive'],
    warning: [AlertTriangle, 'text-warning'],
    medium: [AlertTriangle, 'text-warning'],
    info: [Info, 'text-primary'],
    low: [Info, 'text-muted-foreground'],
  } as const;
  const [Icon, cls] = map[severity];
  return <Icon className={cn('h-4 w-4 shrink-0', cls, className)} aria-hidden />;
}

export function SectionTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-3 mt-8 flex items-end justify-between gap-2 first:mt-0">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{children}</h2>
      {aside}
    </div>
  );
}
