import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, PackageCheck } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { ErrorState, LoadingState } from '@/components/common/ui';
import { Button } from '@/components/ui/button';
import { ConfirmDialog, Pill, useMutation } from '@/components/admin/kit';
import { ModuleIcon } from '@/pages/settings/ModulesPage';
import { useFetch } from '@/hooks/useFetch';
import { api } from '@/lib/api';
import { STATUS_LABEL, STATUS_TONE, type ModuleKey, type ModuleView } from '@/lib/session';
import { cn } from '@/lib/utils';

type Action = 'grant' | 'suspend' | 'restore' | 'revoke';

const ACTIONS: Record<string, Action[]> = {
  NOT_REQUESTED: ['grant'],
  PENDING: ['grant'],
  REJECTED: ['grant'],
  REVOKED: ['grant'],
  APPROVED: ['suspend', 'revoke'],
  SUSPENDED: ['restore', 'revoke'],
};
const LABEL: Record<Action, string> = { grant: 'Grant', suspend: 'Suspend', restore: 'Restore', revoke: 'Revoke' };
const COPY: Record<Action, string> = {
  grant: 'The company can use the module straight away (its dependencies must already be approved). A pending request is settled.',
  suspend: 'Temporarily blocks the module. Data is kept and access returns when you restore it. Modules that depend on it are blocked too, without changing their status.',
  restore: 'The company can use the module again.',
  revoke: 'Removes the module. Records are kept; the company can request it again.',
};

/** Every module and this company's entitlement, with Super Admin controls. */
export function CompanyModulesPage() {
  const { companyId = '' } = useParams();
  const mutate = useMutation();
  const company = useFetch<{ name: string; status: string }>(`/platform/companies/${companyId}`);
  const modules = useFetch<Array<ModuleView & { isImplemented: boolean }>>(`/platform/companies/${companyId}/modules`);
  const [pending, setPending] = useState<{ module: ModuleView; action: Action } | null>(null);
  const [blocked, setBlocked] = useState<string | null>(null);

  if (modules.loading && !modules.data) return <LoadingState className="mt-16" />;
  if (modules.error) return <ErrorState className="mt-16" message={modules.error} onRetry={modules.reload} />;
  const list = (modules.data ?? []).filter((m) => !m.isCore);
  const name = (k: ModuleKey) => modules.data?.find((m) => m.key === k)?.name ?? k;

  return (
    <div className="mx-auto max-w-6xl">
      <Link to={`/super-admin/companies/${companyId}`} className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> {company.data?.name ?? 'Company'}
      </Link>
      <PageHeader
        title={`Modules — ${company.data?.name ?? ''}`}
        description="Usable = company active + module active + approved + dependencies usable. Employees still need the permission in their role."
        icon={PackageCheck}
      />
      {blocked && (
        <div role="status" className="mb-4 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm">{blocked}</div>
      )}
      <div className="overflow-x-auto rounded-lg border bg-card shadow-sm">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/40 text-left text-xs font-medium text-muted-foreground">
              <th scope="col" className="px-3 py-2.5">Module</th>
              <th scope="col" className="px-3 py-2.5">Entitlement</th>
              <th scope="col" className="hidden px-3 py-2.5 md:table-cell">Needs</th>
              <th scope="col" className="px-3 py-2.5">Usable</th>
              <th scope="col" className="px-3 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {list.map((m) => (
              <tr key={m.key} className="border-b last:border-0">
                <td className="px-3 py-3">
                  <div className="flex items-center gap-2.5">
                    <span className={cn('flex h-8 w-8 items-center justify-center rounded-md', m.effective ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>
                      <ModuleIcon name={m.icon} className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="font-medium">{m.name}</div>
                      {m.pendingRequest && <div className="text-xs text-warning">Requested{m.pendingRequest.reason ? `: “${m.pendingRequest.reason}”` : ''}</div>}
                      {!m.isActive && <div className="text-xs text-muted-foreground">Switched off in the catalogue</div>}
                      {m.release && !m.release.available && <div className="text-xs text-muted-foreground">Not in this release</div>}
                    </div>
                  </div>
                </td>
                <td className="px-3 py-3">
                  <Pill label={STATUS_LABEL[m.status]} tone={STATUS_TONE[m.status]} />
                  {m.statusReason && <div className="mt-1 max-w-[220px] truncate text-xs text-muted-foreground" title={m.statusReason}>{m.statusReason}</div>}
                </td>
                <td className="hidden px-3 py-3 text-xs text-muted-foreground md:table-cell">{m.dependsOn.length ? m.dependsOn.map(name).join(', ') : '—'}</td>
                <td className="px-3 py-3">
                  {m.effective ? (
                    <Pill label="Yes" tone="good" />
                  ) : m.release && !m.release.available ? (
                    <Pill label="Not in this release" tone="muted" />
                  ) : m.status === 'APPROVED' ? (
                    <span className="text-xs text-warning">Blocked by {m.blockedBy.map(name).join(', ') || 'company status'}</span>
                  ) : (
                    <Pill label="No" tone="muted" />
                  )}
                </td>
                <td className="px-3 py-3 text-right">
                  <div className="flex justify-end gap-1">
                    {(ACTIONS[m.status] ?? []).map((a) => (
                      <Button
                        key={a}
                        size="sm"
                        variant={a === 'grant' || a === 'restore' ? 'default' : 'ghost'}
                        className={cn('h-8', (a === 'revoke' || a === 'suspend') && 'text-destructive hover:text-destructive')}
                        onClick={() => setPending({ module: m, action: a })}
                        disabled={(a === 'grant' || a === 'restore') && !m.isActive}
                      >
                        {LABEL[a]}
                      </Button>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={!!pending}
        onOpenChange={(o) => !o && setPending(null)}
        title={pending ? `${LABEL[pending.action]} ${pending.module.name}?` : ''}
        description={pending ? COPY[pending.action] : undefined}
        confirmLabel={pending ? LABEL[pending.action] : ''}
        destructive={pending?.action === 'suspend' || pending?.action === 'revoke'}
        reason={
          pending
            ? { label: pending.action === 'grant' || pending.action === 'restore' ? 'Note to the company (optional)' : 'Reason (shown to the company)', required: pending.action === 'suspend' || pending.action === 'revoke' }
            : undefined
        }
        onConfirm={async (reason) => {
          if (!pending) return;
          const res = await mutate(
            () => api.post<{ blockedDependants: ModuleKey[] }>(`/platform/companies/${companyId}/modules/${pending.module.key}`, { action: pending.action, reason: reason || undefined }),
            { success: `${pending.module.name}: ${LABEL[pending.action].toLowerCase()}d`, description: 'The company’s admins were emailed.', error: 'Not changed' },
          );
          if (res) {
            setBlocked(res.blockedDependants?.length ? `Now blocked until ${pending.module.name} is usable again: ${res.blockedDependants.map(name).join(', ')} (their status is unchanged).` : null);
            modules.reload();
          }
        }}
      />
    </div>
  );
}
