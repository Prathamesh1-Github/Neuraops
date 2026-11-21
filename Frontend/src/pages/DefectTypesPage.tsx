import { useId, useState } from 'react';
import { Plus, Tags } from 'lucide-react';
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
import type { DefectType } from '@/types';

type Draft = { id: string | null; code: string; name: string; category: string; description: string; active: boolean };
const blank: Draft = { id: null, code: '', name: '', category: '', description: '', active: true };

/** Defect types operators can use to classify scrap and rework on the machine daily entry. */
export default function DefectTypesPage() {
  const { can } = useAuth();
  const { toast } = useToast();
  const list = useFetch<DefectType[]>('/defect-types', (r) => r.defectTypes);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const uid = useId();
  const edit = can('production.edit');

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setErrors({});
    const body = { code: draft.code, name: draft.name, category: draft.category || null, description: draft.description || null, active: draft.active };
    try {
      if (draft.id) await api.put(`/defect-types/${draft.id}`, body);
      else await api.post('/defect-types', body);
      toast({ title: draft.id ? 'Defect type updated' : 'Defect type added' });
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

  const remove = async (t: DefectType) => {
    try {
      await api.delete(`/defect-types/${t._id}`);
      toast({ title: `${t.code} deleted` });
      list.reload();
    } catch (e) {
      toast({ variant: 'destructive', title: 'Not deleted', description: errorMessage(e) });
    }
  };

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Defect types"
        icon={Tags}
        description="The defects operators can record against scrap and rework on the machine daily entry. Recording them is optional; they feed the defect Pareto, check sheet and quality analysis. Deactivate a type instead of deleting it once it is used."
        actions={edit && <Button onClick={() => { setErrors({}); setDraft(blank); }}><Plus className="mr-1.5 h-4 w-4" />Add defect type</Button>}
      />
      {list.loading && !list.data ? <LoadingState /> : list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : list.data?.length ? (
        <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2 font-medium">Code</th>
                <th className="px-4 py-2 font-medium">Name</th>
                <th className="px-4 py-2 font-medium">Category</th>
                <th className="px-4 py-2 text-right font-medium">Used on lines</th>
                <th className="px-4 py-2 font-medium">Status</th>
                {edit && <th className="px-4 py-2" />}
              </tr>
            </thead>
            <tbody className="divide-y">
              {list.data.map((t) => (
                <tr key={t._id} className="align-top">
                  <td className="px-4 py-2.5 font-mono text-xs font-semibold">{t.code}</td>
                  <td className="px-4 py-2.5">{t.name}{t.description && <div className="text-xs text-muted-foreground">{t.description}</div>}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{t.category ?? '—'}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{num(t.usedOnLines ?? 0)}</td>
                  <td className="px-4 py-2.5"><StatusBadge status={t.active ? 'Active' : 'Inactive'} tone={t.active ? 'good' : 'muted'} /></td>
                  {edit && (
                    <td className="whitespace-nowrap px-4 py-2.5 text-right">
                      <Button variant="ghost" size="sm" onClick={() => { setErrors({}); setDraft({ id: t._id, code: t.code, name: t.name, category: t.category ?? '', description: t.description ?? '', active: t.active }); }}>Edit</Button>
                      {!t.usedOnLines && <Button variant="ghost" size="sm" className="text-destructive" onClick={() => remove(t)}>Delete</Button>}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState icon={Tags} title="No defect types yet" description="Typical injection-moulding defects: short shot, flash, sink mark, black specks, silver streaks, warpage, burn mark, contamination, dimension out of tolerance." />
      )}

      <Dialog open={draft !== null} onOpenChange={(o) => !o && !busy && setDraft(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{draft?.id ? 'Edit defect type' : 'Add defect type'}</DialogTitle>
            <DialogDescription>Codes are short and unique, e.g. SHORT, FLASH, SINK.</DialogDescription>
          </DialogHeader>
          {draft && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <Field label="Code" required error={errors.code} htmlFor={`${uid}-code`}><Input id={`${uid}-code`} value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value.toUpperCase() })} maxLength={20} /></Field>
                <Field label="Name" required error={errors.name} className="col-span-2" htmlFor={`${uid}-name`}><Input id={`${uid}-name`} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} maxLength={80} /></Field>
              </div>
              <Field label="Category" hint="Optional grouping, e.g. Visual, Dimensional, Functional" htmlFor={`${uid}-category`}><Input id={`${uid}-category`} value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} maxLength={40} /></Field>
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
