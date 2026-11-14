import { useState, type FormEvent } from 'react';
import { Mail, Plus, RefreshCw, ScrollText, Settings, UserPlus } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { DataTable } from '@/components/common/DataTable';
import { Panel } from '@/components/common/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FormRow } from '@/components/auth/PasswordFields';
import {
  AuditColumns, ConfirmDialog, DeliveryBadge, FilterSelect, INVITATION_TONE, Pill, ServerTable, useMutation, type Delivery,
} from '@/components/admin/kit';
import type { Invitation } from '@/pages/settings/EmployeesPage';
import { AUDIT_FILTERS, type AuditRow } from '@/pages/settings/CompanyAuditPage';
import { useFetch } from '@/hooks/useFetch';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { date, dateTime } from '@/lib/format';
import { titleCase } from '@/lib/session';

/** Every invitation on the platform, any company. */
export function PlatformInvitationsPage() {
  const mutate = useMutation();
  const [state, setState] = useState('PENDING');
  const [kind, setKind] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [revoke, setRevoke] = useState<Invitation | null>(null);
  const resend = async (i: Invitation) => {
    if (await mutate(() => api.post(`/platform/invitations/${i.id}/resend`), { success: 'Invitation resent', description: i.email })) setReloadKey((k) => k + 1);
  };
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Invitations" description="Company Admin and employee invitations across all companies, with their email delivery status." icon={UserPlus} />
      <ServerTable<Invitation>
        endpoint="/platform/invitations"
        params={{ state: state || undefined, kind: kind || undefined }}
        rowKey={(i) => i.id}
        reloadKey={reloadKey}
        searchPlaceholder="Search email, name or company"
        filters={
          <>
            <FilterSelect label="State" value={state} onChange={setState} options={[{ value: '', label: 'All' }, ...['PENDING', 'EXPIRED', 'ACCEPTED', 'REVOKED'].map((s) => ({ value: s, label: titleCase(s) }))]} />
            <FilterSelect label="Kind" value={kind} onChange={setKind} options={[{ value: '', label: 'All kinds' }, { value: 'COMPANY_ADMIN', label: 'Company Admin' }, { value: 'EMPLOYEE', label: 'Employee' }]} />
          </>
        }
        columns={[
          { key: 'who', header: 'Invited', cell: (i) => <div><div className="font-medium">{i.name}</div><div className="text-xs text-muted-foreground">{i.email}</div></div> },
          { key: 'company', header: 'Company', cell: (i) => i.companyName },
          { key: 'role', header: 'Role', hideOnMobile: true, cell: (i) => i.role.name },
          { key: 'state', header: 'Invitation', cell: (i) => <Pill label={titleCase(i.state)} tone={INVITATION_TONE[i.state]} /> },
          { key: 'delivery', header: 'Email', cell: (i) => <DeliveryBadge delivery={i.delivery} /> },
          { key: 'expires', header: 'Expires', hideOnMobile: true, cell: (i) => (i.state === 'PENDING' ? date(i.expiresAt) : '—') },
          {
            key: 'actions',
            header: '',
            className: 'text-right',
            cell: (i) =>
              (i.state === 'PENDING' || i.state === 'EXPIRED') && (
                <div className="flex justify-end gap-1">
                  <Button size="sm" variant="ghost" className="h-8" onClick={() => resend(i)}><RefreshCw className="mr-1.5 h-3.5 w-3.5" />Resend</Button>
                  {i.state === 'PENDING' && <Button size="sm" variant="ghost" className="h-8 text-destructive hover:text-destructive" onClick={() => setRevoke(i)}>Revoke</Button>}
                </div>
              ),
          },
        ]}
      />
      <ConfirmDialog
        open={!!revoke}
        onOpenChange={(o) => !o && setRevoke(null)}
        title={`Revoke the invitation to ${revoke?.email}?`}
        confirmLabel="Revoke"
        destructive
        onConfirm={async () => {
          if (revoke && (await mutate(() => api.post(`/platform/invitations/${revoke.id}/revoke`), { success: 'Invitation revoked' }))) setReloadKey((k) => k + 1);
        }}
      />
    </div>
  );
}

