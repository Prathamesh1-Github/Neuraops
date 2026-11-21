import { useId, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Plus, ShieldCheck } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFetch } from '@/hooks/useFetch';
import { useToast } from '@/hooks/use-toast';
import { date } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, LoadingState, StatusBadge } from '@/components/common/ui';
import { Field, PlainSelect } from '@/components/form/fields';
import type { DefectType } from '@/types';
import { POKA_KIND, POKA_METHOD, POKA_STATUS, type PokaYoke } from './pokaTypes';

const NONE = 'none';

/** Poka-Yoke proposals: proposed, tried, verified by an approver with evidence (owner decision OI-10). */
export default function PokaYokePage() {
  const { can } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const uid = useId();
  const { data, loading, error, reload } = useFetch<{ items: PokaYoke[] }>('/operations/poka-yoke');
  const defectTypes = useFetch<DefectType[]>(can('production.view') ? '/defect-types' : null, (r) => r.defectTypes);
  const [draft, setDraft] = useState<{ title: string; description: string; kind: string; method: string; defectTypeId: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const { data: created } = await api.post<PokaYoke>('/operations/poka-yoke', {
        title: draft.title.trim(),
        description: draft.description.trim(),
        kind: draft.kind,
        method: draft.method,
        defectTypeId: draft.defectTypeId === NONE ? undefined : draft.defectTypeId,
      });
      toast({ title: `${created.number} proposed` });
      navigate(`/operations/poka-yoke/${created.id}`);
    } catch (e) {
      toast({ variant: 'destructive', title: 'Not saved', description: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl">
      <Link to="/operations" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Operations</Link>
      <PageHeader
        title="Poka-Yoke"
        icon={ShieldCheck}
        description="Mistake-proofing proposals. Try them, compare the recorded defect rate before and during the trial, and have an approver verify them with evidence."
        actions={can('operations.manage') && <Button onClick={() => setDraft({ title: '', description: '', kind: 'prevention', method: 'contact', defectTypeId: NONE })}><Plus className="mr-1.5 h-4 w-4" />Propose</Button>}
      />
      {loading && !data ? <LoadingState /> : error ? <ErrorState message={error} onRetry={reload} /> : data?.items.length ? (
        <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr><th className="px-4 py-2 font-medium">Proposal</th><th className="px-4 py-2 font-medium">Type</th><th className="px-4 py-2 font-medium">Defect</th><th className="px-4 py-2 font-medium">Trial</th><th className="px-4 py-2 font-medium">Status</th></tr>
            </thead>
            <tbody className="divide-y">
              {data.items.map((x) => (
                <tr key={x.id} className="align-top hover:bg-muted/30">
                  <td className="px-4 py-2.5"><Link to={`/operations/poka-yoke/${x.id}`} className="font-medium text-primary hover:underline">{x.number}</Link> {x.title}<div className="text-xs text-muted-foreground">{x.machineCode ?? ''}{x.product ? ` · ${x.product.code}` : ''}</div></td>
                  <td className="px-4 py-2.5 text-xs">{POKA_KIND[x.kind]}<div className="text-muted-foreground">{POKA_METHOD[x.method]}</div></td>
                  <td className="px-4 py-2.5">{x.defectType?.code ?? '—'}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-xs">{x.trialFrom ? `${date(x.trialFrom)} – ${x.trialTo ? date(x.trialTo) : 'ongoing'}` : '—'}</td>
                  <td className="px-4 py-2.5"><StatusBadge status={POKA_STATUS[x.status].label} tone={POKA_STATUS[x.status].tone} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <EmptyState icon={ShieldCheck} title="No proposals yet" description="Propose a device or method that makes an error impossible (prevention) or signals it at once (detection)." />}

      <Dialog open={draft !== null} onOpenChange={(o) => !o && !busy && setDraft(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>Propose a Poka-Yoke</DialogTitle><DialogDescription>Link a defect type to compare its recorded rate before and during the trial.</DialogDescription></DialogHeader>
          {draft && (
            <div className="space-y-4">
              <Field label="Title" required htmlFor={`${uid}-title`}><Input id={`${uid}-title`} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></Field>
              <Field label="Description" required htmlFor={`${uid}-desc`} hint="What the device or method is and how it works"><Textarea id={`${uid}-desc`} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} rows={3} /></Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Type"><PlainSelect value={draft.kind} onChange={(v) => setDraft({ ...draft, kind: v })} options={Object.entries(POKA_KIND).map(([value, label]) => ({ value, label }))} /></Field>
                <Field label="Method"><PlainSelect value={draft.method} onChange={(v) => setDraft({ ...draft, method: v })} options={Object.entries(POKA_METHOD).map(([value, label]) => ({ value, label }))} /></Field>
              </div>
              <Field label="Defect type"><PlainSelect value={draft.defectTypeId} onChange={(v) => setDraft({ ...draft, defectTypeId: v })} options={[{ value: NONE, label: 'None' }, ...(defectTypes.data ?? []).filter((t) => t.active).map((t) => ({ value: t._id, label: `${t.code} · ${t.name}` }))]} /></Field>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)} disabled={busy}>Cancel</Button>
            <Button onClick={save} disabled={busy || !draft?.title.trim() || !draft?.description.trim()}>{busy ? 'Saving…' : 'Save'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
