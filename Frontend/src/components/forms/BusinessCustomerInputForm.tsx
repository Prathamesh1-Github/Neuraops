import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Handshake, Contact, Receipt, Package, Plus, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { num } from '@/lib/format';
import { useDraftForm } from '@/hooks/useDraftForm';
import { useFetch } from '@/hooks/useFetch';
import { Button } from '@/components/ui/button';
import { FormShell, FormSection } from '@/components/form/FormShell';
import { FieldGrid, TextField, TextAreaField, SelectField, Combobox, NumberInput, Computed, Field, PlainSelect } from '@/components/form/fields';
import { useSubmit, sectionState, rules, collect } from '@/components/form/useSubmit';
import { PAYMENT_TERMS, TERM_DAYS, type Customer, type Product } from '@/types';

type Line = { productId: string; averageQuantity: number | null };
type Values = {
  customerName: string;
  contactPerson: string;
  phoneNumber: string;
  email: string;
  companyAddress: string;
  gstNumber: string;
  fssaiNumber: string;
  cinNumber: string;
  preferredPaymentTerms: string;
  creditOfPayment: string;
  orderFrequency: string;
  productsOrdered: Line[];
};

const EMPTY: Values = {
  customerName: '', contactPerson: '', phoneNumber: '', email: '', companyAddress: '', gstNumber: '', fssaiNumber: '', cinNumber: '',
  preferredPaymentTerms: '', creditOfPayment: '', orderFrequency: '', productsOrdered: [],
};

const CREDIT_FOR_TERMS: Record<string, string> = {
  'Advance Payment': 'In Advance', COD: 'In Advance', 'Net 15': 'Within 15 Days', 'Net 30': 'Within 30 Days', 'Net 45': 'Within 45 Days', 'Net 60': 'Within 60 Days',
};

const validate = (v: Values) =>
  collect({
    customerName: rules.required(v.customerName, 'Company name'),
    contactPerson: rules.required(v.contactPerson, 'Contact person'),
    phoneNumber: rules.phone(v.phoneNumber),
    email: rules.email(v.email),
    companyAddress: rules.required(v.companyAddress, 'Address'),
    gstNumber: rules.gst(v.gstNumber),
    fssaiNumber: v.fssaiNumber && !/^\d{14}$/.test(v.fssaiNumber) ? 'FSSAI licence number is 14 digits' : undefined,
    cinNumber: v.cinNumber && !/^[A-Z0-9]{21}$/i.test(v.cinNumber) ? 'CIN is 21 characters, e.g. U15549MH2014PTC253318' : undefined,
    preferredPaymentTerms: rules.required(v.preferredPaymentTerms, 'Payment terms'),
    creditOfPayment: rules.required(v.creditOfPayment, 'Credit of payment'),
    orderFrequency: rules.required(v.orderFrequency, 'Order frequency'),
    productsOrdered: v.productsOrdered.some((l) => !l.productId || !(Number(l.averageQuantity) > 0))
      ? 'Choose a product and an average quantity on every line, or remove the empty line'
      : undefined,
  });

