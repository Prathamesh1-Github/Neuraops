import { useId, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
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
import { Field } from '@/components/form/fields';
import { POKA_KIND, POKA_METHOD, POKA_STATUS, type PokaYoke } from './pokaTypes';

type Modal = { kind: 'trial'; from: string; to: string; result: string } | { kind: 'reject'; reason: string } | { kind: 'verify'; evidence: string } | null;

export default function PokaYokeDetailPage() {
  const { id } = useParams();
  const { can } = useAuth();
  const { toast } = useToast();
  const uid = useId();
  const { data: x, loading, error, reload, setData } = useFetch<PokaYoke>(`/operations/poka-yoke/${id}`);
  const [modal, setModal] = useState<Modal>(null);
  const [busy, setBusy] = useState(false);
  if (loading && !x) return <LoadingState />;
  if (error || !x) return <ErrorState message={error ?? 'Proposal not found'} onRetry={reload} className="mx-auto mt-10 max-w-lg" />;

  const manage = can('operations.manage') && x.status !== 'verified';
  const base = `/operations/poka-yoke/${x.id}`;
  const call = async (fn: () => Promise<{ data: PokaYoke }>, done: string) => {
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
  const e = x.effectiveness;
  const pct = (v: number | null) => (v === null ? '—' : `${v.toFixed(2)}%`);
  const ppm = (v: number | null) => (v === null ? '—' : `${num(v)} ppm`);

  return (
    <div className="mx-auto max-w-5xl">
      <Link to="/operations/poka-yoke" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Poka-Yoke</Link>
      <PageHeader title={`${x.number} · ${x.title}`} icon={ShieldCheck} description={`${POKA_KIND[x.kind]} · ${POKA_METHOD[x.method]} · proposed by ${x.createdBy ?? '—'} on ${date(x.createdAt)}`} />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <StatusBadge status={POKA_STATUS[x.status].label} tone={POKA_STATUS[x.status].tone} />
        {manage && (x.status === 'proposed' || x.status === 'trial') && <Button size="sm" variant="outline" onClick={() => setModal({ kind: 'trial', from: x.trialFrom ? toInputDate(x.trialFrom) : '', to: x.trialTo ? toInputDate(x.trialTo) : '', result: x.testResult ?? '' })}>{x.status === 'trial' ? 'Update trial' : 'Start trial'}</Button>}
        {manage && x.status !== 'rejected' && <Button size="sm" variant="ghost" onClick={() => setModal({ kind: 'reject', reason: '' })}>Reject</Button>}
        {manage && x.status === 'rejected' && <Button size="sm" variant="ghost" disabled={busy} onClick={() => call(() => api.patch(base, { status: 'proposed' }), 'Proposed again')}>Propose again</Button>}
        {can('operations.approve') && x.status === 'trial' && <Button size="sm" onClick={() => setModal({ kind: 'verify', evidence: '' })}>Verify</Button>}
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Panel title="Proposal"><p className="whitespace-pre-line text-sm">{x.description}</p></Panel>
          <Panel title="Before vs during the trial" description="Recorded on machine entries in the same scope. Evidence for the approver, not a verdict.">
            {e ? (
              <div className="space-y-3 text-sm">
                <table className="w-full">
                  <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1 font-medium" /><th className="py-1 text-right font-medium">Before ({e.before.from} – {e.before.to})</th><th className="py-1 text-right font-medium">During ({e.during.from} – {e.during.to})</th></tr></thead>
                  <tbody className="divide-y tabular-nums">
                    <tr><td className="py-1">Entries (with defect lines)</td><td className="text-right">{e.before.entries} ({e.before.entriesWithLines})</td><td className="text-right">{e.during.entries} ({e.during.entriesWithLines})</td></tr>
                    <tr><td className="py-1">Units made</td><td className="text-right">{num(e.before.units)}</td><td className="text-right">{num(e.during.units)}</td></tr>
                    <tr><td className="py-1">Scrap rate</td><td className="text-right">{pct(e.before.scrapRate)}</td><td className="text-right">{pct(e.during.scrapRate)}</td></tr>
                    {x.defectType && <tr><td className="py-1">{x.defectType.code} (recorded)</td><td className="text-right">{ppm(e.before.defectPpm)}</td><td className="text-right font-semibold">{ppm(e.during.defectPpm)}</td></tr>}
                    <tr><td className="py-1">Scrap + rework classified</td><td className="text-right">{e.before.classifiedShare ?? '—'}%</td><td className="text-right">{e.during.classifiedShare ?? '—'}%</td></tr>
                  </tbody>
                </table>
                <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">{e.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
              </div>
            ) : <p className="text-sm text-muted-foreground">{x.trialFrom ? 'Your role cannot see production data.' : 'Start a trial to compare the recorded rates.'}</p>}
          </Panel>
          {(x.verificationEvidence || x.rejectionReason || x.testResult) && (
            <Panel title="Outcome">
              <DetailList items={[
                ...(x.testResult ? [['Trial notes', x.testResult] as [string, string]] : []),
                ...(x.verificationEvidence ? [['Verification evidence', x.verificationEvidence] as [string, string], ['Verified by', `${x.verifiedBy} · ${x.verifiedAt ? dateTime(x.verifiedAt) : ''}`] as [string, string]] : []),
                ...(x.rejectionReason ? [['Rejected because', x.rejectionReason] as [string, string]] : []),
              ]} />
            </Panel>
          )}
        </div>
        <Panel title="Links">
          <DetailList items={[
            ['Defect type', x.defectType ? `${x.defectType.code} · ${x.defectType.name}` : '—'],
            ['Machine', x.machineCode ?? '—'],
            ['Product', x.product ? `${x.product.code} · ${x.product.name}` : '—'],
            ['FMEA item', x.fmeaItem ? <Link to={`/operations/fmea/${x.fmeaItem.id}`} className="text-primary hover:underline">{x.fmeaItem.number}</Link> : '—'],
            ['Project', x.project ? <Link to={`/operations/projects/${x.project.id}`} className="text-primary hover:underline">{x.project.number}</Link> : '—'],
            ['Trial', x.trialFrom ? `${date(x.trialFrom)} – ${x.trialTo ? date(x.trialTo) : 'ongoing'}` : '—'],
          ]} />
        </Panel>
      </div>

      <Dialog open={modal !== null} onOpenChange={(o) => !o && !busy && setModal(null)}>
        <DialogContent className="sm:max-w-md">
          {modal?.kind === 'trial' && (
            <>
              <DialogHeader><DialogTitle>Trial</DialogTitle><DialogDescription>Leave the end date empty while the trial is running.</DialogDescription></DialogHeader>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="From" required htmlFor={`${uid}-from`}><Input id={`${uid}-from`} type="date" value={modal.from} onChange={(ev) => setModal({ ...modal, from: ev.target.value })} /></Field>
                <Field label="To" htmlFor={`${uid}-to`}><Input id={`${uid}-to`} type="date" value={modal.to} onChange={(ev) => setModal({ ...modal, to: ev.target.value })} /></Field>
              </div>
              <Field label="Trial notes" htmlFor={`${uid}-res`}><Textarea id={`${uid}-res`} value={modal.result} onChange={(ev) => setModal({ ...modal, result: ev.target.value })} rows={3} /></Field>
              <DialogFooter>
                <Button variant="outline" onClick={() => setModal(null)} disabled={busy}>Cancel</Button>
                <Button disabled={busy || !modal.from} onClick={() => call(() => api.patch(base, { status: 'trial', trialFrom: modal.from, trialTo: modal.to || null, testResult: modal.result || null }), 'Trial saved')}>Save</Button>
              </DialogFooter>
            </>
          )}
          {modal?.kind === 'reject' && (
            <>
              <DialogHeader><DialogTitle>Reject the proposal</DialogTitle><DialogDescription>The reason is kept with the proposal and in the audit log.</DialogDescription></DialogHeader>
              <Field label="Reason" required htmlFor={`${uid}-why`}><Textarea id={`${uid}-why`} value={modal.reason} onChange={(ev) => setModal({ ...modal, reason: ev.target.value })} rows={3} /></Field>
              <DialogFooter>
                <Button variant="outline" onClick={() => setModal(null)} disabled={busy}>Cancel</Button>
                <Button disabled={busy || !modal.reason.trim()} onClick={() => call(() => api.patch(base, { status: 'rejected', rejectionReason: modal.reason }), 'Rejected')}>Reject</Button>
              </DialogFooter>
            </>
          )}
          {modal?.kind === 'verify' && (
            <>
              <DialogHeader><DialogTitle>Verify the Poka-Yoke</DialogTitle><DialogDescription>Record what showed the device works (a test, the trial results, records). Your name is recorded; a verified proposal cannot be changed.</DialogDescription></DialogHeader>
              <Field label="Evidence" required htmlFor={`${uid}-ev`}><Textarea id={`${uid}-ev`} value={modal.evidence} onChange={(ev) => setModal({ ...modal, evidence: ev.target.value })} rows={4} /></Field>
              <DialogFooter>
                <Button variant="outline" onClick={() => setModal(null)} disabled={busy}>Cancel</Button>
                <Button disabled={busy || !modal.evidence.trim()} onClick={() => call(() => api.post(`${base}/verify`, { evidence: modal.evidence }), 'Verified')}>Verify</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
