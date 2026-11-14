import { useEffect, useState, type FormEvent } from 'react';
import { Loader2, MailPlus, MoreHorizontal, RefreshCw, UserCheck, UserCog, UserX, XCircle } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { DataTable } from '@/components/common/DataTable';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { FormRow } from '@/components/auth/PasswordFields';
import { ConfirmDialog, DeliveryBadge, FilterSelect, INVITATION_TONE, Pill, useMutation, type Delivery } from '@/components/admin/kit';
import { useFetch } from '@/hooks/useFetch';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { date, dateTime } from '@/lib/format';

export interface Role {
  id: string;
  key: string | null;
  name: string;
  description: string | null;
  isSystem: boolean;
  editable: boolean;
  permissions: string[];
  members: number;
}

interface Employee {
  id: string;
  userId: string;
  name: string;
  email: string;
  phone: string | null;
  jobTitle: string | null;
  role: { id: string; name: string; key: string | null };
  status: 'ACTIVE' | 'DEACTIVATED';
  accountStatus: string;
  lastLoginAt: string | null;
  joinedAt: string;
}

export interface Invitation {
  id: string;
  kind: 'COMPANY_ADMIN' | 'EMPLOYEE';
  email: string;
  name: string;
  jobTitle: string | null;
  role: { id: string; name: string };
  state: 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';
  expiresAt: string;
  createdAt: string;
  sendCount: number;
  delivery: Delivery | null;
  companyName?: string;
}

/** Roles the current user may hand out: only those whose permissions they hold themselves (same rule as the API). */
function grantable(roles: Role[] | undefined, mine: string[]): Role[] {
  const own = new Set(mine);
  return (roles ?? []).filter((r) => r.permissions.every((p) => own.has(p)));
}

