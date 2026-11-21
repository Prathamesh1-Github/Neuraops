import { useId, useState } from 'react';
import { Plus, TimerOff } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFetch } from '@/hooks/useFetch';
import { useToast } from '@/hooks/use-toast';
import { num } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, LoadingState, StatusBadge } from '@/components/common/ui';
import { Field } from '@/components/form/fields';
import type { DowntimeReason } from '@/types';

type Draft = { id: string | null; code: string; name: string; planned: boolean; description: string; active: boolean; standard: boolean };
const blank: Draft = { id: null, code: '', name: '', planned: false, description: '', active: true, standard: false };

/** Downtime reasons (owner decision D9): seven standard reasons for every company plus its own. */
export default function DowntimeReasonsPage() {
  const { can } = useAuth();
  const { toast } = useToast();
  const list = useFetch<DowntimeReason[]>('/downtime-reasons', (r) => r.downtimeReasons);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const uid = useId();
  const edit = can('production.edit');

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setErrors({});
    const body = { code: draft.code, name: draft.name, planned: draft.planned, description: draft.description || null, active: draft.active };
    try {
      if (draft.id) await api.put(`/downtime-reasons/${draft.id}`, body);
      else await api.post('/downtime-reasons', body);
      toast({ title: draft.id ? 'Reason updated' : 'Reason added' });
      setDraft(null);
      list.reload();
    } catch (e) {
      const fields = (e as { response?: { data?: { fields?: Record<string, string> } } }).response?.data?.fields;
      if (fields) setErrors(fields);
      toast({ variant: 'destructive', title: 'Not saved', description: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (t: DowntimeReason) => {
    try {
      await api.delete(`/downtime-reasons/${t._id}`);
      toast({ title: `${t.code} deleted` });
      list.reload();
    } catch (e) {
      toast({ variant: 'destructive', title: 'Not deleted', description: errorMessage(e) });
    }
  };

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Downtime reasons"
        icon={TimerOff}
        description="Why machines stopped. Operators can split an entry's downtime and changeover minutes by reason (optional); minutes not given a reason stay unclassified. The seven standard reasons cannot be renamed or deleted, only deactivated."
        actions={edit && <Button onClick={() => { setErrors({}); setDraft(blank); }}><Plus className="mr-1.5 h-4 w-4" />Add reason</Button>}
      />
      {list.loading && !list.data ? <LoadingState /> : list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : list.data?.length ? (
        <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Code</th>
                <th className="px-4 py-2 font-medium">Name</th>
                <th className="px-4 py-2 font-medium">Type</th>
                <th className="px-4 py-2 text-right font-medium">Used on lines</th>
                <th className="px-4 py-2 font-medium">Status</th>
                {edit && <th className="px-4 py-2" />}
              </tr>
            </thead>
            <tbody className="divide-y">
              {list.data.map((t) => (
                <tr key={t._id} className="align-top">
                  <td className="px-4 py-2.5 font-mono text-xs font-semibold">{t.code}</td>
                  <td className="px-4 py-2.5">{t.name}{t.standard && <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase text-muted-foreground">Standard</span>}{t.description && <div className="text-xs text-muted-foreground">{t.description}</div>}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{t.planned ? 'Planned' : 'Unplanned'}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{num(t.usedOnLines ?? 0)}</td>
                  <td className="px-4 py-2.5"><StatusBadge status={t.active ? 'Active' : 'Inactive'} tone={t.active ? 'good' : 'muted'} /></td>
                  {edit && (
                    <td className="whitespace-nowrap px-4 py-2.5 text-right">
                      <Button variant="ghost" size="sm" onClick={() => { setErrors({}); setDraft({ id: t._id, code: t.code, name: t.name, planned: t.planned, description: t.description ?? '', active: t.active, standard: t.standard }); }}>Edit</Button>
                      {!t.usedOnLines && !t.standard && <Button variant="ghost" size="sm" className="text-destructive" onClick={() => remove(t)}>Delete</Button>}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState icon={TimerOff} title="No reasons" description="The standard reasons appear here once the list loads." />
      )}

      <Dialog open={draft !== null} onOpenChange={(o) => !o && !busy && setDraft(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{draft?.id ? 'Edit reason' : 'Add reason'}</DialogTitle>
            <DialogDescription>{draft?.standard ? 'A standard reason keeps its code and name; you can change whether it is planned, or deactivate it.' : 'Codes are short and unique, e.g. DRYER, CHILLER.'}</DialogDescription>
          </DialogHeader>
          {draft && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <Field label="Code" required error={errors.code} htmlFor={`${uid}-code`}><Input id={`${uid}-code`} value={draft.code} disabled={draft.standard} onChange={(e) => setDraft({ ...draft, code: e.target.value.toUpperCase() })} maxLength={20} /></Field>
                <Field label="Name" required error={errors.name} className="col-span-2" htmlFor={`${uid}-name`}><Input id={`${uid}-name`} value={draft.name} disabled={draft.standard} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={80} /></Field>
              </div>
              <label className="flex items-center gap-2 text-sm"><Switch checked={draft.planned} onCheckedChange={(planned) => setDraft({ ...draft, planned })} /> Planned stop (scheduled, e.g. planned maintenance)</label>
              <Field label="Description" htmlFor={`${uid}-description`}><Input id={`${uid}-description`} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} maxLength={200} /></Field>
              <label className="flex items-center gap-2 text-sm"><Switch checked={draft.active} onCheckedChange={(active) => setDraft({ ...draft, active })} /> Active (can be chosen on new entries)</label>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)} disabled={busy}>Cancel</Button>
            <Button onClick={save} disabled={busy || !draft?.code.trim() || !draft?.name.trim()}>{busy ? 'Saving…' : 'Save'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
