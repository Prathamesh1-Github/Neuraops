import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Crosshair, Plus } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFetch } from '@/hooks/useFetch';
import { useToast } from '@/hooks/use-toast';
import { date, dateTime } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, LoadingState, StatusBadge } from '@/components/common/ui';
import { Field } from '@/components/form/fields';
import { fmtUnit } from './format';
import type { MeasureDef } from './types';

export interface TargetRow {
  id: string;
  kpiId: string;
  kpiName: string;
  unit: string | null;
  direction: string | null;
  scope: Record<string, string>;
  label: string;
  target: number;
  value: number | null;
  met: boolean | null;
  hidden: boolean;
  reason: string;
  setBy: string | null;
  setAt: string;
  changes: number;
}

/** Company KPI targets. Each change is a new history row (never overwritten) with a reason. */
export default function TargetsPage() {
  const { can } = useAuth();
  const { toast } = useToast();
  const { data, loading, error, reload, setData } = useFetch<{ window: { from: string; to: string }; targets: TargetRow[] }>('/operations/targets');
  const measures = useFetch<{ measures: MeasureDef[] }>('/operations/measures');
  const [form, setForm] = useState<{ kpiId: string; machineCode: string; target: string; reason: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const configure = can('operations.configure');

  const save = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      const { data: r } = await api.post('/operations/targets', body);
      setData(r);
      setForm(null);
      toast({ title: 'Target saved', description: 'Detection compares the KPI with it from the next run.' });
    } catch (e) {
      toast({ variant: 'destructive', title: 'Not saved', description: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  const kpi = measures.data?.measures.find((m) => m.kpiId === form?.kpiId);

  return (
    <div className="mx-auto max-w-6xl">
      <Link to="/operations" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Operations</Link>
      <PageHeader
        title="KPI targets"
        icon={Crosshair}
        description="The company’s own targets. The current value is the last 30 days, measured with the same calculation as the reports. Changing a target adds to its history; earlier targets are kept."
        actions={configure && <Button onClick={() => setForm({ kpiId: '', machineCode: '', target: '', reason: '' })}><Plus className="mr-1.5 h-4 w-4" />Set a target</Button>}
      />
      {loading && !data ? <LoadingState /> : error ? <ErrorState message={error} onRetry={reload} /> : data ? (
        data.targets.length ? (
          <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
            <table className="w-full text-sm">
              <thead className="border-b text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">KPI</th>
                  <th className="px-4 py-2 font-medium">Scope</th>
                  <th className="px-4 py-2 text-right font-medium">Target</th>
                  <th className="px-4 py-2 text-right font-medium">Last 30 days</th>
                  <th className="px-4 py-2 font-medium">Status</th>
                  <th className="px-4 py-2 font-medium">Set by</th>
                  {configure && <th className="px-4 py-2" />}
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.targets.map((t) => (
                  <tr key={t.id} className="align-top">
                    <td className="px-4 py-2.5 font-medium">{t.kpiName}<div className="text-xs font-normal text-muted-foreground">{t.direction === 'lower-better' ? 'Lower is better' : 'Higher is better'}</div></td>
                    <td className="px-4 py-2.5">{t.label}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{fmtUnit(t.target, t.unit)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{t.hidden ? 'Hidden' : fmtUnit(t.value, t.unit)}</td>
                    <td className="px-4 py-2.5">{t.met === null ? <StatusBadge status="No data" tone="muted" /> : <StatusBadge status={t.met ? 'On target' : 'Off target'} tone={t.met ? 'good' : 'bad'} />}</td>
                    <td className="px-4 py-2.5 text-xs text-muted-foreground">{t.setBy} · {dateTime(t.setAt)}<div>{t.reason}</div>{t.changes > 1 && <div>{t.changes - 1} earlier value(s) kept</div>}</td>
                    {configure && (
                      <td className="px-4 py-2.5 text-right">
                        <Button variant="ghost" size="sm" onClick={() => setForm({ kpiId: t.kpiId, machineCode: t.scope.machine ?? '', target: String(t.target), reason: '' })}>Change</Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t px-4 py-2 text-xs text-muted-foreground">Values for {date(data.window.from)} – {date(data.window.to)}.</p>
          </div>
        ) : <EmptyState icon={Crosshair} title="No targets yet" description="Set targets for the KPIs that matter (OEE, scrap rate, downtime share, on-time delivery). Detection then raises a problem when a KPI is off target." />
      ) : null}

      <Dialog open={form !== null} onOpenChange={(o) => !o && !busy && setForm(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Set a KPI target</DialogTitle>
            <DialogDescription>Leave the target empty and save to remove it. The reason is kept in the history and the audit log.</DialogDescription>
          </DialogHeader>
          {form && (
            <div className="space-y-4">
              <Field label="KPI" required>
                <Select value={form.kpiId} onValueChange={(v) => setForm({ ...form, kpiId: v })}>
                  <SelectTrigger><SelectValue placeholder="Choose a KPI" /></SelectTrigger>
                  <SelectContent>{measures.data?.measures.filter((m) => m.canMeasure).map((m) => <SelectItem key={m.kpiId} value={m.kpiId}>{m.name} ({m.unit})</SelectItem>)}</SelectContent>
                </Select>
              </Field>
              {kpi?.dims.includes('machine') && (
                <Field label="Machine code" hint="Empty: the whole company"><Input value={form.machineCode} onChange={(e) => setForm({ ...form, machineCode: e.target.value })} maxLength={60} /></Field>
              )}
              <Field label={`Target${kpi ? ` (${kpi.unit}, ${kpi.direction === 'lower-better' ? 'at most' : 'at least'})` : ''}`}>
                <Input type="number" step="any" value={form.target} onChange={(e) => setForm({ ...form, target: e.target.value })} />
              </Field>
              <Field label="Reason" required><Textarea value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} rows={2} /></Field>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)} disabled={busy}>Cancel</Button>
            <Button
              disabled={busy || !form?.kpiId || !form?.reason.trim()}
              onClick={() => form && save({
                kpiId: form.kpiId,
                ...(form.machineCode.trim() ? { machineCode: form.machineCode.trim() } : {}),
                target: form.target.trim() === '' ? null : Number(form.target),
                reason: form.reason.trim(),
              })}
            >{busy ? 'Saving…' : 'Save'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
