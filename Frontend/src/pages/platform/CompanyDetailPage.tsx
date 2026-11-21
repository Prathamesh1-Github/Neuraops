import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Ban, Building2, CheckCircle2, ChevronDown, Archive, MailPlus, PackageCheck, RotateCcw } from 'lucide-react';
import { DataTable } from '@/components/common/DataTable';
import { DetailList, ErrorState, KpiTile, LoadingState, Panel } from '@/components/common/ui';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { FormRow } from '@/components/auth/PasswordFields';
import { AuditColumns, ConfirmDialog, Pill, ServerTable, useMutation } from '@/components/admin/kit';
import { InvitationTable, type Invitation } from '@/pages/settings/EmployeesPage';
import type { AuditRow } from '@/pages/settings/CompanyAuditPage';
import { useFetch } from '@/hooks/useFetch';
import { ProductionModePanel } from './ProductionModePanel';
import { api } from '@/lib/api';
import { date, dateTime } from '@/lib/format';
import { COMPANY_STATUS_TONE, STATUS_LABEL, titleCase, type CompanyStatus, type EntitlementStatus } from '@/lib/session';

interface CompanyDetail {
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
  status: CompanyStatus;
  statusReason: string | null;
  createdAt: string;
  activatedAt: string | null;
  suspendedAt: string | null;
  createdBy: { name: string; email: string } | null;
  admins: Array<{ membershipId: string; name: string; email: string; status: string; lastLoginAt: string | null }>;
  employees: { total: number; active: number; deactivated: number };
  modules: { approved: number; pendingRequests: number };
  onboarding: { completedAt: string | null; missingProfile: string[] };
}

interface EmployeeRow {
  membershipId: string;
  name: string;
  email: string;
  status: string;
  jobTitle: string | null;
  role: { name: string };
  lastLoginAt: string | null;
}

interface ModuleEvent {
  id: string;
  moduleKey: string;
  fromStatus: EntitlementStatus;
  toStatus: EntitlementStatus;
  actorRole: string;
  note: string | null;
  createdAt: string;
}

type Action = 'activate' | 'suspend' | 'reactivate' | 'archive' | 'unarchive';

const ACTIONS: Record<CompanyStatus, Array<{ action: Action; label: string; icon: typeof Ban; destructive?: boolean; reason?: boolean }>> = {
  INVITED: [{ action: 'archive', label: 'Archive', icon: Archive, destructive: true, reason: true }],
  ONBOARDING: [
    { action: 'activate', label: 'Activate', icon: CheckCircle2 },
    { action: 'suspend', label: 'Suspend', icon: Ban, destructive: true, reason: true },
    { action: 'archive', label: 'Archive', icon: Archive, destructive: true, reason: true },
  ],
  ACTIVE: [
    { action: 'suspend', label: 'Suspend', icon: Ban, destructive: true, reason: true },
    { action: 'archive', label: 'Archive', icon: Archive, destructive: true, reason: true },
  ],
  SUSPENDED: [
    { action: 'reactivate', label: 'Reactivate', icon: RotateCcw },
    { action: 'archive', label: 'Archive', icon: Archive, destructive: true, reason: true },
  ],
  ARCHIVED: [{ action: 'unarchive', label: 'Unarchive (to suspended)', icon: RotateCcw }],
};

const ACTION_COPY: Record<Action, string> = {
  activate: 'Everyone in the company can use its approved modules.',
  suspend: 'All sign-ins and API calls of this company stop immediately. No data is deleted. The reason is emailed to its admins.',
  reactivate: 'The company regains access to its approved modules.',
  archive: 'The company is closed: no access, pending invitations are revoked. Data is kept.',
  unarchive: 'The company moves to Suspended; reactivate it to restore access.',
};

