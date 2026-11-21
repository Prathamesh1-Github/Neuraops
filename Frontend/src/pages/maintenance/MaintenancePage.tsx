import { useId, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, Wrench } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFetch } from '@/hooks/useFetch';
import { useToast } from '@/hooks/use-toast';
import { date, dateTime } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, LoadingState, StatusBadge } from '@/components/common/ui';
import { Field, PlainSelect } from '@/components/form/fields';
import type { Machine } from '@/types';
import { JOB_STATUS, JOB_TYPE, MACHINE_STATUS, type JobType, type MachineSummary, type MaintenanceJob } from './maintenanceTypes';

const OPEN = 'reported,planned,in_progress,completed';

/** Maintenance (owner decision D10): reports from the floor, jobs, approval and release, per-machine view. */
export default function MaintenancePage() {
  const { can } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const uid = useId();
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const jobs = useFetch<{ items: MaintenanceJob[] }>(`/maintenance/jobs${filter === 'open' ? `?status=${OPEN}` : ''}`);
  const summary = useFetch<{ machines: MachineSummary[]; windowDays: number }>('/maintenance/summary');
  const machines = useFetch<Machine[]>(can('machines.view') ? '/machine' : null, (r) => r.machines);
  const [draft, setDraft] = useState<{ machineId: string; type: JobType; title: string; description: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const manage = can('maintenance.manage');
  const types: JobType[] = manage ? ['breakdown', 'request', 'preventive', 'inspection'] : ['breakdown', 'request'];

  const save = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const { data } = await api.post<MaintenanceJob>('/maintenance/jobs', { ...draft, description: draft.description || undefined });
      toast({ title: `${data.number} recorded` });
      navigate(`/maintenance/${data.id}`);
    } catch (e) {
      toast({ variant: 'destructive', title: 'Not saved', description: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  const awaitingApproval = (jobs.data?.items ?? []).filter((j) => j.status === 'completed').length;
  const awaitingRelease = (jobs.data?.items ?? []).filter((j) => j.awaitingRelease).length;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Maintenance"
        icon={Wrench}
        description="Problems reported from the floor and maintenance jobs. Completed work is approved by a Production Manager, which updates the machine's maintenance dates; a machine is declared running again only when it is released after an inspection."
        actions={can('maintenance.create') && <Button onClick={() => setDraft({ machineId: '', type: 'breakdown', title: '', description: '' })}><Plus className="mr-1.5 h-4 w-4" />{manage ? 'New job' : 'Report a problem'}</Button>}
      />
      {(awaitingApproval > 0 || awaitingRelease > 0) && (
        <div className="mb-4 flex flex-wrap gap-2 text-sm">
          {awaitingApproval > 0 && <StatusBadge status={`${awaitingApproval} awaiting approval`} tone="warn" />}
          {awaitingRelease > 0 && <StatusBadge status={`${awaitingRelease} approved, machine not released`} tone="warn" />}
        </div>
      )}
      <Tabs defaultValue="jobs">
        <TabsList><TabsTrigger value="jobs">Jobs</TabsTrigger><TabsTrigger value="machines">By machine</TabsTrigger></TabsList>
        <TabsContent value="jobs" className="mt-4">
          <div className="mb-3"><PlainSelect value={filter} onChange={(v) => setFilter(v as 'open' | 'all')} options={[{ value: 'open', label: 'Open jobs' }, { value: 'all', label: 'All jobs' }]} className="h-9 w-[160px]" /></div>
          {jobs.loading && !jobs.data ? <LoadingState /> : jobs.error ? <ErrorState message={jobs.error} onRetry={jobs.reload} /> : jobs.data?.items.length ? (
            <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
              <table className="w-full text-sm">
                <thead className="border-b text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium">Job</th><th className="px-4 py-2 font-medium">Machine</th><th className="px-4 py-2 font-medium">Type</th><th className="px-4 py-2 font-medium">Reported</th><th className="px-4 py-2 font-medium">Status</th></tr></thead>
                <tbody className="divide-y">
                  {jobs.data.items.map((j) => (
                    <tr key={j.id} className="align-top hover:bg-muted/30">
                      <td className="px-4 py-2.5"><Link to={`/maintenance/${j.id}`} className="font-medium text-primary hover:underline">{j.number}</Link> {j.title}</td>
                      <td className="px-4 py-2.5">{j.machineId}<div className="text-xs text-muted-foreground">{j.machineName}</div></td>
                      <td className="px-4 py-2.5">{JOB_TYPE[j.type]}</td>
                      <td className="px-4 py-2.5 text-xs text-muted-foreground">{dateTime(j.reportedAt)}<div>{j.reportedBy}</div></td>
                      <td className="px-4 py-2.5"><StatusBadge status={JOB_STATUS[j.status].label} tone={JOB_STATUS[j.status].tone} />{j.awaitingRelease && <div className="mt-1 text-xs text-warning">Machine not released</div>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <EmptyState icon={Wrench} title={filter === 'open' ? 'No open jobs' : 'No jobs yet'} description="Breakdowns and requests reported from the floor appear here." />}
        </TabsContent>
        <TabsContent value="machines" className="mt-4">
          {summary.loading && !summary.data ? <LoadingState /> : summary.error ? <ErrorState message={summary.error} onRetry={summary.reload} /> : summary.data ? (
            <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
              <table className="w-full text-sm">
                <thead className="border-b text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium">Machine</th><th className="px-4 py-2 font-medium">Status</th><th className="px-4 py-2 font-medium">Last / next maintenance</th><th className="px-4 py-2 text-right font-medium">Open jobs</th><th className="px-4 py-2 text-right font-medium">Breakdowns</th><th className="px-4 py-2 text-right font-medium">MTBF measured (declared)</th><th className="px-4 py-2 text-right font-medium">MTTR measured (declared)</th></tr></thead>
                <tbody className="divide-y">
                  {summary.data.machines.map((m) => (
                    <tr key={m.machineId}>
                      <td className="px-4 py-2.5">{m.machineId}<div className="text-xs text-muted-foreground">{m.machineName}</div></td>
                      <td className="px-4 py-2.5">{MACHINE_STATUS[m.status] ?? m.status}</td>
                      <td className="px-4 py-2.5 text-xs">{m.lastMaintenanceDate ? date(m.lastMaintenanceDate) : '—'} / <span className={m.overdue ? 'font-semibold text-destructive' : undefined}>{m.nextScheduledMaintenanceDate ? date(m.nextScheduledMaintenanceDate) : '—'}{m.overdue ? ' (overdue)' : ''}</span><div className="text-muted-foreground">{m.maintenanceIntervalDays ? `every ${m.maintenanceIntervalDays} days` : 'no interval set'}</div></td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{m.openJobs}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{m.measured.breakdowns}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{m.measured.mtbfHours ?? '—'} h <span className="text-muted-foreground">({m.declared.mtbfHours ?? '—'})</span></td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{m.measured.mttrHours ?? '—'} h <span className="text-muted-foreground">({m.declared.mttrHours ?? '—'})</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="border-t px-4 py-2 text-xs text-muted-foreground">Measured over the last {summary.data.windowDays} days from breakdown jobs (MTBF needs at least two). Declared values are those typed on the machine master.</p>
            </div>
          ) : null}
        </TabsContent>
      </Tabs>

      <Dialog open={draft !== null} onOpenChange={(o) => !o && !busy && setDraft(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>{manage ? 'New maintenance job' : 'Report a machine problem'}</DialogTitle><DialogDescription>Maintenance is notified through the open jobs list.</DialogDescription></DialogHeader>
          {draft && (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Machine" required><PlainSelect value={draft.machineId} onChange={(v) => setDraft({ ...draft, machineId: v })} options={(machines.data ?? []).map((m) => ({ value: m.machineId, label: `${m.machineId} · ${m.machineName}` }))} placeholder="Choose" /></Field>
                <Field label="Type"><PlainSelect value={draft.type} onChange={(v) => setDraft({ ...draft, type: v as JobType })} options={types.map((x) => ({ value: x, label: JOB_TYPE[x] }))} /></Field>
              </div>
              <Field label="What is wrong / what is needed" required htmlFor={`${uid}-title`}><Input id={`${uid}-title`} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></Field>
              <Field label="Details" htmlFor={`${uid}-desc`}><Textarea id={`${uid}-desc`} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} rows={3} /></Field>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)} disabled={busy}>Cancel</Button>
            <Button onClick={save} disabled={busy || !draft?.machineId || !draft?.title.trim()}>{busy ? 'Saving…' : 'Save'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
