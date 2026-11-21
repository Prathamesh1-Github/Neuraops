import { useId, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ClipboardList, Plus } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFetch } from '@/hooks/useFetch';
import { useToast } from '@/hooks/use-toast';
import { date, today } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, LoadingState, Panel, StatusBadge } from '@/components/common/ui';
import { Field, PlainSelect } from '@/components/form/fields';

interface Checklist {
  pillars: Array<{ key: string; label: string }>;
  scale: Array<{ score: number; label: string }>;
  items: Array<{ id: string; code: string | null; pillar: string; text: string; standard: boolean; active: boolean }>;
}
interface PillarScore { pillar: string; label: string; score: number | null; items: number; notApplicable: number }
interface Audit { id: string; number: string; area: string; machineCode: string | null; auditedOn: string; scoringVersion: number; overall: number | null; pillars: PillarScore[]; scoringNotes: string[]; notes: string | null; auditor: string | null }
interface AuditDetail extends Audit { scores: Array<{ itemId: string | null; pillar: string; text: string; score: number | null; note: string | null }> }

const tone = (v: number | null) => (v === null ? 'muted' : v >= 80 ? 'good' : v >= 60 ? 'warn' : 'bad');

/** 5S audits (owner decision D13): standard checklist and scoring, company items, trend per area. */
export default function FiveSPage() {
  const { can } = useAuth();
  const navigate = useNavigate();
  const audits = useFetch<{ audits: Audit[]; trend: Array<{ area: string; audits: number; latest: number | null; latestOn: string; change: number | null }> }>('/operations/5s/audits');
  return (
    <div className="mx-auto max-w-6xl">
      <Link to="/operations" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Operations</Link>
      <PageHeader
        title="5S audits"
        icon={ClipboardList}
        description="Standard checklist and scoring: each item 0–4 (or N/A), pillar score = average ÷ 4 × 100, overall = average of the five pillars. Companies can add their own items; every pillar still counts equally."
        actions={can('operations.manage') && <Button onClick={() => navigate('/operations/5s/new')}><Plus className="mr-1.5 h-4 w-4" />Record audit</Button>}
      />
      <Tabs defaultValue="audits">
        <TabsList><TabsTrigger value="audits">Audits</TabsTrigger><TabsTrigger value="checklist">Checklist</TabsTrigger></TabsList>
        <TabsContent value="audits" className="mt-4">
          {audits.loading && !audits.data ? <LoadingState /> : audits.error ? <ErrorState message={audits.error} onRetry={audits.reload} /> : audits.data?.audits.length ? (
            <div className="space-y-5">
              <div className="grid gap-3 sm:grid-cols-3">
                {audits.data.trend.map((a) => (
                  <div key={a.area} className="rounded-lg border bg-card p-3 shadow-sm">
                    <div className="text-xs text-muted-foreground">{a.area} · {a.audits} audit{a.audits === 1 ? '' : 's'}</div>
                    <div className="figure text-2xl">{a.latest ?? '—'}</div>
                    <div className="text-xs text-muted-foreground">latest {date(a.latestOn)}{a.change !== null ? ` · ${a.change >= 0 ? '+' : ''}${a.change} vs previous` : ''}</div>
                  </div>
                ))}
              </div>
              <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
                <table className="w-full text-sm">
                  <thead className="border-b text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium">Audit</th><th className="px-4 py-2 font-medium">Area</th><th className="px-4 py-2 font-medium">Date</th>{audits.data.audits[0].pillars.map((p) => <th key={p.pillar} className="px-2 py-2 text-right font-medium">{p.label.split(' (')[0]}</th>)}<th className="px-4 py-2 text-right font-medium">Overall</th></tr></thead>
                  <tbody className="divide-y">
                    {audits.data.audits.map((a) => (
                      <tr key={a.id}>
                        <td className="px-4 py-2"><Link to={`/operations/5s/${a.id}`} className="font-medium text-primary hover:underline">{a.number}</Link></td>
                        <td className="px-4 py-2">{a.area}{a.machineCode ? ` · ${a.machineCode}` : ''}</td>
                        <td className="px-4 py-2 text-xs text-muted-foreground">{date(a.auditedOn)}</td>
                        {a.pillars.map((p) => <td key={p.pillar} className="px-2 py-2 text-right tabular-nums">{p.score ?? '—'}</td>)}
                        <td className="px-4 py-2 text-right"><StatusBadge status={a.overall === null ? '—' : String(a.overall)} tone={tone(a.overall)} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : <EmptyState icon={ClipboardList} title="No audits yet" description="Record a 5S audit of an area to start its trend." />}
        </TabsContent>
        <TabsContent value="checklist" className="mt-4"><ChecklistSettings /></TabsContent>
      </Tabs>
    </div>
  );
}

function ChecklistSettings() {
  const { can } = useAuth();
  const { toast } = useToast();
  const uid = useId();
  const { data, loading, error, reload, setData } = useFetch<Checklist>('/operations/5s/items');
  const [draft, setDraft] = useState({ pillar: 'sort', text: '' });
  const configure = can('operations.configure');
  const call = async (fn: () => Promise<{ data: Checklist }>, done: string) => {
    try {
      const { data: d } = await fn();
      setData(d);
      toast({ title: done });
    } catch (e) {
      toast({ variant: 'destructive', title: 'Not saved', description: errorMessage(e) });
    }
  };
  if (loading && !data) return <LoadingState />;
  if (error || !data) return <ErrorState message={error ?? 'Not loaded'} onRetry={reload} />;
  return (
    <div className="space-y-4">
      {data.pillars.map((p) => (
        <Panel key={p.key} title={p.label} bodyClassName="p-0">
          <ul className="divide-y text-sm">
            {data.items.filter((i) => i.pillar === p.key).map((i) => (
              <li key={i.id} className={cn('flex items-center justify-between gap-3 px-4 py-2', !i.active && 'text-muted-foreground line-through')}>
                <span>{i.text}{i.standard ? <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground no-underline">Standard</span> : null}</span>
                {configure && <Switch checked={i.active} aria-label={`${i.text} active`} onCheckedChange={(active) => call(() => api.patch(`/operations/5s/items/${i.id}`, { active }), active ? 'Item active' : 'Item switched off')} />}
              </li>
            ))}
          </ul>
        </Panel>
      ))}
      {configure && (
        <Panel title="Add your own item">
          <div className="grid gap-3 sm:grid-cols-[200px_1fr_auto] sm:items-end">
            <Field label="Pillar"><PlainSelect value={draft.pillar} onChange={(v) => setDraft({ ...draft, pillar: v })} options={data.pillars.map((p) => ({ value: p.key, label: p.label }))} /></Field>
            <Field label="Item" htmlFor={`${uid}-t`}><Input id={`${uid}-t`} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} /></Field>
            <Button disabled={!draft.text.trim()} onClick={() => call(() => api.post('/operations/5s/items', draft), 'Item added').then(() => setDraft({ ...draft, text: '' }))}>Add</Button>
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Standard items keep their wording so audits stay comparable; switch them off if they do not apply.</p>
        </Panel>
      )}
    </div>
  );
}

/** Record an audit: every active item scored 0–4 or N/A. */
export function FiveSAuditForm() {
  const { toast } = useToast();
  const navigate = useNavigate();
  const uid = useId();
  const checklist = useFetch<Checklist>('/operations/5s/items');
  const [area, setArea] = useState('');
  const [on, setOn] = useState(today());
  const [notes, setNotes] = useState('');
  const [scores, setScores] = useState<Record<string, number | null | undefined>>({});
  const [busy, setBusy] = useState(false);
  const active = useMemo(() => (checklist.data?.items ?? []).filter((i) => i.active), [checklist.data]);
  const done = active.filter((i) => scores[i.id] !== undefined).length;
  if (checklist.loading && !checklist.data) return <LoadingState />;
  if (checklist.error || !checklist.data) return <ErrorState message={checklist.error ?? 'Not loaded'} onRetry={checklist.reload} />;
  const save = async () => {
    setBusy(true);
    try {
      const { data } = await api.post<AuditDetail>('/operations/5s/audits', {
        area: area.trim(),
        auditedOn: on,
        notes: notes.trim() || undefined,
        scores: active.map((i) => ({ itemId: i.id, score: scores[i.id] ?? null })),
      });
      toast({ title: `${data.number} recorded`, description: `Overall ${data.overall ?? '—'}` });
      navigate(`/operations/5s/${data.id}`);
    } catch (e) {
      toast({ variant: 'destructive', title: 'Not saved', description: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mx-auto max-w-4xl">
      <Link to="/operations/5s" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> 5S audits</Link>
      <PageHeader title="Record a 5S audit" icon={ClipboardList} description="Score every item. Use N/A only where the item does not apply to this area; it is left out of the score." />
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <Field label="Area" required htmlFor={`${uid}-area`}><Input id={`${uid}-area`} value={area} onChange={(e) => setArea(e.target.value)} placeholder="e.g. Moulding hall" /></Field>
        <Field label="Date" htmlFor={`${uid}-on`}><Input id={`${uid}-on`} type="date" value={on} max={today()} onChange={(e) => setOn(e.target.value)} /></Field>
      </div>
      {checklist.data.pillars.map((p) => (
        <Panel key={p.key} title={p.label} className="mb-4" bodyClassName="p-0">
          <ul className="divide-y">
            {active.filter((i) => i.pillar === p.key).map((i) => (
              <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
                <span className="min-w-0 flex-1">{i.text}</span>
                <div className="flex gap-1" role="group" aria-label={i.text}>
                  {checklist.data!.scale.map((s) => (
                    <button key={s.score} type="button" title={s.label} aria-pressed={scores[i.id] === s.score} onClick={() => setScores({ ...scores, [i.id]: s.score })} className={cn('h-8 w-8 rounded-md border text-sm tabular-nums', scores[i.id] === s.score ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted')}>{s.score}</button>
                  ))}
                  <button type="button" aria-pressed={scores[i.id] === null} onClick={() => setScores({ ...scores, [i.id]: null })} className={cn('h-8 rounded-md border px-2 text-xs', scores[i.id] === null ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted')}>N/A</button>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      ))}
      <Field label="Notes" htmlFor={`${uid}-notes`}><Textarea id={`${uid}-notes`} value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} /></Field>
      <div className="mt-4 flex items-center justify-between">
        <span className="text-sm text-muted-foreground">{done} of {active.length} items scored · {checklist.data.scale.map((s) => `${s.score} ${s.label.toLowerCase()}`).join(' · ')}</span>
        <Button onClick={save} disabled={busy || !area.trim() || done < active.length}>{busy ? 'Saving…' : 'Record audit'}</Button>
      </div>
    </div>
  );
}

export function FiveSAuditPage() {
  const { id } = useParams();
  const { data: a, loading, error, reload } = useFetch<AuditDetail>(`/operations/5s/audits/${id}`);
  if (loading && !a) return <LoadingState />;
  if (error || !a) return <ErrorState message={error ?? 'Audit not found'} onRetry={reload} className="mx-auto mt-10 max-w-lg" />;
  return (
    <div className="mx-auto max-w-4xl">
      <Link to="/operations/5s" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> 5S audits</Link>
      <PageHeader title={`${a.number} · ${a.area}`} icon={ClipboardList} description={`${date(a.auditedOn)} · by ${a.auditor ?? '—'} · scoring method v${a.scoringVersion}`} />
      <div className="mb-4 grid gap-3 sm:grid-cols-6">
        <div className="rounded-lg border bg-card p-3 shadow-sm"><div className="text-xs text-muted-foreground">Overall</div><div className="figure text-2xl">{a.overall ?? '—'}</div></div>
        {a.pillars.map((p) => <div key={p.pillar} className="rounded-lg border bg-card p-3 shadow-sm"><div className="text-xs text-muted-foreground">{p.label.split(' (')[0]}</div><div className="figure text-2xl">{p.score ?? '—'}</div><div className="text-[11px] text-muted-foreground">{p.items} scored{p.notApplicable ? ` · ${p.notApplicable} N/A` : ''}</div></div>)}
      </div>
      {a.scoringNotes.length > 0 && <p className="mb-4 text-sm text-muted-foreground">{a.scoringNotes.join(' ')}</p>}
      <Panel title="Scores" bodyClassName="p-0">
        <table className="w-full text-sm">
          <tbody className="divide-y">
            {a.scores.map((s, i) => <tr key={i}><td className="px-4 py-1.5 text-xs text-muted-foreground">{a.pillars.find((p) => p.pillar === s.pillar)?.label.split(' (')[0]}</td><td className="px-4 py-1.5">{s.text}</td><td className="px-4 py-1.5 text-right tabular-nums">{s.score ?? 'N/A'}</td></tr>)}
          </tbody>
        </table>
      </Panel>
      {a.notes && <Panel title="Notes" className="mt-4"><p className="text-sm">{a.notes}</p></Panel>}
    </div>
  );
}