/** Platform audit trail: every company's administrative events plus platform events. */
export function PlatformAuditPage() {
  const [action, setAction] = useState('');
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Audit log" description="Append-only record of sign-ins, company and module decisions, invitations and permission changes." icon={ScrollText} />
      <ServerTable<AuditRow>
        endpoint="/platform/audit-logs"
        params={{ action: action || undefined }}
        rowKey={(r) => r.id}
        searchPlaceholder="Search action or person"
        filters={<FilterSelect label="Activity type" value={action} onChange={setAction} options={[...AUDIT_FILTERS, { value: 'platform.', label: 'Platform admins' }]} />}
        columns={AuditColumns<AuditRow>(true, dateTime)}
      />
    </div>
  );
}

interface EmailRow {
  id: string;
  template: string;
  toEmail: string;
  subject: string;
  status: Delivery['status'];
  attempts: number;
  lastError: string | null;
  createdAt: string;
  deliveredAt: string | null;
  retryable: boolean;
  company: { id: string; name: string } | null;
}

/** Email outbox: what was sent, what Resend accepted, what was delivered, what failed. */
export function PlatformEmailsPage() {
  const mutate = useMutation();
  const [status, setStatus] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Email delivery"
        description="“Sent” means Resend accepted the email; “Delivered”, “Bounced” and “Marked as spam” come from Resend webhooks. Invitations are resent from their invitation; other failed emails can be retried here."
        icon={Mail}
      />
      <ServerTable<EmailRow>
        endpoint="/platform/emails"
        params={{ status: status || undefined }}
        rowKey={(r) => r.id}
        reloadKey={reloadKey}
        searchPlaceholder="Search recipient or template"
        filters={<FilterSelect label="Status" value={status} onChange={setStatus} options={[{ value: '', label: 'All' }, ...['FAILED', 'BOUNCED', 'COMPLAINED', 'SENT', 'DELIVERED', 'DELAYED', 'SKIPPED'].map((s) => ({ value: s, label: titleCase(s) }))]} />}
        columns={[
          { key: 'when', header: 'When', cell: (r) => <span className="whitespace-nowrap">{dateTime(r.createdAt)}</span> },
          { key: 'to', header: 'To', cell: (r) => <div><div className="truncate">{r.toEmail}</div><div className="text-xs text-muted-foreground">{r.company?.name ?? 'Platform'}</div></div> },
          { key: 'subject', header: 'Email', hideOnMobile: true, cell: (r) => <div><div className="max-w-xs truncate">{r.subject}</div><div className="text-xs text-muted-foreground">{r.template}</div></div> },
          {
            key: 'status',
            header: 'Status',
            cell: (r) => (
              <div>
                <DeliveryBadge delivery={r} />
                {r.lastError && <div className="mt-1 max-w-[220px] truncate text-xs text-destructive" title={r.lastError}>{r.lastError}</div>}
              </div>
            ),
          },
          { key: 'attempts', header: 'Attempts', hideOnMobile: true, className: 'text-right', cell: (r) => <span className="tabular-nums">{r.attempts}</span> },
          {
            key: 'actions',
            header: '',
            className: 'text-right',
            cell: (r) =>
              r.retryable && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8"
                  onClick={async () => {
                    if (await mutate(() => api.post(`/platform/emails/${r.id}/retry`), { success: 'Email retried' })) setReloadKey((k) => k + 1);
                  }}
                >
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                  Retry
                </Button>
              ),
          },
        ]}
      />
    </div>
  );
}

interface AdminRow {
  id: string;
  name: string;
  email: string;
  status: 'PENDING' | 'ACTIVE' | 'SUSPENDED';
  emailVerifiedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
}

