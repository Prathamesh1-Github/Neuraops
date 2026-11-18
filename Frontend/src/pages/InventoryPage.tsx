import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { Link, useNavigate } from 'react-router-dom';
import { Boxes, PackagePlus, Layers, ShieldAlert } from 'lucide-react';
import { useFetch } from '@/hooks/useFetch';
import { inr, num } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/common/PageHeader';
import { DataTable, type Column } from '@/components/common/DataTable';
import { KpiTile, StatusBadge, Meter } from '@/components/common/ui';
import { NumberInput } from '@/components/form/fields';
import type { InventoryRow } from '@/types';

interface Overview {
  assumptions: { orderingCost: number; setupCost: number; holdingRate: number; windowDays: number };
  materials: InventoryRow[];
  products: InventoryRow[];
  totals: { items: number; healthy: number; reorder: number; critical: number; materialValue: number; finishedGoodsValue: number };
}

const TYPES = [
  { value: 'all', label: 'All' },
  { value: 'raw', label: 'Raw materials' },
  { value: 'packaging', label: 'Packaging' },
  { value: 'product', label: 'Products' },
] as const;

export default function InventoryPage() {
  const { can } = useAuth();
  const navigate = useNavigate();
  // Every balance should equal the sum of its stock movements; anything else needs a count.
  const recon = useFetch<{ mismatches: Array<{ type: string; _id: string; name: string; difference: number }> }>('/inventory/reconciliation');
  const [type, setType] = useState<(typeof TYPES)[number]['value']>('all');
  const [a, setA] = useState({ orderingCost: 2000, setupCost: 5000, holdingRate: 20 });
  const [applied, setApplied] = useState(a);
  const { data, loading, error, reload } = useFetch<Overview>(`/dashboard/inventory?orderingCost=${applied.orderingCost}&setupCost=${applied.setupCost}&holdingRate=${applied.holdingRate}`);
  const rows = [...(data?.materials ?? []), ...(data?.products ?? [])].filter((r) => type === 'all' || r.type === type);

  const columns: Column<InventoryRow>[] = [
    { key: 'name', header: 'Item', value: (r) => r.name, cell: (r) => (<div><div className="font-medium">{r.name}</div><div className="text-xs text-muted-foreground">{r.code} · {r.type === 'raw' ? 'Raw material' : r.type === 'packaging' ? 'Packaging' : 'Product'}</div></div>) },
    {
      key: 'stock', header: 'Stock vs reorder point', value: (r) => r.currentStock,
      cell: (r) => (
        <div className="min-w-[170px]">
          <div className="flex justify-between text-xs"><span className="font-medium tabular-nums">{num(r.currentStock, 2)} {r.uom}</span><span className="text-muted-foreground">ROP {num(r.reorderPoint)}</span></div>
          <Meter value={r.currentStock} max={Math.max(r.reorderPoint * 2, r.currentStock)} marker={r.reorderPoint} tone={r.status === 'Critical' ? 'bad' : r.status === 'Reorder' ? 'warn' : 'good'} className="mt-1" />
        </div>
      ),
    },
    { key: 'status', header: 'Status', value: (r) => ({ Critical: 0, Reorder: 1, Healthy: 2 })[r.status], cell: (r) => <StatusBadge status={r.status} /> },
    { key: 'use', header: 'Avg daily use', align: 'right', value: (r) => r.avgDailyUsage, cell: (r) => (r.avgDailyUsage ? `${num(r.avgDailyUsage, 2)}` : '—'), hideOnMobile: true },
    {
      key: 'cover', header: 'Days of cover', align: 'right', value: (r) => r.daysOfCover ?? 9999,
      cell: (r) => (r.daysOfCover === null ? <span className="text-muted-foreground">no usage</span> : <span className={cn('font-medium', r.daysOfCover <= r.leadTime ? 'text-destructive' : r.daysOfCover <= r.leadTime * 2 ? 'text-warning' : '')}>{r.daysOfCover}</span>),
    },
    { key: 'lead', header: 'Lead time', align: 'right', value: (r) => r.leadTime, cell: (r) => `${r.leadTime} d`, hideOnMobile: true },
    { key: 'srop', header: 'Suggested ROP', align: 'right', value: (r) => r.suggestedReorderPoint ?? 0, cell: (r) => <span className={cn((r.suggestedReorderPoint ?? 0) > r.reorderPoint && 'text-warning')}>{num(r.suggestedReorderPoint)}</span>, hideOnMobile: true },
    { key: 'eoq', header: 'EOQ / batch', align: 'right', value: (r) => r.eoq ?? 0, cell: (r) => (r.eoq ? num(r.eoq) : '—') },
    { key: 'value', header: 'Value', align: 'right', value: (r) => r.stockValue, cell: (r) => inr(r.stockValue) },
    {
      key: 'act', header: '',
      cell: (r) => (r.type === 'product' ? can('production.create') : can('grn.create'))
        ? <Button asChild size="sm" variant="ghost" className="h-7 px-2" onClick={(e) => e.stopPropagation()}><Link to={r.type === 'product' ? '/productproduction-entry' : '/rawmaterialstock-entry'}>{r.type === 'product' ? 'Produce' : 'Receive'}</Link></Button>
        : null,
    },
  ];

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        title="Stock overview"
        description="Every material and product against its reorder point, with days of cover and economic order quantities from the last 30 days of actual usage. Click an item for its stock card."
        icon={Boxes}
        actions={<>
          {can('production.create') && <Button variant="outline" asChild><Link to="/productproduction-entry"><Layers className="mr-1.5 h-4 w-4" />Record production</Link></Button>}
          {can('grn.create') && <Button asChild><Link to="/rawmaterialstock-entry"><PackagePlus className="mr-1.5 h-4 w-4" />Receive stock</Link></Button>}
        </>}
      />
      {(recon.data?.mismatches.length ?? 0) > 0 && (
        <div className="mb-4 flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <span>
            {recon.data!.mismatches.length} item{recon.data!.mismatches.length === 1 ? '' : 's'} where the stock balance differs from its recorded movements:{' '}
            {recon.data!.mismatches.slice(0, 5).map((m, i) => (
              <span key={m._id}>{i > 0 && ', '}<Link className="font-medium text-primary hover:underline" to={`/inventory/${m.type}/${m._id}`}>{m.name}</Link></span>
            ))}
            . Open the stock card and record a count to correct it.
          </span>
        </div>
      )}
      <div className="mb-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile label="Material stock value" value={inr(data?.totals.materialValue)} />
        <KpiTile label="Finished goods value" value={inr(data?.totals.finishedGoodsValue)} footer="At production cost" />
        <KpiTile label="At reorder point" value={num(data?.totals.reorder ?? 0)} />
        <KpiTile label="Below safety stock" value={num(data?.totals.critical ?? 0)} />
      </div>

      <div className="mb-4 flex flex-col gap-3 rounded-lg border bg-card p-3 lg:flex-row lg:items-end lg:justify-between">
        <div className="flex flex-wrap gap-1 rounded-md bg-muted p-1">
          {TYPES.map((t) => (
            <button key={t.value} type="button" onClick={() => setType(t.value)} className={cn('rounded px-3 py-1.5 text-sm font-medium', type === t.value ? 'bg-card shadow-sm' : 'text-muted-foreground hover:text-foreground')}>{t.label}</button>
          ))}
        </div>
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); setApplied(a); }}>
          <label className="space-y-1 text-xs text-muted-foreground">Cost per purchase order<NumberInput value={a.orderingCost} prefix="₹" onChange={(v) => setA({ ...a, orderingCost: v ?? 0 })} className="w-36" /></label>
          <label className="space-y-1 text-xs text-muted-foreground">Production setup cost<NumberInput value={a.setupCost} prefix="₹" onChange={(v) => setA({ ...a, setupCost: v ?? 0 })} className="w-36" /></label>
          <label className="space-y-1 text-xs text-muted-foreground">Holding cost / year<NumberInput value={a.holdingRate} suffix="%" onChange={(v) => setA({ ...a, holdingRate: v ?? 0 })} className="w-28" /></label>
          <Button type="submit" variant="outline" size="sm" className="h-9">Recalculate</Button>
        </form>
      </div>

      <DataTable rows={rows} loading={loading} error={error} onRetry={reload} columns={columns} rowKey={(r) => `${r.type}-${r._id}`} onRowClick={(r) => navigate(`/inventory/${r.type}/${r._id}`)} exportName="stock-overview" pageSize={30} initialSort={{ key: 'status', dir: 'asc' }} searchPlaceholder="Search items…" />
      <p className="mt-3 text-xs text-muted-foreground">
        EOQ = √(2 × annual demand × cost per order ÷ (holding % × unit cost)); for products it's the economic production batch using the setup cost.
        Suggested reorder point = average daily use × lead time + safety stock. Unit costs: materials at standard price, products at production cost.
      </p>
    </div>
  );
}
