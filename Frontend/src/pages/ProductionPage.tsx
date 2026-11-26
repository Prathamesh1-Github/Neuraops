import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Factory, FilePenLine, History, Layers, Lock } from 'lucide-react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, BarChart, Bar } from 'recharts';
import { useFetch } from '@/hooks/useFetch';
import { useRecordingInfo } from '@/hooks/useRecordingMode';
import { useAuth } from '@/lib/auth';
import { date, inr, num, numCompact, pct, shortDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PageHeader } from '@/components/common/PageHeader';
import { DataTable, type Column } from '@/components/common/DataTable';
import { RowActions } from '@/components/common/RowActions';
import { KpiTile, Panel, StatusBadge, LoadingState } from '@/components/common/ui';
import { axisProps, gridProps, ChartTooltip, ChartLegend, SERIES } from '@/components/charts/kit';
import { CorrectionDialog, CorrectionHistoryDialog } from '@/components/production/CorrectionDialog';
import type { DefectType, Machine, OeeAggregate, Product, Production, ProductProduction } from '@/types';

interface Summary {
  overall: OeeAggregate;
  trend: (OeeAggregate & { date: string })[];
  perMachine: (OeeAggregate & { machineId: string; machineName: string; status?: string; lastEntry?: string })[];
}

const RANGES = [7, 14, 30, 60] as const;
const oeeTone = (v: number) => (v >= 85 ? 'text-success' : v >= 65 ? '' : 'text-destructive');

