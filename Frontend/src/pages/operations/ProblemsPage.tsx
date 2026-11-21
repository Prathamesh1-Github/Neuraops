import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowLeft } from 'lucide-react';
import { useFetch } from '@/hooks/useFetch';
import { dateTime } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/ui';
import { PriorityBadge, ProblemStatus, TrendLabel } from './shared';
import { CATEGORY_LABELS, categoryLabel, fmtDeviation, fmtUnit } from './format';
import type { Problem } from './types';

const VIEWS = {
  open: { label: 'Open', status: 'detected,validated,in_project' },
  detected: { label: 'To review', status: 'detected' },
  resolved: { label: 'Resolved', status: 'resolved' },
  dismissed: { label: 'Dismissed', status: 'dismissed' },
} as const;

export default function ProblemsPage() {
  const [view, setView] = useState<keyof typeof VIEWS>('open');
  const [category, setCategory] = useState('all');
  const q = new URLSearchParams({ status: VIEWS[view].status, ...(category !== 'all' ? { category } : {}) });
  const { data, loading, error, reload } = useFetch<{ items: Problem[]; hidden: number }>(`/operations/problems?${q.toString()}`);

  return (
    <div>
      <Link to="/operations" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Operations</Link>
      <PageHeader
        title="Problems"
        icon={AlertTriangle}
        description="Raised by detection rules from recorded data. A detected problem is a candidate: a person validates it before it becomes a project. Priority is calculated and can be overridden by management."
        actions={
          <div className="flex flex-wrap gap-2">
            <Select value={view} onValueChange={(v) => setView(v as keyof typeof VIEWS)}>
              <SelectTrigger className="h-9 w-[150px]" aria-label="Status"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(VIEWS).map(([k, v]) => <SelectItem key={k} value={k}>{v.label}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger className="h-9 w-[190px]" aria-label="Area"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All areas</SelectItem>
                {Object.entries(CATEGORY_LABELS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        }
      />
      {loading && !data ? <LoadingState /> : error ? <ErrorState message={error} onRetry={reload} /> : data ? (
        data.items.length ? (
          <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
            <table className="w-full text-sm">
              <thead className="border-b text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">Problem</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                  <th className="px-4 py-2 text-right font-medium">Baseline / target</th>
                  <th className="px-4 py-2 text-right font-medium">Actual</th>
                  <th className="px-4 py-2 text-right font-medium">Deviation</th>
                  <th className="px-4 py-2 font-medium">Trend</th>
                  <th className="px-4 py-2 font-medium">Priority</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.items.map((p) => (
                  <tr key={p.id} className="align-top hover:bg-muted/40">
                    <td className="px-4 py-2.5">
                      <Link to={`/operations/problems/${p.id}`} className="font-medium text-primary hover:underline">{p.title}</Link>
                      <div className="text-xs text-muted-foreground">{p.number} · {categoryLabel(p.category)} · {p.scopeLabel}</div>
                      <div className="text-xs text-muted-foreground">Last detected {dateTime(p.lastDetectedAt)}{p.occurrences > 1 ? ` · seen on ${p.occurrences} days` : ''}{p.recurrenceOfId ? ' · recurrence' : ''}</div>
                    </td>
                    <td className="px-4 py-2.5"><ProblemStatus status={p.status} /></td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{fmtUnit(p.baseline?.value ?? p.target, p.unit)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{fmtUnit(p.actual, p.unit)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{fmtDeviation(p.deviation, p.unit)}</td>
                    <td className="px-4 py-2.5"><TrendLabel trend={p.trend} /></td>
                    <td className="px-4 py-2.5"><PriorityBadge level={p.priority.level} label={p.priority.label} score={p.priority.score} overridden={p.priority.overridden} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {data.hidden > 0 && <p className="border-t px-4 py-2 text-xs text-muted-foreground">{data.hidden} problem(s) use data from modules your role cannot view.</p>}
          </div>
        ) : (
          <EmptyState icon={AlertTriangle} title="No problems in this view" action={<Button variant="outline" asChild><Link to="/operations">Back to Operations</Link></Button>} />
        )
      ) : null}
    </div>
  );
}
