import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Check, FileText, Layers, Pencil, Plus, Ruler, Trash2 } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFetch } from '@/hooks/useFetch';
import { useToast } from '@/hooks/use-toast';
import { date, dateTime, inr, num, today, toInputDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PageHeader } from '@/components/common/PageHeader';
import { DetailList, EmptyState, ErrorState, LoadingState, Panel, StatusBadge } from '@/components/common/ui';
import { Field } from '@/components/form/fields';
import { BasisNote, ReadinessBadge, SectionLabel } from './shared';
import { fmtUnit, METHODOLOGY_LABELS, STAGE_ORDER } from './format';
import type { Person, Project } from './types';
import { WhyChains } from './WhyChains';

const FISHBONE = ['man', 'machine', 'method', 'material', 'measurement', 'environment'] as const;
const FISHBONE_LABEL: Record<string, string> = { man: 'People', machine: 'Machine', method: 'Method', material: 'Material', measurement: 'Measurement', environment: 'Environment' };
const CAUSE_TONE = { suspected: 'muted', investigating: 'warn', verified: 'good', rejected: 'muted' } as const;
const ACTION_STATUS = { open: 'Open', in_progress: 'In progress', done: 'Done', cancelled: 'Cancelled' } as const;
const RACI_LABEL: Record<string, string> = { responsible: 'Responsible', accountable: 'Accountable', consulted: 'Consulted', informed: 'Informed' };

type Modal = 'stage' | 'edit' | 'measure' | 'decision' | 'benefit' | 'action' | 'cause' | 'verify' | 'member' | null;