export function EmployeesPage() {
  const auth = useAuth();
  const mutate = useMutation();
  const employees = useFetch<Employee[]>('/company/employees');
  const invitations = useFetch<Invitation[]>('/company/invitations');
  const roles = useFetch<Role[]>('/company/roles');
  const [invite, setInvite] = useState(false);
  const [edit, setEdit] = useState<Employee | null>(null);
  const [toggle, setToggle] = useState<Employee | null>(null);
  const [revoke, setRevoke] = useState<Invitation | null>(null);
  const myPermissions = auth.company?.permissions ?? [];
  const myEmail = auth.session?.user.email;
  const options = grantable(roles.data, myPermissions);
  const pending = (invitations.data ?? []).filter((i) => i.state === 'PENDING').length;

  const resend = async (inv: Invitation) => {
    const res = await mutate(() => api.post<Invitation>(`/company/invitations/${inv.id}/resend`), {
      success: 'Invitation resent',
      description: `A new link was sent to ${inv.email}; the old one no longer works.`,
    });
    if (res) invitations.reload();
  };

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Employees"
        description="Invite people to your company, choose their role and deactivate leavers. Access changes apply immediately."
        icon={UserCog}
        actions={
          auth.can('employees.invite') && (
            <Button onClick={() => setInvite(true)}>
              <MailPlus className="mr-2 h-4 w-4" />
              Invite employee
            </Button>
          )
        }
      />
      <Tabs defaultValue="people">
        <TabsList>
          <TabsTrigger value="people">People ({employees.data?.length ?? '…'})</TabsTrigger>
          <TabsTrigger value="invitations">Invitations{pending ? ` (${pending} pending)` : ''}</TabsTrigger>
        </TabsList>
        <TabsContent value="people" className="mt-4">
          <DataTable
            rows={employees.data}
            loading={employees.loading}
            error={employees.error}
            onRetry={employees.reload}
            rowKey={(e) => e.id}
            searchPlaceholder="Search name, email or role"
            exportName="employees"
            columns={[
              {
                key: 'name',
                header: 'Employee',
                value: (e) => `${e.name} ${e.email}`,
                cell: (e) => (
                  <div className="min-w-0">
                    <div className="font-medium">{e.name}{e.email === myEmail && <span className="ml-1.5 text-xs text-muted-foreground">(you)</span>}</div>
                    <div className="truncate text-xs text-muted-foreground">{e.email}</div>
                  </div>
                ),
              },
              { key: 'role', header: 'Role', value: (e) => e.role.name, cell: (e) => e.role.name },
              { key: 'title', header: 'Job title', hideOnMobile: true, value: (e) => e.jobTitle ?? '', cell: (e) => e.jobTitle ?? '—' },
              { key: 'status', header: 'Status', value: (e) => e.status, cell: (e) => <Pill label={e.status === 'ACTIVE' ? 'Active' : 'Deactivated'} tone={e.status === 'ACTIVE' ? 'good' : 'muted'} /> },
              { key: 'login', header: 'Last sign-in', hideOnMobile: true, value: (e) => e.lastLoginAt ?? '', cell: (e) => (e.lastLoginAt ? dateTime(e.lastLoginAt) : 'Never') },
              {
                key: 'actions',
                header: '',
                align: 'right',
                cell: (e) =>
                  e.email !== myEmail && (auth.can('employees.edit') || auth.can('employees.deactivate')) ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Actions for ${e.name}`}>
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {auth.can('employees.edit') && <DropdownMenuItem onSelect={() => setEdit(e)}><UserCog className="mr-2 h-4 w-4" />Edit</DropdownMenuItem>}
                        {auth.can('employees.deactivate') && (
                          <DropdownMenuItem onSelect={() => setToggle(e)}>
                            {e.status === 'ACTIVE' ? <><UserX className="mr-2 h-4 w-4" />Deactivate</> : <><UserCheck className="mr-2 h-4 w-4" />Reactivate</>}
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : null,
              },
            ]}
          />
        </TabsContent>
        <TabsContent value="invitations" className="mt-4">
          <InvitationTable
            rows={invitations.data}
            loading={invitations.loading}
            error={invitations.error}
            reload={invitations.reload}
            canManage={auth.can('employees.invite')}
            onResend={resend}
            onRevoke={setRevoke}
          />
        </TabsContent>
      </Tabs>

      <InviteDialog
        open={invite}
        onOpenChange={setInvite}
        roles={options}
        onDone={() => {
          invitations.reload();
          roles.reload();
        }}
      />
      <EditEmployeeDialog employee={edit} roles={options} onClose={() => setEdit(null)} onDone={employees.reload} />
      <ConfirmDialog
        open={!!toggle}
        onOpenChange={(o) => !o && setToggle(null)}
        title={toggle?.status === 'ACTIVE' ? `Deactivate ${toggle?.name}?` : `Reactivate ${toggle?.name}?`}
        description={
          toggle?.status === 'ACTIVE'
            ? 'They are signed out everywhere immediately and cannot sign in again. Their records stay in place.'
            : 'They can sign in again with their existing password.'
        }
        confirmLabel={toggle?.status === 'ACTIVE' ? 'Deactivate' : 'Reactivate'}
        destructive={toggle?.status === 'ACTIVE'}
        onConfirm={async () => {
          if (!toggle) return;
          const action = toggle.status === 'ACTIVE' ? 'deactivate' : 'activate';
          const ok = await mutate(() => api.post(`/company/employees/${toggle.id}/${action}`), {
            success: action === 'deactivate' ? 'Employee deactivated' : 'Employee reactivated',
            description: toggle.name,
          });
          if (ok) employees.reload();
        }}
      />
      <ConfirmDialog
        open={!!revoke}
        onOpenChange={(o) => !o && setRevoke(null)}
        title={`Revoke the invitation to ${revoke?.email}?`}
        description="The link in the email stops working."
        confirmLabel="Revoke"
        destructive
        onConfirm={async () => {
          if (!revoke) return;
          const ok = await mutate(() => api.post(`/company/invitations/${revoke.id}/revoke`), { success: 'Invitation revoked' });
          if (ok) invitations.reload();
        }}
      />
    </div>
  );
}

export function InvitationTable({ rows, loading, error, reload, canManage, onResend, onRevoke, showCompany }: {
  rows: Invitation[] | undefined;
  loading: boolean;
  error: string | null;
  reload: () => void;
  canManage: boolean;
  onResend: (i: Invitation) => void;
  onRevoke: (i: Invitation) => void;
  showCompany?: boolean;
}) {
  return (
    <DataTable
      rows={rows}
      loading={loading}
      error={error}
      onRetry={reload}
      rowKey={(i) => i.id}
      searchPlaceholder="Search email or name"
      initialSort={{ key: 'created', dir: 'desc' }}
      columns={[
        {
          key: 'who',
          header: 'Invited',
          value: (i) => `${i.name} ${i.email}`,
          cell: (i) => (
            <div className="min-w-0">
              <div className="font-medium">{i.name}</div>
              <div className="truncate text-xs text-muted-foreground">{i.email}</div>
            </div>
          ),
        },
        ...(showCompany ? [{ key: 'company', header: 'Company', value: (i: Invitation) => i.companyName ?? '', cell: (i: Invitation) => i.companyName }] : []),
        { key: 'role', header: 'Role', value: (i) => i.role.name, cell: (i) => i.role.name },
        { key: 'state', header: 'Invitation', value: (i) => i.state, cell: (i) => <Pill label={i.state.charAt(0) + i.state.slice(1).toLowerCase()} tone={INVITATION_TONE[i.state]} /> },
        { key: 'delivery', header: 'Email', value: (i) => i.delivery?.status ?? '', cell: (i) => <DeliveryBadge delivery={i.delivery} /> },
        { key: 'created', header: 'Sent', hideOnMobile: true, value: (i) => i.createdAt, cell: (i) => date(i.createdAt) },
        { key: 'expires', header: 'Expires', hideOnMobile: true, value: (i) => i.expiresAt, cell: (i) => (i.state === 'PENDING' ? date(i.expiresAt) : '—') },
        {
          key: 'actions',
          header: '',
          align: 'right',
          cell: (i) =>
            canManage && (i.state === 'PENDING' || i.state === 'EXPIRED') ? (
              <div className="flex justify-end gap-1">
                <Button variant="ghost" size="sm" className="h-8" onClick={() => onResend(i)}>
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                  Resend
                </Button>
                {i.state === 'PENDING' && (
                  <Button variant="ghost" size="sm" className="h-8 text-destructive hover:text-destructive" onClick={() => onRevoke(i)}>
                    <XCircle className="mr-1.5 h-3.5 w-3.5" />
                    Revoke
                  </Button>
                )}
              </div>
            ) : null,
        },
      ]}
    />
  );
}

function InviteDialog({ open, onOpenChange, roles, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; roles: Role[]; onDone: () => void }) {
  const mutate = useMutation();
  const [form, setForm] = useState({ email: '', name: '', roleId: '', jobTitle: '' });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setForm({ email: '', name: '', roleId: roles.find((r) => r.key === 'VIEWER')?.id ?? roles[0]?.id ?? '', jobTitle: '' });
      setErrors({});
    }
  }, [open, roles]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) errs.email = 'Enter a valid email address';
    if (!form.name.trim()) errs.name = 'Enter their name';
    if (!form.roleId) errs.roleId = 'Choose a role';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    const res = await mutate(
      () => api.post<Invitation>('/company/invitations', { ...form, email: form.email.trim(), name: form.name.trim(), jobTitle: form.jobTitle.trim() || undefined }),
      { success: 'Invitation saved', description: `We emailed ${form.email.trim()} a link to join.`, error: 'Not invited' },
      setErrors,
    );
    setBusy(false);
    if (res) {
      onOpenChange(false);
      onDone();
    }
  };
  const role = roles.find((r) => r.id === form.roleId);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Invite an employee</DialogTitle>
          <DialogDescription>They get an email with a link to create their password. The link works for 7 days.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="grid gap-4">
          <FormRow label="Email" htmlFor="inv-email" error={errors.email}>
            <Input id="inv-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} aria-invalid={!!errors.email} autoFocus />
          </FormRow>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormRow label="Name" htmlFor="inv-name" error={errors.name}>
              <Input id="inv-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} aria-invalid={!!errors.name} />
            </FormRow>
            <FormRow label="Job title" htmlFor="inv-title">
              <Input id="inv-title" value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} placeholder="Optional" />
            </FormRow>
          </div>
          <FormRow label="Role" htmlFor="inv-role" error={errors.roleId} hint={role?.description ?? undefined}>
            <FilterSelect label="Role" value={form.roleId} onChange={(v) => setForm({ ...form, roleId: v })} options={roles.map((r) => ({ value: r.id, label: r.name }))} />
          </FormRow>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Send invitation
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditEmployeeDialog({ employee, roles, onClose, onDone }: { employee: Employee | null; roles: Role[]; onClose: () => void; onDone: () => void }) {
  const mutate = useMutation();
  const [form, setForm] = useState({ name: '', phone: '', jobTitle: '', roleId: '' });
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (employee) setForm({ name: employee.name, phone: employee.phone ?? '', jobTitle: employee.jobTitle ?? '', roleId: employee.role.id });
  }, [employee]);
  const options = employee && !roles.some((r) => r.id === employee.role.id) ? [{ id: employee.role.id, name: employee.role.name }, ...roles] : roles;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!employee) return;
    if (!form.name.trim()) return setErrors({ name: 'Name is required' });
    setBusy(true);
    const res = await mutate(
      () => api.patch(`/company/employees/${employee.id}`, { ...form, roleId: form.roleId === employee.role.id ? undefined : form.roleId }),
      { success: 'Employee updated', description: form.roleId !== employee.role.id ? 'The new role applies on their next request.' : undefined },
      setErrors,
    );
    setBusy(false);
    if (res) {
      onClose();
      onDone();
    }
  };
  return (
    <Dialog open={!!employee} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit {employee?.name}</DialogTitle>
          <DialogDescription>{employee?.email}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormRow label="Name" htmlFor="ed-name" error={errors.name}>
              <Input id="ed-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </FormRow>
            <FormRow label="Phone" htmlFor="ed-phone">
              <Input id="ed-phone" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </FormRow>
          </div>
          <FormRow label="Job title" htmlFor="ed-title">
            <Input id="ed-title" value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} />
          </FormRow>
          <FormRow label="Role" htmlFor="ed-role" error={errors.roleId}>
            <FilterSelect label="Role" value={form.roleId} onChange={(v) => setForm({ ...form, roleId: v })} options={options.map((r) => ({ value: r.id, label: r.name }))} />
          </FormRow>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
