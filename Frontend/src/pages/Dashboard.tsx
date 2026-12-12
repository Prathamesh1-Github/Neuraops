import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Gauge, Activity, Boxes, IndianRupee, RefreshCw, Factory, Layers, ShoppingCart, AlertTriangle, ArrowRight, Lightbulb, Wrench, TrendingDown, TrendingUp,
} from 'lucide-react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, BarChart, Bar } from 'recharts';
import { useFetch } from '@/hooks/useFetch';
import { useAuth } from '@/lib/auth';
import { inr, inrCompact, inrUnit, num, numCompact, pct, shortDate, date, periodLabel, relativeDays } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { KpiTile, Panel, StatusBadge, Meter, LoadingState, ErrorState, Stat, EmptyState } from '@/components/common/ui';
import { axisProps, gridProps, ChartTooltip, ChartLegend, SERIES } from '@/components/charts/kit';
import type { FinanceRecord, InventoryRow, OeeAggregate, Order } from '@/types';

interface Summary {
  production: null | {
    latest: (OeeAggregate & { date: string }) | null;
    previous: (OeeAggregate & { date: string }) | null;
    oeeChange: number | null;
    rateChange: number | null;
    trend: (OeeAggregate & { date: string })[];
    fourteenDay: OeeAggregate;
  };
  inventory: null | { healthPct: number; items: number; healthy: number; reorder: number; critical: number; materialValue: number; finishedGoodsValue: number };
  cost: null | { period: string | null; costPerUnit: number | null; previousCostPerUnit: number | null; change: number | null; weightedProductCost: number };
  sales: null | { openOrders: number; delayedOrders: number; openOrderValue: number; monthRevenue: number; receivable: number; payable: number };
  machines: { machineId: string; machineName: string; machineType: string; status: string; oee: number; availability: number; utilization: number; entries: number; nextMaintenance: string | null; maintenanceDueInDays: number | null }[];
  /** D8 slice 5: production orders (pilot and unified companies only; null otherwise). */
  productionOrders?: null | { open: number; planned: number; overdue: number; overproduced: number; goodToMake: number };
  alerts: { type: string; severity: 'high' | 'medium' | 'low'; title: string; detail: string; link: string }[];
}

/** Summary with every section present — what each tab receives (a tab renders only when its section exists). */
type Filled = { [K in keyof Summary]: NonNullable<Summary[K]> };

interface MachineAgg extends OeeAggregate { machineId: string; machineName: string; status: string }

const OEE_TARGET = 85;

/** Filled where the API returned `null` for a section the user cannot see (it is then not rendered). */
const EMPTY_SECTIONS = {
  inventory: { healthPct: 0, items: 0, healthy: 0, reorder: 0, critical: 0, materialValue: 0, finishedGoodsValue: 0 },
  cost: { period: null, costPerUnit: null, previousCostPerUnit: null, change: null, weightedProductCost: 0 },
  sales: { openOrders: 0, delayedOrders: 0, openOrderValue: 0, monthRevenue: 0, receivable: 0, payable: 0 },
};