export default function ProjectDetailPage() {
  const { id } = useParams();
  const { can } = useAuth();
  const { toast } = useToast();
  const { data: p, loading, error, reload, setData } = useFetch<Project>(`/operations/projects/${id}`);
  const people = useFetch<{ people: Person[] }>('/operations/people');
  const [modal, setModal] = useState<Modal>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  if (loading && !p) return <LoadingState />;
  if (error || !p) return <ErrorState message={error ?? 'Project not found'} onRetry={reload} className="mx-auto mt-10 max-w-lg" />;

  const manage = can('operations.manage') && p.stage !== 'cancelled';
  const approve = can('operations.approve');
  const unit = p.kpi?.unit ?? null;
  const set = (k: string) => (v: string) => setForm((f) => ({ ...f, [k]: v }));
  const open = (m: Modal, initial: Record<string, string> = {}) => {
    setForm(initial);
    setModal(m);
  };
  const call = async (fn: () => Promise<{ data: Project }>, done = 'Saved') => {
    setBusy(true);
    try {
      const { data } = await fn();
      setData(data);
      setModal(null);
      toast({ title: done });
    } catch (e) {
      toast({ variant: 'destructive', title: 'Not saved', description: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  const base = `/operations/projects/${p.id}`;
  const nullIfEmpty = (v: string | undefined) => (v === undefined ? undefined : v.trim() === '' ? null : v.trim());
  const numOrNull = (v: string | undefined) => (v === undefined ? undefined : v.trim() === '' ? null : Number(v));

  const measureKind = ['identified', 'baseline', 'target', 'investigation', 'plan', 'approved'].includes(p.stage)
    ? 'baseline'
    : ['implementation', 'measurement', 'evaluation'].includes(p.stage) ? 'check' : 'monitor';
  const nextForward = p.next.find((n) => STAGE_ORDER.indexOf(n.stage) === STAGE_ORDER.indexOf(p.stage) + 1);

  return (
    <div className="mx-auto max-w-6xl">
      <Link to="/operations/projects" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Improvement register</Link>
      <PageHeader
        title={`${p.number} · ${p.title}`}
        icon={Layers}
        description={`${METHODOLOGY_LABELS[p.methodology]} · ${p.methodology === 'dmaic' ? `DMAIC: ${p.dmaic}` : `PDCA: ${p.pdca}`} · ${p.source === 'problem' ? 'from a detected problem' : 'created by hand'} · owner ${p.owner?.name ?? 'not set'}`}
        actions={(
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild><Link to={`/operations/projects/${p.id}/one-pager`}><FileText className="mr-1.5 h-4 w-4" />{p.methodology === 'dmaic' ? 'DMAIC' : 'A3'} one-pager</Link></Button>
            {manage && <>
            <Button variant="outline" onClick={() => open('edit', {
              title: p.title, problemStatement: p.problemStatement, methodology: p.methodology,
              targetValue: p.targetValue?.toString() ?? '', targetDate: p.targetDate ? toInputDate(p.targetDate) : '',
              hypothesis: p.hypothesis ?? '', intervention: p.intervention ?? '', standardisation: p.standardisation ?? '',
              lessonsLearned: p.lessonsLearned ?? '', estimatedBenefit: p.estimatedBenefit?.value?.toString() ?? '',
              estimatedBenefitNote: p.estimatedBenefit?.note ?? '', dataQualityNote: p.dataQualityNote ?? '', ownerUserId: p.owner?.userId ?? 'none',
            })}><Pencil className="mr-1.5 h-4 w-4" />Edit</Button>
            <Button onClick={() => open('stage', { to: nextForward?.allowed ? nextForward.stage : '' })}>Change stage</Button>
            </>}
          </div>
        )}
      />

      <Stepper stage={p.stage} />

      <Tabs defaultValue="overview" className="mt-5">
        <TabsList className="flex-wrap">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="results">Baseline & results</TabsTrigger>
          <TabsTrigger value="causes">Causes ({p.causes.length})</TabsTrigger>
          <TabsTrigger value="actions">Actions ({p.actions.length})</TabsTrigger>
          <TabsTrigger value="team">Team (RACI)</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-4 grid gap-5 lg:grid-cols-3">
          <div className="space-y-5 lg:col-span-2">
            <Panel title="Problem">
              <p className="whitespace-pre-wrap text-sm">{p.problemStatement || <span className="text-muted-foreground">No problem statement yet.</span>}</p>
              {p.problems.length > 0 && <p className="mt-2 text-sm">Detected as {p.problems.map((x) => <Link key={x.id} to={`/operations/problems/${x.id}`} className="mr-2 text-primary hover:underline">{x.number}</Link>)}</p>}
            </Panel>
            <Panel title="Plan">
              <div className="grid gap-4 text-sm md:grid-cols-2">
                <div><SectionLabel>Improvement hypothesis</SectionLabel><p className="whitespace-pre-wrap">{p.hypothesis ?? '—'}</p></div>
                <div><SectionLabel>Intervention / countermeasures</SectionLabel><p className="whitespace-pre-wrap">{p.intervention ?? '—'}</p></div>
                <div><SectionLabel>Standard that keeps the gain</SectionLabel><p className="whitespace-pre-wrap">{p.standardisation ?? '—'}</p></div>
                <div><SectionLabel>Lessons learned</SectionLabel><p className="whitespace-pre-wrap">{p.lessonsLearned ?? '—'}</p></div>
              </div>
            </Panel>
            <Panel title="Frameworks" description="Applied to this project. Suggestions come from fixed rules for the problem category.">
              <div className="flex flex-wrap gap-2">
                {p.frameworks.length ? p.frameworks.map((f) => <span key={f.key} className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-sm">{f.name}<ReadinessBadge readiness={f.readiness} /></span>) : <span className="text-sm text-muted-foreground">None chosen.</span>}
              </div>
            </Panel>
          </div>
          <div className="space-y-5">
            <Panel title="Scope and KPI">
              <DetailList items={[
                ['KPI', p.kpi ? <span>{p.kpi.name} <BasisNote basis={p.kpi.basis} /></span> : 'None'],
                ['Machine', p.scope.machine], ['Product', p.scope.product], ['Material', p.scope.material], ['Shift', p.scope.shift],
                ['Target', p.kpiHidden ? 'Hidden' : fmtUnit(p.targetValue, unit)], ['Target date', p.targetDate ? date(p.targetDate) : '—'],
                ['Started', p.startDate ? date(p.startDate) : '—'],
              ]} />
              {p.dataQualityNote && <p className="mt-3 text-xs text-muted-foreground">Data quality: {p.dataQualityNote}</p>}
            </Panel>
            {p.estimatedBenefit && (
              <Panel title="Benefit">
                <DetailList items={[
                  ['Estimated', p.estimatedBenefit.value !== null ? inr(p.estimatedBenefit.value) : '—'],
                  ['Verified', p.verifiedBenefit?.value !== null && p.verifiedBenefit?.value !== undefined ? inr(p.verifiedBenefit.value) : 'Not verified'],
                ]} />
                {p.estimatedBenefit.note && <p className="mt-2 text-xs text-muted-foreground">{p.estimatedBenefit.note}</p>}
                {p.verifiedBenefit?.note && <p className="mt-2 text-xs">Verified by {p.verifiedBenefit.by}: {p.verifiedBenefit.note}</p>}
              </Panel>
            )}
          </div>
        </TabsContent>

        <TabsContent value="results" className="mt-4 space-y-5">
          {p.kpi ? (
            <>
              <Panel
                title="Result against baseline and target"
                description={`${p.kpi.name} (v${p.kpi.version}), ${p.kpi.direction === 'lower-better' ? 'lower is better' : 'higher is better'}. A calculated comparison: the decision is recorded by an approver.`}
                actions={manage && <Button size="sm" onClick={() => open('measure', { kind: measureKind, from: '', to: today() })}><Ruler className="mr-1.5 h-4 w-4" />Record {measureKind}</Button>}
              >
                {p.kpiHidden ? <p className="text-sm text-muted-foreground">Values hidden: your role cannot view the data behind this KPI.</p> : p.evaluation ? (
                  <div>
                    <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
                      <Big label="Baseline" value={fmtUnit(p.evaluation.baseline, unit)} />
                      <Big label="Latest" value={fmtUnit(p.evaluation.actual, unit)} />
                      <Big label="Target" value={fmtUnit(p.evaluation.target, unit)} />
                      <Big label="Change" value={p.evaluation.change === null ? '—' : `${p.evaluation.change > 0 ? '+' : ''}${fmtUnit(p.evaluation.change, unit === '%' ? 'pp' : unit)}`} />
                      <Big label="Of planned gain" value={p.evaluation.targetAchievement === null ? '—' : `${num(p.evaluation.targetAchievement, 0)}%`} />
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                      <StatusBadge status={p.evaluation.label} tone={{ 'target-met': 'good', improved: 'info', 'no-change': 'muted', worse: 'bad', 'insufficient-data': 'muted' }[p.evaluation.outcome] as 'good'} />
                      {!p.evaluation.comparable && <StatusBadge status="Not directly comparable" tone="warn" />}
                    </div>
                    <ul className="mt-2 list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">{p.evaluation.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
                  </div>
                ) : null}
              </Panel>
              <Panel title="Measurements" description="Append-only. A baseline is never overwritten: re-baselining adds a new measurement with a reason." bodyClassName="p-0">
                {p.measurements.length ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="border-b text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium">Kind</th><th className="px-4 py-2 font-medium">Period</th><th className="px-4 py-2 text-right font-medium">Value</th><th className="px-4 py-2 font-medium">Records</th><th className="px-4 py-2 font-medium">Notes</th><th className="px-4 py-2 font-medium">By</th></tr></thead>
                      <tbody className="divide-y">
                        {p.measurements.map((m) => (
                          <tr key={m.id} className="align-top">
                            <td className="px-4 py-2 capitalize">{m.kind}{p.baseline?.id === m.id && <div className="text-xs text-success">current baseline</div>}</td>
                            <td className="px-4 py-2 whitespace-nowrap">{date(m.from)} – {date(m.to)}</td>
                            <td className="px-4 py-2 text-right tabular-nums">{fmtUnit(m.value, m.unit)}<div className="text-xs text-muted-foreground">{m.completeness}</div></td>
                            <td className="px-4 py-2 text-xs text-muted-foreground">{m.recordsUsed ? Object.entries(m.recordsUsed).map(([k, v]) => `${num(v)} ${k}`).join(', ') : '—'}</td>
                            <td className="px-4 py-2 text-xs text-muted-foreground">{[m.reason, ...m.notes].filter(Boolean).join(' · ') || '—'}</td>
                            <td className="px-4 py-2 text-xs text-muted-foreground">{m.createdBy}<div>{dateTime(m.createdAt)}</div></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <EmptyState icon={Ruler} title="Not measured yet" description="Record the baseline: the KPI over a period before the change." />}
              </Panel>
            </>
          ) : <Panel title="No KPI"><p className="text-sm text-muted-foreground">This project has no KPI, so results are described in the decision and lessons learned.</p></Panel>}
          <Panel
            title="Decision"
            actions={approve && p.stage === 'evaluation' && <Button size="sm" onClick={() => open('decision', { decision: 'adopt', note: '' })}>Record decision</Button>}
          >
            {p.decision ? <p className="text-sm"><b className="capitalize">{p.decision.decision}</b> — {p.decision.note} <span className="text-muted-foreground">({p.decision.by}, {dateTime(p.decision.at)})</span></p> : <p className="text-sm text-muted-foreground">Recorded by an approver at the Evaluation stage: adopt, adapt or abandon.</p>}
            {approve && can('reports.financial') && ['evaluation', 'standardised', 'monitoring', 'closed'].includes(p.stage) && (
              <Button variant="outline" size="sm" className="mt-3" onClick={() => open('benefit', { amount: p.verifiedBenefit?.value?.toString() ?? '', note: '' })}>Record verified benefit</Button>
            )}
          </Panel>
        </TabsContent>

        <TabsContent value="causes" className="mt-4">
          <Panel
            title="Root causes (fishbone)"
            description="Suspected → investigating → verified. A cause is verified only by a person, with evidence."
            actions={manage && <Button size="sm" onClick={() => open('cause', { description: '', category: 'machine', evidence: '' })}><Plus className="mr-1.5 h-4 w-4" />Add cause</Button>}
          >
            <div className="grid gap-4 md:grid-cols-3">
              {FISHBONE.map((cat) => {
                const list = p.causes.filter((c) => (c.category ?? 'method') === cat);
                return (
                  <div key={cat} className="rounded-md border p-3">
                    <SectionLabel>{FISHBONE_LABEL[cat]}</SectionLabel>
                    {list.length ? (
                      <ul className="space-y-2">
                        {list.map((c) => (
                          <li key={c.id} className="text-sm">
                            <div className="flex items-start justify-between gap-2"><span>{c.description}</span><StatusBadge status={c.status} tone={CAUSE_TONE[c.status as keyof typeof CAUSE_TONE]} /></div>
                            {c.evidence && <div className="text-xs text-muted-foreground">Evidence: {c.evidence}</div>}
                            {c.verifiedBy && <div className="text-xs text-success">Verified by {c.verifiedBy}</div>}
                            {manage && c.status !== 'verified' && c.status !== 'rejected' && (
                              <div className="mt-1 flex gap-2 text-xs">
                                {c.status === 'suspected' && <button className="text-primary hover:underline" onClick={() => call(() => api.patch(`${base}/causes/${c.id}`, { status: 'investigating' }))}>Investigating</button>}
                                <button className="text-primary hover:underline" onClick={() => open('verify', { causeId: c.id, evidence: c.evidence ?? '' })}>Verify</button>
                                <button className="text-muted-foreground hover:underline" onClick={() => call(() => api.patch(`${base}/causes/${c.id}`, { status: 'rejected' }))}>Reject</button>
                              </div>
                            )}
                          </li>
                        ))}
                      </ul>
                    ) : <p className="text-xs text-muted-foreground">None.</p>}
                  </div>
                );
              })}
            </div>
          </Panel>
          <WhyChains project={p} manage={manage} base={base} onChange={setData} />
        </TabsContent>

        <TabsContent value="actions" className="mt-4">
          <Panel title="Action plan" actions={manage && <Button size="sm" onClick={() => open('action', { title: '', phase: 'do', ownerUserId: 'none', dueDate: '' })}><Plus className="mr-1.5 h-4 w-4" />Add action</Button>} bodyClassName="p-0">
            {p.actions.length ? (
              <table className="w-full text-sm">
                <thead className="border-b text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium">Action</th><th className="px-4 py-2 font-medium">Phase</th><th className="px-4 py-2 font-medium">Owner</th><th className="px-4 py-2 font-medium">Due</th><th className="px-4 py-2 font-medium">Status</th></tr></thead>
                <tbody className="divide-y">
                  {p.actions.map((a) => (
                    <tr key={a.id}>
                      <td className="px-4 py-2">{a.title}{a.description && <div className="text-xs text-muted-foreground">{a.description}</div>}</td>
                      <td className="px-4 py-2 capitalize">{a.phase ?? '—'}</td>
                      <td className="px-4 py-2">{a.owner?.name ?? '—'}</td>
                      <td className={cn('px-4 py-2', a.overdue && 'font-medium text-destructive')}>{a.dueDate ? date(a.dueDate) : '—'}</td>
                      <td className="px-4 py-2">
                        {manage ? (
                          <Select value={a.status} onValueChange={(v) => call(() => api.patch(`${base}/actions/${a.id}`, { status: v }))}>
                            <SelectTrigger className="h-8 w-[140px]"><SelectValue /></SelectTrigger>
                            <SelectContent>{Object.entries(ACTION_STATUS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
                          </Select>
                        ) : ACTION_STATUS[a.status as keyof typeof ACTION_STATUS]}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <EmptyState title="No actions yet" description="The plan needs at least one action before approval." />}
          </Panel>
        </TabsContent>

        <TabsContent value="team" className="mt-4">
          <Panel title="Responsibilities (RACI)" actions={manage && <Button size="sm" onClick={() => open('member', { userId: '', role: 'responsible' })}><Plus className="mr-1.5 h-4 w-4" />Add person</Button>}>
            {p.members.length ? (
              <ul className="divide-y text-sm">
                {p.members.map((m) => (
                  <li key={m.id} className="flex items-center justify-between py-2">
                    <span>{m.person?.name ?? 'Former member'} <span className="text-muted-foreground">· {RACI_LABEL[m.role]}</span></span>
                    {manage && <Button variant="ghost" size="sm" aria-label="Remove" onClick={() => call(() => api.delete(`${base}/members/${m.id}`), 'Removed')}><Trash2 className="h-4 w-4" /></Button>}
                  </li>
                ))}
              </ul>
            ) : <p className="text-sm text-muted-foreground">Nobody assigned yet. A project has one accountable person.</p>}
          </Panel>
        </TabsContent>

        <TabsContent value="history" className="mt-4">
          <Panel title="Stage history" description={`Created by ${p.createdBy ?? '—'} on ${dateTime(p.createdAt)}`}>
            <ol className="space-y-2 text-sm">
              {p.events.map((e, i) => (
                <li key={i} className="flex gap-3"><Check className="mt-0.5 h-4 w-4 shrink-0 text-success" /><div><b>{e.to}</b>{e.from ? <span className="text-muted-foreground"> from {e.from}</span> : null}{e.note ? ` — ${e.note}` : ''}<div className="text-xs text-muted-foreground">{e.by} · {dateTime(e.at)}</div></div></li>
              ))}
            </ol>
          </Panel>
        </TabsContent>
      </Tabs>

      <Dialog open={modal !== null} onOpenChange={(o) => !o && !busy && setModal(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          {modal === 'stage' && (
            <ModalBody title="Change stage" description="Moving forward goes one stage at a time and checks the stage gate. Going back needs a note." busy={busy} onCancel={() => setModal(null)}
              onSave={() => call(() => api.post(`${base}/stage`, { to: form.to, note: form.note || undefined }), 'Stage changed')} disabled={!form.to}>
              <Field label="Move to">
                <Select value={form.to} onValueChange={set('to')}>
                  <SelectTrigger><SelectValue placeholder="Choose a stage" /></SelectTrigger>
                  <SelectContent>
                    {p.next.filter((n) => n.allowed || STAGE_ORDER.indexOf(n.stage) === STAGE_ORDER.indexOf(p.stage) + 1 || n.stage === 'cancelled').map((n) => (
                      <SelectItem key={n.stage} value={n.stage} disabled={!n.allowed || (n.needsApproval && !approve)}>
                        {n.label}{n.needsApproval ? ' (approver)' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              {nextForward && !nextForward.allowed && (
                <div className="rounded-md border border-warning/40 bg-warning/10 p-2 text-xs"><b>Before “{nextForward.label}”:</b> {nextForward.problems.join(' ')}</div>
              )}
              <Field label="Note"><Textarea value={form.note ?? ''} onChange={(e) => set('note')(e.target.value)} rows={2} /></Field>
            </ModalBody>
          )}
          {modal === 'edit' && (
            <ModalBody title="Edit project" busy={busy} onCancel={() => setModal(null)} onSave={() => call(() => api.patch(base, {
              title: form.title, problemStatement: form.problemStatement, methodology: form.methodology,
              targetValue: numOrNull(form.targetValue), targetDate: nullIfEmpty(form.targetDate), hypothesis: nullIfEmpty(form.hypothesis),
              intervention: nullIfEmpty(form.intervention), standardisation: nullIfEmpty(form.standardisation), lessonsLearned: nullIfEmpty(form.lessonsLearned),
              ...(can('reports.financial') ? { estimatedBenefit: numOrNull(form.estimatedBenefit), estimatedBenefitNote: nullIfEmpty(form.estimatedBenefitNote) } : {}),
              dataQualityNote: nullIfEmpty(form.dataQualityNote), ownerUserId: form.ownerUserId === 'none' ? null : form.ownerUserId,
            }))}>
              <Field label="Title"><Input value={form.title} onChange={(e) => set('title')(e.target.value)} /></Field>
              <Field label="Problem statement"><Textarea value={form.problemStatement} onChange={(e) => set('problemStatement')(e.target.value)} rows={3} /></Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Method">
                  <Select value={form.methodology} onValueChange={set('methodology')}><SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{Object.entries(METHODOLOGY_LABELS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select>
                </Field>
                <Field label="Owner">
                  <Select value={form.ownerUserId} onValueChange={set('ownerUserId')}><SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="none">Not set</SelectItem>{people.data?.people.map((x) => <SelectItem key={x.userId} value={x.userId}>{x.name}</SelectItem>)}</SelectContent></Select>
                </Field>
                {p.kpi && <Field label={`Target (${p.kpi.unit ?? ''})`}><Input type="number" step="any" value={form.targetValue} onChange={(e) => set('targetValue')(e.target.value)} /></Field>}
                <Field label="Target date"><Input type="date" value={form.targetDate} onChange={(e) => set('targetDate')(e.target.value)} /></Field>
              </div>
              <Field label="Improvement hypothesis" hint="If we change X, KPI Y moves from A to B because…"><Textarea value={form.hypothesis} onChange={(e) => set('hypothesis')(e.target.value)} rows={2} /></Field>
              <Field label="Intervention / countermeasures"><Textarea value={form.intervention} onChange={(e) => set('intervention')(e.target.value)} rows={2} /></Field>
              <Field label="Standard that keeps the gain"><Textarea value={form.standardisation} onChange={(e) => set('standardisation')(e.target.value)} rows={2} /></Field>
              <Field label="Lessons learned"><Textarea value={form.lessonsLearned} onChange={(e) => set('lessonsLearned')(e.target.value)} rows={2} /></Field>
              {can('reports.financial') && (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Estimated benefit (₹)" hint="An estimate, never shown as a saving"><Input type="number" step="any" value={form.estimatedBenefit} onChange={(e) => set('estimatedBenefit')(e.target.value)} /></Field>
                  <Field label="Basis of the estimate"><Input value={form.estimatedBenefitNote} onChange={(e) => set('estimatedBenefitNote')(e.target.value)} /></Field>
                </div>
              )}
              <Field label="Data quality note"><Input value={form.dataQualityNote} onChange={(e) => set('dataQualityNote')(e.target.value)} /></Field>
            </ModalBody>
          )}
          {modal === 'measure' && (
            <ModalBody title={`Record ${form.kind}`} description={`${p.kpi?.name ?? ''} is calculated from the ERP records for the period, with the same formula as the reports.`} busy={busy} onCancel={() => setModal(null)}
              disabled={!form.from || !form.to}
              onSave={() => call(() => api.post(`${base}/measurements`, { kind: form.kind, from: form.from, to: form.to, reason: form.reason || undefined }), 'Measured')}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="From"><Input type="date" value={form.from} onChange={(e) => set('from')(e.target.value)} max={today()} /></Field>
                <Field label="To"><Input type="date" value={form.to} onChange={(e) => set('to')(e.target.value)} max={today()} /></Field>
              </div>
              {form.kind === 'baseline' && p.baselineHistory > 0 && <Field label="Why re-establish the baseline?" required hint="The original baseline is kept"><Textarea value={form.reason ?? ''} onChange={(e) => set('reason')(e.target.value)} rows={2} /></Field>}
            </ModalBody>
          )}
          {modal === 'decision' && (
            <ModalBody title="Record the decision" busy={busy} onCancel={() => setModal(null)} disabled={!form.note?.trim()}
              onSave={() => call(() => api.post(`${base}/decision`, { decision: form.decision, note: form.note }), 'Decision recorded')}>
              <Field label="Decision">
                <Select value={form.decision} onValueChange={set('decision')}><SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="adopt">Adopt — standardise the change</SelectItem><SelectItem value="adapt">Adapt — keep it with changes</SelectItem><SelectItem value="abandon">Abandon — it did not work</SelectItem></SelectContent></Select>
              </Field>
              <Field label="Why" required><Textarea value={form.note} onChange={(e) => set('note')(e.target.value)} rows={3} /></Field>
            </ModalBody>
          )}
          {modal === 'benefit' && (
            <ModalBody title="Record verified benefit" description="Only a figure confirmed by records (invoices, consumption, P&L). Estimates stay estimates." busy={busy} onCancel={() => setModal(null)}
              disabled={!form.amount || !form.note?.trim()}
              onSave={() => call(() => api.post(`${base}/verified-benefit`, { amount: Number(form.amount), note: form.note }), 'Benefit recorded')}>
              <Field label="Amount (₹)" required><Input type="number" step="any" value={form.amount} onChange={(e) => set('amount')(e.target.value)} /></Field>
              <Field label="Evidence" required><Textarea value={form.note} onChange={(e) => set('note')(e.target.value)} rows={3} /></Field>
            </ModalBody>
          )}
          {modal === 'action' && (
            <ModalBody title="Add action" busy={busy} onCancel={() => setModal(null)} disabled={!form.title?.trim()}
              onSave={() => call(() => api.post(`${base}/actions`, { title: form.title, phase: form.phase, ownerUserId: form.ownerUserId === 'none' ? undefined : form.ownerUserId, dueDate: form.dueDate || undefined }), 'Action added')}>
              <Field label="Action" required><Input value={form.title} onChange={(e) => set('title')(e.target.value)} maxLength={300} /></Field>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Phase">
                  <Select value={form.phase} onValueChange={set('phase')}><SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{['plan', 'do', 'check', 'act'].map((x) => <SelectItem key={x} value={x} className="capitalize">{x}</SelectItem>)}</SelectContent></Select>
                </Field>
                <Field label="Owner">
                  <Select value={form.ownerUserId} onValueChange={set('ownerUserId')}><SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="none">Not set</SelectItem>{people.data?.people.map((x) => <SelectItem key={x.userId} value={x.userId}>{x.name}</SelectItem>)}</SelectContent></Select>
                </Field>
                <Field label="Due"><Input type="date" value={form.dueDate} onChange={(e) => set('dueDate')(e.target.value)} /></Field>
              </div>
            </ModalBody>
          )}
          {modal === 'cause' && (
            <ModalBody title="Add a suspected cause" busy={busy} onCancel={() => setModal(null)} disabled={!form.description?.trim()}
              onSave={() => call(() => api.post(`${base}/causes`, { description: form.description, category: form.category, evidence: form.evidence || undefined }), 'Cause added')}>
              <Field label="Cause" required hint="Ask why until you reach something you can act on"><Textarea value={form.description} onChange={(e) => set('description')(e.target.value)} rows={2} /></Field>
              <Field label="Category">
                <Select value={form.category} onValueChange={set('category')}><SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{FISHBONE.map((c) => <SelectItem key={c} value={c}>{FISHBONE_LABEL[c]}</SelectItem>)}</SelectContent></Select>
              </Field>
              <Field label="Observations so far"><Textarea value={form.evidence} onChange={(e) => set('evidence')(e.target.value)} rows={2} /></Field>
            </ModalBody>
          )}
          {modal === 'verify' && (
            <ModalBody title="Verify the cause" description="Record what confirmed it: a trial, a measurement, records. Your name is recorded." busy={busy} onCancel={() => setModal(null)} disabled={!form.evidence?.trim()}
              onSave={() => call(() => api.patch(`${base}/causes/${form.causeId}`, { status: 'verified', evidence: form.evidence }), 'Cause verified')}>
              <Field label="Evidence" required><Textarea value={form.evidence} onChange={(e) => set('evidence')(e.target.value)} rows={3} /></Field>
            </ModalBody>
          )}
          {modal === 'member' && (
            <ModalBody title="Add a person" busy={busy} onCancel={() => setModal(null)} disabled={!form.userId}
              onSave={() => call(() => api.post(`${base}/members`, { userId: form.userId, role: form.role }), 'Added')}>
              <Field label="Person">
                <Select value={form.userId} onValueChange={set('userId')}><SelectTrigger><SelectValue placeholder="Choose" /></SelectTrigger>
                  <SelectContent>{people.data?.people.map((x) => <SelectItem key={x.userId} value={x.userId}>{x.name} · {x.role}</SelectItem>)}</SelectContent></Select>
              </Field>
              <Field label="Role">
                <Select value={form.role} onValueChange={set('role')}><SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{Object.entries(RACI_LABEL).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select>
              </Field>
            </ModalBody>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ModalBody({ title, description, children, busy, disabled, onCancel, onSave }: {
  title: string; description?: string; children: ReactNode; busy: boolean; disabled?: boolean; onCancel: () => void; onSave: () => void;
}) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        {description && <DialogDescription>{description}</DialogDescription>}
      </DialogHeader>
      <div className="space-y-4">{children}</div>
      <DialogFooter>
        <Button variant="outline" onClick={onCancel} disabled={busy}>Cancel</Button>
        <Button onClick={onSave} disabled={busy || disabled}>{busy ? 'Saving…' : 'Save'}</Button>
      </DialogFooter>
    </>
  );
}

function Big({ label, value }: { label: string; value: ReactNode }) {
  return <div className="min-w-0"><div className="text-xs text-muted-foreground">{label}</div><div className="figure truncate text-xl">{value}</div></div>;
}

const SHORT: Record<string, string> = {
  identified: 'Identified', baseline: 'Baseline', target: 'Target', investigation: 'Investigate', plan: 'Plan', approved: 'Approved',
  implementation: 'Implement', measurement: 'Measure', evaluation: 'Evaluate', standardised: 'Standardise', monitoring: 'Monitor', closed: 'Closed',
};

function Stepper({ stage }: { stage: string }) {
  const at = STAGE_ORDER.indexOf(stage);
  if (stage === 'cancelled') return <StatusBadge status="Cancelled" tone="muted" />;
  return (
    <ol className="flex flex-wrap gap-1" aria-label="Project stage">
      {STAGE_ORDER.map((s, i) => (
        <li key={s} aria-current={i === at ? 'step' : undefined}
          className={cn('rounded px-2 py-1 text-xs', i < at ? 'bg-success/10 text-success' : i === at ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>
          {SHORT[s]}
        </li>
      ))}
    </ol>
  );
}
