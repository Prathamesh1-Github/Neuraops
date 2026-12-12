import { useMemo, useState } from 'react';
import {
  BookOpen, Box, Boxes, Building2, CheckCircle2, Cog, Factory, FileText, Handshake, Info, Landmark, LayoutDashboard, Loader2, Package,
  PackageCheck, PackagePlus, Send, Settings, ShoppingCart, Target, Users, type LucideIcon,
} from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { DataTable } from '@/components/common/DataTable';
import { ErrorState, LoadingState, Panel } from '@/components/common/ui';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/textarea';
import { ConfirmDialog, Pill, useMutation } from '@/components/admin/kit';
import { useFetch } from '@/hooks/useFetch';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { dateTime } from '@/lib/format';
import { STATUS_LABEL, STATUS_TONE, type ModuleKey, type ModuleView } from '@/lib/session';
import { cn } from '@/lib/utils';

interface ModuleRequestRow {
  id: string;
  moduleKey: ModuleKey;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  reason: string | null;
  decisionNote: string | null;
  createdAt: string;
  decidedAt: string | null;
}

const REQUESTABLE = new Set(['NOT_REQUESTED', 'REJECTED', 'REVOKED']);
const REQUEST_TONE = { PENDING: 'warn', APPROVED: 'good', REJECTED: 'bad', CANCELLED: 'muted' } as const;

/** Icons named by the module catalogue (Backend/src/modules/access/catalog.ts). Explicit, so only these are bundled. */
const MODULE_ICONS: Record<string, LucideIcon> = {
  LayoutDashboard, Cog, Box, Boxes, Factory, Building2, PackagePlus, Handshake, ShoppingCart, FileText, BookOpen, Landmark, Users, Settings, Target,
};

export function ModuleIcon({ name, className }: { name: string; className?: string }) {
  const Icon = MODULE_ICONS[name] ?? Package;
  return <Icon className={className} />;
}

