import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ListChecks, CheckCheck, Plus, Truck, Ban, Loader2, FileText, ArrowLeft, IndianRupee } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useFetch } from '@/hooks/useFetch';
import { useToast } from '@/hooks/use-toast';
import { date, inr, inr2, inrUnit, num, relativeDays } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { PageHeader } from '@/components/common/PageHeader';
import { DataTable, type Column } from '@/components/common/DataTable';
import { KpiTile, Panel, StatusBadge, Meter, LoadingState, ErrorState, EmptyState, DetailList } from '@/components/common/ui';
import type { Invoice, Order } from '@/types';

/* ===================================================================== */
/* Lists                                                                 */
/* ===================================================================== */

export function OrdersListPage({ mode }: { mode: 'open' | 'closed' }) {
  const navigate = useNavigate();
  const { data, loading, error, reload } = useFetch<Order[]>(mode === 'open' ? '/orders/in-progress' : '/orders/completed', (r) => r.orders);
  const today0 = new Date().setHours(0, 0, 0, 0);

  const columns: Column<Order>[] = [
    { key: 'no', header: 'Order', value: (o) => o.orderNumber, cell: (o) => (<div><div className="font-medium">{o.orderNumber}</div><div className="text-xs text-muted-foreground">{date(o.orderDate)}</div></div>) },
    { key: 'cust', header: 'Customer', value: (o) => o.customerId?.customerName, cell: (o) => (<div><div>{o.customerId?.customerName}</div><div className="text-xs text-muted-foreground">{o.productId?.productName}</div></div>) },
    {
      key: 'progress', header: 'Delivered', value: (o) => o.quantityDelivered / o.quantityOrdered,
      cell: (o) => (
        <div className="min-w-[140px]">
          <div className="text-xs tabular-nums">{num(o.quantityDelivered)} / {num(o.quantityOrdered)}</div>
          <Meter value={o.quantityDelivered} max={o.quantityOrdered} className="mt-1" tone={o.status === 'Completed' ? 'good' : 'primary'} />
        </div>
      ),
    },
    mode === 'open'
      ? { key: 'due', header: 'Delivery', value: (o) => o.deliveryDate, cell: (o) => <span className={cn(new Date(o.deliveryDate).getTime() < today0 && 'font-medium text-destructive')}>{date(o.deliveryDate)}<div className="text-xs font-normal text-muted-foreground">{relativeDays(o.deliveryDate)}</div></span> }
      : { key: 'done', header: 'Closed', value: (o) => o.orderCompletionDate, cell: (o) => (<div>{date(o.orderCompletionDate)}<div className="text-xs"><StatusBadge status={o.status} /></div></div>) },
    { key: 'value', header: 'Value', align: 'right', value: (o) => o.totalOrderValue, cell: (o) => inr(o.totalOrderValue) },
    { key: 'pending', header: 'Pending', align: 'right', value: (o) => o.pendingAmount, cell: (o) => <span className={cn(o.pendingAmount > 0.5 ? 'font-medium' : 'text-muted-foreground')}>{inr(Math.max(o.pendingAmount, 0))}</span> },
    { key: 'fin', header: 'Payment', value: (o) => o.financialStatus, cell: (o) => <StatusBadge status={o.financialStatus} />, hideOnMobile: true },
  ];

  const rows = data ?? [];
  const pending = rows.reduce((s, o) => s + Math.max(o.pendingAmount, 0), 0);
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title={mode === 'open' ? 'Orders in progress' : 'Completed orders'}
        description={mode === 'open' ? 'Open orders with delivery progress and balances. Click an order for its invoices and payments.' : 'Delivered and cancelled orders, and what is still owed on them.'}
        icon={mode === 'open' ? ListChecks : CheckCheck}
        actions={mode === 'open'
          ? <><Button variant="outline" asChild><Link to="/orderupdate"><Truck className="mr-1.5 h-4 w-4" />Deliveries & payments</Link></Button><Button asChild><Link to="/ordermanagement"><Plus className="mr-1.5 h-4 w-4" />New order</Link></Button></>
          : <Button variant="outline" asChild><Link to="/in-progressorders">Orders in progress</Link></Button>}
      />
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <KpiTile label={mode === 'open' ? 'Open orders' : 'Closed orders'} value={num(rows.length)} />
        {mode === 'open'
          ? <KpiTile label="Late" value={num(rows.filter((o) => new Date(o.deliveryDate).getTime() < today0).length)} footer="Past the promised delivery date" />
          : <KpiTile label="Fully paid" value={num(rows.filter((o) => o.financialStatus === 'Fully Paid').length)} />}
        <KpiTile label="Pending payment" value={inr(pending)} />
      </div>
      <DataTable rows={data} loading={loading} error={error} onRetry={reload} columns={columns} rowKey={(o) => o._id} onRowClick={(o) => navigate(`/orders/${o._id}`)} exportName={mode === 'open' ? 'open-orders' : 'completed-orders'}
        initialSort={mode === 'open' ? { key: 'due', dir: 'asc' } : { key: 'done', dir: 'desc' }}
        empty={<EmptyState title={mode === 'open' ? 'No open orders' : 'No completed orders yet'} action={mode === 'open' ? <Button asChild><Link to="/ordermanagement">New order</Link></Button> : undefined} />} />
    </div>
  );
}

