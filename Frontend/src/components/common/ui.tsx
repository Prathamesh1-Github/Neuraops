import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowDownRight, ArrowUpRight, Inbox, Loader2, Minus, RefreshCw, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

/* ---------- KPI tile ---------- */

export function KpiTile({
  label, value, unit, icon: Icon, delta, deltaLabel, goodWhen = 'up', footer, progress, target, to, className,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  icon?: LucideIcon;
  /** Signed change; positive = up. */
  delta?: number | null;
  deltaLabel?: string;
  /** Whether an increase is good (OEE) or bad (cost). */
  goodWhen?: 'up' | 'down';
  footer?: ReactNode;
  /** 0–100 */
  progress?: number | null;
  /** 0–100 marker on the progress bar */
  target?: number;
  to?: string;
  className?: string;
}) {
  const hasDelta = typeof delta === 'number' && Number.isFinite(delta);
  const up = hasDelta && delta! > 0;
  const flat = hasDelta && Math.abs(delta!) < 0.05;
  const good = flat ? null : (up && goodWhen === 'up') || (!up && goodWhen === 'down');
  const DeltaIcon = flat ? Minus : up ? ArrowUpRight : ArrowDownRight;

  const body = (
    <div className={cn('group relative flex h-full min-w-0 flex-col rounded-lg border bg-card p-4 shadow-sm transition-colors', to && 'hover:border-primary/50', className)}>
      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span className="font-medium">{label}</span>
        {Icon && <Icon className="h-4 w-4" />}
      </div>
      <div className="mt-2 flex items-baseline gap-1.5">
        <span className="figure text-[32px] leading-none text-foreground">{value}</span>
        {unit && <span className="text-sm text-muted-foreground">{unit}</span>}
      </div>
      {hasDelta && (
        <div className={cn('mt-2 inline-flex items-center gap-1 text-xs font-medium', good === null ? 'text-muted-foreground' : good ? 'text-success' : 'text-destructive')}>
          <DeltaIcon className="h-3.5 w-3.5" />
          {Math.abs(delta!).toFixed(1)}
          {deltaLabel ?? '%'}
        </div>
      )}
      {typeof progress === 'number' && (
        <div className="relative mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} />
          {typeof target === 'number' && <div className="absolute inset-y-0 w-0.5 bg-foreground/60" style={{ left: `${target}%` }} title={`Target ${target}%`} />}
        </div>
      )}
      {footer && <div className="mt-2 text-xs text-muted-foreground">{footer}</div>}
    </div>
  );
  return to ? <Link to={to} className="block h-full min-w-0 focus-visible:rounded-lg">{body}</Link> : body;
}

/* ---------- Small stat (inside cards) ---------- */

export function Stat({ label, value, sub, className }: { label: string; value: ReactNode; sub?: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0', className)}>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="figure truncate text-xl">{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

/* ---------- Status badge ---------- */

const TONES: Record<string, string> = {
  good: 'bg-success/10 text-success ring-success/25',
  warn: 'bg-warning/15 text-warning-foreground ring-warning/30 dark:text-warning',
  bad: 'bg-destructive/10 text-destructive ring-destructive/25',
  info: 'bg-primary/10 text-primary ring-primary/25',
  muted: 'bg-muted text-muted-foreground ring-border',
};

const STATUS_TONE: Record<string, keyof typeof TONES> = {
  Healthy: 'good', Paid: 'good', 'Fully Paid': 'good', Completed: 'good', Running: 'good', Final: 'info',
  Reorder: 'warn', 'Partially Paid': 'warn', 'Advance Received': 'info', 'In Progress': 'info', Idle: 'muted', Partial: 'muted',
  Critical: 'bad', Overdue: 'bad', Breakdown: 'bad', 'Fully Cancelled': 'bad', 'Credit Note Pending': 'warn',
  'Under Maintenance': 'warn', 'Partially Cancelled': 'warn', Pending: 'muted', Issued: 'info', Draft: 'muted', Cancelled: 'bad',
};

export function StatusBadge({ status, tone, className }: { status: string; tone?: keyof typeof TONES; className?: string }) {
  const t = tone ?? STATUS_TONE[status] ?? 'muted';
  return (
    <span className={cn('inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', TONES[t], className)}>
      {status}
    </span>
  );
}

/* ---------- States ---------- */

export function LoadingState({ label = 'Loading…', className }: { label?: string; className?: string }) {
  return (
    <div className={cn('flex h-48 items-center justify-center text-sm text-muted-foreground', className)}>
      <Loader2 className="mr-2 h-4 w-4 animate-spin" /> {label}
    </div>
  );
}

export function ErrorState({ message, onRetry, className }: { message: string; onRetry?: () => void; className?: string }) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-8 text-center', className)}>
      <AlertCircle className="h-6 w-6 text-destructive" />
      <p className="max-w-md text-sm">{message}</p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RefreshCw className="mr-2 h-3.5 w-3.5" /> Try again
        </Button>
      )}
    </div>
  );
}

export function EmptyState({ title, description, action, icon: Icon = Inbox, className }: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: LucideIcon;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-2 px-6 py-12 text-center', className)}>
      <Icon className="h-8 w-8 text-muted-foreground/60" />
      <p className="font-medium">{title}</p>
      {description && <p className="max-w-sm text-sm text-muted-foreground">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/* ---------- Card ---------- */

export function Panel({ title, description, actions, children, className, bodyClassName }: {
  title?: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn('min-w-0 rounded-lg border bg-card shadow-sm', className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-2 border-b px-4 py-3">
          <div>
            {title && <h2 className="text-[15px] font-semibold leading-tight">{title}</h2>}
            {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
          </div>
          {actions}
        </header>
      )}
      <div className={cn('p-4', bodyClassName)}>{children}</div>
    </section>
  );
}

/** Horizontal bar used in lists (stock vs reorder, OEE per machine). */
export function Meter({ value, max = 100, tone = 'primary', marker, className }: {
  value: number;
  max?: number;
  tone?: 'primary' | 'good' | 'warn' | 'bad';
  marker?: number;
  className?: string;
}) {
  const pctVal = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  const color = { primary: 'bg-primary', good: 'bg-success', warn: 'bg-warning', bad: 'bg-destructive' }[tone];
  return (
    <div className={cn('relative h-2 w-full overflow-hidden rounded-full bg-muted', className)}>
      <div className={cn('h-full rounded-full transition-[width] duration-500', color)} style={{ width: `${pctVal}%` }} />
      {typeof marker === 'number' && max > 0 && (
        <div className="absolute inset-y-0 w-0.5 bg-foreground/50" style={{ left: `${Math.min(100, (marker / max) * 100)}%` }} />
      )}
    </div>
  );
}

/** Key/value list for detail sheets. */
export function DetailList({ items, className }: { items: [ReactNode, ReactNode][]; className?: string }) {
  return (
    <dl className={cn('grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] gap-x-4 gap-y-2 text-sm', className)}>
      {items.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="break-words font-medium">{v ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}
