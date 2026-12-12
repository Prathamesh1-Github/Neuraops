import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Inbox, PackageCheck, X } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { ErrorState, LoadingState } from '@/components/common/ui';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FilterSelect, Pill, ServerTable, useMutation } from '@/components/admin/kit';
import { ModuleIcon } from '@/pages/settings/ModulesPage';
import { useFetch } from '@/hooks/useFetch';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { titleCase, type ModuleRelease } from '@/lib/session';

interface CatalogModule {
  key: string;
  name: string;
  description: string;
  category: string;
  icon: string;
  isActive: boolean;
  isVisible: boolean;
  isCore: boolean;
  dependsOn: string[];
  release: ModuleRelease;
  companies: Record<string, number>;
}

/** Global module catalogue: switch a module off for everyone, or hide it from the request page. */
export function ModuleCatalogPage() {
  const mutate = useMutation();
  const { data, loading, error, reload } = useFetch<CatalogModule[]>('/platform/modules');
  if (loading && !data) return <LoadingState className="mt-16" />;
  if (error) return <ErrorState className="mt-16" message={error} onRetry={reload} />;
  const nameOf = (k: string) => data?.find((m) => m.key === k)?.name ?? k;

  const update = async (m: CatalogModule, patch: { isActive?: boolean; isVisible?: boolean }) => {
    const ok = await mutate(() => api.patch(`/platform/modules/${m.key}`, patch), {
      success: `${m.name} updated`,
      description: patch.isActive === false ? 'No company can use it until you switch it back on. Entitlements are kept.' : undefined,
    });
    if (ok) reload();
  };

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Module catalogue"
        description="What NeuraOps offers. Turning a module off blocks it for every company immediately (their entitlements are kept). Hidden modules cannot be requested."
        icon={PackageCheck}
      />
      <div className="grid gap-3 md:grid-cols-2">
        {data?.map((m) => (
          <div key={m.key} className="flex gap-3 rounded-lg border bg-card p-4 shadow-sm">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
              <ModuleIcon name={m.icon} className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-medium">{m.name}</h3>
                <span className="text-xs text-muted-foreground">{m.category}</span>
                {m.isCore && <Pill label="Included for all" tone="info" />}
                {m.release && !m.release.available && <Pill label="Not in this release" tone="muted" />}
                {m.release?.approved && <Pill label="Released with limitations" tone="warn" />}
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{m.description}</p>
              {m.release && !m.release.available && (
                <p className="mt-1 text-xs text-muted-foreground">
                  {m.release.status === 'RELEASE_READY_WITH_LIMITATIONS'
                    ? 'Built, but held back until the owner approves its release with limitations (docs/RELEASE_SCOPE.md). Companies see it as under construction; their entitlements are kept.'
                    : 'Not offered in this release. Companies see it as under construction; their entitlements are kept.'}
                </p>
              )}
              {m.dependsOn.length > 0 && <p className="mt-1 text-xs text-muted-foreground">Needs: {m.dependsOn.map(nameOf).join(', ')}</p>}
              <p className="mt-2 text-xs text-muted-foreground">
                {m.companies.APPROVED ?? 0} approved · {m.companies.PENDING ?? 0} pending · {m.companies.SUSPENDED ?? 0} suspended
              </p>
              {!m.isCore && (
                <div className="mt-3 flex flex-wrap gap-5">
                  <label className="flex items-center gap-2 text-sm">
                    <Switch checked={m.isActive} onCheckedChange={(v) => update(m, { isActive: v })} aria-label={`${m.name} available`} />
                    Available
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Switch checked={m.isVisible} onCheckedChange={(v) => update(m, { isVisible: v })} aria-label={`${m.name} visible`} />
                    Shown to companies
                  </label>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

interface RequestRow {
  id: string;
  moduleKey: string;
  moduleName: string;
  dependsOn: string[];
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  reason: string | null;
  decisionNote: string | null;
  internalNote: string | null;
  createdAt: string;
  decidedAt: string | null;
  company: { id: string; name: string; status: string };
  requestedBy: { name: string; email: string } | null;
  decidedBy: { name: string } | null;
}

const REQUEST_TONE = { PENDING: 'warn', APPROVED: 'good', REJECTED: 'bad', CANCELLED: 'muted' } as const;

/** Module request queue: filter, review, approve or reject (one or many). */
export function ModuleRequestsPage() {
  const mutate = useMutation();
  const modules = useFetch<CatalogModule[]>('/platform/modules');
  const [status, setStatus] = useState('PENDING');
  const [moduleKey, setModuleKey] = useState('');
  const [selected, setSelected] = useState<Map<string, RequestRow>>(new Map());
  const [decision, setDecision] = useState<'approve' | 'reject' | null>(null);
  const [note, setNote] = useState('');
  const [internal, setInternal] = useState('');
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const moduleOptions = useMemo(
    () => [{ value: '', label: 'All modules' }, ...(modules.data ?? []).filter((m) => !m.isCore).map((m) => ({ value: m.key, label: m.name }))],
    [modules.data],
  );

  const toggle = (r: RequestRow) => {
    const next = new Map(selected);
    if (next.has(r.id)) next.delete(r.id);
    else next.set(r.id, r);
    setSelected(next);
  };
  const open = (d: 'approve' | 'reject', rows?: RequestRow[]) => {
    if (rows) setSelected(new Map(rows.map((r) => [r.id, r])));
    setNote('');
    setInternal('');
    setDecision(d);
  };
  const decide = async () => {
    if (!decision) return;
    setBusy(true);
    const ok = await mutate(
      () => api.post('/platform/module-requests/decide', { requestIds: [...selected.keys()], decision, decisionNote: note.trim() || undefined, internalNote: internal.trim() || undefined }),
      {
        success: decision === 'approve' ? `${selected.size} approved` : `${selected.size} rejected`,
        description: 'Company Admins were emailed.',
        error: decision === 'approve' ? 'Not approved' : 'Not rejected',
      },
    );
    setBusy(false);
    if (ok) {
      setDecision(null);
      setSelected(new Map());
      setReloadKey((k) => k + 1);
    }
  };

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Module requests"
        description="Approving checks dependencies across everything approved in the same action. An onboarded company becomes active with its first approved module."
        icon={Inbox}
        actions={
          selected.size > 0 && (
            <>
              <span className="text-sm text-muted-foreground">{selected.size} selected</span>
              <Button variant="outline" onClick={() => open('reject')}><X className="mr-1.5 h-4 w-4" />Reject</Button>
              <Button onClick={() => open('approve')}><Check className="mr-1.5 h-4 w-4" />Approve</Button>
            </>
          )
        }
      />
      <ServerTable<RequestRow>
        endpoint="/platform/module-requests"
        params={{ status: status || undefined, moduleKey: moduleKey || undefined }}
        rowKey={(r) => r.id}
        reloadKey={reloadKey}
        searchPlaceholder="Search company"
        filters={
          <>
            <FilterSelect label="Status" value={status} onChange={(v) => { setStatus(v); setSelected(new Map()); }} options={[{ value: '', label: 'All' }, ...(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] as const).map((s) => ({ value: s, label: titleCase(s) }))]} />
            <FilterSelect label="Module" value={moduleKey} onChange={setModuleKey} options={moduleOptions} />
          </>
        }
        empty={<p className="py-8 text-center text-sm text-muted-foreground">{status === 'PENDING' ? 'No requests waiting — all caught up.' : 'No requests match these filters.'}</p>}
        columns={[
          {
            key: 'select',
            header: '',
            className: 'w-10',
            cell: (r) => r.status === 'PENDING' && <Checkbox checked={selected.has(r.id)} onCheckedChange={() => toggle(r)} aria-label={`Select ${r.moduleName} for ${r.company.name}`} />,
          },
          {
            key: 'company',
            header: 'Company',
            cell: (r) => (
              <Link to={`/super-admin/companies/${r.company.id}/modules`} className="font-medium hover:text-primary" onClick={(e) => e.stopPropagation()}>
                {r.company.name}
              </Link>
            ),
          },
          {
            key: 'module',
            header: 'Module',
            cell: (r) => (
              <div>
                <div>{r.moduleName}</div>
                {r.dependsOn.length > 0 && <div className="text-xs text-muted-foreground">needs {r.dependsOn.join(', ')}</div>}
              </div>
            ),
          },
          {
            key: 'reason',
            header: 'Request',
            hideOnMobile: true,
            cell: (r) => (
              <div className="max-w-xs text-xs">
                <div className="text-muted-foreground">{r.requestedBy?.name ?? '—'} · {dateTime(r.createdAt)}</div>
                {r.reason && <div className="mt-0.5 line-clamp-2">“{r.reason}”</div>}
              </div>
            ),
          },
          {
            key: 'status',
            header: 'Status',
            cell: (r) => (
              <div>
                <Pill label={titleCase(r.status)} tone={REQUEST_TONE[r.status]} />
                {(r.decisionNote || r.internalNote) && (
                  <div className="mt-1 max-w-[220px] text-xs text-muted-foreground">
                    {r.decisionNote}
                    {r.internalNote && <span className="block italic">Internal: {r.internalNote}</span>}
                  </div>
                )}
              </div>
            ),
          },
          {
            key: 'actions',
            header: '',
            className: 'text-right',
            cell: (r) =>
              r.status === 'PENDING' && (
                <div className="flex justify-end gap-1">
                  <Button size="sm" variant="ghost" className="h-8 text-destructive hover:text-destructive" onClick={() => open('reject', [r])}>Reject</Button>
                  <Button size="sm" className="h-8" onClick={() => open('approve', [r])}>Approve</Button>
                </div>
              ),
          },
        ]}
      />

      <Dialog open={!!decision} onOpenChange={(o) => !o && !busy && setDecision(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{decision === 'approve' ? 'Approve' : 'Reject'} {selected.size} request{selected.size === 1 ? '' : 's'}</DialogTitle>
            <DialogDescription>
              {[...selected.values()].map((r) => `${r.moduleName} (${r.company.name})`).join(', ')}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="decision-note">
                {decision === 'reject' ? 'Reason for the company' : 'Note for the company (optional)'}
                {decision === 'reject' && <span className="text-destructive"> *</span>}
              </Label>
              <Textarea id="decision-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="internal-note">Internal note (Super Admins only)</Label>
              <Textarea id="internal-note" rows={2} value={internal} onChange={(e) => setInternal(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDecision(null)} disabled={busy}>Cancel</Button>
            <Button variant={decision === 'reject' ? 'destructive' : 'default'} onClick={decide} disabled={busy || (decision === 'reject' && !note.trim())}>
              {decision === 'approve' ? 'Approve' : 'Reject'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