export function CompanyDetailPage() {
  const { companyId = '' } = useParams();
  const mutate = useMutation();
  const company = useFetch<CompanyDetail>(`/platform/companies/${companyId}`);
  const employees = useFetch<EmployeeRow[]>(`/platform/companies/${companyId}/employees`);
  const invitations = useFetch<Invitation[]>(`/platform/companies/${companyId}/invitations`);
  const history = useFetch<ModuleEvent[]>(`/platform/companies/${companyId}/module-history`);
  const [pending, setPending] = useState<(typeof ACTIONS)[CompanyStatus][number] | null>(null);
  const [inviting, setInviting] = useState(false);
  const [revoke, setRevoke] = useState<Invitation | null>(null);

  if (company.loading && !company.data) return <LoadingState className="mt-16" />;
  if (company.error || !company.data) return <ErrorState className="mt-16" message={company.error ?? 'Not found'} onRetry={company.reload} />;
  const c = company.data;

  const resend = async (inv: Invitation) => {
    const ok = await mutate(() => api.post(`/platform/invitations/${inv.id}/resend`), { success: 'Invitation resent', description: inv.email });
    if (ok) invitations.reload();
  };

  return (
    <div className="mx-auto max-w-7xl">
      <Link to="/super-admin/companies" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Companies
      </Link>
      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="mt-1 hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground sm:flex"><Building2 className="h-5 w-5" /></span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-[28px]">{c.name}</h1>
              <Pill label={titleCase(c.status)} tone={COMPANY_STATUS_TONE[c.status]} />
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              {c.legalName ?? c.email} · registered {date(c.createdAt)}
              {c.statusReason && ['SUSPENDED', 'ARCHIVED'].includes(c.status) && ` · reason: ${c.statusReason}`}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" asChild>
            <Link to={`/super-admin/companies/${c.id}/modules`}><PackageCheck className="mr-2 h-4 w-4" />Modules</Link>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button>Status <ChevronDown className="ml-1.5 h-4 w-4" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {ACTIONS[c.status].map((a) => (
                <DropdownMenuItem key={a.action} onSelect={() => setPending(a)} className={a.destructive ? 'text-destructive focus:text-destructive' : undefined}>
                  <a.icon className="mr-2 h-4 w-4" />
                  {a.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiTile label="Users" value={c.employees.active} footer={`${c.employees.deactivated} deactivated`} />
        <KpiTile label="Approved modules" value={c.modules.approved} to={`/super-admin/companies/${c.id}/modules`} footer={c.modules.pendingRequests ? `${c.modules.pendingRequests} requests pending` : 'No pending requests'} />
        <KpiTile label="Company Admins" value={c.admins.filter((a) => a.status === 'ACTIVE').length} footer={c.admins[0]?.email ?? 'Not accepted yet'} />
        <KpiTile
          label="Onboarding"
          value={c.onboarding.completedAt ? 'Done' : c.status === 'INVITED' ? 'Invited' : 'In progress'}
          footer={c.onboarding.completedAt ? `Submitted ${date(c.onboarding.completedAt)}` : c.onboarding.missingProfile.length ? `Profile missing: ${c.onboarding.missingProfile.length} fields` : 'Profile complete'}
        />
      </div>

      <Tabs defaultValue="overview" className="mt-6">
        <TabsList className="flex-wrap">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="people">Admins & employees</TabsTrigger>
          <TabsTrigger value="invitations">Invitations</TabsTrigger>
          <TabsTrigger value="history">Module history</TabsTrigger>
          <TabsTrigger value="production-mode">Production recording</TabsTrigger>
          <TabsTrigger value="audit">Audit log</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="mt-4 grid gap-6 lg:grid-cols-2">
          <Panel title="Company profile">
            <DetailList
              items={[
                ['Legal name', c.legalName ?? '—'],
                ['Email', c.email],
                ['Phone', c.phone ?? '—'],
                ['GSTIN', c.gstin ?? '—'],
                ['PAN', c.pan ?? '—'],
                ['Industry', c.industry ?? '—'],
                ['Address', [c.address, c.city, c.state, c.postalCode, c.country].filter(Boolean).join(', ') || '—'],
              ]}
            />
          </Panel>
          <Panel title="Lifecycle">
            <DetailList
              items={[
                ['Status', titleCase(c.status)],
                ['Registered', dateTime(c.createdAt)],
                ['Created by', c.createdBy ? `${c.createdBy.name} (${c.createdBy.email})` : 'Migration / system'],
                ['Onboarding submitted', c.onboarding.completedAt ? dateTime(c.onboarding.completedAt) : '—'],
                ['Activated', c.activatedAt ? dateTime(c.activatedAt) : '—'],
                ['Suspended', c.suspendedAt ? dateTime(c.suspendedAt) : '—'],
              ]}
            />
          </Panel>
        </TabsContent>
        <TabsContent value="people" className="mt-4">
          <DataTable
            rows={employees.data}
            loading={employees.loading}
            error={employees.error}
            onRetry={employees.reload}
            rowKey={(e) => e.membershipId}
            toolbar={<Button size="sm" onClick={() => setInviting(true)}><MailPlus className="mr-2 h-4 w-4" />Invite Company Admin</Button>}
            columns={[
              { key: 'name', header: 'Name', value: (e) => `${e.name} ${e.email}`, cell: (e) => <div><div className="font-medium">{e.name}</div><div className="text-xs text-muted-foreground">{e.email}</div></div> },
              { key: 'role', header: 'Role', value: (e) => e.role.name, cell: (e) => e.role.name },
              { key: 'status', header: 'Status', value: (e) => e.status, cell: (e) => <Pill label={titleCase(e.status)} tone={e.status === 'ACTIVE' ? 'good' : 'muted'} /> },
              { key: 'login', header: 'Last sign-in', value: (e) => e.lastLoginAt ?? '', cell: (e) => (e.lastLoginAt ? dateTime(e.lastLoginAt) : 'Never') },
            ]}
          />
        </TabsContent>
        <TabsContent value="invitations" className="mt-4">
          <InvitationTable rows={invitations.data} loading={invitations.loading} error={invitations.error} reload={invitations.reload} canManage onResend={resend} onRevoke={setRevoke} />
        </TabsContent>
        <TabsContent value="history" className="mt-4">
          <DataTable
            rows={history.data}
            loading={history.loading}
            error={history.error}
            onRetry={history.reload}
            rowKey={(e) => e.id}
            initialSort={{ key: 'at', dir: 'desc' }}
            columns={[
              { key: 'at', header: 'When', value: (e) => e.createdAt, cell: (e) => dateTime(e.createdAt) },
              { key: 'module', header: 'Module', value: (e) => e.moduleKey, cell: (e) => <span className="capitalize">{e.moduleKey}</span> },
              { key: 'change', header: 'Change', value: (e) => e.toStatus, cell: (e) => `${STATUS_LABEL[e.fromStatus]} → ${STATUS_LABEL[e.toStatus]}` },
              { key: 'by', header: 'By', value: (e) => e.actorRole, cell: (e) => e.actorRole.replace(/_/g, ' ').toLowerCase() },
              { key: 'note', header: 'Note', cell: (e) => <span className="text-xs text-muted-foreground">{e.note ?? '—'}</span> },
            ]}
          />
        </TabsContent>
        <TabsContent value="production-mode" className="mt-4">
          <ProductionModePanel companyId={c.id} companyName={c.name} />
        </TabsContent>
        <TabsContent value="audit" className="mt-4">
          <ServerTable<AuditRow> endpoint="/platform/audit-logs" params={{ companyId: c.id }} rowKey={(r) => r.id} columns={AuditColumns<AuditRow>(false, dateTime)} searchPlaceholder="Search action or person" />
        </TabsContent>
      </Tabs>

      <ConfirmDialog
        open={!!pending}
        onOpenChange={(o) => !o && setPending(null)}
        title={`${pending?.label} ${c.name}?`}
        description={pending ? ACTION_COPY[pending.action] : undefined}
        confirmLabel={pending?.label ?? ''}
        destructive={pending?.destructive}
        reason={pending?.reason ? { label: 'Reason (shown to the company)', required: true } : undefined}
        onConfirm={async (reason) => {
          if (!pending) return;
          const ok = await mutate(() => api.post(`/platform/companies/${c.id}/status`, { action: pending.action, reason: reason || undefined }), {
            success: `${c.name}: ${pending.label.toLowerCase()} done`,
            error: 'Status not changed',
          });
          if (ok) company.reload();
        }}
      />
      <ConfirmDialog
        open={!!revoke}
        onOpenChange={(o) => !o && setRevoke(null)}
        title={`Revoke the invitation to ${revoke?.email}?`}
        confirmLabel="Revoke"
        destructive
        onConfirm={async () => {
          if (!revoke) return;
          const ok = await mutate(() => api.post(`/platform/invitations/${revoke.id}/revoke`), { success: 'Invitation revoked' });
          if (ok) invitations.reload();
        }}
      />
      <InviteAdminDialog
        open={inviting}
        onOpenChange={setInviting}
        companyId={c.id}
        onDone={() => {
          invitations.reload();
          company.reload();
        }}
      />
    </div>
  );
}

function InviteAdminDialog({ open, onOpenChange, companyId, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; companyId: string; onDone: () => void }) {
  const mutate = useMutation();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!name.trim()) errs.name = 'Name is required';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errs.email = 'Enter a valid email';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const ok = await mutate(() => api.post(`/platform/companies/${companyId}/invitations`, { name: name.trim(), email: email.trim() }), { success: 'Invitation sent', description: email.trim() }, setErrors);
    if (ok) {
      onOpenChange(false);
      setName('');
      setEmail('');
      onDone();
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Invite a Company Admin</DialogTitle>
          <DialogDescription>They can manage the company’s settings, employees and module requests.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} noValidate className="grid gap-4">
          <FormRow label="Name" htmlFor="ia-name" error={errors.name}><Input id="ia-name" value={name} onChange={(e) => setName(e.target.value)} /></FormRow>
          <FormRow label="Email" htmlFor="ia-email" error={errors.email}><Input id="ia-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></FormRow>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit">Send invitation</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
