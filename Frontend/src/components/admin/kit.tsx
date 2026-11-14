import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Loader2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState, ErrorState, LoadingState, StatusBadge } from '@/components/common/ui';
import { useToast } from '@/hooks/use-toast';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { cn } from '@/lib/utils';

export type Tone = 'good' | 'warn' | 'bad' | 'muted' | 'info';

/** Status pill with an explicit tone (labels are always text, never colour alone). */
export function Pill({ label, tone }: { label: string; tone: Tone }) {
  return <StatusBadge status={label} tone={tone} />;
}

export interface Delivery {
  status: 'QUEUED' | 'SENT' | 'DELIVERED' | 'DELAYED' | 'BOUNCED' | 'COMPLAINED' | 'FAILED' | 'SKIPPED';
  attempts?: number;
  lastError?: string | null;
}

const DELIVERY: Record<Delivery['status'], { label: string; tone: Tone; help: string }> = {
  QUEUED: { label: 'Queued', tone: 'muted', help: 'Saved, not handed to Resend yet' },
  SENT: { label: 'Sent', tone: 'info', help: 'Accepted by Resend — delivery not confirmed yet' },
  DELIVERED: { label: 'Delivered', tone: 'good', help: 'Resend confirmed delivery to the mail server' },
  DELAYED: { label: 'Delayed', tone: 'warn', help: 'Delivery delayed by the receiving server' },
  BOUNCED: { label: 'Bounced', tone: 'bad', help: 'The address rejected the email' },
  COMPLAINED: { label: 'Marked as spam', tone: 'bad', help: 'The recipient marked it as spam' },
  FAILED: { label: 'Failed', tone: 'bad', help: 'Could not be sent — resend it' },
  SKIPPED: { label: 'Not sent (dev)', tone: 'muted', help: 'RESEND_API_KEY is not set; written to the dev mailbox' },
};

/** Email delivery status. "Sent" means accepted by Resend; only a webhook makes it "Delivered". */
export function DeliveryBadge({ delivery }: { delivery: Delivery | null | undefined }) {
  if (!delivery) return <span className="text-xs text-muted-foreground">—</span>;
  const d = DELIVERY[delivery.status];
  return (
    <span title={delivery.lastError ? `${d.help}: ${delivery.lastError}` : d.help}>
      <StatusBadge status={d.label} tone={d.tone} />
    </span>
  );
}

export const INVITATION_TONE: Record<string, Tone> = { PENDING: 'warn', ACCEPTED: 'good', REVOKED: 'muted', EXPIRED: 'bad' };

/** POST/PUT with a toast; returns the response data, or null on error (field errors passed back). */
export function useMutation() {
  const { toast } = useToast();
  return useCallback(
    async <T,>(
      run: () => Promise<{ data: T }>,
      messages: { success: string; description?: string; error?: string },
      onFields?: (fields: Record<string, string>) => void,
    ): Promise<T | null> => {
      try {
        const { data } = await run();
        toast({ title: messages.success, description: messages.description });
        return data;
      } catch (e) {
        const fields = fieldErrors(e);
        if (Object.keys(fields).length) onFields?.(fields);
        toast({ variant: 'destructive', title: messages.error ?? 'Not saved', description: errorMessage(e) });
        return null;
      }
    },
    [toast],
  );
}

