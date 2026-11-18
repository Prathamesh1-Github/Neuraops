import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BarChart3, Lock, Search, ShieldCheck, Sigma } from 'lucide-react';
import { useFetch } from '@/hooks/useFetch';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/common/PageHeader';
import { ErrorState, LoadingState } from '@/components/common/ui';
import { AVAILABILITY, AvailabilityBadge } from './shared';
import type { Availability, Catalog, ReportDefinition } from './types';

type View = 'all' | 'ready' | 'planned';

export default function ReportsHome() {
  const catalog = useFetch<Catalog>('/intelligence/catalog');
  const [q, setQ] = useState('');
  const [view, setView] = useState<View>('all');

  const sections = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (catalog.data?.sections ?? [])
      .map((s) => ({
        ...s,
        reports: s.reports.filter(
          (r) =>
            (view === 'all' || (view === 'ready' ? r.implemented : !r.implemented)) &&
            (!term || `${r.id} ${r.title} ${r.objective} ${r.missingInputs.join(' ')}`.toLowerCase().includes(term)),
        ),
      }))
      .filter((s) => s.reports.length);
  }, [catalog.data, q, view]);

  const s = catalog.data?.summary;
  const openable = catalog.data?.sections.flatMap((x) => x.reports).filter((r) => r.canOpen).length ?? 0;

  return (
    <div>
      <PageHeader
        title="Reports & Intelligence"
        icon={BarChart3}
        description="Manufacturing reports built only from what NeuraOps records. Every report states its data completeness, the inputs it is missing, and how each figure is calculated."
        actions={
          <>
            <Button asChild variant="outline" size="sm"><Link to="/reports/kpis"><Sigma className="mr-1.5 h-4 w-4" />KPI definitions</Link></Button>
            <Button asChild variant="outline" size="sm"><Link to="/reports/data-quality"><ShieldCheck className="mr-1.5 h-4 w-4" />Data quality</Link></Button>
          </>
        }
      />

      {catalog.loading && !catalog.data ? (
        <LoadingState />
      ) : catalog.error ? (
        <ErrorState message={catalog.error} onRetry={catalog.reload} />
      ) : (
        <>
          {s && (
            <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
              <Summary label="Reports you can open" value={openable} />
              <Summary label="Built on existing data" value={s.implemented} sub={`of ${s.total} in the catalogue`} />
              <Summary label="Need new inputs" value={(s.byAvailability.input ?? 0)} sub="production orders, downtime reasons, moulds…" />
              <Summary label="Need machine / external data" value={(s.byAvailability.sensor ?? 0) + (s.byAvailability.external ?? 0)} sub="meters, process parameters, emission factors" />
            </div>
          )}

          <div className="mb-6 flex flex-wrap items-center gap-3">
            <div className="relative w-full max-w-sm">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search reports, e.g. OEE, supplier, margin" className="pl-8" aria-label="Search reports" />
            </div>
            <div className="inline-flex rounded-md border bg-card p-0.5" role="tablist">
              {([['all', 'All'], ['ready', 'Ready now'], ['planned', 'Planned']] as const).map(([k, l]) => (
                <button key={k} role="tab" aria-selected={view === k} onClick={() => setView(k)} className={cn('rounded px-3 py-1 text-sm', view === k ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>
                  {l}
                </button>
              ))}
            </div>
          </div>

          {sections.map((sec) => (
            <section key={sec.key} className="mb-8">
              <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{sec.title}</h2>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {sec.reports.map((r) => <ReportCard key={r.key} r={r} />)}
              </div>
            </section>
          ))}
          {!sections.length && <p className="text-sm text-muted-foreground">No report matches.</p>}

          <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2 border-t pt-4 text-xs text-muted-foreground">
            {(Object.keys(AVAILABILITY) as Availability[]).map((a) => (
              <span key={a} className="inline-flex items-center gap-2"><AvailabilityBadge availability={a} /> {AVAILABILITY[a].description}</span>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Summary({ label, value, sub }: { label: string; value: number; sub?: string }) {
  return (
    <div className="rounded-lg border bg-card p-4 shadow-sm">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className="figure mt-1 text-[28px] leading-none">{value}</div>
      {sub && <div className="mt-1 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

const PERMISSION_LABEL = (p: string) => (p === 'reports.financial' ? 'Financial figures' : `${p.split('.')[0]} (view)`);

function ReportCard({ r }: { r: ReportDefinition }) {
  const body = (
    <div className={cn('flex h-full flex-col rounded-lg border bg-card p-4 shadow-sm transition-colors', r.canOpen && 'hover:border-primary/50', !r.implemented && 'bg-card/60')}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs text-muted-foreground">{[r.id, ...(r.covers ?? [])].join(' · ')}</div>
          <div className="font-medium leading-snug">{r.title}</div>
        </div>
        <AvailabilityBadge availability={r.availability} />
      </div>
      <p className="mt-2 text-sm text-muted-foreground">{r.objective}</p>
      <div className="mt-auto pt-3 text-xs">
        {r.canOpen ? (
          <span className="inline-flex items-center gap-1 font-medium text-primary">Open report <ArrowRight className="h-3.5 w-3.5" /></span>
        ) : r.implemented ? (
          <span className="inline-flex items-center gap-1 text-muted-foreground"><Lock className="h-3.5 w-3.5" /> Your role needs: {r.blockedBy.map(PERMISSION_LABEL).join(', ')}</span>
        ) : r.missingInputs.length ? (
          <span className="text-muted-foreground"><span className="font-medium text-foreground">Unlocks with: </span>{r.missingInputs.join(' · ')}</span>
        ) : (
          <span className="text-muted-foreground">{r.limits[0]}</span>
        )}
      </div>
    </div>
  );
  return r.canOpen ? <Link to={`/reports/${r.key}`} className="block h-full focus-visible:rounded-lg">{body}</Link> : body;
}
