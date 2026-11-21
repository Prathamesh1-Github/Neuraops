import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, CheckCircle2, Layers, XCircle } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFetch } from '@/hooks/useFetch';
import { useToast } from '@/hooks/use-toast';
import { date, dateTime, num } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PageHeader } from '@/components/common/PageHeader';
import { DetailList, ErrorState, LoadingState, Panel } from '@/components/common/ui';
import { Field } from '@/components/form/fields';
import { BasisNote, DrillLink, PriorityBadge, ProblemStatus, ReadinessBadge, SectionLabel, TrendLabel } from './shared';
import { categoryLabel, fmtDeviation, fmtUnit } from './format';
import type { Problem } from './types';

type DialogKind = 'validate' | 'dismiss' | 'resolve' | 'priority' | null;

export default function ProblemDetailPage() {
  const { id } = useParams();
  const { can } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const { data: p, loading, error, reload, setData } = useFetch<Problem>(`/operations/problems/${id}`);
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [text, setText] = useState('');
  const [days, setDays] = useState('30');
  const [level, setLevel] = useState('calculated');
  const [busy, setBusy] = useState(false);

  if (loading && !p) return <LoadingState />;
  if (error || !p) return <ErrorState message={error ?? 'Problem not found'} onRetry={reload} className="mx-auto mt-10 max-w-lg" />;

  const open = (k: DialogKind) => {
    setText('');
    setLevel(p.priority.overridden ? String(p.priority.level) : 'calculated');
    setDialog(k);
  };
  const submit = async () => {
    setBusy(true);
    try {
      const body =
        dialog === 'dismiss' ? { reason: text, suppressDays: Number(days) }
          : dialog === 'priority' ? { rationale: text, level: level === 'calculated' ? null : Number(level) }
            : { note: text };
      const { data: r } = await api.post(`/operations/problems/${p.id}/${dialog}`, body);
      setData(r);
      setDialog(null);
      toast({ title: 'Saved' });
    } catch (e) {
      toast({ variant: 'destructive', title: 'Not saved', description: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  const startProject = async () => {
    setBusy(true);
    try {
      const { data: r } = await api.post('/operations/projects', { problemId: p.id });
      navigate(`/operations/projects/${r.id}`);
    } catch (e) {
      toast({ variant: 'destructive', title: 'Project not created', description: errorMessage(e) });
      setBusy(false);
    }
  };

  const manage = can('operations.manage');
  const impact = p.impact && 'value' in p.impact ? p.impact : null;

  return (
    <div className="mx-auto max-w-6xl">
      <Link to="/operations/problems" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Problems</Link>
      <PageHeader
        title={p.title}
        icon={AlertTriangle}
        description={`${p.number} · ${categoryLabel(p.category)} · ${p.kind === 'anomaly' ? 'Anomaly: unusual against its own baseline' : 'Deviation: against a standard, target or promise'} · rule “${p.rule}”`}
        actions={
          <div className="flex flex-wrap gap-2">
            {manage && p.status === 'detected' && <Button onClick={() => open('validate')}><CheckCircle2 className="mr-1.5 h-4 w-4" />Validate</Button>}
            {manage && p.status === 'validated' && <Button onClick={startProject} disabled={busy}><Layers className="mr-1.5 h-4 w-4" />Start improvement project</Button>}
            {manage && (p.status === 'detected' || p.status === 'validated') && <Button variant="outline" onClick={() => open('resolve')}>Resolved directly</Button>}
            {manage && (p.status === 'detected' || p.status === 'validated') && <Button variant="outline" onClick={() => open('dismiss')}><XCircle className="mr-1.5 h-4 w-4" />Not a problem</Button>}
          </div>
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-3 text-sm">
        <ProblemStatus status={p.status} />
        <PriorityBadge level={p.priority.level} label={p.priority.label} score={p.priority.score} overridden={p.priority.overridden} />
        <span className="text-muted-foreground">First detected {dateTime(p.firstDetectedAt)} · last {dateTime(p.lastDetectedAt)}{p.occurrences > 1 ? ` · seen on ${p.occurrences} days` : ''}</span>
        {p.project && <Link to={`/operations/projects/${p.project.id}`} className="font-medium text-primary hover:underline">{p.project.number} · {p.project.title}</Link>}
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Panel title="What happened">
            <p className="text-sm">{p.reason}</p>
            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Figure label={p.baseline ? 'Baseline' : 'Target / standard'} value={fmtUnit(p.baseline?.value ?? p.target, p.unit)} sub={p.baseline?.from ? `${date(p.baseline.from)} – ${date(p.baseline.to)}` : undefined} />
              <Figure label="Actual" value={fmtUnit(p.actual, p.unit)} sub={`${date(p.window.from)} – ${date(p.window.to)}`} />
              <Figure label="Deviation" value={fmtDeviation(p.deviation, p.unit)} sub={p.baseline && p.target !== null ? `target ${fmtUnit(p.target, p.unit)}` : undefined} />
              <Figure label="Trend in window" value={<TrendLabel trend={p.trend} />} />
            </div>
            {p.impact && (
              <div className="mt-4 rounded-md border bg-muted/30 p-3 text-sm">
                <SectionLabel>Impact</SectionLabel>
                {impact ? (
                  <div className="flex flex-wrap items-center gap-2"><span className="figure text-lg">{fmtUnit(impact.value, impact.unit)}</span><BasisNote basis={impact.basis} /><span className="text-muted-foreground">{impact.note}</span></div>
                ) : <span className="text-muted-foreground">Hidden: needs the financial figures permission.</span>}
              </div>
            )}
            <div className="mt-3"><DrillLink drill={p.drill}>Open the report with the same filters and period →</DrillLink></div>
          </Panel>

          <Panel title="Evidence and limits">
            <div className="grid gap-4 text-sm md:grid-cols-2">
              <div>
                <SectionLabel>Supporting data</SectionLabel>
                <ul className="list-disc space-y-1 pl-4">{p.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul>
              </div>
              <div>
                <SectionLabel>Data limitations</SectionLabel>
                {p.limitations.length ? <ul className="list-disc space-y-1 pl-4 text-muted-foreground">{p.limitations.map((e, i) => <li key={i}>{e}</li>)}</ul> : <p className="text-muted-foreground">None noted.</p>}
              </div>
              <div className="md:col-span-2">
                <SectionLabel>Confidence: {p.confidence}</SectionLabel>
                <p className="text-muted-foreground">{p.confidenceReason}</p>
              </div>
            </div>
          </Panel>

          <Panel title="Frameworks for this problem" description="Chosen by fixed rules for this kind of problem, in the order they are usually applied. Readiness depends on the data NeuraOps holds.">
            <ol className="space-y-3 text-sm">
              {p.frameworks.map((f, i) => (
                <li key={f.key} className="flex gap-3">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">{i + 1}</span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2"><span className="font-medium">{f.name}</span><ReadinessBadge readiness={f.readiness} /></div>
                    <div className="text-muted-foreground">{f.why}</div>
                    {f.availableIn.length > 0 && <div className="text-xs text-muted-foreground">In NeuraOps: {f.availableIn.join(' · ')}</div>}
                  </div>
                </li>
              ))}
            </ol>
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel
            title="Priority"
            description={p.priority.breakdown.method}
            actions={can('operations.approve') && <Button variant="outline" size="sm" onClick={() => open('priority')}>Override</Button>}
          >
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="pb-1 font-medium">Factor</th><th className="pb-1 text-right font-medium">Weight</th><th className="pb-1 text-right font-medium">Score</th><th className="pb-1 text-right font-medium">Points</th></tr></thead>
              <tbody>
                {p.priority.breakdown.factors.map((f) => (
                  <tr key={f.key} className="border-t" title={f.note}>
                    <td className="py-1">{f.label}<div className="text-xs text-muted-foreground">{f.note}</div></td>
                    <td className="py-1 text-right tabular-nums">{f.weight}</td>
                    <td className="py-1 text-right tabular-nums">{f.value === null ? 'n/a' : num(f.value, 2)}</td>
                    <td className="py-1 text-right tabular-nums">{num(f.points, 1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {p.priority.overridden && (
              <div className="mt-3 rounded-md border bg-muted/30 p-2 text-xs">
                Set to <b>{p.priority.label}</b> by {p.priority.overriddenBy} ({dateTime(p.priority.overriddenAt)}): {p.priority.rationale}
              </div>
            )}
          </Panel>
          <Panel title="Where and when">
            <DetailList items={[
              ['Scope', p.scopeLabel],
              ['KPI', p.kpiName ?? '—'],
              ['Window', `${date(p.window.from)} – ${date(p.window.to)}`],
              ['Baseline period', p.baseline?.from ? `${date(p.baseline.from)} – ${date(p.baseline.to)}` : '—'],
            ]} />
          </Panel>
          {(p.validated || p.dismissed) && (
            <Panel title="Review">
              {p.validated && <p className="text-sm">Validated by {p.validated.by} on {dateTime(p.validated.at)}{p.validated.note ? `: ${p.validated.note}` : ''}</p>}
              {p.dismissed && <p className="text-sm">Dismissed by {p.dismissed.by} on {dateTime(p.dismissed.at)}: {p.dismissed.reason}{p.dismissed.suppressedUntil ? ` (suppressed until ${date(p.dismissed.suppressedUntil)})` : ''}</p>}
            </Panel>
          )}
          {p.history && p.history.length > 0 && (
            <Panel title="Earlier occurrences">
              <ul className="space-y-1 text-sm">
                {p.history.map((h) => <li key={h.id}><Link to={`/operations/problems/${h.id}`} className="text-primary hover:underline">{h.number}</Link> · {h.status} · {date(h.firstDetectedAt)}</li>)}
              </ul>
            </Panel>
          )}
        </div>
      </div>

      <Dialog open={dialog !== null} onOpenChange={(o) => !busy && !o && setDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{{ validate: 'Validate the problem', dismiss: 'Not a problem', resolve: 'Resolved without a project', priority: 'Override the priority', '': '' }[dialog ?? '']}</DialogTitle>
            <DialogDescription>
              {dialog === 'validate' && 'Confirm that this is a real problem worth acting on. You can then start an improvement project.'}
              {dialog === 'dismiss' && 'Say why this is not a problem. The same signal is not raised again for the chosen period.'}
              {dialog === 'resolve' && 'For a problem fixed directly. Say what was done.'}
              {dialog === 'priority' && `Calculated: ${p.priority.score} (${['', 'Critical', 'High', 'Medium', 'Low'][p.priority.calculatedLevel]}). Your level and reason are recorded in the audit log.`}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {dialog === 'priority' && (
              <Field label="Level">
                <Select value={level} onValueChange={setLevel}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="calculated">Use the calculated level</SelectItem>
                    {['Critical', 'High', 'Medium', 'Low'].map((l, i) => <SelectItem key={l} value={String(i + 1)}>{l}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
            )}
            {dialog === 'dismiss' && (
              <Field label="Do not raise again for (days)">
                <Input type="number" min={0} max={365} value={days} onChange={(e) => setDays(e.target.value)} />
              </Field>
            )}
            <Field label={dialog === 'validate' ? 'Note (optional)' : dialog === 'priority' ? 'Rationale' : 'Reason'} required={dialog !== 'validate'}>
              <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={4000} />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)} disabled={busy}>Cancel</Button>
            <Button onClick={submit} disabled={busy || (dialog !== 'validate' && !text.trim())}>{busy ? 'Saving…' : 'Save'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Figure({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="figure truncate text-xl">{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}
