import { Link } from 'react-router-dom';
import { Link2 } from 'lucide-react';
import { useFetch } from '@/hooks/useFetch';
import { useRecordingMode } from '@/hooks/useRecordingMode';
import { Button } from '@/components/ui/button';
import { num } from '@/lib/format';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, LoadingState, Panel, StatusBadge } from '@/components/common/ui';

interface Units { total: number; scrap: number; rework: number }
interface Review {
  machineEntries: number;
  productEntries: number;
  linked: number;
  linkable: number;
  unmatched: number;
  byReason: Array<{ reason: string; label: string; count: number }>;
  items: Array<{ side: 'machine' | 'product'; id: string; day: string; shift: string; machine: string | null; product: string | null; reasonLabel: string; detail?: { machine: Units; product: Units } }>;
  truncated: boolean;
  rule: string;
}

/** D8: how historical machine and product entries are linked into runs, and what needs review. */
export default function RunLinksPage() {
  const mode = useRecordingMode();
  if (mode === null) return <LoadingState />;
  // D8 is awaiting its rollout approval: companies on the daily entries see the same answer as the run entry page.
  if (mode === 'legacy')
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title="Run links" icon={Link2} />
        <EmptyState
          icon={Link2}
          title="Not enabled for this company"
          description="Run links come with the production run entry. Production is recorded with the machine daily entry and the product daily entry."
          action={<Button asChild variant="outline"><Link to="/production">Production records</Link></Button>}
        />
      </div>
    );
  return <RunLinks />;
}

function RunLinks() {
  const { data: r, loading, error, reload } = useFetch<Review>('/production/history-links');
  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Run links" icon={Link2} description="Each production run should have one machine entry (time and OEE) and one product entry (stock), with the same quantities. Past entries are linked only when they match exactly; nothing is merged or recalculated." />
      {loading && !r ? <LoadingState /> : error ? <ErrorState message={error} onRetry={reload} /> : r ? (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-4">
            <Tile label="Linked runs" value={num(r.linked)} />
            <Tile label="Exact matches not yet linked" value={num(r.linkable)} sub="Linked by the link tool after a backup" />
            <Tile label="Need review" value={num(r.unmatched)} tone={r.unmatched ? 'text-warning' : undefined} />
            <Tile label="Entries checked" value={`${num(r.machineEntries)} / ${num(r.productEntries)}`} sub="machine / product" />
          </div>
          <p className="text-sm text-muted-foreground">{r.rule}</p>
          {r.byReason.length > 0 && (
            <div className="flex flex-wrap gap-2">{r.byReason.map((b) => <StatusBadge key={b.reason} status={`${b.count} · ${b.label}`} tone="warn" />)}</div>
          )}
          {r.items.length ? (
            <Panel title="Entries to review" bodyClassName="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium">Day</th><th className="px-4 py-2 font-medium">Shift</th><th className="px-4 py-2 font-medium">Machine</th><th className="px-4 py-2 font-medium">Product</th><th className="px-4 py-2 font-medium">Entry</th><th className="px-4 py-2 font-medium">Why it is not linked</th></tr></thead>
                  <tbody className="divide-y">
                    {r.items.map((u) => (
                      <tr key={`${u.side}-${u.id}`} className="align-top">
                        <td className="px-4 py-2 tabular-nums">{u.day}</td>
                        <td className="px-4 py-2">{u.shift}</td>
                        <td className="px-4 py-2">{u.machine ?? '—'}</td>
                        <td className="px-4 py-2">{u.product ?? '—'}</td>
                        <td className="px-4 py-2 capitalize">{u.side}</td>
                        <td className="px-4 py-2">{u.reasonLabel}{u.detail && <div className="text-xs text-muted-foreground">machine {num(u.detail.machine.total)} / {num(u.detail.machine.scrap)} scrap / {num(u.detail.machine.rework)} rework · product {num(u.detail.product.total)} / {num(u.detail.product.scrap)} / {num(u.detail.product.rework)}</div>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {r.truncated && <p className="border-t px-4 py-2 text-xs text-muted-foreground">Showing the first {r.items.length} of {num(r.unmatched)}.</p>}
            </Panel>
          ) : <EmptyState icon={Link2} title="Nothing to review" description="Every entry is linked or is an exact match waiting for the link tool." />}
        </div>
      ) : null}
    </div>
  );
}

function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="rounded-lg border bg-card p-3 shadow-sm">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={`figure text-2xl ${tone ?? ''}`}>{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}