/** Platform settings: Super Admin accounts. */
export function PlatformSettingsPage() {
  const auth = useAuth();
  const mutate = useMutation();
  const admins = useFetch<AdminRow[]>('/platform/admins');
  const [form, setForm] = useState({ name: '', email: '' });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [toggle, setToggle] = useState<AdminRow | null>(null);

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!form.name.trim()) errs.name = 'Name is required';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) errs.email = 'Enter a valid email';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const ok = await mutate(() => api.post('/platform/admins', { name: form.name.trim(), email: form.email.trim() }), { success: 'Super Admin added', description: 'They received an email to confirm the address and set a password.' }, setErrors);
    if (ok) {
      setForm({ name: '', email: '' });
      admins.reload();
    }
  };

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader title="Platform settings" description="Who can administer NeuraOps. Super Admins never belong to a company and cannot see companies’ operational data." icon={Settings} />
      <div className="grid gap-6">
        <Panel title="Super Admins" bodyClassName="p-0">
          <DataTable
            rows={admins.data}
            loading={admins.loading}
            error={admins.error}
            onRetry={admins.reload}
            rowKey={(a) => a.id}
            columns={[
              { key: 'name', header: 'Name', value: (a) => `${a.name} ${a.email}`, cell: (a) => <div><div className="font-medium">{a.name}{a.id === auth.session?.user.id && <span className="ml-1.5 text-xs text-muted-foreground">(you)</span>}</div><div className="text-xs text-muted-foreground">{a.email}</div></div> },
              { key: 'status', header: 'Status', value: (a) => a.status, cell: (a) => <Pill label={a.status === 'PENDING' ? 'Awaiting confirmation' : titleCase(a.status)} tone={a.status === 'ACTIVE' ? 'good' : a.status === 'PENDING' ? 'warn' : 'bad'} /> },
              { key: 'login', header: 'Last sign-in', value: (a) => a.lastLoginAt ?? '', cell: (a) => (a.lastLoginAt ? dateTime(a.lastLoginAt) : 'Never') },
              {
                key: 'actions',
                header: '',
                align: 'right',
                cell: (a) =>
                  a.id !== auth.session?.user.id && (
                    <Button size="sm" variant="ghost" className={a.status === 'SUSPENDED' ? 'h-8' : 'h-8 text-destructive hover:text-destructive'} onClick={() => setToggle(a)}>
                      {a.status === 'SUSPENDED' ? 'Reactivate' : 'Suspend'}
                    </Button>
                  ),
              },
            ]}
          />
        </Panel>
        <Panel title="Add a Super Admin" description="They get an email to confirm their address and choose a password.">
          <form onSubmit={add} noValidate className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <FormRow label="Name" htmlFor="sa-name" error={errors.name}><Input id="sa-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></FormRow>
            <FormRow label="Email" htmlFor="sa-email" error={errors.email}><Input id="sa-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></FormRow>
            <Button type="submit"><Plus className="mr-2 h-4 w-4" />Add</Button>
          </form>
        </Panel>
      </div>
      <ConfirmDialog
        open={!!toggle}
        onOpenChange={(o) => !o && setToggle(null)}
        title={toggle?.status === 'SUSPENDED' ? `Reactivate ${toggle?.name}?` : `Suspend ${toggle?.name}?`}
        description={toggle?.status === 'SUSPENDED' ? undefined : 'They are signed out everywhere immediately. At least one Super Admin must stay active.'}
        confirmLabel={toggle?.status === 'SUSPENDED' ? 'Reactivate' : 'Suspend'}
        destructive={toggle?.status !== 'SUSPENDED'}
        onConfirm={async () => {
          if (!toggle) return;
          const action = toggle.status === 'SUSPENDED' ? 'activate' : 'suspend';
          if (await mutate(() => api.post(`/platform/admins/${toggle.id}/${action}`), { success: action === 'suspend' ? 'Super Admin suspended' : 'Super Admin reactivated' })) admins.reload();
        }}
      />
    </div>
  );
}