export default function ProductionPage() {
  const { can } = useAuth();
  const [days, setDays] = useState<(typeof RANGES)[number]>(14);
  // D8 slice 4: records replaced by a correction are hidden unless asked for.
  const [showCorrected, setShowCorrected] = useState(false);
  const [correcting, setCorrecting] = useState<Production | null>(null);
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  const from = new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10);
  const corrected = showCorrected ? '&includeCorrected=true' : '';
  const summary = useFetch<Summary>(`/production/summary?days=${days}`);
  const machineEntries = useFetch<Production[]>(`/production?from=${from}${corrected}`, (r) => r.productions);
  const productEntries = useFetch<ProductProduction[]>(`/productproduction?from=${from}${corrected}`, (r) => r.productions);
  const canCorrect = can('production.correct');
  const machines = useFetch<Machine[]>(canCorrect ? '/machine' : null, (r) => r.machines);
  const products = useFetch<Product[]>(canCorrect ? '/product' : null, (r) => r.products);
  const defectTypes = useFetch<DefectType[]>(canCorrect ? '/defect-types' : null, (r) => r.defectTypes);
  // D8 slice 7: in unified mode, legacy machine entries and machine-made product entries are history.
  const recording = useRecordingInfo();
  const unified = recording?.mode === 'unified';
  const machineMade = new Set(recording?.machineMadeProductIds ?? []);
  const reloadAll = () => { machineEntries.reload(); productEntries.reload(); summary.reload(); };
  const o = summary.data?.overall;

  const machineCols: Column<Production>[] = [
    { key: 'date', header: 'Date', value: (p) => p.productionDate, cell: (p) => (<div><div className="flex flex-wrap items-center gap-1.5">{date(p.productionDate)}<CorrectionBadge record={p} /></div><div className="text-xs text-muted-foreground">{p.shift} shift{p.operatorName ? ` · ${p.operatorName}` : ''}{p.productionOrderNumber && p.productionOrderId ? <> · <Link to={`/production-orders/${p.productionOrderId}`} className="text-primary hover:underline" data-order-link={p.productionOrderNumber}>{p.productionOrderNumber}</Link></> : null}</div></div>) },
    { key: 'machine', header: 'Machine', value: (p) => p.machineId, cell: (p) => (<div><div className="font-medium">{p.machineId}</div><div className="text-xs text-muted-foreground">{typeof p.productId === 'object' && p.productId ? p.productId.productName : ''}</div></div>) },
    { key: 'run', header: 'Run / planned', align: 'right', value: (p) => p.actualMachineRunTime, cell: (p) => `${num(p.actualMachineRunTime)} / ${num(p.plannedProductionTime)} min`, hideOnMobile: true },
    { key: 'units', header: 'Units', align: 'right', value: (p) => p.totalUnitsProduced, cell: (p) => num(p.totalUnitsProduced) },
    { key: 'scrap', header: 'Scrap', align: 'right', value: (p) => p.scrapUnits, cell: (p) => <span className="text-muted-foreground">{num(p.scrapUnits)}</span>, hideOnMobile: true },
    { key: 'a', header: 'A', align: 'right', value: (p) => p.availability, cell: (p) => pct(p.availability, 0), hideOnMobile: true },
    { key: 'p', header: 'P', align: 'right', value: (p) => p.performance, cell: (p) => pct(p.performance, 0), hideOnMobile: true },
    { key: 'q', header: 'Q', align: 'right', value: (p) => p.quality, cell: (p) => pct(p.quality, 1), hideOnMobile: true },
    { key: 'oee', header: 'OEE', align: 'right', value: (p) => p.oee, cell: (p) => <span className={cn('font-semibold', oeeTone(p.oee))}>{pct(p.oee)}</span> },
    {
      key: 'act', header: '',
      cell: (p) => (
        <div className="flex items-center justify-end gap-0.5">
          {canCorrect && p.productEntryId && !p.supersededAt && (
            <Button type="button" variant="ghost" size="sm" className="h-8 px-2" onClick={() => setCorrecting(p)} aria-label={`Correct ${p.machineId} run on ${date(p.productionDate)}`} title="Correct this run (the original is kept)"><FilePenLine className="h-3.5 w-3.5" /></Button>
          )}
          {(p.supersededAt || p.correctedFromId) && (
            <Button type="button" variant="ghost" size="sm" className="h-8 px-2" onClick={() => setHistoryOf(p._id)} aria-label={`Correction history of ${p.machineId} run on ${date(p.productionDate)}`} title="Correction history"><History className="h-3.5 w-3.5" /></Button>
          )}
          {p.recordedVia === 'run_entry' ? <RunLock /> : p.supersededAt || p.correctedFromId ? <CorrectedLock /> : unified ? <HistoryLock /> : <RowActions name={`${p.machineId} entry on ${date(p.productionDate)}`} deleteUrl={`/production/${p._id}`} onDeleted={reloadAll} />}
        </div>
      ),
      className: 'w-28',
    },
  ];

  const productCols: Column<ProductProduction>[] = [
    { key: 'date', header: 'Date', value: (p) => p.productionDate, cell: (p) => (<div><div className="flex flex-wrap items-center gap-1.5">{date(p.productionDate)}<CorrectionBadge record={p} /></div><div className="text-xs text-muted-foreground">{p.shift} shift</div></div>) },
    { key: 'product', header: 'Product', value: (p) => p.productId?.productName, cell: (p) => (<div><div className="font-medium">{p.productId?.productName ?? 'Deleted product'}</div><div className="text-xs text-muted-foreground">{p.productId?.productId}</div></div>) },
    { key: 'total', header: 'Produced', align: 'right', value: (p) => p.totalUnitsProduced, cell: (p) => num(p.totalUnitsProduced) },
    { key: 'good', header: 'Good', align: 'right', value: (p) => p.goodUnitsProduced, cell: (p) => num(p.goodUnitsProduced) },
    { key: 'scrap', header: 'Scrap', align: 'right', value: (p) => p.scrapUnits, cell: (p) => <span className="text-muted-foreground">{num(p.scrapUnits)} ({p.totalUnitsProduced ? ((p.scrapUnits / p.totalUnitsProduced) * 100).toFixed(1) : 0}%)</span>, hideOnMobile: true },
    {
      key: 'mat', header: 'Materials used', value: (p) => Object.keys(p.actualMaterialUsed ?? {}).join(' '),
      cell: (p) => <span className="text-xs text-muted-foreground">{Object.entries(p.actualMaterialUsed ?? {}).map(([k, v]) => `${k} ${num(v, 2)}`).join(' · ') || (Object.keys(p.componentsConsumed ?? {}).length ? 'Components only' : '—')}</span>,
      hideOnMobile: true,
    },
    { key: 'cost', header: 'Material cost', align: 'right', value: (p) => p.materialCost, cell: (p) => inr(p.materialCost) },
    {
      key: 'act', header: '',
      cell: (p) => (p.recordedVia === 'run_entry' ? <RunLock /> : p.supersededAt || p.correctedFromId ? <CorrectedLock /> : unified && (p.productionId || p.machineId || machineMade.has(p.productId?._id ?? '')) ? <HistoryLock /> : <RowActions name={`${p.productId?.productName ?? 'production'} on ${date(p.productionDate)}`} deleteUrl={`/productproduction/${p._id}`} onDeleted={() => productEntries.reload()} />),
      className: 'w-10',
    },
  ];

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <PageHeader
        title="Production records"
        description="OEE trend, machine comparison and every entry. Deleting a product entry puts its materials back into stock. Linked runs are corrected, never deleted: the original is kept as history."
        icon={Activity}
        actions={<>
          <div className="flex rounded-md border bg-card p-0.5">
            {RANGES.map((r) => (
              <button key={r} type="button" onClick={() => setDays(r)} className={cn('rounded px-2.5 py-1 text-sm', days === r ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>{r}d</button>
            ))}
          </div>
          {!unified && <Button variant="outline" asChild><Link to="/production-entry"><Factory className="mr-1.5 h-4 w-4" />Machine entry</Link></Button>}
          <Button asChild><Link to="/productproduction-entry"><Layers className="mr-1.5 h-4 w-4" />Product entry</Link></Button>
        </>}
      />

      {summary.loading && !summary.data ? <LoadingState /> : o && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <KpiTile label="OEE" value={pct(o.oee)} progress={o.oee} target={85} footer={`${days} days · target 85%`} />
            <KpiTile label="Availability" value={pct(o.availability)} footer={`${num(o.downtimeMinutes)} min down · ${num(o.changeoverMinutes)} min changeover`} />
            <KpiTile label="Performance" value={pct(o.performance)} footer="Ideal time ÷ run time" />
            <KpiTile label="Quality" value={pct(o.quality)} footer={`First-pass yield ${pct(o.firstPassYield)}`} />
            <KpiTile label="Units produced" value={numCompact(o.totalUnits)} footer={`${numCompact(o.scrapUnits)} scrap · ${num(o.unitsPerHour)} / run-hr`} />
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="OEE, availability and performance by day">
              <ChartLegend items={[{ label: 'OEE', color: SERIES[0] }, { label: 'Availability', color: SERIES[1] }, { label: 'Performance', color: SERIES[2] }]} />
              <div className="h-[260px]">
                <ResponsiveContainer>
                  <LineChart data={summary.data!.trend} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid {...gridProps} />
                    <XAxis dataKey="date" {...axisProps} tickFormatter={shortDate} minTickGap={16} />
                    <YAxis {...axisProps} domain={[0, 100]} tickFormatter={(v) => `${v}%`} width={52} />
                    <ReferenceLine y={85} stroke="hsl(var(--muted-foreground))" strokeDasharray="4 4" />
                    <Tooltip cursor={{ stroke: 'hsl(var(--border))' }} content={<ChartTooltip labelFormat={date} format={(v) => pct(v)} />} />
                    <Line isAnimationActive={false} dataKey="oee" name="OEE" stroke={SERIES[0]} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                    <Line isAnimationActive={false} dataKey="availability" name="Availability" stroke={SERIES[1]} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                    <Line isAnimationActive={false} dataKey="performance" name="Performance" stroke={SERIES[2]} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Panel>
            <Panel title="Machine comparison" description={`${days} days`} bodyClassName="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground">
                    <th className="px-4 py-2 font-medium">Machine</th><th className="px-3 py-2 text-right font-medium">Units</th><th className="px-3 py-2 text-right font-medium">Avail.</th><th className="px-3 py-2 text-right font-medium">Perf.</th><th className="px-3 py-2 text-right font-medium">Quality</th><th className="px-4 py-2 text-right font-medium">OEE</th>
                  </tr></thead>
                  <tbody>
                    {summary.data!.perMachine.map((m) => (
                      <tr key={m.machineId} className="border-b last:border-0">
                        <td className="px-4 py-2.5"><div className="font-medium">{m.machineName}</div><div className="flex items-center gap-1.5 text-xs text-muted-foreground">{m.machineId}{m.status && <StatusBadge status={m.status} className="scale-90" />}</div></td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{m.entries ? numCompact(m.totalUnits) : '—'}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{m.entries ? pct(m.availability, 0) : '—'}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{m.entries ? pct(m.performance, 0) : '—'}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums">{m.entries ? pct(m.quality, 1) : '—'}</td>
                        <td className={cn('px-4 py-2.5 text-right font-semibold tabular-nums', m.entries && oeeTone(m.oee))}>{m.entries ? pct(m.oee) : 'no entries'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          </div>

          <Panel title="Units by day" description="Good and scrap">
            <ChartLegend items={[{ label: 'Good', color: SERIES[0] }, { label: 'Scrap', color: SERIES[1] }]} />
            <div className="h-[220px]">
              <ResponsiveContainer>
                <BarChart data={summary.data!.trend} margin={{ top: 4, right: 8, left: -8, bottom: 0 }}>
                  <CartesianGrid {...gridProps} />
                  <XAxis dataKey="date" {...axisProps} tickFormatter={shortDate} minTickGap={16} />
                  <YAxis {...axisProps} tickFormatter={numCompact} width={48} />
                  <Tooltip cursor={{ fill: 'hsl(var(--muted))' }} content={<ChartTooltip labelFormat={date} format={(v) => num(v)} />} />
                  <Bar isAnimationActive={false} dataKey="goodUnits" name="Good" stackId="u" fill={SERIES[0]} stroke="hsl(var(--card))" strokeWidth={1} />
                  <Bar isAnimationActive={false} dataKey="scrapUnits" name="Scrap" stackId="u" fill={SERIES[1]} radius={[4, 4, 0, 0]} stroke="hsl(var(--card))" strokeWidth={1} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Panel>
        </>
      )}

      <Tabs defaultValue="machines">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="machines">Machine entries</TabsTrigger>
            <TabsTrigger value="products">Product entries</TabsTrigger>
          </TabsList>
          <label className="flex items-center gap-2 text-sm">
            <input id="show-corrected" type="checkbox" className="h-4 w-4" checked={showCorrected} onChange={(e) => setShowCorrected(e.target.checked)} />
            Show corrected originals
          </label>
        </div>
        <TabsContent value="machines" className="mt-4">
          <DataTable rows={machineEntries.data} loading={machineEntries.loading} error={machineEntries.error} onRetry={machineEntries.reload} columns={machineCols} rowKey={(p) => p._id} exportName="machine-production" initialSort={{ key: 'date', dir: 'desc' }} rowClassName={(p) => (p.supersededAt ? 'bg-muted/40 text-muted-foreground' : undefined)} dense />
        </TabsContent>
        <TabsContent value="products" className="mt-4">
          <DataTable rows={productEntries.data} loading={productEntries.loading} error={productEntries.error} onRetry={productEntries.reload} columns={productCols} rowKey={(p) => p._id} exportName="product-production" initialSort={{ key: 'date', dir: 'desc' }} rowClassName={(p) => (p.supersededAt ? 'bg-muted/40 text-muted-foreground' : undefined)} dense />
        </TabsContent>
      </Tabs>
      {correcting && (
        <CorrectionDialog run={correcting} machines={machines.data ?? []} products={products.data ?? []} defectTypes={defectTypes.data ?? []} onClose={() => setCorrecting(null)} onCorrected={() => { setCorrecting(null); reloadAll(); }} onListStale={reloadAll} />
      )}
      {historyOf && <CorrectionHistoryDialog productionId={historyOf} onClose={() => setHistoryOf(null)} />}
    </div>
  );
}

/**
 * D8: a run saved with the production run entry is never deleted — it is corrected with an authorised correction,
 * which keeps the original. Shown only on such runs, so legacy entries look exactly as before (the API refuses too).
 */
function RunLock() {
  return (
    <span className="inline-flex h-8 w-8 items-center justify-center text-muted-foreground" title="Saved with the production run entry: cannot be deleted. Wrong figures are fixed with an authorised correction, which keeps the original.">
      <Lock className="h-3.5 w-3.5" aria-label="Production run: cannot be deleted" />
    </span>
  );
}

/** D8 slice 7: unified mode — a legacy entry is history; machine-made production is recorded with the run entry. */
function HistoryLock() {
  return (
    <span className="inline-flex h-8 w-8 items-center justify-center text-muted-foreground" data-lock="unified-history" title="Unified production recording: entries saved with the old daily entries are kept as history and cannot be edited or deleted. A linked run is fixed with an authorised correction.">
      <Lock className="h-3.5 w-3.5" aria-label="Unified: kept as history" />
    </span>
  );
}

/** D8 slice 4: a corrected original or its replacement is correction history: never deleted. */
function CorrectedLock() {
  return (
    <span className="inline-flex h-8 w-8 items-center justify-center text-muted-foreground" title="Corrected run: the original and the corrected records are kept as correction history and cannot be deleted.">
      <Lock className="h-3.5 w-3.5" aria-label="Corrected run: cannot be deleted" />
    </span>
  );
}

function CorrectionBadge({ record }: { record: { supersededAt?: string; correctedFromId?: string } }) {
  if (record.supersededAt)
    return <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground" data-badge="corrected-original">Corrected original</span>;
  if (record.correctedFromId)
    return <span className="rounded bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary" data-badge="corrected">Corrected</span>;
  return null;
}
