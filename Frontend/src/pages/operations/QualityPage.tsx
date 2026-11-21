import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ClipboardCheck, Table2, LineChart as LineIcon } from 'lucide-react';
import { CartesianGrid, ComposedChart, Line, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from 'recharts';
import { useFetch } from '@/hooks/useFetch';
import { date, num, toInputDate, today } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, LoadingState, Panel, StatusBadge } from '@/components/common/ui';
import { PlainSelect } from '@/components/form/fields';
import { axisProps, ChartLegend, gridProps, SERIES } from '@/components/charts/kit';
import type { Machine, Product } from '@/types';
import { SectionLabel } from './shared';

interface CheckSheet {
  period: { from: string; to: string };
  by: string;
  disposition: string;
  columns: Array<{ key: string; label: string }>;
  rows: Array<{ typeId: string; code: string; name: string; category: string | null; active: boolean; cells: number[]; total: number }>;
  unclassified: { cells: number[]; total: number };
  columnTotals: number[];
  total: number;
  entries: number;
  entriesWithLines: number;
  classifiedShare: number | null;
  method: string[];
  limits: string[];
}

interface PChartPoint { id: string; date: string; label: string; n: number; x: number; p: number; ucl: number; lcl: number; z: number; inBaseline: boolean; signals: string[] }
interface PChart {
  period: { from: string; to: string };
  scope: { machine: string | null; product: string | null };
  chartType: 'p' | 'laney';
  centreLine: number | null;
  sigmaZ: number | null;
  baseline: { subgroups: number; units: number; nonconforming: number; provisional: boolean };
  points: PChartPoint[];
  signals: Array<{ rule: string; label: string; points: number }>;
  rules: Array<{ key: string; label: string }>;
  specification: { upper: number; source: string } | null;
  unavailable: string | null;
  notes: string[];
  method: string[];
  limits: string[];
}

