import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShoppingCart, Truck, CreditCard, StickyNote, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { api } from '@/lib/api';
import { addDaysISO } from '@/lib/dates';
import { date, inr2, inrUnit, num, today } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useDraftForm } from '@/hooks/useDraftForm';
import { useFetch } from '@/hooks/useFetch';
import { FormShell, FormSection } from '@/components/form/FormShell';
import { FieldGrid, TextField, TextAreaField, NumberField, DateField, SwitchField, Computed, ComboField, PlainSelect, Field } from '@/components/form/fields';
import { useSubmit, sectionState, rules, collect } from '@/components/form/useSubmit';
import { PAYMENT_MODES, type Customer, type Order, type Product } from '@/types';

type Values = {
  customerId: string;
  productId: string;
  quantityOrdered: number | null;
  sellingPrice: number | null;
  gstRate: string;
  orderDate: string;
  deliveryDate: string;
  deliveryCost: number | null;
  creditPeriod: number | null;
  advanceRequired: boolean;
  advancePercentage: number | null;
  advanceReceived: boolean;
  advanceMode: string;
  advanceTransactionId: string;
  notes: string;
};

const EMPTY: Values = {
  customerId: '', productId: '', quantityOrdered: null, sellingPrice: null, gstRate: '18', orderDate: today(), deliveryDate: '', deliveryCost: 0,
  creditPeriod: null, advanceRequired: false, advancePercentage: null, advanceReceived: true, advanceMode: 'NEFT', advanceTransactionId: '', notes: '',
};

const validate = (v: Values) =>
  collect({
    customerId: rules.required(v.customerId, 'Customer'),
    productId: rules.required(v.productId, 'Product'),
    quantityOrdered: rules.positive(v.quantityOrdered, 'Quantity') ?? (!Number.isInteger(v.quantityOrdered) ? 'Quantity must be a whole number' : undefined),
    sellingPrice: rules.positive(v.sellingPrice, 'Price'),
    orderDate: rules.required(v.orderDate, 'Order date'),
    deliveryDate: rules.required(v.deliveryDate, 'Delivery date') ?? (v.deliveryDate < v.orderDate ? 'Delivery date cannot be before the order date' : undefined),
    deliveryCost: rules.nonNegative(v.deliveryCost, 'Delivery charge'),
    creditPeriod: rules.nonNegative(v.creditPeriod, 'Credit period'),
    advancePercentage: v.advanceRequired
      ? rules.positive(v.advancePercentage, 'Advance %') ?? (Number(v.advancePercentage) > 100 ? 'Advance cannot be more than 100%' : undefined)
      : undefined,
  });

