import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Building2, Contact, Receipt } from 'lucide-react';
import { api } from '@/lib/api';
import { useDraftForm } from '@/hooks/useDraftForm';
import { useFetch } from '@/hooks/useFetch';
import { FormShell, FormSection } from '@/components/form/FormShell';
import { FieldGrid, TextField, TextAreaField, SelectField, TagField, Computed } from '@/components/form/fields';
import { useSubmit, sectionState, rules, collect } from '@/components/form/useSubmit';
import { PAYMENT_TERMS, TERM_DAYS, type Material, type Supplier } from '@/types';

type Values = {
  supplierName: string;
  contactPerson: string;
  phoneNumber: string;
  email: string;
  address: string;
  gstNumber: string;
  paymentTerms: string;
  materialsSupplied: string[];
};

const EMPTY: Values = { supplierName: '', contactPerson: '', phoneNumber: '', email: '', address: '', gstNumber: '', paymentTerms: '', materialsSupplied: [] };

const validate = (v: Values) =>
  collect({
    supplierName: rules.required(v.supplierName, 'Supplier name'),
    contactPerson: rules.required(v.contactPerson, 'Contact person'),
    phoneNumber: rules.phone(v.phoneNumber),
    email: rules.email(v.email),
    address: rules.required(v.address, 'Address'),
    gstNumber: rules.gst(v.gstNumber),
    paymentTerms: rules.required(v.paymentTerms, 'Payment terms'),
  });

export function SupplierInputForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const form = useDraftForm<Values>({ key: `supplier:${id ?? 'new'}`, initial: EMPTY, validate });
  const existing = useFetch<Supplier>(id ? `/suppliers/${id}` : null, (r: { supplier: Supplier }) => r.supplier);
  const materials = useFetch<Material[]>('/rawmaterial', (r: { rawMaterials: Material[] }) => r.rawMaterials);
  const packaging = useFetch<Material[]>('/packaging-materials', (r: { materials: Material[] }) => r.materials);

  useEffect(() => {
    if (existing.data) {
      const s = existing.data;
      form.hydrate({
        supplierName: s.supplierName, contactPerson: s.contactPerson, phoneNumber: s.phoneNumber, email: s.email,
        address: s.address, gstNumber: s.gstNumber, paymentTerms: s.paymentTerms, materialsSupplied: s.materialsSupplied ?? [],
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing.data]);

  const submit = useSubmit(form, {
    save: async (v) => (id ? api.put(`/suppliers/${id}`, v) : api.post('/suppliers', v)).then((r) => r.data),
    success: () => ({ title: id ? 'Supplier updated' : 'Supplier added', description: form.values.supplierName }),
    onDone: () => navigate('/suppliers'),
  });

  const suggestions = [...(materials.data ?? []), ...(packaging.data ?? [])].map((m) => m.rawMaterialName.split(' (')[0].split(' —')[0]);

  return (
    <FormShell
      title={id ? 'Edit supplier' : 'Add supplier'}
      description="Vendors you buy resin, masterbatch and packaging from. Payment terms set the due date of every purchase from them."
      icon={Building2}
      loading={!!id && existing.loading}
      draft={form}
      onSubmit={submit}
      submitLabel={id ? 'Save changes' : 'Add supplier'}
      cancelTo="/suppliers"
      sections={[
        { id: 'company', title: 'Company', ...sectionState(form, ['supplierName', 'gstNumber', 'address']) },
        { id: 'contact', title: 'Contact', ...sectionState(form, ['contactPerson', 'phoneNumber', 'email']) },
        { id: 'terms', title: 'Terms & materials', ...sectionState(form, ['paymentTerms']) },
      ]}
    >
      <FormSection id="company" title="Company" icon={Building2}>
        <FieldGrid>
          <TextField form={form} name="supplierName" label="Supplier name" required autoFocus placeholder="e.g. Sahyadri Polymers Pvt Ltd" />
          <TextField form={form} name="gstNumber" label="GSTIN" required uppercase placeholder="27AABCS1234K1Z3" hint="15 characters — state code, PAN, entity, Z, check digit" />
          <TextAreaField form={form} name="address" label="Address" required className="sm:col-span-2" rows={2} />
        </FieldGrid>
      </FormSection>

      <FormSection id="contact" title="Contact" icon={Contact}>
        <FieldGrid cols={3}>
          <TextField form={form} name="contactPerson" label="Contact person" required />
          <TextField form={form} name="phoneNumber" label="Phone" type="tel" required placeholder="+91 98xxx xxxxx" />
          <TextField form={form} name="email" label="Email" type="email" required placeholder="sales@company.in" />
        </FieldGrid>
      </FormSection>

      <FormSection id="terms" title="Terms & materials" icon={Receipt}>
        <FieldGrid>
          <SelectField form={form} name="paymentTerms" label="Payment terms" required options={[...PAYMENT_TERMS]} />
          <Computed
            label="Credit days"
            value={form.values.paymentTerms ? `${TERM_DAYS[form.values.paymentTerms] ?? 0} days` : '—'}
            formula="Purchases from this supplier fall due this many days after the goods are received"
          />
          <TagField form={form} name="materialsSupplied" label="Materials supplied" className="sm:col-span-2" suggestions={Array.from(new Set(suggestions))} hint="Pick from your materials or type your own" />
        </FieldGrid>
      </FormSection>
    </FormShell>
  );
}

export default SupplierInputForm;
