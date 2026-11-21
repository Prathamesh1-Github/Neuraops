import { useId, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Wrench } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFetch } from '@/hooks/useFetch';
import { useToast } from '@/hooks/use-toast';
import { date, dateTime, today } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PageHeader } from '@/components/common/PageHeader';
import { DetailList, ErrorState, LoadingState, Panel, StatusBadge } from '@/components/common/ui';
import { Field } from '@/components/form/fields';
import { JOB_STATUS, JOB_TYPE, MACHINE_STATUS, type MaintenanceJob } from './maintenanceTypes';

type Step = { action: 'plan' | 'start' | 'complete' | 'approve' | 'reject' | 'cancel' | 'release'; label: string; field?: 'plannedDate' | 'workDone' | 'note' | 'inspection'; required?: boolean; help: string };

const STEPS: Record<string, Step> = {
  plan: { action: 'plan', label: 'Plan', field: 'plannedDate', required: true, help: 'When the work will be done.' },
  start: { action: 'start', label: 'Start work', help: 'Records the start time.' },
  complete: { action: 'complete', label: 'Complete', field: 'workDone', required: true, help: 'Describe the work done. A Production Manager then approves it.' },
  approve: { action: 'approve', label: 'Approve', field: 'note', help: 'Sets the machine’s last-maintenance date (and, for preventive work with an interval, the next date). It does not declare the machine running.' },
  reject: { action: 'reject', label: 'Send back', field: 'note', required: true, help: 'Returns the job to maintenance with your reason.' },
  cancel: { action: 'cancel', label: 'Cancel job', field: 'note', required: true, help: 'The job is kept with your reason.' },
  release: { action: 'release', label: 'Release machine', field: 'inspection', required: true, help: 'Record the inspection done. This sets the machine to Running.' },
};

export default function MaintenanceJobPage() {
  const { id } = useParams();
  const { can } = useAuth();
  const { toast } = useToast();
  const uid = useId();
  const { data: j, loading, error, reload, setData } = useFetch<MaintenanceJob>(`/maintenance/jobs/${id}`);
  const [step, setStep] = useState<Step | null>(null);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  if (loading && !j) return <LoadingState />;
  if (error || !j) return <ErrorState message={error ?? 'Job not found'} onRetry={reload} className="mx-auto mt-10 max-w-lg" />;

  const manage = can('maintenance.manage');
  const approve = can('maintenance.approve');
  const available: Step[] = [
    ...(manage && j.status === 'reported' ? [STEPS.plan] : []),
    ...(manage && (j.status === 'reported' || j.status === 'planned') ? [STEPS.start] : []),
    ...(manage && j.status === 'in_progress' ? [STEPS.complete] : []),
    ...(approve && j.status === 'completed' ? [STEPS.approve, STEPS.reject] : []),
    ...(approve && j.status === 'approved' && !j.releasedAt ? [STEPS.release] : []),
    ...(manage && ['reported', 'planned', 'in_progress'].includes(j.status) ? [STEPS.cancel] : []),
  ];
  const open = (s: Step) => {
    setValue(s.field === 'plannedDate' ? today() : '');
    if (!s.field) return run(s, '');
    setStep(s);
  };
  const run = async (s: Step, v: string) => {
    setBusy(true);
    try {
      const path = `/maintenance/jobs/${j.id}/${s.action}`;
      const body = s.field ? { [s.field]: v } : {};
      const { data } = await api.post<MaintenanceJob>(path, body);
      setData(data);
      setStep(null);
      toast({ title: s.label });
    } catch (e) {
      toast({ variant: 'destructive', title: 'Not saved', description: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl">
      <Link to="/maintenance" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Maintenance</Link>
      <PageHeader title={`${j.number} · ${j.title}`} icon={Wrench} description={`${JOB_TYPE[j.type]} on ${j.machineId}${j.machineName ? ` (${j.machineName})` : ''} · reported by ${j.reportedBy ?? '—'} on ${dateTime(j.reportedAt)}`} />
      <div className="mb-5 flex flex-wrap items-center gap-2">
        <StatusBadge status={JOB_STATUS[j.status].label} tone={JOB_STATUS[j.status].tone} />
        {j.machineStatus && <span className="text-sm text-muted-foreground">Machine: {MACHINE_STATUS[j.machineStatus] ?? j.machineStatus}</span>}
        {available.map((s) => <Button key={s.action} size="sm" variant={s.action === 'approve' || s.action === 'release' ? 'default' : 'outline'} disabled={busy} onClick={() => open(s)}>{s.label}</Button>)}
      </div>
      {j.awaitingRelease && <p className="mb-4 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">The work is approved, but the machine is not running until it is released after an inspection.</p>}
      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Problem"><p className="whitespace-pre-line text-sm">{j.description ?? j.title}</p></Panel>
        <Panel title="Progress">
          <DetailList items={[
            ['Planned', j.plannedDate ? date(j.plannedDate) : '—'],
            ['Started', j.startedAt ? dateTime(j.startedAt) : '—'],
            ['Completed', j.completedAt ? `${dateTime(j.completedAt)} · ${j.completedBy}` : '—'],
            ['Work done', j.workDone ?? '—'],
            ['Approved', j.approvedAt ? `${dateTime(j.approvedAt)} · ${j.approvedBy}${j.approvalNote ? ` — ${j.approvalNote}` : ''}` : '—'],
            ['Machine dates set', j.setLastMaintenance ? `last ${date(j.setLastMaintenance)}${j.setNextMaintenance ? ` · next ${date(j.setNextMaintenance)}` : ' · next unchanged'}` : '—'],
            ['Released', j.releasedAt ? `${dateTime(j.releasedAt)} · ${j.releasedBy} — ${j.releaseNote}` : '—'],
            ...(j.cancelReason ? [['Cancelled because', j.cancelReason] as [string, string]] : []),
          ]} />
        </Panel>
      </div>

      <Dialog open={step !== null} onOpenChange={(o) => !o && !busy && setStep(null)}>
        <DialogContent className="sm:max-w-md">
          {step && (
            <>
              <DialogHeader><DialogTitle>{step.label}</DialogTitle><DialogDescription>{step.help}</DialogDescription></DialogHeader>
              {step.field === 'plannedDate'
                ? <Field label="Planned date" required htmlFor={`${uid}-v`}><Input id={`${uid}-v`} type="date" value={value} onChange={(e) => setValue(e.target.value)} /></Field>
                : <Field label={step.field === 'workDone' ? 'Work done' : step.field === 'inspection' ? 'Inspection' : 'Note'} required={step.required} htmlFor={`${uid}-v`}><Textarea id={`${uid}-v`} value={value} onChange={(e) => setValue(e.target.value)} rows={3} /></Field>}
              <DialogFooter>
                <Button variant="outline" onClick={() => setStep(null)} disabled={busy}>Cancel</Button>
                <Button disabled={busy || (!!step.required && !value.trim())} onClick={() => run(step, value)}>{busy ? 'Saving…' : step.label}</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
