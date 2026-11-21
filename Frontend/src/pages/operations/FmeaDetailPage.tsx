import { useId, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Pencil, Plus, ShieldAlert } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFetch } from '@/hooks/useFetch';
import { useToast } from '@/hooks/use-toast';
import { date, dateTime, num, toInputDate } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PageHeader } from '@/components/common/PageHeader';
import { DetailList, ErrorState, LoadingState, Panel, StatusBadge } from '@/components/common/ui';
import { Field, PlainSelect } from '@/components/form/fields';
import type { DefectType, Machine, Product } from '@/types';
import type { Person } from './types';
import { emptyRating, FMEA_STATUS, ratingReady, type FmeaDetail, type FmeaItem, type RatingDraft } from './fmeaTypes';
import { RatingFields } from './FmeaRating';

const NONE = 'none';
const NEXT: Record<FmeaItem['status'], Array<{ to: FmeaItem['status']; label: string }>> = {
  open: [{ to: 'action_planned', label: 'Action planned' }, { to: 'closed', label: 'Close' }],
  action_planned: [{ to: 'action_taken', label: 'Action taken' }, { to: 'open', label: 'Back to open' }],
  action_taken: [{ to: 'closed', label: 'Close' }, { to: 'action_planned', label: 'Back to planned' }],
  closed: [{ to: 'open', label: 'Reopen' }],
};

type EditDraft = Record<'processStep' | 'function' | 'failureMode' | 'effect' | 'cause' | 'preventionControls' | 'detectionControls' | 'recommendedAction' | 'actionOwnerUserId' | 'actionDueDate' | 'actionTaken' | 'defectTypeId' | 'machineCode' | 'productId', string>;

