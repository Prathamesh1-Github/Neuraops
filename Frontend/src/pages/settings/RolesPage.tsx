import { useEffect, useMemo, useState } from 'react';
import { KeyRound, Loader2, Lock, Plus, Trash2 } from 'lucide-react';
import { PageHeader } from '@/components/common/PageHeader';
import { ErrorState, LoadingState, Panel } from '@/components/common/ui';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { FormRow } from '@/components/auth/PasswordFields';
import { ConfirmDialog, Pill, useMutation } from '@/components/admin/kit';
import { useFetch } from '@/hooks/useFetch';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import type { Role } from './EmployeesPage';

interface PermissionGroup {
  module: { key: string; name: string; category: string };
  permissions: Array<{ key: string; action: string; name: string; description: string }>;
}

/** Roles of the company and the permissions in each. Changes apply to everyone in the role on their next request. */
export function RolesPage() {
  const auth = useAuth();
  const mutate = useMutation();
  const roles = useFetch<Role[]>('/company/roles');
  const catalog = useFetch<PermissionGroup[]>('/company/permissions');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const canManage = auth.can('employees.roles');
  const mine = useMemo(() => new Set(auth.company?.permissions ?? []), [auth.company]);

  const selected = roles.data?.find((r) => r.id === selectedId) ?? roles.data?.[0];
  useEffect(() => {
    if (selected) setDraft(new Set(selected.permissions));
  }, [selected]);

  if ((roles.loading && !roles.data) || (catalog.loading && !catalog.data)) return <LoadingState className="mt-16" />;
  if (roles.error || catalog.error) return <ErrorState className="mt-16" message={roles.error ?? catalog.error ?? ''} onRetry={() => { roles.reload(); catalog.reload(); }} />;

  const editable = canManage && !!selected?.editable;
  const dirty = selected && (draft.size !== selected.permissions.length || selected.permissions.some((p) => !draft.has(p)));
  const toggle = (key: string) => {
    const next = new Set(draft);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setDraft(next);
  };

  const save = async () => {
    if (!selected) return;
    setBusy(true);
    const ok = await mutate(() => api.put(`/company/roles/${selected.id}`, { permissions: [...draft] }), {
      success: `${selected.name} updated`,
      description: 'People with this role get the change on their next request.',
    });
    setBusy(false);
    if (ok) {
      roles.reload();
      auth.reload();
    }
  };

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Roles & permissions"
        description="A role is a set of permissions. Someone can use a module only if your company has it and their role includes it."
        icon={KeyRound}
        actions={canManage && <Button onClick={() => setCreating(true)}><Plus className="mr-2 h-4 w-4" />New role</Button>}
      />
      <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
        <nav aria-label="Roles" className="space-y-1">
          {roles.data?.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setSelectedId(r.id)}
              aria-current={selected?.id === r.id ? 'true' : undefined}
              className={cn(
                'flex w-full items-center justify-between gap-2 rounded-md border px-3 py-2.5 text-left text-sm transition-colors',
                selected?.id === r.id ? 'border-primary bg-accent' : 'bg-card hover:border-primary/40',
              )}
            >
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 font-medium">
                  {!r.editable && <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-label="Locked" />}
                  {r.name}
                </span>
                <span className="block text-xs text-muted-foreground">{r.isSystem ? 'Built-in' : 'Custom'} · {r.permissions.length} permissions</span>
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">{r.members} {r.members === 1 ? 'person' : 'people'}</span>
            </button>
          ))}
        </nav>

        {selected && (
          <Panel
            title={selected.name}
            description={selected.description ?? undefined}
            actions={
              <div className="flex gap-2">
                {canManage && !selected.isSystem && (
                  <Button variant="ghost" size="sm" onClick={() => setDeleting(true)}>
                    <Trash2 className="mr-1.5 h-4 w-4" />
                    Delete
                  </Button>
                )}
                {editable && (
                  <Button size="sm" onClick={save} disabled={!dirty || busy}>
                    {busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                    Save changes
                  </Button>
                )}
              </div>
            }
          >
            {!selected.editable && (
              <p className="mb-4 rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">The Company Admin role always has every permission.</p>
            )}
            <div className="grid gap-4 md:grid-cols-2">
              {catalog.data?.map((g) => {
                const mod = auth.module(g.module.key as never);
                const enabled = !!mod?.effective;
                return (
                  <fieldset key={g.module.key} className="rounded-md border p-3">
                    <legend className="flex items-center gap-2 px-1 text-sm font-medium">
                      {g.module.name}
                      {!enabled && <Pill label="Not enabled" tone="muted" />}
                    </legend>
                    <div className="mt-1 space-y-1.5">
                      {g.permissions.map((p) => {
                        const checked = draft.has(p.key);
                        // Only grant what you hold yourself (the API refuses the rest).
                        const lockedOut = !mine.has(p.key) && !checked;
                        return (
                          <label key={p.key} className={cn('flex items-start gap-2 text-sm', (!editable || lockedOut) && 'cursor-not-allowed opacity-70')}>
                            <Checkbox
                              className="mt-0.5"
                              checked={checked}
                              disabled={!editable || lockedOut}
                              onCheckedChange={() => toggle(p.key)}
                              aria-label={p.name}
                            />
                            <span>
                              <span className="font-medium">{p.name.split(': ')[1] ?? p.name}</span>
                              <span className="block text-xs text-muted-foreground">{p.description}</span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                );
              })}
            </div>
          </Panel>
        )}
      </div>

      <NewRoleDialog
        open={creating}
        onOpenChange={setCreating}
        onCreated={(id) => {
          roles.reload();
          setSelectedId(id);
        }}
      />
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete the ${selected?.name} role?`}
        description="Only roles with nobody in them (and no pending invitations) can be deleted."
        confirmLabel="Delete role"
        destructive
        onConfirm={async () => {
          if (!selected) return;
          const ok = await mutate(() => api.delete(`/company/roles/${selected.id}`), { success: 'Role deleted', error: 'Not deleted' });
          if (ok) {
            setSelectedId(null);
            roles.reload();
          }
        }}
      />
    </div>
  );
}

function NewRoleDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (id: string) => void }) {
  const mutate = useMutation();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [errors, setErrors] = useState<Record<string, string | undefined>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) {
      setName('');
      setDescription('');
      setErrors({});
    }
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New role</DialogTitle>
          <DialogDescription>Create it, then tick the permissions it should have.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!name.trim()) return setErrors({ name: 'Give the role a name' });
            setBusy(true);
            const res = await mutate(() => api.post<Role>('/company/roles', { name: name.trim(), description: description.trim() || undefined, permissions: [] }), { success: 'Role created' }, setErrors);
            setBusy(false);
            if (res) {
              onOpenChange(false);
              onCreated(res.id);
            }
          }}
        >
          <FormRow label="Name" htmlFor="role-name" error={errors.name}>
            <Input id="role-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Quality inspector" autoFocus />
          </FormRow>
          <FormRow label="Description" htmlFor="role-desc">
            <Textarea id="role-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
          </FormRow>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={busy}>Create role</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