/** Modules the company has, and requests for more. Super Admins approve; the API enforces access. */
export function ModulesPage({ embedded, onRequested }: { embedded?: boolean; onRequested?: () => void }) {
  const auth = useAuth();
  const mutate = useMutation();
  const modules = useFetch<ModuleView[]>('/company/modules');
  const history = useFetch<ModuleRequestRow[]>('/company/module-requests');
  const [selected, setSelected] = useState<Set<ModuleKey>>(new Set());
  const [autoAdded, setAutoAdded] = useState<ModuleKey[]>([]);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [cancel, setCancel] = useState<ModuleView | null>(null);

  const byKey = useMemo(() => new Map((modules.data ?? []).map((m) => [m.key, m])), [modules.data]);
  const name = (k: ModuleKey) => byKey.get(k)?.name ?? k;

  if (modules.loading && !modules.data) return <LoadingState className="mt-16" />;
  if (modules.error) return <ErrorState className="mt-16" message={modules.error} onRetry={modules.reload} />;
  const list = (modules.data ?? []).filter((m) => !m.isCore);
  const categories = [...new Set(list.map((m) => m.category))];

  /** Selecting a module also selects the dependencies it still needs. */
  const toggle = (m: ModuleView) => {
    const next = new Set(selected);
    const added: ModuleKey[] = [];
    if (next.has(m.key)) {
      next.delete(m.key);
    } else {
      const add = (k: ModuleKey) => {
        const dep = byKey.get(k);
        if (!dep || next.has(k)) return;
        if (!REQUESTABLE.has(dep.status) && k !== m.key) return; // already approved or pending
        next.add(k);
        if (k !== m.key) added.push(k);
        dep.dependsOn.forEach(add);
      };
      add(m.key);
    }
    setSelected(next);
    setAutoAdded(added);
  };

  const submit = async () => {
    setBusy(true);
    const ok = await mutate(
      () => api.post('/company/module-requests', { moduleKeys: [...selected], reason: reason.trim() || undefined }),
      { success: 'Request sent', description: 'The NeuraOps team will review it. You’ll get an email when it’s decided.', error: 'Request not sent' },
    );
    setBusy(false);
    if (ok) {
      setSelected(new Set());
      setAutoAdded([]);
      setReason('');
      modules.reload();
      history.reload();
      await auth.reload();
      onRequested?.();
    }
  };

  return (
    <div className={embedded ? '' : 'mx-auto max-w-5xl'}>
      {!embedded && (
        <PageHeader
          title="Modules"
          description="Your company can use approved modules. Request more here — the NeuraOps team approves them. Employees also need a role that includes the module."
          icon={PackageCheck}
        />
      )}

      <div className="grid gap-6">
        {categories.map((cat) => (
          <section key={cat} aria-labelledby={`cat-${cat}`}>
            <h2 id={`cat-${cat}`} className="mb-2 text-sm font-medium text-muted-foreground">{cat}</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {list.filter((m) => m.category === cat).map((m) => {
                const released = m.release?.available !== false;
                const requestable = REQUESTABLE.has(m.status) && m.isActive && released;
                const checked = selected.has(m.key);
                return (
                  <div
                    key={m.key}
                    className={cn('flex gap-3 rounded-lg border bg-card p-4 shadow-sm transition-colors', checked && 'border-primary ring-1 ring-primary')}
                  >
                    <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg', m.effective ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>
                      <ModuleIcon name={m.icon} className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-medium">{m.name}</h3>
                        {released ? (
                          <Pill label={m.effective || m.status !== 'APPROVED' ? STATUS_LABEL[m.status] : 'Blocked'} tone={m.effective || m.status !== 'APPROVED' ? STATUS_TONE[m.status] : 'warn'} />
                        ) : (
                          <Pill label="Under construction" tone="muted" />
                        )}
                      </div>
                      <p className="mt-1 text-sm text-muted-foreground">{m.description}</p>
                      {m.dependsOn.length > 0 && (
                        <p className="mt-1.5 text-xs text-muted-foreground">Needs: {m.dependsOn.map(name).join(', ')}</p>
                      )}
                      {!released && <p className="mt-1.5 text-xs text-muted-foreground">Not available in the current release of NeuraOps.</p>}
                      {released && m.status === 'APPROVED' && m.blockedBy.length > 0 && (
                        <p className="mt-1.5 text-xs font-medium text-warning">Unavailable until {m.blockedBy.map(name).join(', ')} is usable again.</p>
                      )}
                      {!m.isActive && <p className="mt-1.5 text-xs font-medium text-warning">Temporarily unavailable on NeuraOps.</p>}
                      {m.statusReason && ['REJECTED', 'SUSPENDED', 'REVOKED'].includes(m.status) && (
                        <p className="mt-1.5 text-xs text-muted-foreground">Reason: {m.statusReason}</p>
                      )}
                      <div className="mt-3 flex items-center gap-3">
                        {requestable && auth.can('settings.modules') && (
                          <label className="flex cursor-pointer items-center gap-2 text-sm">
                            <Checkbox checked={checked} onCheckedChange={() => toggle(m)} aria-label={`Request ${m.name}`} />
                            {m.status === 'NOT_REQUESTED' ? 'Request' : 'Request again'}
                          </label>
                        )}
                        {m.status === 'PENDING' && m.pendingRequest && (
                          <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setCancel(m)}>
                            Cancel request
                          </Button>
                        )}
                        {m.effective && <span className="flex items-center gap-1 text-xs text-success"><CheckCircle2 className="h-3.5 w-3.5" /> In use</span>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))}

        {selected.size > 0 && (
          <div className="sticky bottom-0 z-10 -mx-4 border-t bg-background/95 px-4 py-4 backdrop-blur md:mx-0 md:rounded-lg md:border md:shadow-lg">
            <div className="grid gap-3">
              <div className="text-sm">
                <span className="font-medium">Request {selected.size} module{selected.size === 1 ? '' : 's'}:</span>{' '}
                <span className="text-muted-foreground">{[...selected].map(name).join(', ')}</span>
              </div>
              {autoAdded.length > 0 && (
                <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Added {autoAdded.map(name).join(', ')} because the module needs {autoAdded.length === 1 ? 'it' : 'them'}.
                </p>
              )}
              <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Optional: why you need them (helps the NeuraOps team decide)" aria-label="Reason for the request" />
              <div className="flex justify-end gap-2">
                <Button variant="ghost" onClick={() => { setSelected(new Set()); setAutoAdded([]); }}>Clear</Button>
                <Button onClick={submit} disabled={busy}>
                  {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Send className="mr-2 h-4 w-4" />}
                  Send request
                </Button>
              </div>
            </div>
          </div>
        )}

        {!embedded && (
          <Panel title="Request history" bodyClassName="p-0">
            <DataTable
              rows={history.data}
              loading={history.loading}
              error={history.error}
              onRetry={history.reload}
              rowKey={(r) => r.id}
              pageSize={10}
              initialSort={{ key: 'createdAt', dir: 'desc' }}
              columns={[
                { key: 'module', header: 'Module', cell: (r) => name(r.moduleKey), value: (r) => name(r.moduleKey) },
                { key: 'createdAt', header: 'Requested', cell: (r) => dateTime(r.createdAt), value: (r) => r.createdAt },
                { key: 'status', header: 'Decision', cell: (r) => <Pill label={r.status.charAt(0) + r.status.slice(1).toLowerCase()} tone={REQUEST_TONE[r.status]} />, value: (r) => r.status },
                { key: 'note', header: 'Note', hideOnMobile: true, cell: (r) => <span className="text-xs text-muted-foreground">{r.decisionNote ?? r.reason ?? '—'}</span> },
              ]}
            />
          </Panel>
        )}
      </div>

      <ConfirmDialog
        open={!!cancel}
        onOpenChange={(o) => !o && setCancel(null)}
        title={`Cancel the ${cancel?.name} request?`}
        confirmLabel="Cancel request"
        destructive
        onConfirm={async () => {
          if (!cancel?.pendingRequest) return;
          const ok = await mutate(() => api.post(`/company/module-requests/${cancel.pendingRequest!.id}/cancel`), { success: 'Request cancelled' });
          if (ok) {
            modules.reload();
            history.reload();
            await auth.reload();
          }
        }}
      />
    </div>
  );
}