export default function FmeaDetailPage() {
  const { id } = useParams();
  const { can } = useAuth();
  const { toast } = useToast();
  const uid = useId();
  const { data: f, loading, error, reload, setData } = useFetch<FmeaDetail>(`/operations/fmea/${id}`);
  const people = useFetch<{ people: Person[] }>('/operations/people');
  const defectTypes = useFetch<DefectType[]>(can('production.view') ? '/defect-types' : null, (r) => r.defectTypes);
  const machines = useFetch<Machine[]>(can('machines.view') ? '/machine' : null, (r) => r.machines);
  const products = useFetch<Product[]>(can('products.view') ? '/product' : null, (r) => r.products);
  const [edit, setEdit] = useState<EditDraft | null>(null);
  const [rating, setRating] = useState<(RatingDraft & { stage: 'initial' | 'revised' }) | null>(null);
  const [busy, setBusy] = useState(false);

  if (loading && !f) return <LoadingState />;
  if (error || !f) return <ErrorState message={error ?? 'FMEA item not found'} onRetry={reload} className="mx-auto mt-10 max-w-lg" />;

  const manage = can('operations.manage');
  const closed = f.status === 'closed';
  const base = `/operations/fmea/${f.id}`;
  const call = async (fn: () => Promise<{ data: FmeaDetail }>, done: string) => {
    setBusy(true);
    try {
      const { data } = await fn();
      setData(data);
      setEdit(null);
      setRating(null);
      toast({ title: done });
    } catch (e) {
      toast({ variant: 'destructive', title: 'Not saved', description: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  const openEdit = () =>
    setEdit({
      processStep: f.processStep, function: f.function ?? '', failureMode: f.failureMode, effect: f.effect, cause: f.cause,
      preventionControls: f.preventionControls ?? '', detectionControls: f.detectionControls ?? '', recommendedAction: f.recommendedAction ?? '',
      actionOwnerUserId: f.actionOwnerUserId ?? NONE, actionDueDate: f.actionDueDate ? toInputDate(f.actionDueDate) : '', actionTaken: f.actionTaken ?? '',
      defectTypeId: f.defectType?.id ?? NONE, machineCode: f.machineCode ?? NONE, productId: f.product?.id ?? NONE,
    });
  const saveEdit = () => {
    if (!edit) return;
    const opt = (v: string) => (v === NONE || !v.trim() ? null : v.trim());
    call(() => api.patch(base, {
      processStep: edit.processStep, failureMode: edit.failureMode, effect: edit.effect, cause: edit.cause,
      function: opt(edit.function), preventionControls: opt(edit.preventionControls), detectionControls: opt(edit.detectionControls),
      recommendedAction: opt(edit.recommendedAction), actionOwnerUserId: opt(edit.actionOwnerUserId), actionDueDate: opt(edit.actionDueDate),
      actionTaken: opt(edit.actionTaken), defectTypeId: opt(edit.defectTypeId), machineCode: opt(edit.machineCode), productId: opt(edit.productId),
    }), 'Saved');
  };
  const person = (uid_: string | null) => people.data?.people.find((p) => p.userId === uid_)?.name ?? (uid_ ? 'Unknown' : '—');
  const text = (k: keyof EditDraft, label: string, rows = 2) => edit && (
    <Field label={label} htmlFor={`${uid}-${k}`}><Textarea id={`${uid}-${k}`} value={edit[k]} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} rows={rows} /></Field>
  );

  return (
    <div className="mx-auto max-w-6xl">
      <Link to="/operations/fmea" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> FMEA register</Link>
      <PageHeader
        title={`${f.number} · ${f.failureMode}`}
        icon={ShieldAlert}
        description={`${f.processStep} · added by ${f.createdBy ?? '—'} on ${date(f.createdAt)}`}
        actions={manage && (
          <div className="flex flex-wrap gap-2">
            {!closed && <Button variant="outline" onClick={openEdit}><Pencil className="mr-1.5 h-4 w-4" />Edit</Button>}
            {!closed && <Button onClick={() => setRating({ ...emptyRating, stage: f.actionTaken ? 'revised' : 'initial' })}><Plus className="mr-1.5 h-4 w-4" />Add assessment</Button>}
          </div>
        )}
      />

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <StatusBadge status={FMEA_STATUS[f.status].label} tone={FMEA_STATUS[f.status].tone} />
        {manage && NEXT[f.status].map((n) => (
          <Button key={n.to} size="sm" variant="ghost" disabled={busy} onClick={() => call(() => api.patch(base, { status: n.to }), FMEA_STATUS[n.to].label)}>{n.label}</Button>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Panel title="Failure mode">
            <DetailList items={[
              ['Process step', f.processStep],
              ['Function / requirement', f.function ?? '—'],
              ['Failure mode', f.failureMode],
              ['Effect', f.effect],
              ['Cause', f.cause],
              ['Prevention controls', f.preventionControls ?? '—'],
              ['Detection controls', f.detectionControls ?? '—'],
            ]} />
          </Panel>
          <Panel title="Action">
            <DetailList items={[
              ['Recommended action', f.recommendedAction ?? '—'],
              ['Owner', person(f.actionOwnerUserId)],
              ['Due', f.actionDueDate ? date(f.actionDueDate) : '—'],
              ['Action taken', f.actionTaken ?? '—'],
            ]} />
          </Panel>
          <Panel title="Assessment history" description="Append-only. Each assessment keeps the method and version it was made with and the result it gave then; nothing is recalculated." bodyClassName="p-0">
            {f.history.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b text-left text-xs text-muted-foreground">
                    <tr><th className="px-4 py-2 font-medium">When</th><th className="px-4 py-2 font-medium">Stage</th><th className="px-2 py-2 text-center font-medium">S</th><th className="px-2 py-2 text-center font-medium">O</th><th className="px-2 py-2 text-center font-medium">D</th><th className="px-4 py-2 font-medium">Result</th><th className="px-4 py-2 font-medium">Why</th></tr>
                  </thead>
                  <tbody className="divide-y">
                    {[...f.history].reverse().map((r) => (
                      <tr key={r.id} className="align-top">
                        <td className="whitespace-nowrap px-4 py-2 text-xs text-muted-foreground">{dateTime(r.ratedAt)}<div>{r.ratedBy}</div></td>
                        <td className="px-4 py-2 capitalize">{r.stage}</td>
                        <td className="px-2 py-2 text-center tabular-nums">{r.severity}</td>
                        <td className="px-2 py-2 text-center tabular-nums">{r.occurrence}</td>
                        <td className="px-2 py-2 text-center tabular-nums">{r.detection}</td>
                        <td className="px-4 py-2"><div className="font-semibold tabular-nums">{r.display}</div><div className="text-[11px] text-muted-foreground">{r.method.label} · v{r.method.version}</div></td>
                        <td className="px-4 py-2 text-xs">{r.rationale}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="px-4 py-3 text-sm text-muted-foreground">Not rated yet.</p>}
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel title="Current risk">
            {f.current ? (
              <div className="space-y-2 text-sm">
                <div className="figure text-3xl">{f.current.display}</div>
                <div className="text-muted-foreground">S {f.current.severity} × O {f.current.occurrence} × D {f.current.detection} · {f.current.stage}</div>
                {f.current.stage === 'revised' && f.initial && <div>Initial: <strong>{f.initial.display}</strong></div>}
                {f.current.severity >= 9 && <div className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1 text-xs">Severity {f.current.severity}: a serious effect, whatever the RPN.</div>}
              </div>
            ) : <p className="text-sm text-muted-foreground">Not rated yet.</p>}
            <div className="mt-3 border-t pt-3 text-xs text-muted-foreground">
              <div className="font-medium text-foreground">{f.method.label}</div>
              <ul className="mt-1 list-disc space-y-1 pl-4">{f.method.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
            </div>
          </Panel>
          <Panel title="Recorded occurrence">
            {f.evidence ? (
              <div className="space-y-1 text-sm">
                <div className="figure text-2xl">{f.evidence.ppm === null ? '—' : `${num(f.evidence.ppm)} ppm`}</div>
                <div className="text-muted-foreground">{num(f.evidence.defectUnits)} {f.defectType?.code} units on {num(f.evidence.units)} made · last {f.evidence.days} days · {f.evidence.entriesWithLines} of {f.evidence.entries} entries classified{f.evidence.classifiedShare !== null ? ` (${f.evidence.classifiedShare}% of scrap and rework)` : ''}</div>
                <p className="pt-1 text-xs text-muted-foreground">{f.evidence.note}</p>
              </div>
            ) : <p className="text-sm text-muted-foreground">Link a defect type (and a machine or product) to see how often it is recorded.</p>}
          </Panel>
          <Panel title="Links">
            <DetailList items={[
              ['Defect type', f.defectType ? `${f.defectType.code} · ${f.defectType.name}` : '—'],
              ['Machine', f.machineCode ?? '—'],
              ['Product', f.product ? `${f.product.code} · ${f.product.name}` : '—'],
              ['Project', f.project ? <Link to={`/operations/projects/${f.project.id}`} className="text-primary hover:underline">{f.project.number}</Link> : '—'],
              ['Problem', f.problem ? <Link to={`/operations/problems/${f.problem.id}`} className="text-primary hover:underline">{f.problem.number}</Link> : '—'],
            ]} />
          </Panel>
        </div>
      </div>

      <Dialog open={edit !== null} onOpenChange={(o) => !o && !busy && setEdit(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader><DialogTitle>Edit {f.number}</DialogTitle><DialogDescription>Ratings are not edited here: add an assessment instead, so the history stays complete.</DialogDescription></DialogHeader>
          {edit && (
            <div className="space-y-4">
              <Field label="Process step" htmlFor={`${uid}-ps`}><Input id={`${uid}-ps`} value={edit.processStep} onChange={(e) => setEdit({ ...edit, processStep: e.target.value })} /></Field>
              {text('function', 'Function / requirement', 1)}
              {text('failureMode', 'Failure mode')}
              <div className="grid gap-4 sm:grid-cols-2">
                {text('effect', 'Effect')}
                {text('cause', 'Cause')}
                {text('preventionControls', 'Prevention controls')}
                {text('detectionControls', 'Detection controls')}
              </div>
              {text('recommendedAction', 'Recommended action')}
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Action owner"><PlainSelect value={edit.actionOwnerUserId} onChange={(v) => setEdit({ ...edit, actionOwnerUserId: v })} options={[{ value: NONE, label: 'Not set' }, ...(people.data?.people ?? []).map((p) => ({ value: p.userId, label: p.name }))]} /></Field>
                <Field label="Due" htmlFor={`${uid}-due`}><Input id={`${uid}-due`} type="date" value={edit.actionDueDate} onChange={(e) => setEdit({ ...edit, actionDueDate: e.target.value })} /></Field>
              </div>
              {text('actionTaken', 'Action taken')}
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Defect type"><PlainSelect value={edit.defectTypeId} onChange={(v) => setEdit({ ...edit, defectTypeId: v })} options={[{ value: NONE, label: 'None' }, ...(defectTypes.data ?? []).map((t) => ({ value: t._id, label: `${t.code} · ${t.name}` }))]} /></Field>
                <Field label="Machine"><PlainSelect value={edit.machineCode} onChange={(v) => setEdit({ ...edit, machineCode: v })} options={[{ value: NONE, label: 'Any' }, ...(machines.data ?? []).map((m) => ({ value: m.machineId, label: m.machineId }))]} /></Field>
                <Field label="Product"><PlainSelect value={edit.productId} onChange={(v) => setEdit({ ...edit, productId: v })} options={[{ value: NONE, label: 'Any' }, ...(products.data ?? []).map((p) => ({ value: p._id, label: p.productId }))]} /></Field>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEdit(null)} disabled={busy}>Cancel</Button>
            <Button onClick={saveEdit} disabled={busy || !edit?.processStep.trim() || !edit?.failureMode.trim() || !edit?.effect.trim() || !edit?.cause.trim()}>{busy ? 'Saving…' : 'Save'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={rating !== null} onOpenChange={(o) => !o && !busy && setRating(null)}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader><DialogTitle>Add an assessment</DialogTitle><DialogDescription>{f.method.label}. The result is calculated and stored when you save; earlier assessments are kept as they are.</DialogDescription></DialogHeader>
          {rating && (
            <div className="space-y-4">
              <Field label="Stage">
                <PlainSelect value={rating.stage} onChange={(v) => setRating({ ...rating, stage: v as 'initial' | 'revised' })} options={[{ value: 'initial', label: 'Initial (current controls)' }, ...(f.actionTaken ? [{ value: 'revised', label: 'Revised (after the action)' }] : [])]} />
              </Field>
              <RatingFields value={rating} onChange={(v) => setRating({ ...rating, ...v })} />
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setRating(null)} disabled={busy}>Cancel</Button>
            <Button disabled={busy || !rating || !ratingReady(rating)} onClick={() => rating && call(() => api.post(`${base}/ratings`, rating), 'Assessment added')}>{busy ? 'Saving…' : 'Save'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