export default function Dashboard() {
  // Each part of the dashboard is loaded and shown only for modules the user can use (the API enforces the same).
  const { can } = useAuth();
  const show = {
    production: can('production.view'),
    inventory: can('inventory.view'),
    cost: can('finance.view') || can('products.view'),
    sales: can('sales.view'),
    financial: can('finance.view') || can('ledgers.view'),
  };
  const summary = useFetch<Summary>('/dashboard/summary');
  const production = useFetch<{ perMachine: MachineAgg[]; overall: OeeAggregate }>(show.production ? '/production/summary?days=14' : null);
  const inventory = useFetch<{ materials: InventoryRow[]; products: InventoryRow[] }>(show.inventory ? '/dashboard/inventory' : null);
  const finance = useFetch<FinanceRecord | null>(can('finance.view') ? '/finance/latest' : null, (r) => r.record);
  const openOrders = useFetch<Order[]>(show.sales ? '/orders/in-progress' : null, (r) => r.orders);
  const byCustomer = useFetch<{ customerName: string; productName: string; totalQuantity: number; totalRevenue: number }[]>(show.sales ? '/orders/orders-by-customer' : null, (r) => r.orders);

  const reloadAll = () => [summary, production, inventory, finance, openOrders, byCustomer].forEach((f) => f.reload());

  if (summary.loading && !summary.data) return <LoadingState label="Loading dashboard…" className="h-[60vh]" />;
  if (summary.error) return <ErrorState message={summary.error} onRetry={summary.reload} className="mx-auto mt-10 max-w-lg" />;
  const raw = summary.data!;
  const s: Summary = {
    ...raw,
    inventory: raw.inventory ?? EMPTY_SECTIONS.inventory,
    cost: raw.cost ?? EMPTY_SECTIONS.cost,
    sales: raw.sales ?? EMPTY_SECTIONS.sales,
  };
  const p = s.production;
  const inv = s.inventory!;
  const costs = s.cost!;
  const cost = costs.costPerUnit ?? costs.weightedProductCost;
  const f = s as Filled;
  const tabs = [
    show.production && p && 'production',
    show.inventory && 'inventory',
    show.sales && 'sales',
    show.financial && 'financial',
    show.production && p && show.inventory && 'insights',
  ].filter(Boolean) as string[];

  return (
    <div className="mx-auto max-w-[1400px] space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-[28px] font-semibold tracking-tight">Plant overview</h1>
          <p className="text-sm text-muted-foreground">
            {!p ? 'Your company at a glance' : p.latest ? <>Latest production day {date(p.latest.date)} · {num(p.latest.totalUnits)} units across {p.latest.entries} machine shifts</> : 'No production recorded yet'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={reloadAll}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button>
          {can('production.create') && <Button variant="outline" size="sm" asChild><Link to="/production-entry"><Factory className="mr-2 h-4 w-4" />Machine entry</Link></Button>}
          {can('production.create') && <Button size="sm" asChild><Link to="/productproduction-entry"><Layers className="mr-2 h-4 w-4" />Product entry</Link></Button>}
        </div>
      </div>

      {/* KPI tiles */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {p && <KpiTile
          label="OEE · latest day"
          icon={Gauge}
          value={p.latest ? pct(p.latest.oee) : '—'}
          delta={p.oeeChange}
          deltaLabel=" pts vs previous day"
          progress={p.latest?.oee}
          target={OEE_TARGET}
          footer={p.latest ? `A ${pct(p.latest.availability, 0)} × P ${pct(p.latest.performance, 0)} × Q ${pct(p.latest.quality, 1)} · target ${OEE_TARGET}%` : 'Record a machine entry to see OEE'}
          to="/production"
        />}
        {p && <KpiTile
          label="Production rate"
          icon={Activity}
          value={p.latest ? numCompact(p.latest.unitsPerHour) : '—'}
          unit="units / run-hr"
          delta={p.rateChange}
          deltaLabel="% vs previous day"
          footer={p.latest ? `${num(p.latest.totalUnits)} units in ${num(Math.round(p.latest.runMinutes / 60))} machine-hours` : undefined}
          to="/production"
        />}
        {raw.inventory && <KpiTile
          label="Inventory health"
          icon={Boxes}
          value={pct(inv.healthPct, 0)}
          progress={inv.healthPct}
          footer={
            inv.critical + inv.reorder > 0 ? (
              <span className="text-warning">{inv.critical} critical · {inv.reorder} at reorder point</span>
            ) : `All ${inv.items} items above reorder point`
          }
          to="/inventory"
        />}
        {raw.cost && <KpiTile
          label="Cost per unit"
          icon={IndianRupee}
          value={inrUnit(cost)}
          delta={costs.change}
          deltaLabel={`% vs ${costs.period ? 'previous month' : '—'}`}
          goodWhen="down"
          footer={costs.period ? `${periodLabel(costs.period)} · production cost ÷ net units` : 'Weighted product cost — add a monthly finance record'}
          to={can('finance.view') ? '/finance' : undefined}
        />}
      </div>

      {tabs.length === 0 ? (
        <EmptyState
          title="Nothing to show here yet"
          description="Your role doesn’t include any dashboard sections. Use the menu to open the pages you work with."
        />
      ) : (
      <Tabs defaultValue={tabs[0]} className="space-y-4">
        <TabsList className="flex h-auto flex-wrap justify-start">
          {tabs.includes('production') && <TabsTrigger value="production">Production</TabsTrigger>}
          {tabs.includes('inventory') && <TabsTrigger value="inventory">Inventory</TabsTrigger>}
          {tabs.includes('sales') && <TabsTrigger value="sales">Sales & orders</TabsTrigger>}
          {tabs.includes('financial') && <TabsTrigger value="financial">Financial</TabsTrigger>}
          {tabs.includes('insights') && <TabsTrigger value="insights"><Lightbulb className="mr-1.5 h-4 w-4" />Insights</TabsTrigger>}
        </TabsList>

        <TabsContent value="production" className="space-y-4">
          <ProductionTab s={f} machines={production.data?.perMachine ?? []} overall={production.data?.overall} orders={summary.data?.productionOrders ?? null} />
        </TabsContent>
        <TabsContent value="inventory" className="space-y-4">
          <InventoryTab s={f} rows={[...(inventory.data?.materials ?? []), ...(inventory.data?.products ?? [])]} loading={inventory.loading} />
        </TabsContent>
        <TabsContent value="sales" className="space-y-4">
          <SalesTab s={f} orders={openOrders.data ?? []} byCustomer={byCustomer.data ?? []} />
        </TabsContent>
        <TabsContent value="financial" className="space-y-4">
          <FinancialTab f={finance.data ?? null} s={f} loading={finance.loading} />
        </TabsContent>
        <TabsContent value="insights" className="space-y-4">
          <InsightsTab s={f} inv={[...(inventory.data?.materials ?? []), ...(inventory.data?.products ?? [])]} machines={production.data?.perMachine ?? []} f={finance.data ?? null} />
        </TabsContent>
      </Tabs>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function ProductionTab({ s, machines, overall, orders }: { s: Filled; machines: MachineAgg[]; overall?: OeeAggregate; orders: Summary['productionOrders'] | null }) {
  const [metric, setMetric] = useState<'defectRate' | 'reworkRate' | 'firstPassYield' | 'capacityUtilization'>('firstPassYield');
  const [eff, setEff] = useState<'oee' | 'availability' | 'performance' | 'utilization'>('oee');
  const trend = s.production.trend;
  const metricLabel = { defectRate: 'Scrap rate', reworkRate: 'Rework rate', firstPassYield: 'First-pass yield', capacityUtilization: 'Capacity used' };
  const effLabel = { oee: 'OEE', availability: 'Availability', performance: 'Performance', utilization: 'Utilisation' };
  const ran = machines.filter((m) => m.entries > 0);

  return (
    <>
      {orders && (
        <Panel title="Production orders" description="Released and in-progress orders take runs on the production run entry." actions={<Button asChild size="sm" variant="outline"><Link to="/production-orders">Open orders</Link></Button>} className="mb-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5" id="dashboard-orders">
            <Stat label="Taking runs" value={num(orders.open)} />
            <Stat label="Planned" value={num(orders.planned)} />
            <Stat label="Good units still to make" value={num(orders.goodToMake)} />
            <Stat label="Overdue" value={num(orders.overdue)} />
            <Stat label="Over-produced" value={num(orders.overproduced)} />
          </div>
        </Panel>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="OEE by day" description="Last 14 days · all machines · calculated from summed times and units" className="lg:col-span-2">
          {trend.length === 0 ? <EmptyState title="No production yet" action={<Button asChild size="sm"><Link to="/production-entry">Record a shift</Link></Button>} /> : (
            <>
              <ChartLegend items={[{ label: 'OEE', color: SERIES[0] }, { label: `Target ${OEE_TARGET}%`, color: 'hsl(var(--muted-foreground))', dashed: true }]} />
              <div className="h-[260px]">
                <ResponsiveContainer>
                  <LineChart data={trend} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid {...gridProps} />
                    <XAxis dataKey="date" {...axisProps} tickFormatter={shortDate} minTickGap={16} />
                    <YAxis {...axisProps} domain={[0, 100]} tickFormatter={(v) => `${v}%`} width={52} />
                    <ReferenceLine y={OEE_TARGET} stroke="hsl(var(--muted-foreground))" strokeDasharray="4 4" />
                    <Tooltip cursor={{ stroke: 'hsl(var(--border))' }} content={<ChartTooltip labelFormat={date} format={(v) => pct(v)} />} />
                    <Line isAnimationActive={false} type="monotone" dataKey="oee" name="OEE" stroke={SERIES[0]} strokeWidth={2} dot={{ r: 3, strokeWidth: 0, fill: SERIES[0] }} activeDot={{ r: 5, stroke: 'hsl(var(--card))', strokeWidth: 2 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </>
          )}
        </Panel>

        <Panel title="Machines" description="Status and 14-day OEE" bodyClassName="p-0">
          <ul className="divide-y">
            {s.machines.map((m) => (
              <li key={m.machineId} className="px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{m.machineName}</div>
                    <div className="text-xs text-muted-foreground">{m.machineId}{m.maintenanceDueInDays !== null && m.maintenanceDueInDays <= 7 ? ` · maintenance ${m.maintenanceDueInDays < 0 ? 'overdue' : relativeDays(m.nextMaintenance)}` : ''}</div>
                  </div>
                  <StatusBadge status={m.status} />
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <Meter value={m.oee} max={100} marker={OEE_TARGET} tone={m.entries === 0 ? 'primary' : m.oee >= OEE_TARGET ? 'good' : m.oee >= 65 ? 'warn' : 'bad'} />
                  <span className="w-14 text-right text-xs tabular-nums">{m.entries ? pct(m.oee) : 'no data'}</span>
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Units produced by day" description="Good vs scrap, all machines" className="lg:col-span-1">
          <ChartLegend items={[{ label: 'Good', color: SERIES[0] }, { label: 'Scrap', color: SERIES[1] }]} />
          <div className="h-[220px]">
            <ResponsiveContainer>
              <BarChart data={trend} margin={{ top: 4, right: 4, left: -8, bottom: 0 }}>
                <CartesianGrid {...gridProps} />
                <XAxis dataKey="date" {...axisProps} tickFormatter={shortDate} minTickGap={20} />
                <YAxis {...axisProps} tickFormatter={numCompact} width={44} />
                <Tooltip cursor={{ fill: 'hsl(var(--muted))' }} content={<ChartTooltip labelFormat={date} format={(v) => num(v)} />} />
                <Bar isAnimationActive={false} dataKey="goodUnits" name="Good" stackId="u" fill={SERIES[0]} stroke="hsl(var(--card))" strokeWidth={1} />
                <Bar isAnimationActive={false} dataKey="scrapUnits" name="Scrap" stackId="u" fill={SERIES[1]} radius={[4, 4, 0, 0]} stroke="hsl(var(--card))" strokeWidth={1} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Panel>

        <Panel title="Quality" description="14 days, overall and by machine">
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(metricLabel) as (keyof typeof metricLabel)[]).map((k) => (
              <button key={k} type="button" onClick={() => setMetric(k)} className={cn('rounded-md border px-2.5 py-2 text-left transition-colors', metric === k ? 'border-primary bg-accent' : 'hover:bg-muted')}>
                <div className="text-xs text-muted-foreground">{metricLabel[k]}</div>
                <div className="figure text-xl">{overall ? pct(overall[k]) : '—'}</div>
              </button>
            ))}
          </div>
          <div className="mt-4 space-y-2.5">
            {ran.map((m) => (
              <div key={m.machineId}>
                <div className="flex justify-between text-xs"><span>{m.machineName}</span><span className="tabular-nums">{pct(m[metric])}</span></div>
                <Meter value={m[metric]} max={metric === 'defectRate' || metric === 'reworkRate' ? Math.max(5, ...ran.map((x) => x[metric])) : 100} className="mt-1" />
              </div>
            ))}
          </div>
        </Panel>

        <Panel title="Efficiency" description="14 days, overall and by machine">
          <div className="grid grid-cols-2 gap-2">
            {(Object.keys(effLabel) as (keyof typeof effLabel)[]).map((k) => (
              <button key={k} type="button" onClick={() => setEff(k)} className={cn('rounded-md border px-2.5 py-2 text-left transition-colors', eff === k ? 'border-primary bg-accent' : 'hover:bg-muted')}>
                <div className="text-xs text-muted-foreground">{effLabel[k]}</div>
                <div className="figure text-xl">{overall ? pct(overall[k]) : '—'}</div>
              </button>
            ))}
          </div>
          <div className="mt-4 space-y-2.5">
            {ran.map((m) => (
              <div key={m.machineId}>
                <div className="flex justify-between text-xs"><span>{m.machineName}</span><span className="tabular-nums">{pct(m[eff])}</span></div>
                <Meter value={m[eff]} max={100} marker={eff === 'oee' ? OEE_TARGET : undefined} tone={eff === 'oee' ? (m.oee >= OEE_TARGET ? 'good' : 'warn') : 'primary'} className="mt-1" />
              </div>
            ))}
          </div>
          <p className="mt-3 text-[11px] text-muted-foreground">Utilisation = run time ÷ available time.</p>
        </Panel>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */

function InventoryTab({ s, rows, loading }: { s: Filled; rows: InventoryRow[]; loading: boolean }) {
  const { can } = useAuth();
  const attention = rows.filter((r) => r.status !== 'Healthy').sort((a, b) => (a.status === 'Critical' ? -1 : 1) - (b.status === 'Critical' ? -1 : 1));
  const cover = rows.filter((r) => r.daysOfCover !== null).sort((a, b) => (a.daysOfCover ?? 0) - (b.daysOfCover ?? 0)).slice(0, 6);
  const eoq = rows.filter((r) => r.type !== 'product' && r.eoq).sort((a, b) => (a.daysOfCover ?? 999) - (b.daysOfCover ?? 999)).slice(0, 5);
  if (loading && !rows.length) return <LoadingState />;
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Panel title="Stock value" description="Materials and finished goods">
        <div className="grid grid-cols-2 gap-4">
          <Stat label="Materials" value={inrCompact(s.inventory.materialValue)} />
          <Stat label="Finished goods" value={inrCompact(s.inventory.finishedGoodsValue)} />
        </div>
        <div className="mt-4 flex h-2 overflow-hidden rounded-full bg-muted">
          <div style={{ width: `${(s.inventory.materialValue / (s.inventory.materialValue + s.inventory.finishedGoodsValue || 1)) * 100}%`, background: SERIES[0] }} />
          <div className="ml-0.5 flex-1" style={{ background: SERIES[1] }} />
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2 text-center">
          <Stat label="Healthy" value={s.inventory.healthy} />
          <Stat label="Reorder" value={<span className="text-warning">{s.inventory.reorder}</span>} />
          <Stat label="Critical" value={<span className="text-destructive">{s.inventory.critical}</span>} />
        </div>
      </Panel>

      <Panel title="Needs attention" description="At or below reorder point" actions={<Link to="/inventory" className="text-xs text-primary hover:underline">Stock overview</Link>} bodyClassName="p-0">
        {attention.length === 0 ? <EmptyState title="All stock is healthy" /> : (
          <ul className="divide-y">
            {attention.map((r) => (
              <li key={r._id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium">{r.name}</div>
                  <div className="text-xs text-muted-foreground">{num(r.currentStock, 2)} {r.uom} · reorder at {num(r.reorderPoint)}</div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={r.status} />
                  {can(r.type === 'product' ? 'production.create' : 'grn.create') && <Button asChild size="sm" variant="ghost" className="h-7 px-2"><Link to={r.type === 'product' ? '/productproduction-entry' : '/rawmaterialstock-entry'}>{r.type === 'product' ? 'Produce' : 'Order'}</Link></Button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Days of cover" description="Stock ÷ average daily usage (30 days)">
        <div className="space-y-3">
          {cover.map((r) => (
            <div key={r._id}>
              <div className="flex justify-between text-xs"><span className="truncate pr-2">{r.name}</span><span className="tabular-nums">{r.daysOfCover} days</span></div>
              <Meter value={r.daysOfCover ?? 0} max={60} marker={r.leadTime} tone={(r.daysOfCover ?? 0) <= r.leadTime ? 'bad' : (r.daysOfCover ?? 0) <= r.leadTime * 2 ? 'warn' : 'good'} className="mt-1" />
            </div>
          ))}
          <p className="text-[11px] text-muted-foreground">Marker = lead time. Below it, stock runs out before a new order can arrive.</p>
        </div>
      </Panel>

      <Panel title="Economic order quantities" description="√(2 × annual demand × ₹2,000 per order ÷ 20% holding cost)" className="lg:col-span-3" bodyClassName="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground"><th className="px-4 py-2 font-medium">Material</th><th className="px-4 py-2 text-right font-medium">Avg daily use</th><th className="px-4 py-2 text-right font-medium">EOQ</th><th className="px-4 py-2 text-right font-medium">Suggested reorder point</th><th className="px-4 py-2 text-right font-medium">Current reorder point</th></tr></thead>
            <tbody>
              {eoq.map((r) => (
                <tr key={r._id} className="border-b last:border-0">
                  <td className="px-4 py-2">{r.name}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{num(r.avgDailyUsage, 2)} {r.uom}</td>
                  <td className="px-4 py-2 text-right font-medium tabular-nums">{num(r.eoq)} {r.uom}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{num(r.suggestedReorderPoint)}</td>
                  <td className={cn('px-4 py-2 text-right tabular-nums', (r.suggestedReorderPoint ?? 0) > r.reorderPoint && 'text-warning')}>{num(r.reorderPoint)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function SalesTab({ s, orders, byCustomer }: { s: Filled; orders: Order[]; byCustomer: { customerName: string; productName: string; totalQuantity: number; totalRevenue: number }[] }) {
  const { can } = useAuth();
  const upcoming = orders.slice().sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate)).slice(0, 6);
  const customers = useMemo(() => {
    const m: Record<string, number> = {};
    byCustomer.forEach((r) => (m[r.customerName] = (m[r.customerName] ?? 0) + r.totalRevenue));
    return Object.entries(m).map(([name, revenue]) => ({ name, revenue })).sort((a, b) => b.revenue - a.revenue);
  }, [byCustomer]);
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile label="Invoiced this month" value={inrCompact(s.sales.monthRevenue)} footer="Ex-GST" to={can('invoicing.view') ? '/invoices' : undefined} />
        <KpiTile label="Open orders" value={num(s.sales.openOrders)} footer={`${inrCompact(s.sales.openOrderValue)} still to deliver`} to="/in-progressorders" />
        <KpiTile label="Late deliveries" value={num(s.sales.delayedOrders)} footer="Past the promised date" to="/orderupdate" />
        <KpiTile label="Receivable" value={inrCompact(s.sales.receivable)} footer="Invoiced, not yet paid" to="/ledgermanagement" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Next deliveries" actions={<Link to="/orderupdate" className="text-xs text-primary hover:underline">Record deliveries</Link>} bodyClassName="p-0">
          {upcoming.length === 0 ? <EmptyState title="No open orders" action={<Button asChild size="sm"><Link to="/ordermanagement">New order</Link></Button>} /> : (
            <ul className="divide-y">
              {upcoming.map((o) => {
                const late = new Date(o.deliveryDate) < new Date(new Date().setHours(0, 0, 0, 0));
                return (
                  <li key={o._id}>
                    <Link to={`/orders/${o._id}`} className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-accent/40">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{o.orderNumber} · {o.customerId?.customerName}</div>
                        <div className="text-xs text-muted-foreground">{num(o.remainingQuantity)} {o.productId?.productName} to go</div>
                      </div>
                      <StatusBadge status={late ? `Late ${date(o.deliveryDate)}` : relativeDays(o.deliveryDate)} tone={late ? 'bad' : 'muted'} />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Panel>
        <Panel title="Orders booked this month by customer" description="Ex-GST order value">
          {customers.length === 0 ? <EmptyState title="No orders this month yet" /> : (
            <div className="space-y-3">
              {customers.map((c) => (
                <div key={c.name}>
                  <div className="flex justify-between text-sm"><span className="truncate pr-2">{c.name}</span><span className="font-medium tabular-nums">{inr(c.revenue)}</span></div>
                  <Meter value={c.revenue} max={customers[0].revenue} className="mt-1" />
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ */

function FinancialTab({ f, s, loading }: { f: FinanceRecord | null; s: Filled; loading: boolean }) {
  if (loading && !f) return <LoadingState />;
  if (!f) return <Panel><EmptyState title="No monthly finance yet" description="Record a month to see profit, break-even and cash flow." action={<Button asChild><Link to="/finance">Add monthly finance</Link></Button>} /></Panel>;
  const prev = f.previous;
  const breakdown = [
    ['Raw material', f.rawMaterialCost], ['Packaging', f.packagingCost], ['Labour', f.laborCost], ['Utilities', f.utilityCost],
    ['Overheads', f.overheadCosts], ['Maintenance', f.machineMaintenanceCost], ['Depreciation', f.machineDepreciationCost],
  ] as [string, number][];
  const totalProd = f.productionCost || 1;
  const change = (a: number, b?: number) => (b ? ((a - b) / Math.abs(b)) * 100 : null);
  const aboveBep = f.breakevenPoint ? ((f.unitsSold - f.breakevenPoint) / f.breakevenPoint) * 100 : null;
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile label={`Revenue · ${periodLabel(f.period)}`} value={inrCompact(f.totalRevenue)} delta={change(f.totalRevenue, prev?.totalRevenue)} deltaLabel="% vs previous" />
        <KpiTile label="Gross margin" value={pct(f.grossProfitMargin)} footer={inr(f.grossProfit)} delta={prev ? f.grossProfitMargin - prev.grossProfitMargin : null} deltaLabel=" pts" />
        <KpiTile label="Net profit" value={inrCompact(f.netProfit)} footer={`${pct(f.netProfitMargin)} of revenue`} delta={change(f.netProfit, prev?.netProfit)} deltaLabel="% vs previous" />
        <KpiTile label="Inventory turnover" value={`${f.inventoryTurnover.toFixed(2)}×`} footer="COGS ÷ average inventory" />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Production cost breakdown" description={`${inr(f.productionCost)} · ${inrUnit(f.costPerUnit)} per unit`}>
          <div className="space-y-2.5">
            {breakdown.map(([k, v]) => (
              <div key={k}>
                <div className="flex justify-between text-sm"><span>{k}</span><span className="tabular-nums">{inrCompact(v)} <span className="text-xs text-muted-foreground">{((v / totalProd) * 100).toFixed(1)}%</span></span></div>
                <Meter value={v} max={totalProd} className="mt-1" />
              </div>
            ))}
          </div>
        </Panel>
        <Panel title="Break-even" description="Fixed costs ÷ (price − variable cost per unit)">
          <div className="grid grid-cols-2 gap-4">
            <Stat label="Break-even volume" value={f.breakevenPoint ? numCompact(f.breakevenPoint) : '—'} sub="units / month" />
            <Stat label="Units sold" value={numCompact(f.unitsSold)} />
            <Stat label="Break-even revenue" value={inrCompact(f.breakevenRevenue)} />
            <Stat label="Contribution / unit" value={inrUnit(f.sellingPricePerUnit - f.variableCostPerUnit)} />
          </div>
          {aboveBep !== null && (
            <div className={cn('mt-4 flex items-center gap-2 rounded-md px-3 py-2 text-sm', aboveBep >= 0 ? 'bg-success/10' : 'bg-destructive/10')}>
              {aboveBep >= 0 ? <TrendingUp className="h-4 w-4 text-success" /> : <TrendingDown className="h-4 w-4 text-destructive" />}
              Sales are {Math.abs(aboveBep).toFixed(1)}% {aboveBep >= 0 ? 'above' : 'below'} break-even
            </div>
          )}
        </Panel>
        <Panel title="Cash" description={periodLabel(f.period)}>
          <div className="grid grid-cols-2 gap-4">
            <Stat label="Money in" value={inrCompact(f.monthlyInflow)} />
            <Stat label="Money out" value={inrCompact(f.monthlyOutflow)} />
            <Stat label="Net cash flow" value={<span className={f.netCashFlow < 0 ? 'text-destructive' : 'text-success'}>{inrCompact(f.netCashFlow)}</span>} />
            <Stat label="Net position today" value={inrCompact(s.sales.receivable - s.sales.payable)} sub="receivable − payable" />
          </div>
          {f.upcomingPayments.length > 0 && (
            <div className="mt-4 border-t pt-3">
              <div className="mb-2 text-xs font-medium text-muted-foreground">Upcoming payments</div>
              <ul className="space-y-1.5 text-sm">
                {f.upcomingPayments.slice(0, 4).map((u, i) => (
                  <li key={i} className="flex justify-between gap-2"><span className="truncate">{u.name}</span><span className="whitespace-nowrap tabular-nums">{inrCompact(u.amount)} · {u.dueInDays}d</span></li>
                ))}
              </ul>
            </div>
          )}
        </Panel>
      </div>
      {f.costReductionSuggestions.length > 0 && (
        <Panel title="Cost reduction ideas" actions={<Link to={`/finance?period=${f.period}`} className="text-xs text-primary hover:underline">Edit month</Link>}>
          <div className="grid gap-3 md:grid-cols-3">
            {f.costReductionSuggestions.map((c, i) => (
              <div key={i} className="rounded-md border p-3">
                <div className="flex items-center justify-between gap-2"><span className="font-medium">{c.area}</span><StatusBadge status={`${c.impact} impact`} tone={c.impact === 'High' ? 'info' : 'muted'} /></div>
                <p className="mt-1 text-sm text-muted-foreground">{c.description}</p>
                <div className="mt-2 text-sm">Saves <span className="font-semibold">{inrUnit(c.savingPerUnit)}</span> per unit · ≈ {inrCompact(c.savingPerUnit * f.unitsSold)} / month</div>
              </div>
            ))}
          </div>
        </Panel>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ */

function InsightsTab({ s, inv, machines, f }: { s: Filled; inv: InventoryRow[]; machines: MachineAgg[]; f: FinanceRecord | null }) {
  const insights: { icon: typeof Lightbulb; tone: 'bad' | 'warn' | 'info'; title: string; body: string; link?: string; cta?: string }[] = [];
  const low = machines.filter((m) => m.entries && m.oee < OEE_TARGET).sort((a, b) => a.oee - b.oee);
  for (const m of low.slice(0, 2)) {
    const weakest = (['availability', 'performance', 'quality'] as const).reduce((w, k) => (m[k] < m[w] ? k : w), 'availability' as 'availability' | 'performance' | 'quality');
    const why = { availability: `stoppages — ${num(m.downtimeMinutes)} min downtime and ${num(m.changeoverMinutes)} min changeovers in 14 days`, performance: 'running slower than its ideal cycle time', quality: `scrap — ${pct(m.defectRate)} of output rejected` }[weakest];
    insights.push({ icon: Wrench, tone: 'warn', title: `${m.machineName} OEE ${pct(m.oee)} is below the ${OEE_TARGET}% target`, body: `The biggest loss is ${weakest} (${pct(m[weakest])}), mainly ${why}.`, link: '/production', cta: 'See production records' });
  }
  for (const r of inv.filter((x) => x.type !== 'product' && x.daysOfCover !== null && x.daysOfCover <= x.leadTime + 3).slice(0, 3)) {
    insights.push({ icon: AlertTriangle, tone: 'bad', title: `Order ${r.name} now`, body: `${r.daysOfCover} days of cover left at ${num(r.avgDailyUsage, 2)} ${r.uom}/day, and the supplier needs ${r.leadTime} days. Economic order: ${num(r.eoq)} ${r.uom}.`, link: '/rawmaterialstock-entry', cta: 'Record stock intake' });
  }
  for (const r of inv.filter((x) => x.suggestedReorderPoint !== null && x.reorderPoint && x.suggestedReorderPoint > x.reorderPoint * 1.25).slice(0, 2)) {
    insights.push({ icon: Boxes, tone: 'info', title: `Raise the reorder point of ${r.name}`, body: `Current usage needs a reorder point of about ${num(r.suggestedReorderPoint)} ${r.uom} (usage × lead time + safety stock); it's set to ${num(r.reorderPoint)}.` });
  }
  if (s.sales.delayedOrders) insights.push({ icon: ShoppingCart, tone: 'warn', title: `${s.sales.delayedOrders} order${s.sales.delayedOrders === 1 ? ' is' : 's are'} past the delivery date`, body: 'Dispatch available stock or agree a new date with the customer.', link: '/orderupdate', cta: 'Record deliveries' });
  const overdue = s.alerts.filter((a) => a.type === 'payment');
  if (overdue.length) insights.push({ icon: IndianRupee, tone: 'warn', title: `${overdue.length} customer payment${overdue.length === 1 ? ' is' : 's are'} overdue`, body: overdue.slice(0, 3).map((a) => a.title.replace('Payment overdue from ', '')).join(', '), link: '/ledgermanagement', cta: 'Open ledgers' });
  if (f && f.netProfitMargin < 5) insights.push({ icon: TrendingDown, tone: 'warn', title: `Net margin was ${pct(f.netProfitMargin)} in ${periodLabel(f.period)}`, body: `Production cost was ${inrUnit(f.costPerUnit)} per unit against an average price of ${inrUnit(f.sellingPricePerUnit)}. Review the cost reduction ideas.`, link: '/financialdashboard', cta: 'Financial dashboard' });

  if (!insights.length) return <Panel><EmptyState icon={Lightbulb} title="Nothing to flag" description="Machines are at target, stock is covered and customers are paying on time." /></Panel>;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {insights.map((i, k) => (
        <div key={k} className={cn('rounded-lg border bg-card p-4 shadow-sm', i.tone === 'bad' && 'border-destructive/40', i.tone === 'warn' && 'border-warning/40')}>
          <div className="flex items-start gap-3">
            <i.icon className={cn('mt-0.5 h-5 w-5 shrink-0', i.tone === 'bad' ? 'text-destructive' : i.tone === 'warn' ? 'text-warning' : 'text-primary')} />
            <div>
              <div className="font-medium">{i.title}</div>
              <p className="mt-1 text-sm text-muted-foreground">{i.body}</p>
              {i.link && <Link to={i.link} className="mt-2 inline-flex items-center gap-1 text-sm text-primary hover:underline">{i.cta}<ArrowRight className="h-3.5 w-3.5" /></Link>}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
