import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ClipboardList, Plus } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useFetch } from '@/hooks/useFetch';
import { useToast } from '@/hooks/use-toast';
import { date, num, pct } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/common/PageHeader';
import { DataTable, type Column } from '@/components/common/DataTable';
import { EmptyState, ErrorState, LoadingState, Meter, StatusBadge } from '@/components/common/ui';
import { PlainSelect } from '@/components/form/fields';
import { OrderFormDialog } from './OrderFormDialog';
import { PRIORITY, STATUS, type OrderStatus, type ProductionOrder } from './orderTypes';

interface ListResponse {
  items: ProductionOrder[];
  total: number;
  summary: { byStatus: Record<OrderStatus, number>; overdue: number; overproduced: number };
}

const FILTERS: Array<{ value: string; label: string }> = [
  { value: 'draft,planned,released,in_progress', label: 'Open (not closed)' },
  { value: 'released,in_progress', label: 'Released and in progress' },
  { value: 'draft,planned', label: 'Draft and planned' },
  { value: 'completed,partially_completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'all', label: 'All orders' },
];

/** Production orders (D8 slice 5): what to make, by when, and how far each order is. Pilot and unified companies. */
export default function ProductionOrdersPage() {
  const { can } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [status, setStatus] = useState(FILTERS[0].value);
  const [overdue, setOverdue] = useState(false);
  const [creating, setCreating] = useState(false);
  const list = useFetch<ListResponse>(`/production-orders?pageSize=200${status !== 'all' ? `&status=${status}` : ''}${overdue ? '&overdue=true' : ''}`);

  if (list.error && /not enabled/.test(list.error))
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title="Production orders" icon={ClipboardList} />
        <EmptyState icon={ClipboardList} title="Not enabled for this company" description="Production orders come with the production run entry (pilot)." />
      </div>
    );

  const cols: Column<ProductionOrder>[] = [
    { key: 'number', header: 'Order', value: (o) => o.number, cell: (o) => <div><Link to={`/production-orders/${o.id}`} className="font-medium text-primary hover:underline" data-order={o.number}>{o.number}</Link><div className="text-xs text-muted-foreground">{PRIORITY[o.priority]} priority</div></div> },
    { key: 'product', header: 'Product', value: (o) => `${o.productName} ${o.productCode}`, cell: (o) => <div>{o.productName}<div className="text-xs text-muted-foreground">{o.productCode}</div></div> },
    { key: 'customer', header: 'Customer', value: (o) => `${o.customerName ?? ''} ${o.customerReference ?? ''}`, hideOnMobile: true, cell: (o) => <div>{o.customerName ?? <span className="text-muted-foreground">Stock</span>}{o.customerReference && <div className="text-xs text-muted-foreground">{o.customerReference}</div>}</div> },
    { key: 'ordered', header: 'Ordered', align: 'right', value: (o) => o.progress.ordered, cell: (o) => <span className="tabular-nums">{num(o.progress.ordered)}</span> },
    {
      key: 'progress',
      header: 'Good made',
      value: (o) => o.progress.completion,
      cell: (o) => (
        <div className="min-w-[140px]">
          <div className="flex justify-between text-xs tabular-nums"><span>{num(o.progress.good)}</span><span className={cn(o.progress.overproduction > 0 && 'font-semibold text-warning')}>{pct(o.progress.completion, 0)}</span></div>
          <Meter value={Math.min(o.progress.completion, 100)} tone={o.progress.overproduction > 0 ? 'warn' : o.progress.completion >= 100 ? 'good' : 'primary'} />
          {o.progress.overproduction > 0 && <div className="text-[11px] text-warning">{num(o.progress.overproduction)} over the order</div>}
        </div>
      ),
    },
    { key: 'end', header: 'Planned end', value: (o) => o.plannedEndDate ?? '', cell: (o) => <span className={cn(o.overdue && 'font-semibold text-destructive')}>{o.plannedEndDate ? date(o.plannedEndDate) : '—'}{o.overdue ? ' · overdue' : ''}</span> },
    { key: 'status', header: 'Status', value: (o) => o.status, cell: (o) => <StatusBadge status={STATUS[o.status].label} tone={STATUS[o.status].tone} /> },
  ];

  const s = list.data?.summary;
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Production orders"
        icon={ClipboardList}
        description="What to make, how many good units and by when. Runs recorded against an order on the production run entry count towards it; producing more than ordered needs a manager's authorisation with a reason."
        actions={can('production.plan') && <Button id="new-order" onClick={() => setCreating(true)}><Plus className="mr-1.5 h-4 w-4" />New order</Button>}
      />
      {s && (
        <div className="mb-4 flex flex-wrap gap-2 text-sm" id="orders-summary">
          <StatusBadge status={`${s.byStatus.released + s.byStatus.in_progress} taking runs`} tone="info" />
          {s.overdue > 0 && <StatusBadge status={`${s.overdue} overdue`} tone="bad" />}
          {s.overproduced > 0 && <StatusBadge status={`${s.overproduced} over-produced`} tone="warn" />}
        </div>
      )}
      {list.loading && !list.data ? <LoadingState /> : list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : (
        <DataTable
          rows={list.data?.items}
          columns={cols}
          rowKey={(o) => o.id}
          onRowClick={(o) => navigate(`/production-orders/${o.id}`)}
          searchPlaceholder="Search number, product, customer, reference…"
          exportName="production-orders"
          initialSort={{ key: 'end', dir: 'asc' }}
          toolbar={
            <div className="flex flex-wrap items-center gap-3">
              <PlainSelect value={status} onChange={setStatus} options={FILTERS} className="h-9 w-[220px]" />
              <label className="flex items-center gap-2 text-sm"><input id="orders-overdue" type="checkbox" className="h-4 w-4" checked={overdue} onChange={(e) => setOverdue(e.target.checked)} />Overdue only</label>
            </div>
          }
          empty={<EmptyState icon={ClipboardList} title="No production orders" description={can('production.plan') ? 'Create an order, plan it and release it to the production run entry.' : 'Orders created by the planners appear here.'} />}
        />
      )}
      {creating && (
        <OrderFormDialog
          onClose={() => setCreating(false)}
          onSaved={(o) => {
            toast({ title: `${o.number} created`, description: 'Saved as a draft.' });
            navigate(`/production-orders/${o.id}`);
          }}
        />
      )}
    </div>
  );
}
