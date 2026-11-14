import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Building2, Loader2, Plus } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { Panel } from '@/components/common/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FormRow } from '@/components/auth/PasswordFields';
import { DeliveryBadge, FilterSelect, Pill, ServerTable, useMutation, type Delivery } from '@/components/admin/kit';
import { api } from '@/lib/api';
import { date } from '@/lib/format';
import { COMPANY_STATUS_TONE, titleCase, type CompanyStatus } from '@/lib/session';

interface CompanyRow {
  id: string;
  name: string;
  legalName: string | null;
  email: string;
  gstin: string | null;
  city: string | null;
  state: string | null;
  status: CompanyStatus;
  createdAt: string;
  employees: number;
  approvedModules: number;
  pendingRequests: number;
}

export const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  ...(['ACTIVE', 'ONBOARDING', 'INVITED', 'SUSPENDED', 'ARCHIVED'] as const).map((s) => ({ value: s, label: titleCase(s) })),
];

export function CompaniesPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? '';
  const [sort, setSort] = useState('createdAt');
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Companies"
        description="Every manufacturer on NeuraOps. Open one to manage its admins, modules and status."
        icon={Building2}
        actions={<Button asChild><Link to="/super-admin/companies/new"><Plus className="mr-2 h-4 w-4" />New company</Link></Button>}
      />
      <ServerTable<CompanyRow>
        endpoint="/platform/companies"
        params={{ status: status || undefined, sort, order: sort === 'createdAt' ? 'desc' : 'asc' }}
        rowKey={(r) => r.id}
        onRowClick={(r) => navigate(`/super-admin/companies/${r.id}`)}
        searchPlaceholder="Search name, email, GSTIN, city"
        filters={
          <>
            <FilterSelect label="Status" value={status} onChange={(v) => setParams(v ? { status: v } : {})} options={STATUS_OPTIONS} />
            <FilterSelect
              label="Sort"
              value={sort}
              onChange={setSort}
              options={[{ value: 'createdAt', label: 'Newest first' }, { value: 'name', label: 'Name A–Z' }, { value: 'status', label: 'Status' }]}
            />
          </>
        }
        columns={[
          {
            key: 'name',
            header: 'Company',
            cell: (r) => (
              <div className="min-w-0">
                <div className="font-medium">{r.name}</div>
                <div className="truncate text-xs text-muted-foreground">{r.email}</div>
              </div>
            ),
          },
          { key: 'place', header: 'Location', hideOnMobile: true, cell: (r) => [r.city, r.state].filter(Boolean).join(', ') || '—' },
          { key: 'gstin', header: 'GSTIN', hideOnMobile: true, cell: (r) => <span className="tabular-nums">{r.gstin ?? '—'}</span> },
          { key: 'status', header: 'Status', cell: (r) => <Pill label={titleCase(r.status)} tone={COMPANY_STATUS_TONE[r.status]} /> },
          { key: 'employees', header: 'Users', className: 'text-right', cell: (r) => <span className="tabular-nums">{r.employees}</span> },
          {
            key: 'modules',
            header: 'Modules',
            className: 'text-right',
            cell: (r) => (
              <span className="tabular-nums">
                {r.approvedModules}
                {r.pendingRequests > 0 && <span className="ml-1 text-xs font-medium text-warning">+{r.pendingRequests} pending</span>}
              </span>
            ),
          },
          { key: 'created', header: 'Registered', hideOnMobile: true, cell: (r) => date(r.createdAt) },
        ]}
      />
    </div>
  );
}

const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const EMPTY = {
  name: '', legalName: '', email: '', phone: '', gstin: '', pan: '', address: '', city: '', state: '', country: 'India', postalCode: '',
  industry: '', adminName: '', adminEmail: '',
};

