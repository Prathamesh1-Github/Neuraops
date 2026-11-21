import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Factory, Layers, Lock } from 'lucide-react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, BarChart, Bar } from 'recharts';
import { useFetch } from '@/hooks/useFetch';
import { date, inr, num, numCompact, pct, shortDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PageHeader } from '@/components/common/PageHeader';
import { DataTable, type Column } from '@/components/common/DataTable';
import { RowActions } from '@/components/common/RowActions';
import { KpiTile, Panel, StatusBadge, LoadingState } from '@/components/common/ui';
import { axisProps, gridProps, ChartTooltip, ChartLegend, SERIES } from '@/components/charts/kit';
import type { OeeAggregate, Production, ProductProduction } from '@/types';

interface Summary {
  overall: OeeAggregate;
  trend: (OeeAggregate & { date: string })[];
  perMachine: (OeeAggregate & { machineId: string; machineName: string; status?: string; lastEntry?: string })[];
}

const RANGES = [7, 14, 30, 60] as const;
const oeeTone = (v: number) => (v >= 85 ? 'text-success' : v >= 65 ? '' : 'text-destructive');

export default function ProductionPage() {
  const [days, setDays] = useState<(typeof RANGES)[number]>(14);
  const from = new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10);
  const summary = useFetch<Summary>(`/production/summary?days=${days}`);
  const machineEntries = useFetch<Production[]>(`/production?from=${from}`, (r) => r.productions);
  const productEntries = useFetch<ProductProduction[]>(`/productproduction?from=${from}`, (r) => r.productions);
  const o = summary.data?.overall;

  const machineCols: Column<Production>[] = [
    { key: 'date', header: 'Date', value: (p) => p.productionDate, cell: (p) => (<div><div>{date(p.productionDate)}</div><div className="text-xs text-muted-foreground">{p.shift} shift{p.operatorName ? ` · ${p.operatorName}` : ''}</div></div>) },
    { key: 'machine', header: 'Machine', value: (p) => p.machineId, cell: (p) => (<div><div className="font-medium">{p.machineId}</div><div className="text-xs text-muted-foreground">{typeof p.productId === 'object' && p.productId ? p.productId.productName : ''}</div></div>) },
    { key: 'run', header: 'Run / planned', align: 'right', value: (p) => p.actualMachineRunTime, cell: (p) => `${num(p.actualMachineRunTime)} / ${num(p.plannedProductionTime)} min`, hideOnMobile: true },
    { key: 'units', header: 'Units', align: 'right', value: (p) => p.totalUnitsProduced, cell: (p) => num(p.totalUnitsProduced) },
    { key: 'scrap', header: 'Scrap', align: 'right', value: (p) => p.scrapUnits, cell: (p) => <span className="text-muted-foreground">{num(p.scrapUnits)}</span>, hideOnMobile: true },
    { key: 'a', header: 'A', align: 'right', value: (p) => p.availability, cell: (p) => pct(p.availability, 0), hideOnMobile: true },
    { key: 'p', header: 'P', align: 'right', value: (p) => p.performance, cell: (p) => pct(p.performance, 0), hideOnMobile: true },
    { key: 'q', header: 'Q', align: 'right', value: (p) => p.quality, cell: (p) => pct(p.quality, 1), hideOnMobile: true },
    { key: 'oee', header: 'OEE', align: 'right', value: (p) => p.oee, cell: (p) => <span className={cn('font-semibold', oeeTone(p.oee))}>{pct(p.oee)}</span> },
    { key: 'act', header: '', cell: (p) => (p.recordedVia === 'run_entry' ? <RunLock /> : <RowActions name={`${p.machineId} entry on ${date(p.productionDate)}`} deleteUrl={`/production/${p._id}`} onDeleted={() => { machineEntries.reload(); summary.reload(); }} />), className: 'w-10' },
  ];

  const productCols: Column<ProductProduction>[] = [
    { key: 'date', header: 'Date', value: (p) => p.productionDate, cell: (p) => (<div><div>{date(p.productionDate)}</div><div className="text-xs text-muted-foreground">{p.shift} shift</div></div>) },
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
      cell: (p) => (p.recordedVia === 'run_entry' ? <RunLock /> : <RowActions name={`${p.productId?.productName ?? 'production'} on ${date(p.productionDate)}`} deleteUrl={`/productproduction/${p._id}`} onDeleted={() => productEntries.reload()} />),
      className: 'w-10',
    },
  ];

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <PageHeader
        title="Production records"
        description="OEE trend, machine comparison and every entry. Deleting a product entry puts its materials back into stock."
        icon={Activity}
        actions={<>
          <div className="flex rounded-md border bg-card p-0.5">
            {RANGES.map((r) => (
              <button key={r} type="button" onClick={() => setDays(r)} className={cn('rounded px-2.5 py-1 text-sm', days === r ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}>{r}d</button>
            ))}
          </div>
          <Button variant="outline" asChild><Link to="/production-entry"><Factory className="mr-1.5 h-4 w-4" />Machine entry</Link></Button>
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
        <TabsList>
          <TabsTrigger value="machines">Machine entries</TabsTrigger>
          <TabsTrigger value="products">Product entries</TabsTrigger>
        </TabsList>
        <TabsContent value="machines" className="mt-4">
          <DataTable rows={machineEntries.data} loading={machineEntries.loading} error={machineEntries.error} onRetry={machineEntries.reload} columns={machineCols} rowKey={(p) => p._id} exportName="machine-production" initialSort={{ key: 'date', dir: 'desc' }} dense />
        </TabsContent>
        <TabsContent value="products" className="mt-4">
          <DataTable rows={productEntries.data} loading={productEntries.loading} error={productEntries.error} onRetry={productEntries.reload} columns={productCols} rowKey={(p) => p._id} exportName="product-production" initialSort={{ key: 'date', dir: 'desc' }} dense />
        </TabsContent>
      </Tabs>
    </div>
  );
}

/**
 * D8: a run saved with the production run entry is never deleted — it is corrected with an authorised correction,
 * which keeps the original. Shown only on such runs, so legacy entries look exactly as before (the API refuses too).
 */
function RunLock() {
  return (
    <span className="inline-flex h-8 w-8 items-center justify-center text-muted-foreground" title="Saved with the production run entry: cannot be deleted. Wrong figures are fixed with an authorised correction (not available yet).">
      <Lock className="h-3.5 w-3.5" aria-label="Production run: cannot be deleted" />
    </span>
  );
}