/* ===================================================================== */
/* Detail                                                                */
/* ===================================================================== */

export function OrderDetailPage() {
  const { orderId } = useParams();
  const { toast } = useToast();
  const { can } = useAuth();
  const { data, loading, error, reload } = useFetch<{ order: Order; invoices: Invoice[] }>(`/orders/${orderId}`);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelNote, setCancelNote] = useState('');
  const [busy, setBusy] = useState(false);

  if (loading && !data) return <LoadingState />;
  if (error || !data) return <ErrorState message={error ?? 'Order not found'} onRetry={reload} className="mx-auto mt-10 max-w-lg" />;
  const { order: o, invoices } = data;
  const canCancel = o.status === 'In Progress' && can('sales.cancel');

  const cancel = async () => {
    setBusy(true);
    try {
      const { data: r } = await api.put(`/orders/cancel/${o._id}`, { notes: cancelNote });
      toast({ title: r.message, description: 'The undelivered value was credited back to the customer.' });
      setCancelOpen(false);
      reload();
    } catch (e) {
      toast({ variant: 'destructive', title: 'Not cancelled', description: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  const payments = [
    ...(o.advancePayment?.amount ? [{ ...o.advancePayment, amount: o.advancePayment.amount, date: o.advancePayment.date ?? o.orderDate, mode: o.advancePayment.mode ?? '', notes: 'Advance' }] : []),
    ...o.payments,
  ];

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Link to={o.status === 'In Progress' ? '/in-progressorders' : '/completedorders'} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Orders</Link>
      <PageHeader
        title={o.orderNumber}
        description={<span className="flex flex-wrap items-center gap-2">{o.customerId?.customerName} · {o.productId?.productName} <StatusBadge status={o.status} /> <StatusBadge status={o.financialStatus} /></span>}
        actions={<>
          {o.status === 'In Progress' && <Button asChild><Link to="/orderupdate"><Truck className="mr-1.5 h-4 w-4" />Deliver or record payment</Link></Button>}
          {o.status !== 'In Progress' && o.pendingAmount > 0.5 && <Button asChild><Link to="/orderupdate"><IndianRupee className="mr-1.5 h-4 w-4" />Record payment</Link></Button>}
          {canCancel && <Button variant="outline" onClick={() => setCancelOpen(true)}><Ban className="mr-1.5 h-4 w-4" />Cancel remaining</Button>}
        </>}
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile label="Delivered" value={`${num(o.quantityDelivered)}`} unit={`/ ${num(o.quantityOrdered)}`} progress={(o.quantityDelivered / o.quantityOrdered) * 100} footer={o.remainingQuantity ? `${num(o.remainingQuantity)} to go · due ${date(o.deliveryDate)}` : `Closed ${date(o.orderCompletionDate)}`} />
        <KpiTile label="Order value" value={inr(o.totalOrderValue)} footer="Incl. GST and delivery" />
        <KpiTile label="Received" value={inr(o.totalPaidAmount)} footer={o.totalCredits ? `+ ${inr(o.totalCredits)} credit notes` : undefined} />
        <KpiTile label="Pending" value={inr(o.pendingAmount)} footer={o.paymentDueDate ? `Due ${date(o.paymentDueDate)}` : undefined} />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-5">
          <Panel title="Invoices" description="Raised automatically on each delivery" bodyClassName="p-0">
            {invoices.length === 0 ? <EmptyState icon={FileText} title="No deliveries yet" /> : (
              <table className="w-full text-sm">
                <thead><tr className="border-b bg-muted/40 text-left text-xs text-muted-foreground"><th className="px-4 py-2 font-medium">Invoice</th><th className="px-3 py-2 font-medium">Date</th><th className="px-3 py-2 text-right font-medium">Units</th><th className="px-3 py-2 text-right font-medium">Total</th><th className="px-4 py-2 font-medium">Status</th></tr></thead>
                <tbody>
                  {invoices.map((i) => (
                    <tr key={i._id} className="border-b last:border-0">
                      <td className="px-4 py-2.5">{can('invoicing.view') ? <Link to={`/invoicedetails/${i._id}`} className="font-medium text-primary hover:underline">{i.invoiceNumber}</Link> : <span className="font-medium">{i.invoiceNumber}</span>}<div className="text-xs text-muted-foreground">{i.type}</div></td>
                      <td className="px-3 py-2.5">{date(i.issueDate)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{num(i.items.reduce((s, x) => s + x.quantity, 0))}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{inr2(i.totalAmount)}</td>
                      <td className="px-4 py-2.5"><StatusBadge status={i.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Panel>

          <Panel title="Payments & credit notes" bodyClassName="p-0">
            {payments.length + o.creditNotes.length === 0 ? <EmptyState icon={IndianRupee} title="Nothing received yet" /> : (
              <ul className="divide-y">
                {payments.map((p, i) => (
                  <li key={`p${i}`} className="flex items-center justify-between px-4 py-2.5 text-sm">
                    <div><div className="font-medium">{inr2(p.amount)} · {p.mode}</div><div className="text-xs text-muted-foreground">{date(p.date)}{p.transactionId ? ` · ${p.transactionId}` : ''}{p.notes ? ` · ${p.notes}` : ''}</div></div>
                    <StatusBadge status="Received" tone="good" />
                  </li>
                ))}
                {o.creditNotes.map((c, i) => (
                  <li key={`c${i}`} className="flex items-center justify-between px-4 py-2.5 text-sm">
                    <div><div className="font-medium">{inr2(c.amount)} credit · {c.reason}</div><div className="text-xs text-muted-foreground">{date(c.date)}{c.notes ? ` · ${c.notes}` : ''}</div></div>
                    <StatusBadge status={c.status} tone="warn" />
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel title="Order">
            <DetailList items={[
              ['Product', o.productId?.productName],
              ['Quantity', num(o.quantityOrdered)],
              ['Price', `${inrUnit(o.sellingPrice)} / unit`],
              ['Subtotal', inr2(o.subtotal)],
              [`GST ${o.gstRate}%`, inr2(o.taxAmount)],
              ['Delivery', inr2(o.deliveryCost)],
              ['Total', <strong key="t">{inr2(o.totalOrderValue)}</strong>],
              ['Ordered', date(o.orderDate)],
              ['Promised delivery', date(o.deliveryDate)],
              ['Credit period', `${o.paymentTerms.creditPeriod} days`],
              ['Advance', o.paymentTerms.advanceRequired ? `${o.paymentTerms.advancePercentage}%` : 'None'],
            ]} />
            {o.notes && <p className="mt-3 rounded bg-muted/50 p-2 text-sm">{o.notes}</p>}
          </Panel>
          <Panel title="Customer">
            <DetailList items={[
              ['Name', o.customerId?.customerName],
              ['Contact', o.customerId?.contactPerson],
              ['Phone', o.customerId?.phoneNumber],
              ['GSTIN', o.customerId?.gstNumber],
            ]} />
          </Panel>
          {o.deliveries.length > 0 && (
            <Panel title="Delivery log">
              <ul className="space-y-1.5 text-sm">
                {o.deliveries.map((d) => <li key={d._id} className="flex justify-between"><span>{date(d.date)}</span><span className="tabular-nums">{num(d.quantity)} units</span></li>)}
              </ul>
            </Panel>
          )}
        </div>
      </div>

      <AlertDialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel the undelivered {num(o.remainingQuantity)} units?</AlertDialogTitle>
            <AlertDialogDescription>
              Delivered units stay invoiced. A credit note of {inr2(o.remainingQuantity * o.sellingPrice * (1 + o.gstRate / 100) + o.deliveryCost)} is added so the customer only owes for what was delivered.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Textarea value={cancelNote} onChange={(e) => setCancelNote(e.target.value)} placeholder="Reason (optional)" rows={2} />
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Keep order</AlertDialogCancel>
            <AlertDialogAction onClick={(e) => { e.preventDefault(); cancel(); }} disabled={busy} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Cancel remaining
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
