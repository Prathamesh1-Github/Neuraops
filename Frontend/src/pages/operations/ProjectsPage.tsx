import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Layers, Plus } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFetch } from '@/hooks/useFetch';
import { useToast } from '@/hooks/use-toast';
import { date, inr } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, LoadingState, StatusBadge } from '@/components/common/ui';
import { Field } from '@/components/form/fields';
import { fmtUnit, METHODOLOGY_LABELS } from './format';
import type { MeasureDef, Person, ProjectRow } from './types';

export default function ProjectsPage() {
  const { can } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [stage, setStage] = useState('active');
  const stageQ = stage === 'active'
    ? '?stage=identified,baseline,target,investigation,plan,approved,implementation,measurement,evaluation,standardised,monitoring'
    : stage === 'all' ? '' : `?stage=${stage}`;
  const { data, loading, error, reload } = useFetch<{ items: ProjectRow[] }>(`/operations/projects${stageQ}`);
  const [creating, setCreating] = useState(false);

  return (
    <div>
      <Link to="/operations" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Operations</Link>
      <PageHeader
        title="Continuous improvement register"
        icon={Layers}
        description="Every improvement project, whatever its method (PDCA, DMAIC, A3): problem, baseline, target, actions, measured result, decision and standard."
        actions={
          <div className="flex flex-wrap gap-2">
            <Select value={stage} onValueChange={setStage}>
              <SelectTrigger className="h-9 w-[150px]" aria-label="Stage"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="closed">Closed</SelectItem>
                <SelectItem value="cancelled">Cancelled</SelectItem>
                <SelectItem value="all">All</SelectItem>
              </SelectContent>
            </Select>
            {can('operations.manage') && <Button onClick={() => setCreating(true)}><Plus className="mr-1.5 h-4 w-4" />New project</Button>}
          </div>
        }
      />
      {loading && !data ? <LoadingState /> : error ? <ErrorState message={error} onRetry={reload} /> : data ? (
        data.items.length ? (
          <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
            <table className="w-full text-sm">
              <thead className="border-b text-left text-xs text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">Project</th>
                  <th className="px-4 py-2 font-medium">Stage</th>
                  <th className="px-4 py-2 font-medium">KPI</th>
                  <th className="px-4 py-2 text-right font-medium">Baseline</th>
                  <th className="px-4 py-2 text-right font-medium">Latest</th>
                  <th className="px-4 py-2 text-right font-medium">Target</th>
                  <th className="px-4 py-2 font-medium">Owner</th>
                  <th className="px-4 py-2 text-right font-medium">Benefit</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.items.map((r) => (
                  <tr key={r.id} className="align-top hover:bg-muted/40">
                    <td className="px-4 py-2.5">
                      <Link to={`/operations/projects/${r.id}`} className="font-medium text-primary hover:underline">{r.number} · {r.title}</Link>
                      <div className="text-xs text-muted-foreground">{METHODOLOGY_LABELS[r.methodology]} · {r.methodology === 'dmaic' ? r.dmaic : r.pdca}{r.openActions ? ` · ${r.openActions} open action(s)` : ''}</div>
                    </td>
                    <td className="px-4 py-2.5"><StatusBadge status={r.stageLabel} tone={r.stage === 'closed' ? 'good' : r.stage === 'cancelled' ? 'muted' : 'info'} /></td>
                    <td className="px-4 py-2.5 text-muted-foreground">{r.kpiName ?? '—'}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{fmtUnit(r.baseline, r.unit)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{fmtUnit(r.latest, r.unit)}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{fmtUnit(r.target, r.unit)}{r.targetDate && <div className="text-xs text-muted-foreground">by {date(r.targetDate)}</div>}</td>
                    <td className="px-4 py-2.5">{r.owner?.name ?? '—'}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">
                      {r.verifiedBenefit !== null ? <span>{inr(r.verifiedBenefit)} <span className="text-xs text-success">verified</span></span>
                        : r.estimatedBenefit !== null ? <span className="text-muted-foreground">{inr(r.estimatedBenefit)} <span className="text-xs">est.</span></span> : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState icon={Layers} title="No projects here" description="Start one from a validated problem, or create one by hand." />
      ) : null}
      {creating && <NewProjectDialog onClose={() => setCreating(false)} onCreated={(id) => navigate(`/operations/projects/${id}`)} toastError={(m) => toast({ variant: 'destructive', title: 'Not created', description: m })} />}
    </div>
  );
}

function NewProjectDialog({ onClose, onCreated, toastError }: { onClose: () => void; onCreated: (id: string) => void; toastError: (m: string) => void }) {
  const measures = useFetch<{ measures: MeasureDef[] }>('/operations/measures');
  const people = useFetch<{ people: Person[] }>('/operations/people');
  const [f, setF] = useState({ title: '', problemStatement: '', methodology: 'pdca', kpiId: 'none', machineCode: '', ownerUserId: 'none' });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  const kpi = measures.data?.measures.find((m) => m.kpiId === f.kpiId);

  const save = async () => {
    setBusy(true);
    try {
      const { data } = await api.post('/operations/projects', {
        title: f.title,
        problemStatement: f.problemStatement,
        methodology: f.methodology,
        ...(f.kpiId !== 'none' ? { kpiId: f.kpiId } : {}),
        ...(f.machineCode.trim() ? { machineCode: f.machineCode.trim() } : {}),
        ...(f.ownerUserId !== 'none' ? { ownerUserId: f.ownerUserId } : {}),
      });
      onCreated(data.id);
    } catch (e) {
      toastError(errorMessage(e));
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>New improvement project</DialogTitle>
          <DialogDescription>For a problem found outside detection. Projects started from a detected problem get their scope, KPI and frameworks filled in.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Field label="Title" required><Input value={f.title} onChange={(e) => set('title')(e.target.value)} maxLength={200} /></Field>
          <Field label="Problem statement" hint="What is wrong, where, since when, and how big"><Textarea value={f.problemStatement} onChange={(e) => set('problemStatement')(e.target.value)} rows={3} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Method">
              <Select value={f.methodology} onValueChange={set('methodology')}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{Object.entries(METHODOLOGY_LABELS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field label="Owner">
              <Select value={f.ownerUserId} onValueChange={set('ownerUserId')}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Not set</SelectItem>
                  {people.data?.people.map((p) => <SelectItem key={p.userId} value={p.userId}>{p.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <Field label="KPI to improve" hint="Measured with the same calculation as the reports">
            <Select value={f.kpiId} onValueChange={set('kpiId')}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">No KPI (qualitative project)</SelectItem>
                {measures.data?.measures.filter((m) => m.canMeasure).map((m) => <SelectItem key={m.kpiId} value={m.kpiId}>{m.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          {kpi?.dims.includes('machine') && (
            <Field label="Machine code (optional)" hint="Limit the KPI to one machine"><Input value={f.machineCode} onChange={(e) => set('machineCode')(e.target.value)} maxLength={60} /></Field>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={save} disabled={busy || !f.title.trim()}>{busy ? 'Creating…' : 'Create'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