/** Confirmation dialog, optionally asking for a reason (shown to the company). */
export function ConfirmDialog({
  open, onOpenChange, title, description, confirmLabel, destructive, reason, onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  /** Ask for a reason; `required` blocks confirming without one. */
  reason?: { label: string; required?: boolean; placeholder?: string };
  onConfirm: (reason: string) => Promise<unknown> | unknown;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setText('');
  }, [open]);
  const blocked = !!reason?.required && !text.trim();
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {reason && (
          <div className="space-y-1.5">
            <Label htmlFor="confirm-reason">
              {reason.label}
              {reason.required && <span className="text-destructive"> *</span>}
            </Label>
            <Textarea id="confirm-reason" rows={3} value={text} placeholder={reason.placeholder} onChange={(e) => setText(e.target.value)} />
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant={destructive ? 'destructive' : 'default'}
            disabled={busy || blocked}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm(text.trim());
                onOpenChange(false);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ServerColumn<T> {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
  hideOnMobile?: boolean;
}

/**
 * Table backed by a paginated API (`{ items, total, page, pageSize }`): search, filters (as query
 * params), sorting and pagination happen on the server, so it scales to thousands of rows.
 */
export function ServerTable<T>({
  endpoint, params = {}, columns, rowKey, searchPlaceholder = 'Search…', filters, onRowClick, empty, pageSize = 20, reloadKey,
}: {
  endpoint: string;
  params?: Record<string, string | undefined>;
  columns: ServerColumn<T>[];
  rowKey: (row: T) => string;
  searchPlaceholder?: string;
  filters?: ReactNode;
  onRowClick?: (row: T) => void;
  empty?: ReactNode;
  pageSize?: number;
  reloadKey?: unknown;
}) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [data, setData] = useState<Page<T> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const paramKey = JSON.stringify(params);

  useEffect(() => {
    const t = window.setTimeout(() => setDebounced(search.trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);
  useEffect(() => setPage(1), [debounced, paramKey]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (debounced) query.set('search', debounced);
      for (const [k, v] of Object.entries(JSON.parse(paramKey) as Record<string, string | undefined>)) if (v) query.set(k, v);
      const res = await api.get<Page<T>>(`${endpoint}?${query.toString()}`);
      setData(res.data);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [endpoint, page, pageSize, debounced, paramKey]);

  useEffect(() => {
    load();
  }, [load, reloadKey]);

  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  return (
    <div className="rounded-lg border bg-card shadow-sm">
      <div className="flex flex-col gap-2 border-b p-3 sm:flex-row sm:items-center">
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={searchPlaceholder} className="h-9 pl-8" aria-label={searchPlaceholder} />
        </div>
        {filters && <div className="flex flex-wrap items-center gap-2">{filters}</div>}
      </div>
      {error ? (
        <ErrorState className="m-4" message={error} onRetry={load} />
      ) : !data && loading ? (
        <LoadingState className="py-12" />
      ) : data && data.items.length === 0 ? (
        <div className="p-6">{empty ?? <EmptyState title="Nothing here yet" description="Nothing matches these filters." />}</div>
      ) : (
        <div className={cn('overflow-x-auto', loading && 'opacity-60')}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/40 text-left text-xs font-medium text-muted-foreground">
                {columns.map((c) => (
                  <th key={c.key} scope="col" className={cn('px-3 py-2.5 font-medium', c.hideOnMobile && 'hidden md:table-cell', c.className)}>
                    {c.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data?.items.map((row) => (
                <tr
                  key={rowKey(row)}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={cn('border-b last:border-0', onRowClick && 'cursor-pointer hover:bg-muted/40')}
                >
                  {columns.map((c) => (
                    <td key={c.key} className={cn('px-3 py-2.5 align-middle', c.hideOnMobile && 'hidden md:table-cell', c.className)}>
                      {c.cell(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && data.total > 0 && (
        <div className="flex items-center justify-between gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
          <span>
            {(data.page - 1) * data.pageSize + 1}–{Math.min(data.page * data.pageSize, data.total)} of {data.total}
          </span>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="icon" className="h-8 w-8" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} aria-label="Previous page">
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <span className="px-1">
              Page {page} of {pages}
            </span>
            <Button variant="ghost" size="icon" className="h-8 w-8" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} aria-label="Next page">
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Small native select styled like inputs (filters). */
export function FilterSelect({ value, onChange, options, label }: {
  value: string;
  onChange: (v: string) => void;
  options: Array<{ value: string; label: string }>;
  label: string;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-9 rounded-md border border-input bg-background px-2.5 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** Human description of an audit action, e.g. "module.approve" → "Module approve". */
export const actionLabel = (a: string) => {
  const [scope, verb] = a.split('.');
  return `${scope.charAt(0).toUpperCase()}${scope.slice(1)} ${(verb ?? '').replace(/_/g, ' ')}`.trim();
};

export function AuditColumns<T extends { createdAt: string; actorEmail: string | null; actorRole: string; action: string; entityType: string; metadata: unknown; companyName?: string | null }>(
  withCompany: boolean,
  dateTime: (d: unknown) => string,
): ServerColumn<T>[] {
  return [
    { key: 'time', header: 'When', cell: (r) => <span className="whitespace-nowrap tabular-nums">{dateTime(r.createdAt)}</span> },
    ...(withCompany ? [{ key: 'company', header: 'Company', cell: (r: T) => r.companyName ?? <span className="text-muted-foreground">Platform</span> }] : []),
    {
      key: 'actor',
      header: 'Who',
      cell: (r) => (
        <div className="min-w-0">
          <div className="truncate">{r.actorEmail ?? 'System'}</div>
          <div className="text-xs text-muted-foreground">{r.actorRole.replace(/_/g, ' ').toLowerCase()}</div>
        </div>
      ),
    },
    { key: 'action', header: 'Action', cell: (r) => <span className="font-medium">{actionLabel(r.action)}</span> },
    {
      key: 'details',
      header: 'Details',
      hideOnMobile: true,
      cell: (r) => (
        <span className="line-clamp-2 max-w-md text-xs text-muted-foreground">
          {r.metadata ? Object.entries(r.metadata as Record<string, unknown>).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`).join(' · ') : r.entityType}
        </span>
      ),
    },
  ];
}
