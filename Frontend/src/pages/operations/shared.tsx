import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { reportLink, STATUS_LABELS } from './format';
import { StatusBadge } from '@/components/common/ui';
import type { Readiness } from './types';

const STATUS_TONE = { detected: 'warn', validated: 'info', in_project: 'info', resolved: 'good', dismissed: 'muted' } as const;

export function ProblemStatus({ status }: { status: string }) {
  return <StatusBadge status={STATUS_LABELS[status] ?? status} tone={STATUS_TONE[status as keyof typeof STATUS_TONE] ?? 'muted'} />;
}

const PRIORITY_TONE = { 1: 'bad', 2: 'warn', 3: 'info', 4: 'muted' } as const;

export function PriorityBadge({ level, label, score, overridden }: { level: number; label: string; score?: number; overridden?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <StatusBadge status={label} tone={PRIORITY_TONE[level as 1 | 2 | 3 | 4] ?? 'muted'} />
      {score !== undefined && <span className="text-xs tabular-nums text-muted-foreground">{score}{overridden ? ' · set by management' : ''}</span>}
    </span>
  );
}

const READINESS: Record<Readiness, { label: string; tone: 'good' | 'warn' | 'muted' }> = {
  ready: { label: 'Ready', tone: 'good' },
  partial: { label: 'Partially ready', tone: 'warn' },
  'not-ready': { label: 'Not ready', tone: 'muted' },
};

export function ReadinessBadge({ readiness }: { readiness: Readiness }) {
  const r = READINESS[readiness];
  return <StatusBadge status={r.label} tone={r.tone} />;
}

export function BasisNote({ basis }: { basis: string | null | undefined }) {
  if (!basis) return null;
  const label = { actual: 'recorded', standard: 'at standard', estimate: 'estimate', declared: 'declared' }[basis] ?? basis;
  return <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</span>;
}

export function TrendLabel({ trend }: { trend: string }) {
  if (trend === 'n/a') return <span className="text-muted-foreground">—</span>;
  const Icon = trend === 'stable' ? Minus : trend === 'worsening' ? ArrowDownRight : ArrowUpRight;
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs font-medium', trend === 'worsening' ? 'text-destructive' : trend === 'improving' ? 'text-success' : 'text-muted-foreground')}>
      <Icon className="h-3.5 w-3.5" /> {trend[0].toUpperCase() + trend.slice(1)}
    </span>
  );
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{children}</div>;
}

export function DrillLink({ drill, children }: { drill: Parameters<typeof reportLink>[0] | null; children: ReactNode }) {
  if (!drill) return null;
  return <Link to={reportLink(drill)} className="text-sm font-medium text-primary hover:underline">{children}</Link>;
}