const PERIODS = { '30': 'Last 30 days', '60': 'Last 60 days', '90': 'Last 90 days' } as const;
const addDaysInput = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00`);
  d.setDate(d.getDate() + n);
  return toInputDate(d);
};
const pctOf = (f: number | null | undefined, d = 2) => (f === null || f === undefined ? '—' : `${(f * 100).toFixed(d)}%`);

/** Defect check sheet and scrap p-chart over machine entries (Operations Intelligence phase 3). */
export default function QualityPage() {
  const [days, setDays] = useState<keyof typeof PERIODS>('30');
  const [machine, setMachine] = useState('');
  const [product, setProduct] = useState('');
  const machines = useFetch<Machine[]>('/machine', (r) => r.machines);
  const products = useFetch<Product[]>('/product', (r) => r.products);
  const to = today();
  const from = addDaysInput(to, -(Number(days) - 1));
  const filters = `from=${from}&to=${to}${machine ? `&machine=${encodeURIComponent(machine)}` : ''}${product ? `&product=${product}` : ''}`;

  return (
    <div>
      <Link to="/operations" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Operations</Link>
      <PageHeader
        title="Quality"
        icon={ClipboardCheck}
        description="Defects recorded on machine entries and whether the scrap rate is stable. Classification is optional, so unclassified units are always shown, never spread over the defect types."
        actions={
          <div className="flex flex-wrap gap-2">
            <PlainSelect value={days} onChange={(v) => setDays(v as keyof typeof PERIODS)} options={Object.entries(PERIODS).map(([value, label]) => ({ value, label }))} className="h-9 w-[140px]" />
            <PlainSelect value={machine || 'all'} onChange={(v) => setMachine(v === 'all' ? '' : v)} options={[{ value: 'all', label: 'All machines' }, ...(machines.data ?? []).map((m) => ({ value: m.machineId, label: `${m.machineId} · ${m.machineName}` }))]} className="h-9 w-[190px]" />
            <PlainSelect value={product || 'all'} onChange={(v) => setProduct(v === 'all' ? '' : v)} options={[{ value: 'all', label: 'All products' }, ...(products.data ?? []).map((p) => ({ value: p._id, label: `${p.productId} · ${p.productName}` }))]} className="h-9 w-[210px]" />
          </div>
        }
      />
      <Tabs defaultValue="pchart">
        <TabsList>
          <TabsTrigger value="pchart">Scrap p-chart</TabsTrigger>
          <TabsTrigger value="sheet">Defect check sheet</TabsTrigger>
        </TabsList>
        <TabsContent value="pchart" className="mt-4"><PChartView filters={filters} /></TabsContent>
        <TabsContent value="sheet" className="mt-4"><CheckSheetView filters={filters} days={Number(days)} /></TabsContent>
      </Tabs>
    </div>
  );
}

function MethodPanel({ method, limits }: { method: string[]; limits: string[] }) {
  return (
    <Panel title="Method and limits">
      <div className="grid gap-4 text-sm md:grid-cols-2">
        <div><SectionLabel>How it is calculated</SectionLabel><ul className="list-disc space-y-1 pl-4">{method.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
        <div><SectionLabel>Limits</SectionLabel><ul className="list-disc space-y-1 pl-4 text-muted-foreground">{limits.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
      </div>
    </Panel>
  );
}

// ── p-chart ──

const SIGNAL = 'hsl(var(--destructive))';
const INK = 'hsl(var(--muted-foreground))';
const SURFACE = 'hsl(var(--card))';

function PChartView({ filters }: { filters: string }) {
  const [method, setMethod] = useState<'p' | 'laney'>('p');
  const [table, setTable] = useState(false);
  const res = useFetch<PChart>(`/operations/quality/p-chart?${filters}&method=${method}`);
  const r = res.data;
  const ruleLabel = useMemo(() => new Map((r?.rules ?? []).map((x) => [x.key, x.label])), [r]);
  const data = useMemo(
    () =>
      (r?.points ?? []).map((pt, i) => ({
        i,
        label: pt.label,
        p: pt.p * 100,
        ucl: pt.ucl * 100,
        lcl: pt.lcl * 100,
        centre: (r?.centreLine ?? 0) * 100,
        spec: r?.specification ? r.specification.upper * 100 : null,
        signal: pt.signals.length ? pt.p * 100 : null,
        pt,
      })),
    [r],
  );

  if (res.loading && !r) return <LoadingState />;
  if (res.error) return <ErrorState message={res.error} onRetry={res.reload} />;
  if (!r) return null;
  const flagged = r.points.filter((p) => p.signals.length);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <PlainSelect value={method} onChange={(v) => setMethod(v as 'p' | 'laney')} options={[{ value: 'p', label: 'p-chart (binomial limits)' }, { value: 'laney', label: 'Laney p′ (adjusted for extra variation)' }]} className="h-9 w-[290px]" />
        <span className="text-sm text-muted-foreground">
          {r.scope.machine ?? 'All machines'} · {r.scope.product ?? 'all products'} · {date(r.period.from)} – {date(r.period.to)}
        </span>
      </div>

      {r.unavailable ? (
        <EmptyState icon={LineIcon} title="No chart for this selection" description={r.unavailable} />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-4">
            <Tile label="Centre line p̄" value={pctOf(r.centreLine, 3)} sub={`${num(r.baseline.nonconforming)} scrap ÷ ${num(r.baseline.units)} units`} />
            <Tile label="Entries" value={num(r.points.length)} sub={`${r.baseline.subgroups} in the baseline${r.baseline.provisional ? ' (provisional)' : ''}`} />
            <Tile label="Signals" value={num(flagged.length)} sub="entries breaking a rule" tone={flagged.length ? 'text-destructive' : undefined} />
            <Tile label="σz (Laney)" value={r.sigmaZ === null ? '—' : r.sigmaZ.toFixed(2)} sub="1 = binomial variation" />
          </div>

          {r.notes.length > 0 && (
            <ul className="space-y-1 rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
              {r.notes.map((n, i) => <li key={i}>{n}</li>)}
            </ul>
          )}

          <Panel
            title={r.chartType === 'laney' ? 'Scrap fraction per entry — Laney p′ chart' : 'Scrap fraction per entry — p-chart'}
            actions={<Button variant="ghost" size="sm" onClick={() => setTable((t) => !t)}>{table ? <LineIcon className="mr-1.5 h-4 w-4" /> : <Table2 className="mr-1.5 h-4 w-4" />}{table ? 'Chart' : 'Table'}</Button>}
          >
            {table ? (
              <PointsTable points={r.points} ruleLabel={ruleLabel} />
            ) : (
              <>
                <ChartLegend
                  items={[
                    { label: 'Scrap fraction (entry)', color: SERIES[0] },
                    { label: 'Centre line p̄', color: INK },
                    { label: 'Control limits (3σ)', color: INK, dashed: true },
                    ...(r.specification ? [{ label: 'Specification (defect tolerance)', color: SERIES[1], dashed: true }] : []),
                    { label: 'Signal', color: SIGNAL },
                  ]}
                />
                <div className="h-[320px]">
                  <ResponsiveContainer>
                    <ComposedChart data={data} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                      <CartesianGrid {...gridProps} />
                      <XAxis dataKey="i" {...axisProps} tickFormatter={(i: number) => data[i]?.pt.date.slice(5, 10) ?? ''} minTickGap={24} />
                      <YAxis {...axisProps} width={56} tickFormatter={(v: number) => `${v.toFixed(v < 1 ? 2 : 1)}%`} domain={[0, 'auto']} />
                      <Tooltip cursor={{ stroke: INK, strokeDasharray: '3 3' }} content={<PointTooltip ruleLabel={ruleLabel} />} />
                      <Line dataKey="ucl" type="stepAfter" stroke={INK} strokeWidth={1.5} strokeDasharray="5 4" dot={false} activeDot={false} isAnimationActive={false} name="UCL" />
                      <Line dataKey="lcl" type="stepAfter" stroke={INK} strokeWidth={1.5} strokeDasharray="5 4" dot={false} activeDot={false} isAnimationActive={false} name="LCL" />
                      <Line dataKey="centre" stroke={INK} strokeWidth={1.5} dot={false} activeDot={false} isAnimationActive={false} name="Centre" />
                      {r.specification && <Line dataKey="spec" stroke={SERIES[1]} strokeWidth={2} strokeDasharray="8 4" dot={false} activeDot={false} isAnimationActive={false} name="Specification" />}
                      <Line dataKey="p" stroke={SERIES[0]} strokeWidth={2} dot={{ r: 2.5, fill: SERIES[0], strokeWidth: 0 }} activeDot={{ r: 5, stroke: SURFACE, strokeWidth: 2 }} isAnimationActive={false} name="Scrap fraction" />
                      <Scatter dataKey="signal" fill={SIGNAL} stroke={SURFACE} strokeWidth={2} shape="circle" isAnimationActive={false} name="Signal" />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
                {r.specification && <p className="mt-2 text-xs text-muted-foreground">{r.specification.source}</p>}
              </>
            )}
          </Panel>

          <Panel title="Rule signals" bodyClassName="p-0">
            <table className="w-full text-sm">
              <tbody className="divide-y">
                {r.signals.map((s) => (
                  <tr key={s.rule}>
                    <td className="px-4 py-2">{s.label}</td>
                    <td className="px-4 py-2 text-right"><StatusBadge status={`${s.points} entr${s.points === 1 ? 'y' : 'ies'}`} tone={s.points ? 'bad' : 'good'} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t px-4 py-2 text-xs text-muted-foreground">A signal says the process changed at that point. It does not say why: investigate the entry before acting.</p>
          </Panel>
        </>
      )}
      <MethodPanel method={r.method} limits={r.limits} />
    </div>
  );
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="rounded-lg border bg-card p-3 shadow-sm">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn('figure text-2xl', tone)}>{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

function PointTooltip({ active, payload, ruleLabel }: { active?: boolean; payload?: Array<{ payload: { pt: PChartPoint } }>; ruleLabel: Map<string, string> }) {
  if (!active || !payload?.length) return null;
  const pt = payload[0].payload.pt;
  return (
    <div className="max-w-xs rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
      <div className="mb-1 font-medium text-foreground">{pt.label}</div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 tabular-nums">
        <span className="text-muted-foreground">Scrap</span><span className="text-right font-medium">{pctOf(pt.p, 3)}</span>
        <span className="text-muted-foreground">Units / scrap</span><span className="text-right">{num(pt.n)} / {num(pt.x)}</span>
        <span className="text-muted-foreground">Limits</span><span className="text-right">{pctOf(pt.lcl, 3)} – {pctOf(pt.ucl, 3)}</span>
        <span className="text-muted-foreground">Distance</span><span className="text-right">{pt.z.toFixed(2)}σ</span>
      </div>
      {pt.signals.length > 0 && <ul className="mt-1.5 list-disc pl-4 text-destructive">{pt.signals.map((s) => <li key={s}>{ruleLabel.get(s) ?? s}</li>)}</ul>}
      {!pt.inBaseline && <div className="mt-1 text-muted-foreground">Outside the baseline</div>}
    </div>
  );
}

function PointsTable({ points, ruleLabel }: { points: PChartPoint[]; ruleLabel: Map<string, string> }) {
  return (
    <div className="max-h-[420px] overflow-auto">
      <table className="w-full text-sm">
        <thead className="sticky top-0 border-b bg-card text-left text-xs text-muted-foreground">
          <tr><th className="px-3 py-2 font-medium">Entry</th><th className="px-3 py-2 text-right font-medium">Units</th><th className="px-3 py-2 text-right font-medium">Scrap</th><th className="px-3 py-2 text-right font-medium">p</th><th className="px-3 py-2 text-right font-medium">LCL – UCL</th><th className="px-3 py-2 font-medium">Signals</th></tr>
        </thead>
        <tbody className="divide-y">
          {points.map((p) => (
            <tr key={p.id} className={cn(p.signals.length > 0 && 'bg-destructive/5')}>
              <td className="px-3 py-1.5">{p.label}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{num(p.n)}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{num(p.x)}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{pctOf(p.p, 3)}</td>
              <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">{pctOf(p.lcl, 3)} – {pctOf(p.ucl, 3)}</td>
              <td className="px-3 py-1.5 text-xs">{p.signals.map((s) => ruleLabel.get(s) ?? s).join('; ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ── Check sheet ──

const SHEET_BY = { day: 'By day', machine: 'By machine', shift: 'By shift', product: 'By product' } as const;
const DISPOSITION = { scrap: 'Scrap', rework: 'Rework', all: 'Scrap + rework' } as const;

function CheckSheetView({ filters, days }: { filters: string; days: number }) {
  const [by, setBy] = useState<keyof typeof SHEET_BY>(days > 31 ? 'machine' : 'day');
  const [disposition, setDisposition] = useState<keyof typeof DISPOSITION>('scrap');
  const effectiveBy = by === 'day' && days > 62 ? 'machine' : by;
  const res = useFetch<CheckSheet>(`/operations/quality/check-sheet?${filters}&by=${effectiveBy}&disposition=${disposition}`);
  const r = res.data;
  const max = r ? Math.max(1, ...r.rows.flatMap((x) => x.cells), ...r.unclassified.cells) : 1;
  const cellLabel = (k: string) => (r?.by === 'day' ? k.slice(8, 10) : k);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <PlainSelect value={effectiveBy} onChange={(v) => setBy(v as keyof typeof SHEET_BY)} options={Object.entries(SHEET_BY).map(([value, label]) => ({ value, label }))} className="h-9 w-[150px]" />
        <PlainSelect value={disposition} onChange={(v) => setDisposition(v as keyof typeof DISPOSITION)} options={Object.entries(DISPOSITION).map(([value, label]) => ({ value, label }))} className="h-9 w-[160px]" />
      </div>
      {res.loading && !r ? <LoadingState /> : res.error ? <ErrorState message={res.error} onRetry={res.reload} /> : r ? (
        <>
          <p className="text-sm">
            {num(r.total)} {DISPOSITION[r.disposition as keyof typeof DISPOSITION].toLowerCase()} units on {num(r.entries)} machine entries, {date(r.period.from)} – {date(r.period.to)}.{' '}
            {r.classifiedShare === null ? 'Nothing to classify.' : <><strong>{r.classifiedShare}%</strong> classified by defect type ({num(r.entriesWithLines)} of {num(r.entries)} entries have defect lines).</>}
          </p>
          {!r.rows.length ? (
            <EmptyState icon={ClipboardCheck} title="No defect types yet" description="Add your defect types (short shot, flash, sink mark…) under Production › Defect types, then operators can classify scrap on the machine daily entry." action={<Link to="/defect-types" className="text-sm font-medium text-primary hover:underline">Defect types</Link>} />
          ) : (
            <Panel title="Check sheet" bodyClassName="p-0">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <thead className="border-b text-muted-foreground">
                    <tr>
                      <th className="sticky left-0 bg-card px-3 py-2 text-left font-medium">Defect</th>
                      {r.columns.map((c) => <th key={c.key} className="px-1.5 py-2 text-center font-medium" title={c.label}>{cellLabel(c.label)}</th>)}
                      <th className="px-3 py-2 text-right font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {r.rows.map((row) => (
                      <tr key={row.typeId || row.code}>
                        <td className="sticky left-0 min-w-[190px] bg-card px-3 py-1.5"><div className="font-medium">{row.code}</div><div className="truncate text-muted-foreground" title={row.name}>{row.name}{!row.active && ' (inactive)'}</div></td>
                        {row.cells.map((v, i) => <Cell key={i} v={v} max={max} />)}
                        <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{num(row.total)}</td>
                      </tr>
                    ))}
                    <tr className="bg-muted/30">
                      <td className="sticky left-0 bg-muted px-3 py-1.5 italic text-muted-foreground">Not classified</td>
                      {r.unclassified.cells.map((v, i) => <Cell key={i} v={v} max={max} muted />)}
                      <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{num(r.unclassified.total)}</td>
                    </tr>
                  </tbody>
                  <tfoot className="border-t-2">
                    <tr>
                      <td className="sticky left-0 bg-card px-3 py-1.5 font-medium">Recorded</td>
                      {r.columnTotals.map((v, i) => <td key={i} className="px-1.5 py-1.5 text-center tabular-nums">{v ? num(v) : ''}</td>)}
                      <td className="px-3 py-1.5 text-right font-semibold tabular-nums">{num(r.total)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </Panel>
          )}
          <MethodPanel method={r.method} limits={r.limits} />
        </>
      ) : null}
    </div>
  );
}

/** A tally cell: the count, with a single-hue intensity so dense spots stand out (number always shown). */
function Cell({ v, max, muted }: { v: number; max: number; muted?: boolean }) {
  const a = v > 0 ? 0.08 + 0.42 * (v / max) : 0;
  return (
    <td className="px-1.5 py-1.5 text-center tabular-nums" style={v > 0 && !muted ? { background: `color-mix(in srgb, var(--series-1) ${Math.round(a * 100)}%, transparent)` } : undefined}>
      {v > 0 ? num(v) : <span className="text-muted-foreground/40">·</span>}
    </td>
  );
}
