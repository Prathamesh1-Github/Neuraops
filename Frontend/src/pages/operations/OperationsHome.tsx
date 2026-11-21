import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ClipboardList, Gauge, Layers, Radar, Repeat, Target } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFetch } from '@/hooks/useFetch';
import { useToast } from '@/hooks/use-toast';
import { date, dateTime, inr, num } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, KpiTile, LoadingState, Meter, Panel, StatusBadge } from '@/components/common/ui';
import { PriorityBadge, ProblemStatus } from './shared';
import { categoryLabel, fmtDeviation, fmtUnit } from './format';
import type { Problem } from './types';
import type { TargetRow } from './TargetsPage';

interface Overview {
  problems: {
    open: number;
    hidden: number;
    detected: number;
    validated: number;
    inProject: number;
    recurring: number;
    byLevel: Array<{ level: number; label: string; count: number }>;
    byCategory: Array<{ category: string; count: number }>;
    top: Problem[];
    lastScan: string | null;
  };
  projects: {
    total: number;
    active: number;
    byStage: Array<{ stage: string; label: string; count: number }>;
    rows: Array<{ id: string; number: string; title: string; stage: string; stageLabel: string; kpiName: string | null; unit: string | null; direction: string | null; baseline: number | null; latest: number | null; target: number | null; targetDate: string | null; hidden: boolean }>;
  };
  actions: { open: number; overdue: number; upcoming: Array<{ id: string; title: string; dueDate: string | null; status: string; overdue: boolean; project: { id: string; number: string; title: string } }> };
  benefits: { estimated: number; verified: number; verifiedProjects: number; note: string } | null;
  dataQuality: { failing: number; checks: number; issues: Array<{ id: string; title: string; severity: string; count: number }> } | null;
  targets: { window: { from: string; to: string }; set: number; met: number; missed: number; rows: TargetRow[] };
}

const PLANNING = [
  { key: 'capacity-analysis', title: 'Capacity', note: 'Machine hours needed for open orders vs available; orders at risk' },
  { key: 'material-requirements', title: 'Material requirements (MRP)', note: 'Open orders through the BOM: shortages and order-by dates' },
  { key: 'inventory-optimisation', title: 'Inventory optimisation', note: 'ABC/XYZ, safety stock, reorder point, EOQ, excess' },
  { key: 'cost-leakage', title: 'Cost leakage', note: 'Material above BOM, scrap, price variance, claims' },
];

