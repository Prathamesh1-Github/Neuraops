import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, ChevronDown, ShieldCheck } from 'lucide-react';
import { useFetch } from '@/hooks/useFetch';
import { date } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PageHeader } from '@/components/common/PageHeader';
import { ErrorState, LoadingState } from '@/components/common/ui';
import { SeverityIcon } from './shared';
import type { DataQualityIssue } from './types';

interface Result { days: number; from: string; checks: number; failing: number; issues: DataQualityIssue[] }

export default function DataQualityPage() {
  const [days, setDays] = useState('90');
  const dq = useFetch<Result>(`/intelligence/data-quality?days=${days}`);
  const r = dq.data;
  return (
    <div>
      <Link to="/reports" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> All reports</Link>
      <PageHeader
        title="Data quality"
        icon={ShieldCheck}
        description="Checks over the records the reports rely on. A failing check means some report figures are incomplete or unreliable until the records are corrected. Only checks for modules you can view are shown."
        actions={
          <Select value={days} onValueChange={setDays}>
            <SelectTrigger className="h-9 w-[160px]" aria-label="Window"><SelectValue /></SelectTrigger>
            <SelectContent>
              {['30', '90', '180', '365'].map((d) => <SelectItem key={d} value={d}>Last {d} days</SelectItem>)}
            </SelectContent>
          </Select>
        }
      />
      {dq.loading && !r ? <LoadingState /> : dq.error ? <ErrorState message={dq.error} onRetry={dq.reload} /> : r ? (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3">
            <Tile label="Checks run" value={r.checks} />
            <Tile label="Checks with issues" value={r.failing} />
            <Tile label="Window" value={`${r.days} days`} sub={`since ${date(r.from)}`} />
          </div>
          <div className="space-y-2">{r.issues.map((i) => <IssueRow key={i.id} i={i} />)}</div>
        </>
      ) : null}
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: number | string; sub?: string }) {
  return (
    <div className="rounded-lg border bg-card p-4 shadow-sm">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className="figure mt-1 text-[28px] leading-none">{value}</div>
      {sub && <div className="mt-1 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

function IssueRow({ i }: { i: DataQualityIssue }) {
  const [open, setOpen] = useState(false);
  const ok = i.count === 0;
  return (
    <div className="rounded-lg border bg-card shadow-sm">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-3 text-left">
        {ok ? <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden /> : <SeverityIcon severity={i.severity} />}
        <div className="min-w-0 flex-1">
          <div className="font-medium">{i.title}</div>
          <div className="text-xs text-muted-foreground">{i.module} · {ok ? 'No issues' : `${i.severity} severity`} · {i.checked.toLocaleString('en-IN')} records checked</div>
        </div>
        <span className={cn('tabular-nums text-sm font-semibold', ok ? 'text-muted-foreground' : 'text-foreground')}>{ok ? 'Pass' : `${i.count.toLocaleString('en-IN')} found`}</span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="grid gap-4 border-t px-4 py-3 text-sm md:grid-cols-3">
          <div><div className="mb-1 text-xs font-semibold uppercase text-muted-foreground">What is checked</div>{i.description}</div>
          <div><div className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Why it matters</div>{i.impact}</div>
          <div><div className="mb-1 text-xs font-semibold uppercase text-muted-foreground">How to fix</div>{i.fix}</div>
          {i.samples.length > 0 && (
            <div className="md:col-span-3">
              <div className="mb-1 text-xs font-semibold uppercase text-muted-foreground">Examples</div>
              <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">{i.samples.map((s, n) => <li key={n}>{s}</li>)}</ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