/** Create a company and invite its first Company Admin. */
export function NewCompanyPage() {
  const navigate = useNavigate();
  const mutate = useMutation();
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ id: string; name: string; adminEmail: string; delivery: Delivery | null } | null>(null);

  const set = (k: keyof typeof EMPTY, v: string) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };
  const field = (k: keyof typeof EMPTY, label: string, opts: { type?: string; upper?: boolean; required?: boolean; hint?: string; className?: string } = {}) => (
    <div className={opts.className}>
      <FormRow label={opts.required ? `${label} *` : label} htmlFor={`nc-${k}`} error={errors[k]} hint={opts.hint}>
        <Input
          id={`nc-${k}`}
          type={opts.type ?? 'text'}
          value={form[k]}
          onChange={(e) => set(k, opts.upper ? e.target.value.toUpperCase() : e.target.value)}
          aria-invalid={!!errors[k]}
          className={errors[k] ? 'border-destructive' : undefined}
        />
      </FormRow>
    </div>
  );

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = 'Company name is required';
    if (!EMAIL.test(form.email.trim())) errs.email = 'Enter a valid business email';
    if (form.gstin && !GSTIN.test(form.gstin)) errs.gstin = '15 characters, e.g. 27AAHCS4821K1Z3';
    if (form.pan && !PAN.test(form.pan)) errs.pan = '10 characters, e.g. AAHCS4821K';
    if (!form.adminName.trim()) errs.adminName = 'Who will run the company account?';
    if (!EMAIL.test(form.adminEmail.trim())) errs.adminEmail = 'Enter the Company Admin’s email';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    const body = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim() || undefined]));
    const res = await mutate(
      () => api.post<{ company: { id: string; name: string }; invitation: { email: string; delivery: Delivery | null } }>('/platform/companies', body),
      { success: 'Company created', description: `Invitation saved for ${form.adminEmail.trim()}.`, error: 'Company not created' },
      setErrors,
    );
    setBusy(false);
    if (res) setCreated({ id: res.company.id, name: res.company.name, adminEmail: res.invitation.email, delivery: res.invitation.delivery });
  };

  if (created) {
    return (
      <div className="mx-auto max-w-2xl">
        <Panel>
          <div className="space-y-3">
            <h1 className="font-display text-2xl font-semibold">{created.name} is created</h1>
            <p className="text-sm text-muted-foreground">
              The company is <strong>Invited</strong>. When {created.adminEmail} accepts, it moves to <strong>Onboarding</strong>: they complete the profile and request modules, which you approve.
            </p>
            <div className="flex items-center gap-2 text-sm">
              Invitation email: <DeliveryBadge delivery={created.delivery} />
            </div>
            {created.delivery?.status === 'FAILED' && (
              <p className="text-sm text-destructive">The email could not be sent ({created.delivery.lastError}). The invitation is saved — resend it from the company page.</p>
            )}
            <div className="flex flex-wrap gap-2 pt-2">
              <Button onClick={() => navigate(`/super-admin/companies/${created.id}`)}>Open company</Button>
              <Button variant="outline" onClick={() => { setCreated(null); setForm(EMPTY); }}>Create another</Button>
            </div>
          </div>
        </Panel>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="New company" description="Register a manufacturer and invite its Company Admin. Modules are requested by the company during onboarding." icon={Building2} />
      <form onSubmit={submit} noValidate className="grid gap-6">
        <Panel title="Company">
          <div className="grid gap-4 sm:grid-cols-2">
            {field('name', 'Company name', { required: true })}
            {field('legalName', 'Legal name')}
            {field('email', 'Business email', { type: 'email', required: true })}
            {field('phone', 'Phone', { type: 'tel' })}
            {field('gstin', 'GSTIN', { upper: true })}
            {field('pan', 'PAN', { upper: true })}
            {field('industry', 'Industry', { hint: 'e.g. PET preforms and closures', className: 'sm:col-span-2' })}
          </div>
        </Panel>
        <Panel title="Address">
          <div className="grid gap-4 sm:grid-cols-2">
            {field('address', 'Address', { className: 'sm:col-span-2' })}
            {field('city', 'City')}
            {field('state', 'State')}
            {field('postalCode', 'PIN code')}
            {field('country', 'Country')}
          </div>
        </Panel>
        <Panel title="Initial Company Admin" description="They receive an invitation email to create their password and set the company up.">
          <div className="grid gap-4 sm:grid-cols-2">
            {field('adminName', 'Name', { required: true })}
            {field('adminEmail', 'Email', { type: 'email', required: true })}
          </div>
        </Panel>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={() => navigate('/super-admin/companies')}>Cancel</Button>
          <Button type="submit" disabled={busy}>
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Create and invite
          </Button>
        </div>
      </form>
    </div>
  );
}
