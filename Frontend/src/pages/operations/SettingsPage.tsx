import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, SlidersHorizontal } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFetch } from '@/hooks/useFetch';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { PageHeader } from '@/components/common/PageHeader';
import { ErrorState, LoadingState, Panel } from '@/components/common/ui';
import { categoryLabel } from './format';

interface Param { key: string; label: string; default: number; min: number; max: number; unit?: string }
interface Rule { key: string; name: string; category: string; description: string; params: Param[]; enabled: boolean; values: Record<string, number> }
interface Settings {
  rules: Rule[];
  priority: { factors: Array<{ key: string; label: string; description: string; default: number; weight: number }>; financialReference: number; defaultFinancialReference: number };
  note: string;
}

/** Detection thresholds and priority weights. Everyone with access can read them; changing needs operations.configure. */
export default function SettingsPage() {
  const { can } = useAuth();
  const { toast } = useToast();
  const { data, loading, error, reload, setData } = useFetch<Settings>('/operations/settings');
  const [draft, setDraft] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => setDraft(data ?? null), [data]);
  const edit = can('operations.configure');

  const save = async () => {
    if (!draft) return;
    setSaving(true);
    try {
      const { data: r } = await api.put('/operations/settings', {
        rules: Object.fromEntries(draft.rules.map((r) => [r.key, { enabled: r.enabled, params: r.values }])),
        weights: Object.fromEntries(draft.priority.factors.map((f) => [f.key, f.weight])),
        financialReference: draft.priority.financialReference,
      });
      setData(r);
      toast({ title: 'Settings saved', description: 'They apply to the next detection run.' });
    } catch (e) {
      toast({ variant: 'destructive', title: 'Not saved', description: errorMessage(e) });
    } finally {
      setSaving(false);
    }
  };
  const setRule = (key: string, change: Partial<Rule>) => setDraft((d) => d && { ...d, rules: d.rules.map((r) => (r.key === key ? { ...r, ...change } : r)) });

  return (
    <div className="mx-auto max-w-5xl">
      <Link to="/operations" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Operations</Link>
      <PageHeader
        title="Detection rules and priority"
        icon={SlidersHorizontal}
        description={data?.note ?? ''}
        actions={edit && <Button onClick={save} disabled={saving || !draft}>{saving ? 'Saving…' : 'Save changes'}</Button>}
      />
      {loading && !data ? <LoadingState /> : error ? <ErrorState message={error} onRetry={reload} /> : draft ? (
        <div className="space-y-5">
          <Panel title="Priority weights" description="Each problem’s score is the weighted mean of these factors (0–1 each). Factors without data are left out and the rest rescaled.">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {draft.priority.factors.map((f) => (
                <label key={f.key} className="text-sm">
                  <div className="font-medium">{f.label}</div>
                  <div className="mb-1 text-xs text-muted-foreground">{f.description}</div>
                  <Input type="number" min={0} max={100} value={f.weight} disabled={!edit}
                    onChange={(e) => setDraft((d) => d && { ...d, priority: { ...d.priority, factors: d.priority.factors.map((x) => (x.key === f.key ? { ...x, weight: Number(e.target.value) } : x)) } })} />
                </label>
              ))}
              <label className="text-sm">
                <div className="font-medium">₹ for a full financial score</div>
                <div className="mb-1 text-xs text-muted-foreground">Default ₹{draft.priority.defaultFinancialReference.toLocaleString('en-IN')}</div>
                <Input type="number" min={1000} value={draft.priority.financialReference} disabled={!edit}
                  onChange={(e) => setDraft((d) => d && { ...d, priority: { ...d.priority, financialReference: Number(e.target.value) } })} />
              </label>
            </div>
          </Panel>
          <Panel title="Detection rules" description="Every rule compares recorded data with a baseline, standard, target or promise. A rule only raises a problem when both its threshold and (where it applies) its statistical bar are met." bodyClassName="p-0">
            <ul className="divide-y">
              {draft.rules.map((r) => (
                <li key={r.key} className="px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-medium">{r.name} <span className="text-xs font-normal text-muted-foreground">· {categoryLabel(r.category)}</span></div>
                      <div className="text-sm text-muted-foreground">{r.description}</div>
                    </div>
                    <Switch checked={r.enabled} disabled={!edit} onCheckedChange={(v) => setRule(r.key, { enabled: v })} aria-label={`${r.name} enabled`} />
                  </div>
                  {r.params.length > 0 && (
                    <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {r.params.map((p) => (
                        <label key={p.key} className="text-xs">
                          <div className="mb-1 text-muted-foreground">{p.label} ({p.min}–{p.max}{p.unit ? ` ${p.unit}` : ''})</div>
                          <Input type="number" step="any" min={p.min} max={p.max} value={r.values[p.key]} disabled={!edit || !r.enabled}
                            onChange={(e) => setRule(r.key, { values: { ...r.values, [p.key]: Number(e.target.value) } })} />
                        </label>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      ) : null}
    </div>
  );
}
