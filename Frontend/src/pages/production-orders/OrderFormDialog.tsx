import { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFetch } from '@/hooks/useFetch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Combobox, Field, NumberInput, PlainSelect } from '@/components/form/fields';
import type { Product } from '@/types';
import { PRIORITY, type OrderDetail, type OrderPriority } from './orderTypes';

interface Values {
  productId: string;
  quantity: number | null;
  plannedQuantity: number | null;
  priority: OrderPriority;
  plannedStartDate: string;
  plannedEndDate: string;
  customerId: string;
  salesOrderId: string;
  customerReference: string;
  notes: string;
}

const blank: Values = {
  productId: '',
  quantity: null,
  plannedQuantity: null,
  priority: 'normal',
  plannedStartDate: '',
  plannedEndDate: '',
  customerId: '',
  salesOrderId: '',
  customerReference: '',
  notes: '',
};

/**
 * Create a production order (draft) or edit one. The server decides what can change in each status
 * (`order.editable`); fields it does not allow are shown read-only here.
 */
export function OrderFormDialog({ order, onClose, onSaved }: { order?: OrderDetail; onClose: () => void; onSaved: (o: OrderDetail) => void }) {
  const { can } = useAuth();
  const products = useFetch<Product[]>('/product', (r) => r.products);
  const customers = useFetch<Array<{ _id: string; customerName: string }>>(can('customers.view') ? '/businessCustomer' : null, (r) => r.customers);
  const salesOrders = useFetch<Array<{ _id: string; orderNumber: string; productId: { _id: string } | string; customerId: { _id: string; customerName?: string } | string }>>(
    can('sales.view') ? '/orders/in-progress' : null,
    (r) => r.orders,
  );
  const initial: Values = order
    ? {
        productId: order.productId,
        quantity: order.progress.ordered,
        plannedQuantity: order.progress.planned,
        priority: order.priority,
        plannedStartDate: order.plannedStartDate ?? '',
        plannedEndDate: order.plannedEndDate ?? '',
        customerId: order.customerId ?? '',
        salesOrderId: order.salesOrderId ?? '',
        customerReference: order.customerReference ?? '',
        notes: order.notes ?? '',
      }
    : blank;
  const [v, setV] = useState<Values>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const editable = (f: string) => !order || order.editable.includes(f);
  const patch = (x: Partial<Values>) => setV((p) => ({ ...p, ...x }));
  const idOf = (x: { _id: string } | string) => (typeof x === 'string' ? x : x._id);
  const salesOptions = useMemo(
    () =>
      (salesOrders.data ?? [])
        .filter((s) => !v.productId || idOf(s.productId) === v.productId)
        .map((s) => ({ value: s._id, label: `${s.orderNumber}${typeof s.customerId === 'object' && s.customerId.customerName ? ` · ${s.customerId.customerName}` : ''}` })),
    [salesOrders.data, v.productId],
  );

  const body = () => {
    const all: Record<string, unknown> = {
      productId: v.productId || undefined,
      quantity: v.quantity ?? undefined,
      plannedQuantity: v.plannedQuantity ?? undefined,
      priority: v.priority,
      plannedStartDate: v.plannedStartDate || null,
      plannedEndDate: v.plannedEndDate || null,
      customerId: v.customerId || null,
      salesOrderId: v.salesOrderId || null,
      customerReference: v.customerReference.trim() || null,
      notes: v.notes.trim() || null,
    };
    if (!order) return Object.fromEntries(Object.entries(all).filter(([, x]) => x !== null && x !== undefined));
    // Edit: only the fields that changed and that the status allows.
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(all)) {
      const before = (initial as unknown as Record<string, unknown>)[k];
      const norm = (y: unknown) => (y === '' || y === undefined ? null : y);
      if (editable(k) && norm(x) !== norm(before)) out[k] = x;
    }
    return out;
  };

  const save = async () => {
    setErrors({});
    setMessage(null);
    const local: Record<string, string> = {};
    if (!v.productId) local.productId = 'Choose the product';
    if (!v.quantity || v.quantity < 1) local.quantity = 'Enter the ordered quantity';
    if (v.plannedQuantity !== null && v.quantity && v.plannedQuantity < v.quantity) local.plannedQuantity = 'Cannot be less than the ordered quantity';
    if (v.plannedStartDate && v.plannedEndDate && v.plannedEndDate < v.plannedStartDate) local.plannedEndDate = 'Cannot be before the start';
    if (Object.keys(local).length) return setErrors(local);
    const b = body();
    if (order && !Object.keys(b).length) return setMessage('Nothing changed.');
    setBusy(true);
    try {
      const res = order ? await api.patch<OrderDetail>(`/production-orders/${order.id}`, b) : await api.post<OrderDetail>('/production-orders', b);
      onSaved(res.data);
    } catch (e) {
      setErrors(fieldErrors(e));
      setMessage(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{order ? `Edit ${order.number}` : 'New production order'}</DialogTitle>
          <DialogDescription>
            {order
              ? 'Once released, the product, customer and sales order are fixed; quantities never go below the good units already made.'
              : 'Saved as a draft. Plan it with dates, then release it to the production run entry.'}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2" id="order-form">
          <Field label="Product" required error={errors.productId} htmlFor="po-product" className="sm:col-span-2">
            <Combobox id="po-product" value={v.productId} onChange={(x) => patch({ productId: x, salesOrderId: '' })} options={(products.data ?? []).map((p) => ({ value: p._id, label: `${p.productName} (${p.productId})` }))} invalid={!!errors.productId} disabled={!editable('productId')} />
          </Field>
          <Field label="Ordered quantity (good units)" required error={errors.quantity} htmlFor="po-quantity" hint="Producing more than this needs a manager's authorisation">
            <NumberInput id="po-quantity" value={v.quantity} onChange={(x) => patch({ quantity: x })} integer invalid={!!errors.quantity} disabled={!editable('quantity')} aria-label="Ordered quantity" />
          </Field>
          <Field label="Planned quantity" error={errors.plannedQuantity} htmlFor="po-planned" hint="Units to run incl. expected scrap (default: ordered)">
            <NumberInput id="po-planned" value={v.plannedQuantity} onChange={(x) => patch({ plannedQuantity: x })} integer invalid={!!errors.plannedQuantity} disabled={!editable('plannedQuantity')} aria-label="Planned quantity" />
          </Field>
          <Field label="Planned start" error={errors.plannedStartDate} htmlFor="po-start">
            <Input id="po-start" type="date" value={v.plannedStartDate} onChange={(e) => patch({ plannedStartDate: e.target.value })} disabled={!editable('plannedStartDate')} />
          </Field>
          <Field label="Planned end" error={errors.plannedEndDate} htmlFor="po-end">
            <Input id="po-end" type="date" value={v.plannedEndDate} onChange={(e) => patch({ plannedEndDate: e.target.value })} disabled={!editable('plannedEndDate')} />
          </Field>
          <Field label="Priority">
            <div id="po-priority"><PlainSelect value={v.priority} onChange={(x) => patch({ priority: x as OrderPriority })} options={(Object.keys(PRIORITY) as OrderPriority[]).map((p) => ({ value: p, label: PRIORITY[p] }))} disabled={!editable('priority')} /></div>
          </Field>
          <Field label="Customer reference" error={errors.customerReference} htmlFor="po-reference" hint="e.g. the customer's PO number">
            <Input id="po-reference" value={v.customerReference} maxLength={100} onChange={(e) => patch({ customerReference: e.target.value })} disabled={!editable('customerReference')} />
          </Field>
          {can('customers.view') && (
            <Field label="Customer" error={errors.customerId} hint="Optional: make-to-stock orders have none">
              <Combobox value={v.customerId || 'none'} onChange={(x) => patch({ customerId: x === 'none' ? '' : x })} options={[{ value: 'none', label: 'No customer' }, ...(customers.data ?? []).map((c) => ({ value: c._id, label: c.customerName }))]} invalid={!!errors.customerId} disabled={!editable('customerId')} />
            </Field>
          )}
          {can('sales.view') && (
            <Field label="Sales order" error={errors.salesOrderId} hint="Optional: an open sales order for this product">
              <Combobox value={v.salesOrderId || 'none'} onChange={(x) => patch({ salesOrderId: x === 'none' ? '' : x })} options={[{ value: 'none', label: 'No sales order' }, ...salesOptions]} invalid={!!errors.salesOrderId} disabled={!editable('salesOrderId')} />
            </Field>
          )}
          <Field label="Notes" htmlFor="po-notes" className="sm:col-span-2">
            <Textarea id="po-notes" value={v.notes} rows={3} onChange={(e) => patch({ notes: e.target.value })} disabled={!editable('notes')} />
          </Field>
        </div>
        {message && <p role="alert" id="order-form-error" className="text-sm font-medium text-destructive">{message}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button onClick={save} disabled={busy} id="po-save">{busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}{order ? 'Save changes' : 'Create draft'}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
