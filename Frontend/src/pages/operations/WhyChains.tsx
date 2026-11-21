import { useId, useState } from 'react';
import { ArrowDown, Plus, X } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useToast } from '@/hooks/use-toast';
import { dateTime } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Panel, StatusBadge } from '@/components/common/ui';
import { Field } from '@/components/form/fields';
import type { Project } from './types';

const CATEGORIES: Record<string, string> = { man: 'People', machine: 'Machine', method: 'Method', material: 'Material', measurement: 'Measurement', environment: 'Environment' };
const MAX_STEPS = 10;

type Draft = { id: string | null; effect: string; steps: Array<{ answer: string; evidence: string }> };

/**
 * 5 Whys chains of a project. Each answer explains the one before it. Concluding records the last answer as a
 * suspected cause in the fishbone, to be verified with evidence like any other cause.
 */
export function WhyChains({ project, manage, base, onChange }: { project: Project; manage: boolean; base: string; onChange: (p: Project) => void }) {
  const { toast } = useToast();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [conclude, setConclude] = useState<{ id: string; category: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const uid = useId();

  const call = async (fn: () => Promise<{ data: Project }>, done: string) => {
    setBusy(true);
    try {
      const { data } = await fn();
      onChange(data);
      setDraft(null);
      setConclude(null);
      toast({ title: done });
    } catch (e) {
      toast({ variant: 'destructive', title: 'Not saved', description: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  const causeOf = (id: string | null) => project.causes.find((c) => c.id === id);
  const setStep = (i: number, patch: Partial<Draft['steps'][number]>) =>
    draft && setDraft({ ...draft, steps: draft.steps.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const save = () => {
    if (!draft) return;
    const body = { effect: draft.effect.trim(), steps: draft.steps.map((s) => ({ answer: s.answer.trim(), evidence: s.evidence.trim() || null })) };
    call(() => (draft.id ? api.put(`${base}/whys/${draft.id}`, body) : api.post(`${base}/whys`, body)), draft.id ? 'Chain updated' : 'Chain started');
  };
  const complete = !!draft && !!draft.effect.trim() && draft.steps.every((s) => s.answer.trim());

  return (
    <Panel
      className="mt-4"
      title="5 Whys"
      description="Start from what was observed and ask why until you reach something you can act on. About five steps is usual, not a rule. Concluding adds the last answer as a suspected cause."
      actions={manage && <Button size="sm" onClick={() => setDraft({ id: null, effect: '', steps: [{ answer: '', evidence: '' }] })}><Plus className="mr-1.5 h-4 w-4" />Start a chain</Button>}
    >
      {project.whys.length === 0 ? (
        <p className="text-sm text-muted-foreground">No 5 Whys chains yet.</p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {project.whys.map((w) => {
            const cause = causeOf(w.causeId);
            return (
              <div key={w.id} className="rounded-md border p-3 text-sm">
                <div className="mb-2 flex items-start justify-between gap-2">
                  <div><div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Effect</div><div className="font-medium">{w.effect}</div></div>
                  {w.concludedAt ? <StatusBadge status="Concluded" tone="info" /> : <StatusBadge status="Open" tone="muted" />}
                </div>
                <ol className="space-y-1.5">
                  {w.steps.map((s, i) => (
                    <li key={i}>
                      <div className="flex items-center gap-1 text-[11px] text-muted-foreground"><ArrowDown className="h-3 w-3" />Why {i + 1}?</div>
                      <div className={i === w.steps.length - 1 && w.concludedAt ? 'font-medium' : undefined}>{s.answer}</div>
                      {s.evidence && <div className="text-xs text-muted-foreground">Evidence: {s.evidence}</div>}
                    </li>
                  ))}
                </ol>
                <div className="mt-2 border-t pt-2 text-xs text-muted-foreground">
                  {w.createdBy ?? '—'} · {dateTime(w.createdAt)}
                  {w.concludedAt && <> · concluded {dateTime(w.concludedAt)}{cause ? <> → cause <strong className="text-foreground">{cause.status}</strong></> : ''}</>}
                </div>
                {manage && !w.concludedAt && (
                  <div className="mt-2 flex gap-3 text-xs">
                    <button className="text-primary hover:underline" onClick={() => setDraft({ id: w.id, effect: w.effect, steps: w.steps.map((s) => ({ answer: s.answer, evidence: s.evidence ?? '' })) })}>Edit</button>
                    {w.steps.length > 0 && <button className="text-primary hover:underline" onClick={() => setConclude({ id: w.id, category: 'method' })}>Conclude</button>}
                    <button className="text-muted-foreground hover:underline" disabled={busy} onClick={() => call(() => api.delete(`${base}/whys/${w.id}`), 'Chain deleted')}>Delete</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={draft !== null} onOpenChange={(o) => !o && !busy && setDraft(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{draft?.id ? 'Edit 5 Whys' : 'Start a 5 Whys chain'}</DialogTitle>
            <DialogDescription>Each answer explains the one above it. Note what shows it is true where you can.</DialogDescription>
          </DialogHeader>
          {draft && (
            <div className="space-y-4">
              <Field label="Effect (what was observed)" required htmlFor={`${uid}-effect`}><Textarea id={`${uid}-effect`} value={draft.effect} onChange={(e) => setDraft({ ...draft, effect: e.target.value })} rows={2} /></Field>
              {draft.steps.map((s, i) => (
                <div key={i} className="rounded-md border p-3">
                  <div className="mb-2 flex items-center justify-between text-xs font-semibold text-muted-foreground">
                    <span>Why {i + 1}?</span>
                    <button type="button" aria-label={`Remove step ${i + 1}`} onClick={() => setDraft({ ...draft, steps: draft.steps.filter((_, j) => j !== i) })}><X className="h-4 w-4" /></button>
                  </div>
                  <div className="space-y-2">
                    <Input value={s.answer} onChange={(e) => setStep(i, { answer: e.target.value })} placeholder="Because…" aria-label={`Answer ${i + 1}`} />
                    <Input value={s.evidence} onChange={(e) => setStep(i, { evidence: e.target.value })} placeholder="Evidence (optional)" aria-label={`Evidence ${i + 1}`} />
                  </div>
                </div>
              ))}
              {draft.steps.length < MAX_STEPS && (
                <Button type="button" variant="outline" size="sm" onClick={() => setDraft({ ...draft, steps: [...draft.steps, { answer: '', evidence: '' }] })}><Plus className="mr-1 h-3.5 w-3.5" />Add why</Button>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)} disabled={busy}>Cancel</Button>
            <Button onClick={save} disabled={busy || !complete}>{busy ? 'Saving…' : 'Save'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={conclude !== null} onOpenChange={(o) => !o && !busy && setConclude(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Conclude the chain</DialogTitle>
            <DialogDescription>The last answer is added to the fishbone as a suspected cause. The chain is then kept as recorded. Verify the cause with evidence once it is confirmed.</DialogDescription>
          </DialogHeader>
          {conclude && (
            <Field label="Fishbone category" htmlFor={`${uid}-category`}>
              <Select value={conclude.category} onValueChange={(category) => setConclude({ ...conclude, category })}>
                <SelectTrigger id={`${uid}-category`}><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(CATEGORIES).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConclude(null)} disabled={busy}>Cancel</Button>
            <Button disabled={busy} onClick={() => conclude && call(() => api.post(`${base}/whys/${conclude.id}/conclude`, { category: conclude.category }), 'Cause added as suspected')}>{busy ? 'Saving…' : 'Conclude'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}
