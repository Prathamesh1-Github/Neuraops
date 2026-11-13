import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Users } from 'lucide-react';
import { useFetch } from '@/hooks/useFetch';
import { date, inr, num, pct } from '@/lib/format';
import { cn } from '@/lib/utils';
import { PageHeader } from '@/components/common/PageHeader';
import { KpiTile, Panel, Meter, StatusBadge, EmptyState, LoadingState } from '@/components/common/ui';
import { Combobox } from '@/components/form/fields';
import type { Customer, Order } from '@/types';

interface Insights { activeCustomers: number; totalCustomers: number; avgOrderQuantity: number; avgOrderValue: number; topCustomers: { _id: string; customerName: string; totalOrders: number; totalQuantity: number; totalValue: number }[] }
interface Churn { totalCustomers: number; churningCustomers: number; churningList: { _id: string; customerName: string }[]; increasingVolume: number; decreasingVolume: number; retentionRate: number }

export default function CustomerInsightsPage() {
  const insights = useFetch<Insights>('/orders/customer-insights');
  const churn = useFetch<Churn>('/customer-insights/churn');
  const customers = useFetch<Customer[]>('/businessCustomer', (r) => r.customers);
  const [selected, setSelected] = useState<string>('');
  const orders = useFetch<Order[]>(selected ? `/orders/customer/${selected}` : null);
  const customer = customers.data?.find((c) => c._id === selected);
  const top = insights.data?.topCustomers ?? [];

  const totals = (orders.data ?? []).reduce((a, o) => ({ value: a.value + o.totalOrderValue, pending: a.pending + Math.max(o.pendingAmount, 0), qty: a.qty + o.quantityOrdered }), { value: 0, pending: 0, qty: 0 });

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <PageHeader title="Customer insights" description="Who buys the most, who is ordering more or less, and each customer's order history." icon={Users} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile label="Active customers" value={insights.data ? `${insights.data.activeCustomers}` : '—'} unit={insights.data ? `of ${insights.data.totalCustomers}` : undefined} footer="Ordered in the last 30 days" />
        <KpiTile label="Retention" value={churn.data ? pct(churn.data.retentionRate, 0) : '—'} footer={churn.data ? `${churn.data.churningCustomers} with no order in 60 days` : undefined} />
        <KpiTile label="Average order value" value={insights.data ? inr(insights.data.avgOrderValue) : '—'} footer="Incl. GST" />
        <KpiTile label="Volume trend" value={churn.data ? `${churn.data.increasingVolume} ↑ · ${churn.data.decreasingVolume} ↓` : '—'} footer="Customers ordering more / less than the previous 30 days" />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Panel title="Top customers" description="All-time order value">
          {insights.loading ? <LoadingState /> : top.length === 0 ? <EmptyState title="No orders yet" /> : (
            <div className="space-y-3">
              {top.map((c, i) => (
                <button key={c._id} type="button" onClick={() => setSelected(c._id)} className={cn('block w-full rounded-md p-2 text-left hover:bg-muted', selected === c._id && 'bg-accent')}>
                  <div className="flex justify-between text-sm"><span className="font-medium">{i + 1}. {c.customerName}</span><span className="tabular-nums">{inr(c.totalValue)}</span></div>
                  <Meter value={c.totalValue} max={top[0].totalValue} className="mt-1.5" />
                  <div className="mt-1 text-xs text-muted-foreground">{c.totalOrders} orders · {num(c.totalQuantity)} units</div>
                </button>
              ))}
            </div>
          )}
        </Panel>
        <Panel title="At risk" description="No order in the last 60 days">
          {churn.data?.churningList.length ? (
            <ul className="space-y-2">
              {churn.data.churningList.map((c) => (
                <li key={c._id}><button type="button" onClick={() => setSelected(c._id)} className="text-sm text-primary hover:underline">{c.customerName}</button></li>
              ))}
            </ul>
          ) : <EmptyState title="Every customer ordered recently" />}
        </Panel>
      </div>

      <Panel
        title="Customer history"
        actions={<div className="w-72"><Combobox value={selected} onChange={setSelected} options={(customers.data ?? []).map((c) => ({ value: c._id, label: c.customerName, hint: c.preferredPaymentTerms }))} placeholder="Choose a customer" /></div>}
        bodyClassName="p-0"
      >
        {!selected ? <EmptyState icon={Users} title="Choose a customer" description="See every order, what was delivered and what is still owed." /> : orders.loading ? <LoadingState /> : (
          <>
            <div className="grid gap-4 border-b p-4 sm:grid-cols-4">
              <div><div className="text-xs text-muted-foreground">Customer</div><div className="font-medium">{customer?.customerName}</div><div className="text-xs text-muted-foreground">{customer?.contactPerson} · {customer?.phoneNumber}</div></div>
              <div><div className="text-xs text-muted-foreground">Orders</div><div className="figure text-xl">{num(orders.data?.length ?? 0)}</div><div className="text-xs text-muted-foreground">{num(totals.qty)} units</div></div>
              <div><div className="text-xs text-muted-foreground">Total value</div><div className="figure text-xl">{inr(totals.value)}</div></div>
              <div><div className="text-xs text-muted-foreground">Outstanding</div><div className="figure text-xl">{inr(totals.pending)}</div><div className="text-xs text-muted-foreground">{customer?.preferredPaymentTerms}</div></div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground"><th className="px-4 py-2 font-medium">Order</th><th className="px-3 py-2 font-medium">Product</th><th className="px-3 py-2 text-right font-medium">Qty</th><th className="px-3 py-2 text-right font-medium">Delivered</th><th className="px-3 py-2 text-right font-medium">Value</th><th className="px-3 py-2 font-medium">Status</th><th className="px-4 py-2 font-medium">Payment</th></tr></thead>
                <tbody>
                  {(orders.data ?? []).map((o) => (
                    <tr key={o._id} className="border-b last:border-0">
                      <td className="px-4 py-2.5"><Link to={`/orders/${o._id}`} className="font-medium text-primary hover:underline">{o.orderNumber}</Link><div className="text-xs text-muted-foreground">{date(o.orderDate)}</div></td>
                      <td className="px-3 py-2.5">{o.productId?.productName}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{num(o.quantityOrdered)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{num(o.quantityDelivered)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{inr(o.totalOrderValue)}</td>
                      <td className="px-3 py-2.5"><StatusBadge status={o.status} /></td>
                      <td className="px-4 py-2.5"><StatusBadge status={o.financialStatus} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!orders.data?.length && <EmptyState title="No orders from this customer yet" />}
            </div>
          </>
        )}
      </Panel>
    </div>
  );
}