export function BusinessCustomerInputForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const form = useDraftForm<Values>({ key: `customer:${id ?? 'new'}`, initial: EMPTY, validate });
  const existing = useFetch<Customer>(id ? `/businessCustomer/${id}` : null, (r) => r.customer);
  const products = useFetch<Product[]>('/product', (r) => r.products);

  useEffect(() => {
    const c = existing.data;
    if (!c) return;
    form.hydrate({
      customerName: c.customerName, contactPerson: c.contactPerson, phoneNumber: c.phoneNumber, email: c.email, companyAddress: c.companyAddress,
      gstNumber: c.gstNumber, fssaiNumber: c.fssaiNumber ?? '', cinNumber: c.cinNumber ?? '', preferredPaymentTerms: c.preferredPaymentTerms,
      creditOfPayment: c.creditOfPayment, orderFrequency: c.orderFrequency,
      productsOrdered: (c.productsOrdered ?? []).map((p) => ({ productId: String(p.productId), averageQuantity: p.averageQuantity })),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing.data]);

  const productOptions = (products.data ?? []).map((p) => ({ value: p._id, label: p.productName, hint: `${p.productId} · ${p.productCategory}` }));
  const lines = form.values.productsOrdered;
  const setLine = (i: number, patch: Partial<Line>) => form.set('productsOrdered', lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const submit = useSubmit(form, {
    save: async (v) => {
      const body = {
        ...v,
        productsOrdered: v.productsOrdered.map((l) => ({
          productId: l.productId,
          productName: products.data?.find((p) => p._id === l.productId)?.productName,
          averageQuantity: l.averageQuantity,
        })),
      };
      return (id ? api.put(`/businessCustomer/${id}`, body) : api.post('/businessCustomer', body)).then((r) => r.data);
    },
    success: () => ({ title: id ? 'Customer updated' : 'Customer added', description: form.values.customerName }),
    onDone: () => navigate('/businesscustomers'),
  });

  return (
    <FormShell
      title={id ? 'Edit customer' : 'Add customer'}
      description="Business customers you sell preforms, caps and bottles to. Payment terms become the default credit period on their orders."
      icon={Handshake}
      loading={!!id && existing.loading}
      draft={form}
      onSubmit={submit}
      submitLabel={id ? 'Save changes' : 'Add customer'}
      cancelTo="/businesscustomers"
      sections={[
        { id: 'company', title: 'Company & registration', ...sectionState(form, ['customerName', 'gstNumber', 'companyAddress'], ['customerName', 'gstNumber', 'companyAddress', 'fssaiNumber', 'cinNumber']) },
        { id: 'contact', title: 'Contact', ...sectionState(form, ['contactPerson', 'phoneNumber', 'email']) },
        { id: 'terms', title: 'Payment terms', ...sectionState(form, ['preferredPaymentTerms', 'creditOfPayment', 'orderFrequency']) },
        { id: 'products', title: 'Products ordered', complete: lines.length > 0 && !form.errors.productsOrdered, hasError: !!form.errors.productsOrdered },
      ]}
    >
      <FormSection id="company" title="Company & registration" icon={Handshake}>
        <FieldGrid>
          <TextField form={form} name="customerName" label="Company name" required autoFocus placeholder="e.g. AquaPure Beverages Pvt Ltd" />
          <TextField form={form} name="gstNumber" label="GSTIN" required uppercase placeholder="27AAECA5521R1ZD" />
          <TextField form={form} name="fssaiNumber" label="FSSAI licence" placeholder="14 digits" hint="Only for food & beverage customers" />
          <TextField form={form} name="cinNumber" label="CIN" uppercase placeholder="21 characters" hint="Optional — from the MCA registration" />
          <TextAreaField form={form} name="companyAddress" label="Billing address" required className="sm:col-span-2" rows={2} />
        </FieldGrid>
      </FormSection>

      <FormSection id="contact" title="Contact" icon={Contact}>
        <FieldGrid cols={3}>
          <TextField form={form} name="contactPerson" label="Contact person" required />
          <TextField form={form} name="phoneNumber" label="Phone" type="tel" required placeholder="+91 98xxx xxxxx" />
          <TextField form={form} name="email" label="Email" type="email" required />
        </FieldGrid>
      </FormSection>

      <FormSection id="terms" title="Payment terms" icon={Receipt}>
        <FieldGrid cols={3}>
          <Field label="Payment terms" required error={form.errors.preferredPaymentTerms}>
            <PlainSelect
              value={form.values.preferredPaymentTerms}
              onChange={(v) => {
                form.set('preferredPaymentTerms', v);
                form.set('creditOfPayment', CREDIT_FOR_TERMS[v] ?? form.values.creditOfPayment);
              }}
              options={[...PAYMENT_TERMS]}
            />
          </Field>
          <SelectField form={form} name="creditOfPayment" label="Credit of payment" required options={['In Advance', 'Within 15 Days', 'Within 30 Days', 'Within 45 Days', 'Within 60 Days', 'Custom']} hint="Filled from the payment terms" />
          <SelectField form={form} name="orderFrequency" label="Order frequency" required options={['Weekly', 'Fortnightly', 'Monthly', 'Quarterly', 'Yearly']} />
          <Computed
            className="sm:col-span-3"
            label="Default credit period on new orders"
            value={form.values.preferredPaymentTerms ? `${TERM_DAYS[form.values.preferredPaymentTerms] ?? 0} days after delivery` : '—'}
          />
        </FieldGrid>
      </FormSection>

      <FormSection
        id="products"
        title="Products usually ordered"
        description="Used to pre-select the product on new orders and for demand planning."
        icon={Package}
        actions={
          <Button type="button" size="sm" variant="outline" onClick={() => form.set('productsOrdered', [...lines, { productId: '', averageQuantity: null }])}>
            <Plus className="mr-1 h-4 w-4" /> Add product
          </Button>
        }
      >
        {lines.length === 0 ? (
          <p className="text-sm text-muted-foreground">No products yet. Add the products this customer usually buys.</p>
        ) : (
          <div className="space-y-2">
            <div className="hidden grid-cols-[1fr_180px_40px] gap-3 px-1 text-xs text-muted-foreground sm:grid">
              <span>Product</span>
              <span>Average quantity per order</span>
              <span />
            </div>
            {lines.map((l, i) => (
              <div key={i} className="grid gap-2 rounded-md border p-2 sm:grid-cols-[1fr_180px_40px] sm:items-center sm:border-0 sm:p-0">
                <Combobox value={l.productId} onChange={(v) => setLine(i, { productId: v })} options={productOptions} placeholder="Choose product" />
                <NumberInput value={l.averageQuantity} onChange={(v) => setLine(i, { averageQuantity: v })} suffix="units" integer aria-label="Average quantity" />
                <Button type="button" variant="ghost" size="icon" aria-label="Remove line" onClick={() => form.set('productsOrdered', lines.filter((_, j) => j !== i))}>
                  <Trash2 className="h-4 w-4 text-muted-foreground" />
                </Button>
              </div>
            ))}
            <p className="pt-1 text-xs text-muted-foreground">
              {lines.length} product{lines.length === 1 ? '' : 's'} · about {num(lines.reduce((s, l) => s + (Number(l.averageQuantity) || 0), 0))} units per order
            </p>
          </div>
        )}
        {form.errors.productsOrdered && <p className="mt-2 text-xs font-medium text-destructive" data-field-error="true">{form.errors.productsOrdered}</p>}
      </FormSection>
    </FormShell>
  );
}

export default BusinessCustomerInputForm;
