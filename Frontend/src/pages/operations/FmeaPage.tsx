import { useId, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Plus, ShieldAlert } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFetch } from '@/hooks/useFetch';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, LoadingState, StatusBadge } from '@/components/common/ui';
import { Field } from '@/components/form/fields';
import { emptyRating, FMEA_STATUS, ratingReady, type FmeaDetail, type FmeaItem, type FmeaMethodInfo, type RatingDraft } from './fmeaTypes';
import { RatingFields } from './FmeaRating';

const blank = { processStep: '', failureMode: '', effect: '', cause: '', preventionControls: '', detectionControls: '' };

/** FMEA register: failure modes ranked by their current assessment (traditional RPN, owner decision OI-9). */
export default function FmeaPage() {
  const { can } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const uid = useId();
  const { data, loading, error, reload } = useFetch<{ method: FmeaMethodInfo; items: FmeaItem[]; notes: string[] }>('/operations/fmea');
  const [draft, setDraft] = useState<typeof blank | null>(null);
  const [rating, setRating] = useState<RatingDraft>(emptyRating);
  const [busy, setBusy] = useState(false);
  const manage = can('operations.manage');

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const body = Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, v.trim() || undefined]));
      const { data: created } = await api.post<FmeaDetail>('/operations/fmea', {
        ...body,
        ...(ratingReady(rating) ? { initial: { ...rating, stage: 'initial' } } : {}),
      });
      toast({ title: `${created.number} added` });
      navigate(`/operations/fmea/${created.id}`);
    } catch (e) {
      toast({ variant: 'destructive', title: 'Not saved', description: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  const field = (k: keyof typeof blank, label: string, required = false, rows = 2) =>
    draft && (
      <Field label={label} required={required} htmlFor={`${uid}-${k}`}>
        <Textarea id={`${uid}-${k}`} value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} rows={rows} />
      </Field>
    );

  return (
    <div className="mx-auto max-w-6xl">
      <Link to="/operations" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Operations</Link>
      <PageHeader
        title="FMEA register"
        icon={ShieldAlert}
        description={data ? `${data.method.label}. ${data.method.description}` : 'Failure modes, their effects and causes, rated by the team.'}
        actions={manage && <Button onClick={() => { setDraft(blank); setRating(emptyRating); }}><Plus className="mr-1.5 h-4 w-4" />Add failure mode</Button>}
      />
      {loading && !data ? <LoadingState /> : error ? <ErrorState message={error} onRetry={reload} /> : data ? (
        <>
          {data.notes.length > 0 && <p className="mb-3 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">{data.notes.join(' ')}</p>}
          {data.items.length ? (
            <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
              <table className="w-full text-sm">
                <thead className="border-b text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 font-medium">Item</th>
                    <th className="px-4 py-2 font-medium">Failure mode · effect</th>
                    <th className="px-2 py-2 text-center font-medium" title="Severity">S</th>
                    <th className="px-2 py-2 text-center font-medium" title="Occurrence">O</th>
                    <th className="px-2 py-2 text-center font-medium" title="Detection">D</th>
                    <th className="px-4 py-2 text-right font-medium">Current</th>
                    <th className="px-4 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data.items.map((i) => (
                    <tr key={i.id} className="align-top hover:bg-muted/30">
                      <td className="px-4 py-2.5"><Link to={`/operations/fmea/${i.id}`} className="font-medium text-primary hover:underline">{i.number}</Link><div className="text-xs text-muted-foreground">{i.processStep}</div></td>
                      <td className="px-4 py-2.5"><div>{i.failureMode}</div><div className="text-xs text-muted-foreground">{i.effect}</div></td>
                      <td className="px-2 py-2.5 text-center tabular-nums">{i.current?.severity ?? '—'}</td>
                      <td className="px-2 py-2.5 text-center tabular-nums">{i.current?.occurrence ?? '—'}</td>
                      <td className="px-2 py-2.5 text-center tabular-nums">{i.current?.detection ?? '—'}</td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">
                        {i.current ? (
                          <>
                            <div className="font-semibold tabular-nums">{i.current.display}</div>
                            <div className="text-xs text-muted-foreground">{i.current.stage === 'revised' ? `revised · was ${i.initial?.display ?? '—'}` : 'initial'}</div>
                          </>
                        ) : <span className="text-xs text-muted-foreground">Not rated</span>}
                      </td>
                      <td className="px-4 py-2.5"><StatusBadge status={FMEA_STATUS[i.status].label} tone={FMEA_STATUS[i.status].tone} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="border-t px-4 py-2 text-xs text-muted-foreground">Ranked by the current assessment (revised if there is one). No RPN threshold is applied; a high severity deserves attention whatever the RPN.</p>
            </div>
          ) : <EmptyState icon={ShieldAlert} title="No failure modes yet" description="Record how a process step can fail, what the effect is and why it happens, then rate severity, occurrence and detection." />}
        </>
      ) : null}

      <Dialog open={draft !== null} onOpenChange={(o) => !o && !busy && setDraft(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Add a failure mode</DialogTitle>
            <DialogDescription>The ratings are optional now and can be added later. They are your team’s judgement; NeuraOps never rates automatically.</DialogDescription>
          </DialogHeader>
          {draft && (
            <div className="space-y-4">
              <Field label="Process step" required htmlFor={`${uid}-processStep`}><Input id={`${uid}-processStep`} value={draft.processStep} onChange={(e) => setDraft({ ...draft, processStep: e.target.value })} /></Field>
              {field('failureMode', 'Failure mode', true)}
              <div className="grid gap-4 sm:grid-cols-2">
                {field('effect', 'Effect', true)}
                {field('cause', 'Cause', true)}
                {field('preventionControls', 'Current prevention controls')}
                {field('detectionControls', 'Current detection controls')}
              </div>
              <div className="rounded-md border p-3">
                <div className="mb-2 text-sm font-medium">Initial assessment <span className="font-normal text-muted-foreground">— optional</span></div>
                <RatingFields value={rating} onChange={setRating} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)} disabled={busy}>Cancel</Button>
            <Button onClick={save} disabled={busy || !draft || !draft.processStep.trim() || !draft.failureMode.trim() || !draft.effect.trim() || !draft.cause.trim() || (rating.severity !== null && !ratingReady(rating))}>{busy ? 'Saving…' : 'Save'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
