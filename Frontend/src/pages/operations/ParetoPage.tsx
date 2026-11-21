import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, BarChart3 } from 'lucide-react';
import { useFetch } from '@/hooks/useFetch';
import { date, toInputDate, today } from '@/lib/format';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { PageHeader } from '@/components/common/PageHeader';
import { ErrorState, LoadingState, Panel, StatusBadge } from '@/components/common/ui';
import { ReportChart } from '@/pages/intelligence/ReportChart';
import type { ChartSection, Unit } from '@/pages/intelligence/types';
import { SectionLabel } from './shared';
import { fmtUnit } from './format';

interface MeasureInfo { key: string; label: string; unit: string; dims: string[]; canOpen: boolean; financial: boolean }
interface Result {
  measure: { key: string; label: string; unit: string };
  by: string;
  period: { from: string; to: string };
  comparison: { from: string; to: string; label: string } | null;
  total: number;
  previousTotal: number | null;
  items: Array<{ key: string; label: string; value: number; share: number; cumulativeShare: number; abcClass: 'A' | 'B' | 'C'; previous: number | null }>;
  summary: string;
  method: string[];
  limits: string[];
}

const addDaysInput = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00`);
  d.setDate(d.getDate() + n);
  return toInputDate(d);
};

const DIM_LABEL: Record<string, string> = { machine: 'Machine', product: 'Product', shift: 'Shift', material: 'Material', customer: 'Customer', reason: 'Reason', loss: 'Loss type', defect: 'Defect type', category: 'Defect category', planned: 'Planned / unplanned' };
const dimLabel = (d: string) => DIM_LABEL[d] ?? d;
const PERIODS = { '30': 'Last 30 days', '90': 'Last 90 days', '180': 'Last 180 days', '365': 'Last 12 months' } as const;

export default function ParetoPage() {
  const measures = useFetch<{ measures: MeasureInfo[] }>('/operations/pareto/measures');
  const allowed = measures.data?.measures.filter((m) => m.canOpen) ?? [];
  const [measure, setMeasure] = useState('');
  const [by, setBy] = useState('');
  const [days, setDays] = useState<keyof typeof PERIODS>('90');
  const m = allowed.find((x) => x.key === measure) ?? allowed[0];
  const dim = m && m.dims.includes(by) ? by : m?.dims[0];
  const to = today();
  const from = addDaysInput(to, -(Number(days) - 1));
  const res = useFetch<Result>(m && dim ? `/operations/pareto?measure=${m.key}&by=${dim}&from=${from}&to=${to}&compare=previous` : null);
  const r = res.data;

  const chart = useMemo<ChartSection | null>(() => r ? {
    kind: 'chart', id: 'pareto', title: r.measure.label.toLowerCase().endsWith(`by ${dimLabel(r.by).toLowerCase()}`) ? r.measure.label : `${r.measure.label} by ${dimLabel(r.by).toLowerCase()}`, chart: 'pareto', x: 'label',
    series: [{ key: 'value', label: r.measure.label, unit: r.measure.unit as Unit }, { key: 'cumulative', label: 'Cumulative share', unit: '%' }],
    data: r.items.slice(0, 15).map((i) => ({ label: i.label.length > 22 ? `${i.label.slice(0, 21)}…` : i.label, value: i.value, cumulative: i.cumulativeShare })),
  } : null, [r]);

  return (
    <div>
      <Link to="/operations" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Operations</Link>
      <PageHeader
        title="Pareto analysis"
        icon={BarChart3}
        description="Rank a loss by where it happens. Classes come from the actual cumulative share (A up to the item that crosses 80%, B to 95%); nothing is forced into 80/20."
        actions={
          <div className="flex flex-wrap gap-2">
            <Select value={m?.key ?? ''} onValueChange={setMeasure}>
              <SelectTrigger className="h-9 w-[200px]" aria-label="Measure"><SelectValue placeholder="Measure" /></SelectTrigger>
              <SelectContent>{allowed.map((x) => <SelectItem key={x.key} value={x.key}>{x.label}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={dim ?? ''} onValueChange={setBy}>
              <SelectTrigger className="h-9 w-[150px]" aria-label="By"><SelectValue placeholder="By" /></SelectTrigger>
              <SelectContent>{m?.dims.map((d) => <SelectItem key={d} value={d}>By {dimLabel(d).toLowerCase()}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={days} onValueChange={(v) => setDays(v as keyof typeof PERIODS)}>
              <SelectTrigger className="h-9 w-[150px]" aria-label="Period"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(PERIODS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        }
      />
      {measures.loading && !measures.data ? <LoadingState /> : measures.error ? <ErrorState message={measures.error} onRetry={measures.reload} /> : !allowed.length ? (
        <ErrorState message="Your role cannot see the data any Pareto measure uses." />
      ) : res.loading && !r ? <LoadingState /> : res.error ? <ErrorState message={res.error} onRetry={res.reload} /> : r && chart ? (
        <div className="space-y-5">
          <p className="text-sm">{r.summary} Total {fmtUnit(r.total, r.measure.unit)}{r.previousTotal !== null ? ` (previous period ${fmtUnit(r.previousTotal, r.measure.unit)})` : ''}, {date(r.period.from)} – {date(r.period.to)}.</p>
          <ReportChart section={chart} />
          <Panel title="Ranking" bodyClassName="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b text-left text-xs text-muted-foreground">
                  <tr><th className="px-4 py-2 font-medium">#</th><th className="px-4 py-2 font-medium">{dimLabel(r.by)}</th><th className="px-4 py-2 text-right font-medium">{r.measure.label}</th><th className="px-4 py-2 text-right font-medium">Share</th><th className="px-4 py-2 text-right font-medium">Cumulative</th><th className="px-4 py-2 font-medium">Class</th><th className="px-4 py-2 text-right font-medium">Previous period</th></tr>
                </thead>
                <tbody className="divide-y">
                  {r.items.map((i, n) => (
                    <tr key={i.key}>
                      <td className="px-4 py-2 tabular-nums text-muted-foreground">{n + 1}</td>
                      <td className="px-4 py-2">{i.label}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{fmtUnit(i.value, r.measure.unit)}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{i.share}%</td>
                      <td className="px-4 py-2 text-right tabular-nums">{i.cumulativeShare}%</td>
                      <td className="px-4 py-2"><StatusBadge status={i.abcClass} tone={i.abcClass === 'A' ? 'bad' : i.abcClass === 'B' ? 'warn' : 'muted'} /></td>
                      <td className="px-4 py-2 text-right tabular-nums text-muted-foreground">{fmtUnit(i.previous, r.measure.unit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
          <Panel title="Method and limits">
            <div className="grid gap-4 text-sm md:grid-cols-2">
              <div><SectionLabel>How it is calculated</SectionLabel><ul className="list-disc space-y-1 pl-4">{r.method.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
              <div><SectionLabel>Limits</SectionLabel>{r.limits.length ? <ul className="list-disc space-y-1 pl-4 text-muted-foreground">{r.limits.map((x, i) => <li key={i}>{x}</li>)}</ul> : <p className="text-muted-foreground">None noted.</p>}</div>
            </div>
          </Panel>
        </div>
      ) : null}
    </div>
  );
}