export function OrderManagementPage() {
  const navigate = useNavigate();
  const form = useDraftForm<Values>({ key: 'order:new', initial: EMPTY, validate });
  const customers = useFetch<Customer[]>('/businessCustomer', (r) => r.customers);
  const products = useFetch<Product[]>('/product', (r) => r.products);

  const v = form.values;
  const customer = customers.data?.find((c) => c._id === v.customerId);
  const product = products.data?.find((p) => p._id === v.productId);

  // ---- Calculations (same as the server's Order model) ----
  const qty = v.quantityOrdered ?? 0;
  const price = v.sellingPrice ?? 0;
  const subtotal = qty * price;
  const gst = (subtotal * Number(v.gstRate || 0)) / 100;
  const total = subtotal + gst + (v.deliveryCost ?? 0);
  const advance = v.advanceRequired ? Math.round(((total * (v.advancePercentage ?? 0)) / 100) * 100) / 100 : 0;
  const balance = total - (v.advanceRequired && v.advanceReceived ? advance : 0);
  const margin = product && price ? ((price - product.totalProductionCost) / price) * 100 : null;
  const paymentDue = v.deliveryDate ? addDaysISO(v.deliveryDate, v.creditPeriod ?? 0) : null;
  const shortBy = product ? Math.max(qty - product.currentStock, 0) : 0;

  const pickCustomer = (id: string) => {
    const c = customers.data?.find((x) => x._id === id);
    if (!c) return;
    const usual = c.productsOrdered?.[0];
    const p = usual && products.data?.find((x) => x._id === String(usual.productId));
    const advanceTerms = c.preferredPaymentTerms === 'Advance Payment';
    form.setValues((prev) => ({
      ...prev,
      customerId: id,
      creditPeriod: c.creditDays ?? 0,
      advanceRequired: advanceTerms,
      advancePercentage: advanceTerms ? prev.advancePercentage ?? 50 : prev.advancePercentage,
      ...(p && !prev.productId ? { productId: p._id, sellingPrice: p.sellingPrice, quantityOrdered: prev.quantityOrdered ?? usual!.averageQuantity } : {}),
    }));
  };

  const pickProduct = (id: string) => {
    const p = products.data?.find((x) => x._id === id);
    if (!p) return;
    const usual = customer?.productsOrdered?.find((x) => String(x.productId) === id);
    form.setValues((prev) => ({
      ...prev,
      productId: id,
      sellingPrice: p.sellingPrice,
      quantityOrdered: prev.quantityOrdered ?? usual?.averageQuantity ?? null,
      deliveryDate: prev.deliveryDate || addDaysISO(prev.orderDate || today(), Math.max(p.leadTime || 0, 3)),
    }));
  };

  const submit = useSubmit(form, {
    save: async (vals) =>
      api.post('/orders', {
        customerId: vals.customerId,
        productId: vals.productId,
        quantityOrdered: vals.quantityOrdered,
        sellingPrice: vals.sellingPrice,
        gstRate: Number(vals.gstRate),
        orderDate: vals.orderDate,
        deliveryDate: vals.deliveryDate,
        deliveryCost: vals.deliveryCost ?? 0,
        notes: vals.notes,
        paymentTerms: { creditPeriod: vals.creditPeriod ?? 0, advanceRequired: vals.advanceRequired, advancePercentage: vals.advanceRequired ? vals.advancePercentage : 0 },
        advancePayment: vals.advanceRequired && vals.advanceReceived && advance > 0
          ? { amount: advance, mode: vals.advanceMode, transactionId: vals.advanceTransactionId, date: vals.orderDate }
          : undefined,
      }).then((r) => r.data as { order: Order; message: string }),
    success: (r) => ({ title: r.message, description: `${customer?.customerName} · ${num(qty)} × ${product?.productName} · ${inr2(total)}` }),
    onDone: (r) => navigate(`/orders/${r.order._id}`),
  });

  return (
    <FormShell
      title="New sales order"
      description="Book an order. A receivable opens in the sales ledger; invoices are raised automatically as you deliver."
      icon={ShoppingCart}
      draft={form}
      onSubmit={submit}
      submitLabel="Create order"
      cancelTo="/in-progressorders"
      sections={[
        { id: 'order', title: 'Customer & product', ...sectionState(form, ['customerId', 'productId', 'quantityOrdered', 'sellingPrice']) },
        { id: 'delivery', title: 'Delivery', ...sectionState(form, ['orderDate', 'deliveryDate'], ['orderDate', 'deliveryDate', 'deliveryCost']) },
        { id: 'payment', title: 'Payment terms', ...sectionState(form, ['creditPeriod'], ['creditPeriod', 'advancePercentage']) },
        { id: 'notes', title: 'Notes', ...sectionState(form, []) },
      ]}
      aside={
        <div className="space-y-2 rounded-lg border bg-card p-3 text-sm">
          <div className="text-xs text-muted-foreground">Order value</div>
          <Line label={`${num(qty)} × ${inrUnit(price)}`} value={inr2(subtotal)} />
          <Line label={`GST ${v.gstRate}%`} value={inr2(gst)} />
          <Line label="Delivery" value={inr2(v.deliveryCost ?? 0)} />
          <div className="flex items-baseline justify-between border-t pt-2">
            <span className="font-medium">Total</span>
            <span className="figure text-xl">{inr2(total)}</span>
          </div>
          {v.advanceRequired && <Line label={`Advance ${v.advancePercentage ?? 0}%`} value={`− ${inr2(v.advanceReceived ? advance : 0)}`} />}
          <Line label="Balance due" value={<span className="font-semibold">{inr2(balance)}</span>} />
          {paymentDue && <div className="text-xs text-muted-foreground">Payment due by {date(paymentDue)}</div>}
        </div>
      }
    >
      <FormSection id="order" title="Customer & product" icon={ShoppingCart}>
        <FieldGrid>
          <ComboField
            form={form}
            name="customerId"
            label="Customer"
            required
            placeholder="Choose customer"
            options={(customers.data ?? []).map((c) => ({ value: c._id, label: c.customerName, hint: `${c.preferredPaymentTerms} · ${c.orderFrequency}` }))}
            onPicked={pickCustomer}
            hint={customer ? `${customer.contactPerson} · ${customer.phoneNumber} · ${customer.preferredPaymentTerms}` : undefined}
          />
          <ComboField
            form={form}
            name="productId"
            label="Product"
            required
            placeholder="Choose product"
            options={(products.data ?? []).map((p) => ({ value: p._id, label: p.productName, hint: `${p.productId} · ${num(p.currentStock)} in stock · list ${inrUnit(p.sellingPrice)}` }))}
            onPicked={pickProduct}
          />
          <NumberField form={form} name="quantityOrdered" label="Quantity" required suffix="units" integer />
          <NumberField form={form} name="sellingPrice" label="Price per unit" required prefix="₹" hint={product ? `List price ${inrUnit(product.sellingPrice)} · cost ${inrUnit(product.totalProductionCost)}` : 'Ex-GST'} />
          <Field label="GST rate" required>
            <PlainSelect value={v.gstRate} onChange={(g) => form.set('gstRate', g)} options={['0', '5', '12', '18', '28'].map((g) => ({ value: g, label: `${g}%` }))} />
          </Field>
          <Computed
            label="Margin on this price"
            tone={margin === null ? 'default' : margin < 0 ? 'bad' : margin < 8 ? 'warn' : 'good'}
            value={margin === null ? '—' : `${margin.toFixed(1)}% · ${inr2((price - (product?.totalProductionCost ?? 0)) * qty)} on the order`}
            formula="(price − production cost) ÷ price"
          />
        </FieldGrid>
        {product && qty > 0 && (
          <div className={cn('mt-4 flex items-start gap-2 rounded-md border px-3 py-2 text-sm', shortBy ? 'border-warning/40 bg-warning/10' : 'border-success/30 bg-success/5')}>
            {shortBy ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />}
            <span>
              {num(product.currentStock)} {product.productName} in stock.{' '}
              {shortBy ? `${num(shortBy)} more need to be produced before this order can be fully delivered.` : 'Enough stock to deliver the full order now.'}
            </span>
          </div>
        )}
      </FormSection>

      <FormSection id="delivery" title="Delivery" icon={Truck}>
        <FieldGrid cols={3}>
          <DateField form={form} name="orderDate" label="Order date" required />
          <DateField form={form} name="deliveryDate" label="Promised delivery" required min={v.orderDate} />
          <NumberField form={form} name="deliveryCost" label="Delivery charge" prefix="₹" hint="Billed on the final invoice" />
        </FieldGrid>
      </FormSection>

      <FormSection id="payment" title="Payment terms" icon={CreditCard}>
        <FieldGrid cols={3}>
          <NumberField form={form} name="creditPeriod" label="Credit period" required suffix="days" integer hint={customer ? `Customer terms: ${customer.preferredPaymentTerms}` : 'Days after delivery'} />
          <Computed label="Payment due" value={paymentDue ? date(paymentDue) : '—'} formula="delivery date + credit period" />
          <div />
          <SwitchField form={form} name="advanceRequired" label="Advance required" hint="Customer pays part of the order up front" className="sm:col-span-3" />
          {v.advanceRequired && (
            <>
              <NumberField form={form} name="advancePercentage" label="Advance" required suffix="%" />
              <Computed label="Advance amount" value={inr2(advance)} formula="order total × advance %" />
              <SwitchField form={form} name="advanceReceived" label="Advance received now" hint="Records the payment against this order" />
              {v.advanceReceived && (
                <>
                  <Field label="Payment mode" required>
                    <PlainSelect value={v.advanceMode} onChange={(m) => form.set('advanceMode', m)} options={[...PAYMENT_MODES]} />
                  </Field>
                  <TextField form={form} name="advanceTransactionId" label="UTR / cheque no." className="sm:col-span-2" />
                </>
              )}
            </>
          )}
        </FieldGrid>
      </FormSection>

      <FormSection id="notes" title="Notes" icon={StickyNote}>
        <TextAreaField form={form} name="notes" label="Order notes" rows={2} placeholder="PO number, special packing, delivery instructions…" />
      </FormSection>
    </FormShell>
  );
}

function Line({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

export default OrderManagementPage;
