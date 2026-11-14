import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Building, ImageUp, Loader2, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { ErrorState, LoadingState, Panel } from '@/components/common/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { FormRow } from '@/components/auth/PasswordFields';
import { FilterSelect, useMutation } from '@/components/admin/kit';
import { useFetch } from '@/hooks/useFetch';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export interface CompanySettings {
  id: string;
  name: string;
  legalName: string | null;
  email: string;
  phone: string | null;
  gstin: string | null;
  pan: string | null;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string;
  postalCode: string | null;
  industry: string | null;
  logo: string | null;
  financialYearStartMonth: number;
  currency: string;
  gstRegistered: boolean;
  defaultGstRate: number;
  invoicePrefix: string;
  invoiceNumberPadding: number;
  invoiceYearBasis: 'CALENDAR' | 'FINANCIAL';
  invoiceTerms: string | null;
  status: string;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const STATES = [
  'Andhra Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Delhi', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka',
  'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Odisha', 'Punjab', 'Rajasthan', 'Tamil Nadu', 'Telangana', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
];
const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const MAX_LOGO = 256 * 1024;

type Form = Record<string, string | number | boolean | null>;

/** Next invoice number preview, matching the server's numbering (Backend/src/database/numbering.ts). */
export function invoicePreview(prefix: string, padding: number, basis: string, fyStart: number, date = new Date()) {
  const y = date.getFullYear();
  const series =
    basis === 'FINANCIAL' && fyStart !== 1
      ? (() => {
          const start = date.getMonth() + 1 >= fyStart ? y : y - 1;
          return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
        })()
      : String(y);
  return `${prefix || 'INV'}-${series}-${'1'.padStart(Number(padding) || 4, '0')}`;
}

/** Company profile, GST, invoice numbering and preferences. Company Admins edit; others with settings.view read. */
export function CompanySettingsPage({ embedded, onSaved }: { embedded?: boolean; onSaved?: () => void }) {
  const auth = useAuth();
  const canEdit = auth.can('settings.edit');
  const { data, loading, error, reload } = useFetch<CompanySettings>('/company');
  const mutate = useMutation();
  const [form, setForm] = useState<Form>({});
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (data) setForm({ ...data } as unknown as Form);
  }, [data]);

  const set = (k: string, v: string | number | boolean | null) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };
  const str = (k: string) => (form[k] as string | null | undefined) ?? '';
  const preview = useMemo(
    () => invoicePreview(str('invoicePrefix'), Number(form.invoiceNumberPadding), str('invoiceYearBasis'), Number(form.financialYearStartMonth)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [form.invoicePrefix, form.invoiceNumberPadding, form.invoiceYearBasis, form.financialYearStartMonth],
  );

  if (loading && !data) return <LoadingState className="mt-16" />;
  if (error) return <ErrorState className="mt-16" message={error} onRetry={reload} />;

  const validate = () => {
    const e: Record<string, string> = {};
    if (!str('name').trim()) e.name = 'Company name is required';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str('email'))) e.email = 'Enter a valid email address';
    if (str('gstin') && !GSTIN.test(str('gstin'))) e.gstin = '15 characters, e.g. 27AAHCS4821K1Z3';
    if (str('pan') && !PAN.test(str('pan'))) e.pan = '10 characters, e.g. AAHCS4821K';
    if (!/^[A-Z0-9][A-Z0-9/]{0,9}$/.test(str('invoicePrefix'))) e.invoicePrefix = '1–10 capital letters, digits or /';
    if (!/^[A-Z]{3}$/.test(str('currency'))) e.currency = '3-letter code, e.g. INR';
    const rate = Number(form.defaultGstRate);
    if (!(rate >= 0 && rate <= 28)) e.defaultGstRate = 'Between 0 and 28';
    return e;
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    const body = {
      name: str('name'), legalName: str('legalName'), email: str('email'), phone: str('phone'), gstin: str('gstin'), pan: str('pan'),
      address: str('address'), city: str('city'), state: str('state'), country: str('country') || 'India', postalCode: str('postalCode'),
      industry: str('industry'), logo: str('logo'), financialYearStartMonth: Number(form.financialYearStartMonth), currency: str('currency'),
      gstRegistered: !!form.gstRegistered, defaultGstRate: Number(form.defaultGstRate), invoicePrefix: str('invoicePrefix'),
      invoiceNumberPadding: Number(form.invoiceNumberPadding), invoiceYearBasis: str('invoiceYearBasis'), invoiceTerms: str('invoiceTerms'),
    };
    const saved = await mutate(() => api.put('/company', body), { success: 'Company settings saved' }, setErrors);
    setBusy(false);
    if (saved) {
      await auth.reload();
      reload();
      onSaved?.();
    }
  };

  const onLogo = (file: File | undefined) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setErrors((e) => ({ ...e, logo: 'Use a PNG, JPEG or WebP image' }));
      return;
    }
    if (file.size > MAX_LOGO) {
      setErrors((e) => ({ ...e, logo: 'The logo must be smaller than 256 KB' }));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => set('logo', String(reader.result));
    reader.readAsDataURL(file);
  };

  const text = (key: string, label: string, opts: { hint?: string; upper?: boolean; type?: string; required?: boolean; className?: string } = {}) => (
    <div className={opts.className}>
      <FormRow label={opts.required ? `${label} *` : label} htmlFor={`cs-${key}`} error={errors[key]} hint={opts.hint}>
        <Input
          id={`cs-${key}`}
          type={opts.type ?? 'text'}
          value={str(key)}
          disabled={!canEdit}
          onChange={(e) => set(key, opts.upper ? e.target.value.toUpperCase() : e.target.value)}
          aria-invalid={!!errors[key]}
          className={errors[key] ? 'border-destructive' : undefined}
        />
      </FormRow>
    </div>
  );
  const section = (title: string, description: string, children: ReactNode) => (
    <Panel title={title} description={description}>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </Panel>
  );

  return (
    <div className={embedded ? '' : 'mx-auto max-w-4xl'}>
      {!embedded && (
        <PageHeader
          title="Company settings"
          description={canEdit ? 'These details appear on your invoices and documents.' : 'Only a Company Admin can change these settings.'}
          icon={Building}
        />
      )}
      <form onSubmit={submit} noValidate className="grid gap-6">
        {section('Company profile', 'How your company appears in NeuraOps and on documents.', <>
          {text('name', 'Company name', { required: true })}
          {text('legalName', 'Legal name', { hint: 'As registered, e.g. Acme Plastics Private Limited' })}
          {text('email', 'Business email', { type: 'email', required: true })}
          {text('phone', 'Phone', { type: 'tel' })}
          {text('industry', 'What you make', { hint: 'e.g. PET preforms and closures', className: 'sm:col-span-2' })}
        </>)}

        {section('Address', 'Registered address, printed on invoices.', <>
          <div className="sm:col-span-2">
            <FormRow label="Address" htmlFor="cs-address" error={errors.address}>
              <Textarea id="cs-address" rows={2} value={str('address')} disabled={!canEdit} onChange={(e) => set('address', e.target.value)} />
            </FormRow>
          </div>
          {text('city', 'City')}
          <FormRow label="State" htmlFor="cs-state" error={errors.state}>
            <Input id="cs-state" list="cs-states" value={str('state')} disabled={!canEdit} onChange={(e) => set('state', e.target.value)} />
            <datalist id="cs-states">{STATES.map((s) => <option key={s} value={s} />)}</datalist>
          </FormRow>
          {text('postalCode', 'PIN code')}
          {text('country', 'Country')}
        </>)}

        {section('Tax', 'GST details used on tax invoices.', <>
          {text('gstin', 'GSTIN', { upper: true, hint: '15 characters' })}
          {text('pan', 'PAN', { upper: true, hint: '10 characters' })}
          <div className="flex items-center justify-between gap-4 rounded-md border p-3 sm:col-span-2">
            <div>
              <div className="text-sm font-medium">GST registered</div>
              <div className="text-xs text-muted-foreground">Charge GST on sales invoices.</div>
            </div>
            <Switch checked={!!form.gstRegistered} disabled={!canEdit} onCheckedChange={(v) => set('gstRegistered', v)} aria-label="GST registered" />
          </div>
          {text('defaultGstRate', 'Default GST rate (%)', { type: 'number' })}
        </>)}

        {section('Invoices and finance', 'Numbering is per company and never shared with other companies.', <>
          {text('invoicePrefix', 'Invoice prefix', { upper: true })}
          <FormRow label="Number of digits" htmlFor="cs-pad" error={errors.invoiceNumberPadding}>
            <FilterSelect label="Number of digits" value={String(form.invoiceNumberPadding ?? 4)} onChange={(v) => set('invoiceNumberPadding', Number(v))} options={[3, 4, 5, 6].map((n) => ({ value: String(n), label: `${n} digits` }))} />
          </FormRow>
          <FormRow label="Restart numbering each" htmlFor="cs-basis">
            <FilterSelect label="Restart numbering" value={str('invoiceYearBasis') || 'CALENDAR'} onChange={(v) => set('invoiceYearBasis', v)} options={[{ value: 'CALENDAR', label: 'Calendar year' }, { value: 'FINANCIAL', label: 'Financial year' }]} />
          </FormRow>
          <FormRow label="Financial year starts in" htmlFor="cs-fy">
            <FilterSelect label="Financial year start" value={String(form.financialYearStartMonth ?? 4)} onChange={(v) => set('financialYearStartMonth', Number(v))} options={MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))} />
          </FormRow>
          {text('currency', 'Currency', { upper: true })}
          <div className="flex items-end">
            <div className="w-full rounded-md border border-dashed bg-muted/40 px-3 py-2 text-sm">
              <span className="text-muted-foreground">Next invoice looks like </span>
              <span className="font-medium tabular-nums">{preview}</span>
            </div>
          </div>
          <div className="sm:col-span-2">
            <FormRow label="Invoice terms" htmlFor="cs-terms" hint="Printed at the bottom of every invoice.">
              <Textarea id="cs-terms" rows={3} value={str('invoiceTerms')} disabled={!canEdit} onChange={(e) => set('invoiceTerms', e.target.value)} />
            </FormRow>
          </div>
        </>)}

        <Panel title="Logo" description="PNG, JPEG or WebP, up to 256 KB. Shown on invoices.">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex h-20 w-40 items-center justify-center rounded-md border bg-muted/30">
              {str('logo') ? <img src={str('logo')} alt="Company logo" className="max-h-16 max-w-[9rem] object-contain" /> : <span className="text-xs text-muted-foreground">No logo</span>}
            </div>
            {canEdit && (
              <div className="flex gap-2">
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => onLogo(e.target.files?.[0])} />
                <Button type="button" variant="outline" onClick={() => fileRef.current?.click()}>
                  <ImageUp className="mr-2 h-4 w-4" />
                  Upload
                </Button>
                {str('logo') && (
                  <Button type="button" variant="ghost" onClick={() => set('logo', '')}>
                    <Trash2 className="mr-2 h-4 w-4" />
                    Remove
                  </Button>
                )}
              </div>
            )}
          </div>
          {errors.logo && <p className="mt-2 text-xs font-medium text-destructive" role="alert">{errors.logo}</p>}
        </Panel>

        {canEdit && (
          <div className="sticky bottom-0 -mx-4 flex justify-end border-t bg-background/95 px-4 py-3 backdrop-blur md:mx-0 md:rounded-lg md:border">
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save settings
            </Button>
          </div>
        )}
      </form>
    </div>
  );
}
