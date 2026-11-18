import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Truck, IndianRupee, Save, Loader2, AlertTriangle, History, PackageCheck, Receipt } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { date, inr2, inr, num, relativeDays } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useDraftForm } from '@/hooks/useDraftForm';
import { useFetch } from '@/hooks/useFetch';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PageHeader } from '@/components/common/PageHeader';
import { KpiTile, StatusBadge, EmptyState, ErrorState, LoadingState, Meter } from '@/components/common/ui';
import { NumberInput, PlainSelect } from '@/components/form/fields';
import { PAYMENT_MODES, type Order } from '@/types';
import { ConfirmDialog } from '@/components/admin/kit';

type Update = {
  quantityDelivered: number | null;
  payAmount: number | null;
  payMode: string;
  payRef: string;
  creditAmount: number | null;
  creditReason: string;
};
type Values = { updates: Record<string, Update> };

const blank: Update = { quantityDelivered: null, payAmount: null, payMode: 'NEFT', payRef: '', creditAmount: null, creditReason: 'Quality Issue' };
const CREDIT_REASONS = ['Quality Issue', 'Return', 'Rate Difference', 'Cancellation'];

export default function OrderUpdatePage() {
  const { toast } = useToast();
  const orders = useFetch<Order[]>('/orders', (r) => r.orders);
  const form = useDraftForm<Values>({ key: 'order-updates', initial: { updates: {} } });
  const [saving, setSaving] = useState(false);
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);

  const open = useMemo(() => (orders.data ?? []).filter((o) => o.status === 'In Progress').sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate)), [orders.data]);
  const unpaid = useMemo(() => (orders.data ?? []).filter((o) => o.pendingAmount > 0.5 && o.status !== 'Fully Cancelled').sort((a, b) => String(a.paymentDueDate).localeCompare(String(b.paymentDueDate))), [orders.data]);

  const u = (id: string): Update => ({ ...blank, ...form.values.updates[id] });
  const set = (id: string, patch: Partial<Update>) =>
    form.setValues((prev) => ({ updates: { ...prev.updates, [id]: { ...blank, ...prev.updates[id], ...patch } } }));

  // Stock is shared between orders for the same product: allocate in the order the user fills them.
  const stockLeft = (o: Order) => {
    const pid = o.productId?._id;
    const used = open.filter((x) => x._id !== o._id && x.productId?._id === pid).reduce((s, x) => s + (u(x._id).quantityDelivered ?? 0), 0);
    return Math.max((o.productId?.currentStock ?? 0) - used, 0);
  };

  const problems: Record<string, string> = {};
  for (const o of open) {
    const q = u(o._id).quantityDelivered ?? 0;
    if (q > o.remainingQuantity) problems[o._id] = `Only ${num(o.remainingQuantity)} remain`;
    else if (q > stockLeft(o)) problems[o._id] = `Only ${num(stockLeft(o))} in stock`;
    else if (q && !Number.isInteger(q)) problems[o._id] = 'Whole units only';
  }
  for (const o of unpaid) {
    const x = u(o._id);
    const pay = x.payAmount ?? 0;
    const credit = x.creditAmount ?? 0;
    // Deliveries in this same save increase what can be billed but not what is owed; pending is on the full order.
    if (pay + credit > o.pendingAmount + 0.5) problems[`${o._id}:pay`] = `Payment + credit exceed the pending ${inr2(o.pendingAmount)}`;
  }

  const changes = Object.entries(form.values.updates).filter(([, x]) => (x.quantityDelivered ?? 0) > 0 || (x.payAmount ?? 0) > 0 || (x.creditAmount ?? 0) > 0);
  const deliveringUnits = changes.reduce((s, [, x]) => s + (x.quantityDelivered ?? 0), 0);
  const receiving = changes.reduce((s, [, x]) => s + (x.payAmount ?? 0), 0);

  // Deliveries cannot be undone (stock leaves, a numbered tax invoice is raised), so every save is reviewed first.
  const review = () => {
    if (Object.keys(problems).length) {
      toast({ variant: 'destructive', title: 'Fix the highlighted rows', description: Object.values(problems)[0] });
      return;
    }
    if (!changes.length) {
      toast({ title: 'Nothing to save', description: 'Enter a delivery quantity, payment or credit note first.' });
      return;
    }
    setReviewing(true);
  };
  const byId = new Map((orders.data ?? []).map((o) => [o._id, o]));
  const summary = changes.flatMap(([id, x]) => {
    const o = byId.get(id);
    const name = o?.orderNumber ?? 'Order';
    const lines: string[] = [];
    const q = x.quantityDelivered ?? 0;
    if (q > 0 && o) {
      const final = q === o.remainingQuantity;
      const value = q * o.sellingPrice * (1 + (o.gstRate || 0) / 100) + (final ? o.deliveryCost || 0 : 0);
      lines.push(`${name}: deliver ${num(q)} ${o.productId?.productName ?? 'units'} → ${final ? 'final' : 'partial'} tax invoice ≈ ${inr2(value)}`);
    }
    if ((x.payAmount ?? 0) > 0) lines.push(`${name}: payment received ${inr2(x.payAmount ?? 0)} (${x.payMode})`);
    if ((x.creditAmount ?? 0) > 0) lines.push(`${name}: credit note ${inr2(x.creditAmount ?? 0)} — ${x.creditReason}`);
    return lines;
  });

  const save = async () => {
    setSaving(true);
    try {
      const { data } = await api.put('/orders/bulk-deliver', {
        updates: changes.map(([id, x]) => ({
          id,
          quantityDelivered: x.quantityDelivered ?? 0,
          payment: (x.payAmount ?? 0) > 0 ? { amount: x.payAmount, mode: x.payMode, transactionId: x.payRef, date: new Date().toISOString() } : undefined,
          creditNote: (x.creditAmount ?? 0) > 0 ? { amount: x.creditAmount, reason: x.creditReason } : undefined,
        })),
      });
      form.clearDraft();
      form.setValues({ updates: {} });
      form.clearDraft();
      setLastSaved(data.message);
      toast({ title: 'Saved', description: data.message });
      orders.reload();
      setReviewing(false);
    } catch (e) {
      setReviewing(false);
      toast({ variant: 'destructive', title: 'Nothing was saved', description: errorMessage(e) });
    } finally {
      setSaving(false);
    }
  };

  const today0 = new Date().setHours(0, 0, 0, 0);
  const delayed = open.filter((o) => new Date(o.deliveryDate).getTime() < today0).length;
  const overdue = unpaid.filter((o) => o.financialStatus === 'Overdue').length;

  return (
    <div className="mx-auto max-w-7xl pb-24">
      <PageHeader
        title="Deliveries & payments"
        description="Dispatch goods against open orders and record money received. Each delivery raises a tax invoice; everything here saves together."
        icon={Truck}
        actions={<Button variant="outline" asChild><Link to="/completedorders"><History className="mr-2 h-4 w-4" />Order history</Link></Button>}
      />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiTile label="Open orders" value={num(open.length)} icon={PackageCheck} footer={`${num(open.reduce((s, o) => s + o.remainingQuantity, 0))} units to deliver`} />
        <KpiTile label="Late deliveries" value={num(delayed)} icon={AlertTriangle} footer="Past the promised date" />
        <KpiTile label="Unpaid order value" value={inr(unpaid.reduce((s, o) => s + o.pendingAmount, 0))} icon={IndianRupee} footer={`${unpaid.length} orders · includes goods not yet delivered`} />
        <KpiTile label="Payments overdue" value={num(overdue)} icon={Receipt} footer="Past the credit period" />
      </div>

      {lastSaved && (
        <div className="mb-4 rounded-md border border-success/30 bg-success/5 px-3 py-2 text-sm">Last save: {lastSaved}</div>
      )}
      {form.restored && changes.length > 0 && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-md border border-primary/30 bg-accent/60 px-3 py-2 text-sm">
          <span>We kept the {changes.length} unsaved change{changes.length === 1 ? '' : 's'} from earlier.</span>
          <Button size="sm" variant="outline" onClick={form.discardDraft}>Discard</Button>
        </div>
      )}

      {orders.loading && !orders.data ? (
        <LoadingState />
      ) : orders.error ? (
        <ErrorState message={orders.error} onRetry={orders.reload} />
      ) : (
        <Tabs defaultValue="deliveries">
          <TabsList>
            <TabsTrigger value="deliveries">Deliveries <span className="ml-1.5 rounded bg-muted px-1.5 text-xs tabular-nums">{open.length}</span></TabsTrigger>
            <TabsTrigger value="payments">Payments & credit notes <span className="ml-1.5 rounded bg-muted px-1.5 text-xs tabular-nums">{unpaid.length}</span></TabsTrigger>
          </TabsList>

          <TabsContent value="deliveries" className="mt-4">
            {open.length === 0 ? (
              <div className="rounded-lg border bg-card"><EmptyState title="No open orders" description="Every order has been delivered." action={<Button asChild><Link to="/ordermanagement">New order</Link></Button>} /></div>
            ) : (
              <div className="space-y-3">
                {open.map((o) => {
                  const q = u(o._id).quantityDelivered;
                  const late = new Date(o.deliveryDate).getTime() < today0;
                  const avail = stockLeft(o);
                  return (
                    <div key={o._id} className={cn('grid gap-4 rounded-lg border bg-card p-4 shadow-sm md:grid-cols-[minmax(0,1fr)_300px]', problems[o._id] && 'border-destructive/50')}>
                      <div className="min-w-0 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link to={`/orders/${o._id}`} className="font-semibold hover:text-primary">{o.orderNumber}</Link>
                          <span className="text-muted-foreground">·</span>
                          <span className="truncate">{o.customerId?.customerName}</span>
                          {late ? <StatusBadge status={`Late · due ${date(o.deliveryDate)}`} tone="bad" /> : <StatusBadge status={`Due ${relativeDays(o.deliveryDate)}`} tone="muted" />}
                        </div>
                        <div className="text-sm text-muted-foreground">{o.productId?.productName}</div>
                        <div className="flex items-center gap-3">
                          <Meter value={o.quantityDelivered} max={o.quantityOrdered} tone={late ? 'warn' : 'primary'} className="max-w-xs" />
                          <span className="whitespace-nowrap text-xs tabular-nums text-muted-foreground">{num(o.quantityDelivered)} / {num(o.quantityOrdered)} delivered</span>
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs text-muted-foreground">
                          <span>Deliver now</span>
                          <span>{num(o.remainingQuantity)} remaining · {num(avail)} in stock</span>
                        </div>
                        <div className="flex gap-2">
                          <NumberInput value={q} onChange={(val) => set(o._id, { quantityDelivered: val })} integer suffix="units" invalid={!!problems[o._id]} aria-label={`Deliver quantity for ${o.orderNumber}`} />
                          <Button type="button" variant="outline" size="sm" className="h-9 shrink-0" disabled={!avail} onClick={() => set(o._id, { quantityDelivered: Math.min(o.remainingQuantity, avail) })}>
                            {avail >= o.remainingQuantity ? 'All' : 'Max'}
                          </Button>
                        </div>
                        {problems[o._id] ? (
                          <p className="text-xs font-medium text-destructive">{problems[o._id]}</p>
                        ) : q ? (
                          <p className="text-xs text-muted-foreground">Invoice ≈ {inr2(q * o.sellingPrice * (1 + o.gstRate / 100) + (q === o.remainingQuantity ? o.deliveryCost : 0))} incl. GST{q === o.remainingQuantity ? ' + delivery (final)' : ''}</p>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </TabsContent>

          <TabsContent value="payments" className="mt-4">
            {unpaid.length === 0 ? (
              <div className="rounded-lg border bg-card"><EmptyState title="Nothing outstanding" description="Every order is fully paid." /></div>
            ) : (
              <div className="space-y-3">
                {unpaid.map((o) => {
                  const x = u(o._id);
                  const err = problems[`${o._id}:pay`];
                  return (
                    <div key={o._id} className={cn('grid gap-4 rounded-lg border bg-card p-4 shadow-sm lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]', err && 'border-destructive/50')}>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link to={`/orders/${o._id}`} className="font-semibold hover:text-primary">{o.orderNumber}</Link>
                          <span className="truncate">{o.customerId?.customerName}</span>
                          <StatusBadge status={o.financialStatus} />
                        </div>
                        <div className="text-sm text-muted-foreground">
                          Total {inr2(o.totalOrderValue)} · paid {inr2(o.totalPaidAmount)}{o.totalCredits ? ` · credits ${inr2(o.totalCredits)}` : ''}
                        </div>
                        <div className="text-sm">
                          Pending <span className="figure text-base">{inr2(o.pendingAmount)}</span>
                          {o.paymentDueDate && <span className="text-muted-foreground"> · due {date(o.paymentDueDate)}</span>}
                        </div>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2">
                        <div className="space-y-1.5 rounded-md border p-2">
                          <div className="flex items-center justify-between text-xs text-muted-foreground">
                            <span>Payment received</span>
                            <button type="button" className="text-primary hover:underline" onClick={() => set(o._id, { payAmount: Math.round(o.pendingAmount * 100) / 100 })}>Full balance</button>
                          </div>
                          <NumberInput value={x.payAmount} onChange={(val) => set(o._id, { payAmount: val })} prefix="₹" invalid={!!err} aria-label="Payment amount" />
                          <div className="grid grid-cols-2 gap-2">
                            <PlainSelect value={x.payMode} onChange={(m) => set(o._id, { payMode: m })} options={[...PAYMENT_MODES]} />
                            <Input value={x.payRef} onChange={(e) => set(o._id, { payRef: e.target.value })} placeholder="UTR / cheque" aria-label="Transaction reference" />
                          </div>
                        </div>
                        <div className="space-y-1.5 rounded-md border p-2">
                          <div className="text-xs text-muted-foreground">Credit note</div>
                          <NumberInput value={x.creditAmount} onChange={(val) => set(o._id, { creditAmount: val })} prefix="₹" invalid={!!err} aria-label="Credit note amount" />
                          <PlainSelect value={x.creditReason} onChange={(r) => set(o._id, { creditReason: r })} options={CREDIT_REASONS} />
                        </div>
                        {err && <p className="text-xs font-medium text-destructive sm:col-span-2">{err}</p>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </TabsContent>
        </Tabs>
      )}

      <div className="sticky bottom-0 z-20 -mx-4 mt-6 border-t bg-background/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-lg sm:border">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-sm text-muted-foreground">
            {changes.length ? (
              <>
                <span className="font-medium text-foreground">{changes.length} order{changes.length === 1 ? '' : 's'}</span>
                {deliveringUnits ? ` · delivering ${num(deliveringUnits)} units` : ''}
                {receiving ? ` · receiving ${inr2(receiving)}` : ''} · draft kept until you save
              </>
            ) : (
              'Enter quantities or payments above'
            )}
          </div>
          <Button onClick={review} disabled={saving || !changes.length} className="min-w-[10rem]">
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            Save {changes.length || ''} update{changes.length === 1 ? '' : 's'}
          </Button>
        </div>
      </div>
      <ConfirmDialog
        open={reviewing}
        onOpenChange={setReviewing}
        title={`Save ${summary.length} change${summary.length === 1 ? '' : 's'}?`}
        description={
          <span className="block space-y-1">
            {summary.map((line) => <span key={line} className="block">{line}</span>)}
            {deliveringUnits > 0 && <span className="block pt-2 font-medium text-foreground">Deliveries move stock and raise numbered tax invoices. They cannot be undone — only reversed with a credit note.</span>}
          </span>
        }
        confirmLabel={deliveringUnits > 0 ? 'Deliver and invoice' : 'Save'}
        onConfirm={save}
      />
    </div>
  );
}
