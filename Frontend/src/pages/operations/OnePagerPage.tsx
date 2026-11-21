import type { ReactNode } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Printer } from 'lucide-react';
import { useFetch } from '@/hooks/useFetch';
import { date, dateTime, inr } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { ErrorState, LoadingState } from '@/components/common/ui';
import { fmtUnit, METHODOLOGY_LABELS } from './format';
import type { Project } from './types';

const CATEGORY: Record<string, string> = { man: 'People', machine: 'Machine', method: 'Method', material: 'Material', measurement: 'Measurement', environment: 'Environment' };
const RACI: Record<string, string> = { responsible: 'R', accountable: 'A', consulted: 'C', informed: 'I' };

/**
 * A3 or DMAIC one-page view of an improvement project, composed only from what the register holds.
 * Empty sections say so; nothing is filled in or estimated here. Print with the browser (A4 landscape).
 */
export default function OnePagerPage() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const { data: p, loading, error, reload } = useFetch<Project>(`/operations/projects/${id}`);
  if (loading && !p) return <LoadingState />;
  if (error || !p) return <ErrorState message={error ?? 'Project not found'} onRetry={reload} className="mx-auto mt-10 max-w-lg" />;

  const view = (params.get('view') ?? (p.methodology === 'dmaic' ? 'dmaic' : 'a3')) as 'a3' | 'dmaic';
  const unit = p.kpi?.unit ?? null;
  const checks = p.measurements.filter((m) => m.kind !== 'baseline');
  const latest = checks[checks.length - 1] ?? null;

  const kpiBlock = (
    <div className="space-y-1">
      {p.kpi ? <div><strong>{p.kpi.name}</strong> ({p.kpi.unit ?? '—'}{p.kpi.direction ? `, ${p.kpi.direction === 'lower-better' ? 'lower is better' : 'higher is better'}` : ''})</div> : <Empty>No KPI on this project.</Empty>}
      {p.kpiHidden && <div className="text-muted-foreground">Figures hidden: your role cannot see the data this KPI uses.</div>}
      {!p.kpiHidden && p.baseline && (
        <div>Baseline <strong>{fmtUnit(p.baseline.value, unit)}</strong> · {date(p.baseline.from)} – {date(p.baseline.to)} · {p.baseline.completeness}{p.baselineHistory > 1 ? ` · re-baselined ${p.baselineHistory - 1}×` : ''}</div>
      )}
      {!p.kpiHidden && p.kpi && !p.baseline && <Empty>No baseline measured yet.</Empty>}
    </div>
  );
  const target = (
    <div>
      {p.targetValue !== null && !p.kpiHidden ? <>Target <strong>{fmtUnit(p.targetValue, unit)}</strong>{p.targetDate ? ` by ${date(p.targetDate)}` : ''}</> : <Empty>No target set.</Empty>}
      {p.hypothesis && <div className="mt-1"><span className="text-muted-foreground">Hypothesis:</span> {p.hypothesis}</div>}
    </div>
  );
  const causes = (
    <div className="space-y-2">
      {p.causes.length ? (
        <ul className="space-y-1">
          {p.causes.map((c) => (
            <li key={c.id}>
              <span className={cn('mr-1 rounded px-1 text-[10px] font-semibold uppercase', c.status === 'verified' ? 'bg-success/15 text-success' : 'bg-muted text-muted-foreground')}>{c.status}</span>
              {c.description} <span className="text-muted-foreground">({CATEGORY[c.category ?? ''] ?? 'Uncategorised'})</span>
              {c.status === 'verified' && c.evidence && <div className="pl-2 text-muted-foreground">Evidence: {c.evidence}{c.verifiedBy ? ` — ${c.verifiedBy}` : ''}</div>}
            </li>
          ))}
        </ul>
      ) : <Empty>No causes recorded.</Empty>}
      {p.whys.filter((w) => w.concludedAt).map((w) => (
        <div key={w.id} className="rounded border p-1.5">
          <div className="text-muted-foreground">5 Whys: {w.effect}</div>
          <ol className="list-decimal pl-5">{w.steps.map((s, i) => <li key={i}>{s.answer}</li>)}</ol>
        </div>
      ))}
    </div>
  );
  const actions = p.actions.filter((a) => a.status !== 'cancelled');
  const plan = actions.length ? (
    <table className="w-full">
      <thead className="text-left text-muted-foreground"><tr><th className="font-medium">Action</th><th className="font-medium">Owner</th><th className="font-medium">Due</th><th className="font-medium">Status</th></tr></thead>
      <tbody>{actions.map((a) => <tr key={a.id} className="align-top"><td className="pr-2">{a.title}</td><td className="pr-2">{a.owner?.name ?? '—'}</td><td className="whitespace-nowrap pr-2">{a.dueDate ? date(a.dueDate) : '—'}</td><td>{a.status.replace('_', ' ')}{a.overdue ? ' (overdue)' : ''}</td></tr>)}</tbody>
    </table>
  ) : <Empty>No actions planned.</Empty>;
  const results = (
    <div className="space-y-1">
      {latest && !p.kpiHidden ? <div>Latest {latest.kind} <strong>{fmtUnit(latest.value, unit)}</strong> · {date(latest.from)} – {date(latest.to)}</div> : <Empty>Not measured after the change yet.</Empty>}
      {p.evaluation && !p.kpiHidden && <div><strong>{p.evaluation.label}</strong>{p.evaluation.notes.length ? <span className="text-muted-foreground"> — {p.evaluation.notes.join(' ')}</span> : null}</div>}
      {p.estimatedBenefit?.value != null && <div>Estimated benefit {inr(p.estimatedBenefit.value)} <span className="text-muted-foreground">(estimate{p.estimatedBenefit.note ? `: ${p.estimatedBenefit.note}` : ''})</span></div>}
      {p.verifiedBenefit?.value != null && <div>Verified benefit <strong>{inr(p.verifiedBenefit.value)}</strong> <span className="text-muted-foreground">by {p.verifiedBenefit.by}{p.verifiedBenefit.note ? `: ${p.verifiedBenefit.note}` : ''}</span></div>}
    </div>
  );
  const followUp = (
    <div className="space-y-1">
      {p.decision ? <div>Decision: <strong className="capitalize">{p.decision.decision}</strong>{p.decision.note ? ` — ${p.decision.note}` : ''} <span className="text-muted-foreground">({p.decision.by})</span></div> : <Empty>No decision yet.</Empty>}
      {p.standardisation ? <div><span className="text-muted-foreground">Standardised:</span> {p.standardisation}</div> : <Empty>Not standardised yet.</Empty>}
      {p.lessonsLearned && <div><span className="text-muted-foreground">Lessons:</span> {p.lessonsLearned}</div>}
    </div>
  );
  const team = p.members.length ? p.members.map((m) => `${m.person?.name ?? '—'} (${RACI[m.role] ?? m.role})`).join(' · ') : 'No team recorded';
  const scope = Object.entries(p.scope).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(' · ') || 'Company-wide';

  return (
    <div className="mx-auto max-w-[1200px] print:max-w-none">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link to={`/operations/projects/${p.id}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> {p.number}</Link>
        <div className="flex gap-2">
          <Button variant={view === 'a3' ? 'default' : 'outline'} size="sm" onClick={() => setParams({ view: 'a3' })}>A3</Button>
          <Button variant={view === 'dmaic' ? 'default' : 'outline'} size="sm" onClick={() => setParams({ view: 'dmaic' })}>DMAIC</Button>
          <Button size="sm" variant="outline" onClick={() => window.print()}><Printer className="mr-1.5 h-4 w-4" />Print</Button>
        </div>
      </div>

      <article className="rounded-lg border bg-card p-5 text-[12.5px] leading-snug shadow-sm print:border-0 print:p-0 print:shadow-none">
        <header className="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-b pb-2">
          <div>
            <div className="text-xs uppercase tracking-wide text-muted-foreground">{view === 'a3' ? 'A3 problem solving' : 'DMAIC summary'} · {METHODOLOGY_LABELS[p.methodology]} project</div>
            <h1 className="text-lg font-semibold">{p.number} · {p.title}</h1>
          </div>
          <div className="text-right text-xs text-muted-foreground">
            Owner {p.owner?.name ?? '—'} · stage {p.stageLabel}<br />Started {p.startDate ? date(p.startDate) : date(p.createdAt)} · printed {dateTime(new Date().toISOString())}
          </div>
        </header>

        {view === 'a3' ? (
          <div className="grid gap-3 md:grid-cols-2 print:grid-cols-2">
            <div className="space-y-3">
              <Box n={1} title="Background and problem">{p.problemStatement}<div className="mt-1 text-muted-foreground">Scope: {scope}{p.problems.length ? ` · from ${p.problems.map((x) => x.number).join(', ')}` : ''}</div></Box>
              <Box n={2} title="Current condition">{kpiBlock}</Box>
              <Box n={3} title="Target">{target}</Box>
              <Box n={4} title="Root cause analysis">{causes}</Box>
            </div>
            <div className="space-y-3">
              <Box n={5} title="Countermeasures">{p.intervention ? p.intervention : <Empty>No countermeasure described.</Empty>}</Box>
              <Box n={6} title="Plan">{plan}</Box>
              <Box n={7} title="Results">{results}</Box>
              <Box n={8} title="Follow-up">{followUp}<div className="mt-1 text-muted-foreground">Team: {team}</div></Box>
            </div>
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-5 print:grid-cols-5">
            <Box title="Define">{p.problemStatement}<div className="mt-1 text-muted-foreground">Scope: {scope}</div><div className="mt-1 text-muted-foreground">Team: {team}</div><div className="mt-1">{target}</div></Box>
            <Box title="Measure">{kpiBlock}{p.dataQualityNote && <div className="mt-1 text-muted-foreground">Data: {p.dataQualityNote}</div>}</Box>
            <Box title="Analyse">{causes}</Box>
            <Box title="Improve">{p.intervention ? <div className="mb-1">{p.intervention}</div> : null}{plan}</Box>
            <Box title="Control">{results}<div className="mt-1">{followUp}</div></Box>
          </div>
        )}
        <footer className="mt-3 border-t pt-2 text-[11px] text-muted-foreground">
          Composed from the improvement register. Measurements use the KPI calculation recorded with them; estimates are marked as estimates; causes are verified only by a person with evidence.
        </footer>
      </article>
    </div>
  );
}

function Box({ n, title, children }: { n?: number; title: string; children: ReactNode }) {
  return (
    <section className="break-inside-avoid rounded-md border p-2.5">
      <h2 className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{n ? `${n}. ` : ''}{title}</h2>
      <div>{children}</div>
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <div className="italic text-muted-foreground">{children}</div>;
}