/** Operations Intelligence dashboard: what needs attention, what is being improved, and whether it worked. */
export default function OperationsHome() {
  const { can } = useAuth();
  const { toast } = useToast();
  const { data, loading, error, reload } = useFetch<Overview>('/operations/overview');
  const [scanning, setScanning] = useState(false);

  const scan = async () => {
    setScanning(true);
    try {
      const { data: r } = await api.post('/operations/problems/scan');
      toast({ title: 'Detection finished', description: r.message });
      reload();
    } catch (e) {
      toast({ variant: 'destructive', title: 'Detection failed', description: errorMessage(e) });
    } finally {
      setScanning(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Operations Intelligence"
        icon={Target}
        description="Problems found in your ERP records by fixed, documented rules; improvement projects with baselines, targets and measured results. Every figure is calculated from recorded data."
        actions={can('operations.manage') && (
          <Button onClick={scan} disabled={scanning}><Radar className="mr-1.5 h-4 w-4" />{scanning ? 'Checking…' : 'Run detection'}</Button>
        )}
      />
      {loading && !data ? <LoadingState /> : error ? <ErrorState message={error} onRetry={reload} /> : data ? (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiTile
              label="Open problems"
              value={num(data.problems.open)}
              icon={AlertTriangle}
              to="/operations/problems"
              footer={`${data.problems.detected} to review · ${data.problems.validated} validated · ${data.problems.inProject} in projects`}
            />
            <KpiTile
              label="Critical or high"
              value={num(data.problems.byLevel.filter((l) => l.level <= 2).reduce((s, l) => s + l.count, 0))}
              icon={Gauge}
              to="/operations/problems"
              footer={`${data.problems.recurring} recurring`}
            />
            <KpiTile label="Active projects" value={num(data.projects.active)} icon={Layers} to="/operations/projects" footer={`${data.projects.total} in the register`} />
            <KpiTile
              label="Open actions"
              value={num(data.actions.open)}
              icon={ClipboardList}
              to="/operations/projects"
              footer={data.actions.overdue ? `${data.actions.overdue} overdue` : 'None overdue'}
            />
          </div>

          <div className="grid gap-5 xl:grid-cols-3">
            <Panel
              className="xl:col-span-2"
              title="Problems needing attention"
              description={data.problems.lastScan ? `Highest priority first · last detected ${dateTime(data.problems.lastScan)}` : 'Run detection to check the current data'}
              actions={<Button variant="outline" size="sm" asChild><Link to="/operations/problems">All problems</Link></Button>}
              bodyClassName="p-0"
            >
              {data.problems.top.length ? (
                <ul className="divide-y">
                  {data.problems.top.map((p) => (
                    <li key={p.id}>
                      <Link to={`/operations/problems/${p.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-muted/40">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{p.title}</span>
                            <ProblemStatus status={p.status} />
                          </div>
                          <div className="text-xs text-muted-foreground">{p.number} · {categoryLabel(p.category)} · {p.scopeLabel} · {p.confidence} confidence</div>
                        </div>
                        <div className="text-right text-sm tabular-nums">
                          {p.deviation !== null && <div>{fmtDeviation(p.deviation, p.unit)}</div>}
                          {p.impact && 'value' in p.impact && <div className="text-xs text-muted-foreground">{fmtUnit(p.impact.value, p.impact.unit)} · {p.impact.basis}</div>}
                        </div>
                        <PriorityBadge level={p.priority.level} label={p.priority.label} />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState icon={Radar} title="No open problems" description={can('operations.manage') ? 'Run detection to check the latest production, stock and delivery records.' : 'Nothing has been detected yet.'} />
              )}
              {data.problems.hidden > 0 && <p className="border-t px-4 py-2 text-xs text-muted-foreground">{data.problems.hidden} problem(s) use data from modules your role cannot view.</p>}
            </Panel>

            <div className="space-y-5">
              <Panel title="Open problems by area">
                {data.problems.byCategory.length ? (
                  <ul className="space-y-2 text-sm">
                    {data.problems.byCategory.map((c) => (
                      <li key={c.category}>
                        <div className="mb-1 flex justify-between"><span>{categoryLabel(c.category)}</span><span className="tabular-nums text-muted-foreground">{c.count}</span></div>
                        <Meter value={c.count} max={Math.max(...data.problems.byCategory.map((x) => x.count))} />
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-muted-foreground">None.</p>}
              </Panel>
              {data.benefits && (
                <Panel title="Improvement benefits" description={data.benefits.note}>
                  <div className="grid grid-cols-2 gap-3">
                    <div><div className="text-xs text-muted-foreground">Verified</div><div className="figure text-xl">{inr(data.benefits.verified)}</div><div className="text-xs text-muted-foreground">{data.benefits.verifiedProjects} project(s)</div></div>
                    <div><div className="text-xs text-muted-foreground">Estimated</div><div className="figure text-xl text-muted-foreground">{inr(data.benefits.estimated)}</div><div className="text-xs text-muted-foreground">not verified</div></div>
                  </div>
                </Panel>
              )}
            </div>
          </div>

          <div className="grid gap-5 xl:grid-cols-3">
            <Panel
              className="xl:col-span-2"
              title="Active improvement projects"
              description="Baseline → latest measurement → target, measured with the same calculation as the reports"
              actions={<Button variant="outline" size="sm" asChild><Link to="/operations/projects">Register</Link></Button>}
              bodyClassName="p-0"
            >
              {data.projects.rows.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="border-b text-left text-xs text-muted-foreground">
                      <tr><th className="px-4 py-2 font-medium">Project</th><th className="px-4 py-2 font-medium">Stage</th><th className="px-4 py-2 font-medium">KPI</th><th className="px-4 py-2 text-right font-medium">Baseline</th><th className="px-4 py-2 text-right font-medium">Latest</th><th className="px-4 py-2 text-right font-medium">Target</th></tr>
                    </thead>
                    <tbody className="divide-y">
                      {data.projects.rows.map((r) => (
                        <tr key={r.id} className="hover:bg-muted/40">
                          <td className="px-4 py-2"><Link to={`/operations/projects/${r.id}`} className="font-medium text-primary hover:underline">{r.number}</Link> <span>{r.title}</span></td>
                          <td className="px-4 py-2"><StatusBadge status={r.stageLabel} tone="info" /></td>
                          <td className="px-4 py-2 text-muted-foreground">{r.kpiName ?? '—'}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{r.hidden ? '—' : fmtUnit(r.baseline, r.unit)}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{r.hidden ? '—' : fmtUnit(r.latest, r.unit)}</td>
                          <td className="px-4 py-2 text-right tabular-nums">{r.hidden ? '—' : fmtUnit(r.target, r.unit)}{r.targetDate && <div className="text-xs text-muted-foreground">by {date(r.targetDate)}</div>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <EmptyState icon={Layers} title="No active projects" description="Validate a problem, then start an improvement project from it." />}
            </Panel>

            <div className="space-y-5">
              <Panel title="Actions due">
                {data.actions.upcoming.length ? (
                  <ul className="space-y-2 text-sm">
                    {data.actions.upcoming.map((a) => (
                      <li key={a.id} className="flex items-start justify-between gap-2">
                        <div className="min-w-0"><div className="truncate">{a.title}</div><Link to={`/operations/projects/${a.project.id}`} className="text-xs text-primary hover:underline">{a.project.number}</Link></div>
                        <span className={a.overdue ? 'text-xs font-medium text-destructive' : 'text-xs text-muted-foreground'}>{a.dueDate ? date(a.dueDate) : 'No date'}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-muted-foreground">No open actions.</p>}
              </Panel>
              {data.dataQuality && (
                <Panel
                  title="Data quality warnings"
                  description={`${data.dataQuality.failing} of ${data.dataQuality.checks} checks found issues (last 30 days)`}
                  actions={<Button variant="ghost" size="sm" asChild><Link to="/reports/data-quality">Details</Link></Button>}
                >
                  {data.dataQuality.issues.length ? (
                    <ul className="space-y-1.5 text-sm">
                      {data.dataQuality.issues.map((i) => (
                        <li key={i.id} className="flex justify-between gap-2"><span className="min-w-0 truncate">{i.title}</span><span className="tabular-nums text-muted-foreground">{num(i.count)}</span></li>
                      ))}
                    </ul>
                  ) : <p className="text-sm text-muted-foreground">All checks pass.</p>}
                </Panel>
              )}
              <Panel
                title="KPI targets"
                description={data.targets.set ? `${data.targets.met} on target · ${data.targets.missed} off target (last 30 days)` : 'No company targets set yet'}
                actions={<Button variant="ghost" size="sm" asChild><Link to="/operations/targets">{data.targets.set ? 'All' : 'Set targets'}</Link></Button>}
              >
                {data.targets.rows.length ? (
                  <ul className="space-y-1.5 text-sm">
                    {data.targets.rows.map((t) => (
                      <li key={t.id} className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate">{t.kpiName} <span className="text-muted-foreground">· {t.label}</span></span>
                        <span className={t.met === false ? 'tabular-nums font-medium text-destructive' : 'tabular-nums text-muted-foreground'}>{fmtUnit(t.value, t.unit)} / {fmtUnit(t.target, t.unit)}</span>
                      </li>
                    ))}
                  </ul>
                ) : <p className="text-sm text-muted-foreground">Targets make “off target” visible here and in detection.</p>}
              </Panel>
              <Panel title="Planning" description="Reports on the open order book and stock (same calculations as detection)">
                <ul className="space-y-2 text-sm">
                  {PLANNING.map((r) => (
                    <li key={r.key}><Link to={`/reports/${r.key}`} className="font-medium text-primary hover:underline">{r.title}</Link><div className="text-xs text-muted-foreground">{r.note}</div></li>
                  ))}
                </ul>
              </Panel>
              <div className="flex flex-wrap gap-2 text-sm">
                <Button variant="outline" size="sm" asChild><Link to="/operations/pareto">Pareto</Link></Button>
                <Button variant="outline" size="sm" asChild><Link to="/operations/frameworks">Framework readiness</Link></Button>
                <Button variant="outline" size="sm" asChild><Link to="/operations/settings"><Repeat className="mr-1 h-3.5 w-3.5" />Detection rules</Link></Button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
