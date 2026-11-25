import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertTriangle, ClipboardList, Loader2, Pencil } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFetch } from '@/hooks/useFetch';
import { useToast } from '@/hooks/use-toast';
import { date, dateTime, num, pct } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, KpiTile, LoadingState, Panel, StatusBadge } from '@/components/common/ui';
import { OrderFormDialog } from './OrderFormDialog';
import { ACTION, HISTORY_LABEL, PRIORITY, STATUS, type OrderAction, type OrderDetail } from './orderTypes';

/** One production order: progress, lifecycle, runs, OEE, material use, authorised over-production and history. */
export default function ProductionOrderPage() {
  const { id = '' } = useParams();
  const { can } = useAuth();
  const { toast } = useToast();
  const o = useFetch<OrderDetail>(`/production-orders/${id}`);
  const [acting, setActing] = useState<OrderAction | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [note, setNote] = useState('');

  if (o.loading && !o.data) return <LoadingState />;
  if (o.error || !o.data) return <ErrorState message={o.error ?? 'Not found'} onRetry={o.reload} />;
  const d = o.data;
  const plan = can('production.plan');
  const p = d.progress;

  const run = async (action: OrderAction) => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/production-orders/${d.id}/${action}`, ACTION[action].needsReason ? { reason } : {});
      toast({ title: `${d.number}: ${ACTION[action].label.toLowerCase()}` });
      setActing(null);
      setReason('');
      o.reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const addNote = async () => {
    if (!note.trim()) return;
    setBusy(true);
    try {
      await api.post(`/production-orders/${d.id}/notes`, { note });
      setNote('');
      o.reload();
    } catch (e) {
      toast({ variant: 'destructive', title: 'Note not saved', description: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHeader
        title={d.number}
        icon={ClipboardList}
        description={`${d.productName} (${d.productCode})${d.customerName ? ` · ${d.customerName}` : ''}${d.customerReference ? ` · ref ${d.customerReference}` : ''}${d.salesOrderNumber ? ` · sales order ${d.salesOrderNumber}` : ''}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span id="order-status"><StatusBadge status={STATUS[d.status].label} tone={STATUS[d.status].tone} /></span>
            {plan && d.editable.length > 0 && <Button variant="outline" id="order-edit" onClick={() => setEditing(true)}><Pencil className="mr-1.5 h-4 w-4" />Edit</Button>}
            {plan && d.actions.map((a) => (
              <Button key={a} id={`order-${a}`} variant={a === 'cancel' || a === 'close' || a === 'unrelease' ? 'outline' : 'default'} onClick={() => (ACTION[a].needsReason ? (setActing(a), setError(null)) : run(a))} disabled={busy}>
                {ACTION[a].label}
              </Button>
            ))}
          </div>
        }
      />
      {error && !acting && <p role="alert" id="order-error" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4" id="order-progress" data-good={p.good} data-remaining={p.remaining} data-over={p.overproduction}>
        <KpiTile label="Ordered (good units)" value={num(p.ordered)} footer={`Planned ${num(p.planned)} to run · ${PRIORITY[d.priority]} priority`} />
        <KpiTile label="Good made" value={num(p.good)} footer={`${num(p.produced)} produced · ${num(p.scrap)} scrap · ${num(p.rework)} rework`} progress={Math.min(p.completion, 100)} />
        <KpiTile label="Remaining" value={num(p.remaining)} footer={`${pct(p.completion, 1)} complete · ${p.runs} run${p.runs === 1 ? '' : 's'}`} />
        <KpiTile label="Over the order" value={num(p.overproduction)} footer={p.overproduction > 0 ? `${d.overruns.length} authorised run${d.overruns.length === 1 ? '' : 's'}` : 'Within the order'} />
      </div>
      {p.overproduction > 0 && (
        <div className="flex items-start gap-2 rounded-md border border-warning/50 bg-warning/10 p-3 text-sm" id="order-overproduced">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          <div><span className="font-medium">Over-produced by {num(p.overproduction)} units</span> ({num(p.good)} good against {num(p.ordered)} ordered). Each run above the order was authorised with a reason, listed below.</div>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Plan" className="lg:col-span-1">
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Planned start</dt><dd>{d.plannedStartDate ? date(d.plannedStartDate) : '—'}</dd>
            <dt className="text-muted-foreground">Planned end</dt><dd className={cn(d.overdue && 'font-semibold text-destructive')}>{d.plannedEndDate ? date(d.plannedEndDate) : '—'}{d.overdue ? ' (overdue)' : ''}</dd>
            <dt className="text-muted-foreground">Created</dt><dd>{dateTime(d.createdAt)}<div className="text-xs text-muted-foreground">{d.createdBy}</div></dd>
            {d.releasedAt && <><dt className="text-muted-foreground">Released</dt><dd>{dateTime(d.releasedAt)}<div className="text-xs text-muted-foreground">{d.releasedBy}</div></dd></>}
            {d.closedAt && <><dt className="text-muted-foreground">Closed</dt><dd>{dateTime(d.closedAt)}<div className="text-xs text-muted-foreground">{d.closedBy}{d.closeReason ? ` · ${d.closeReason}` : ''}</div></dd></>}
            {d.cancelledAt && <><dt className="text-muted-foreground">Cancelled</dt><dd>{dateTime(d.cancelledAt)}<div className="text-xs text-muted-foreground">{d.cancelledBy} · {d.cancelReason}</div></dd></>}
          </dl>
          {d.notes && <p className="mt-3 whitespace-pre-wrap rounded-md bg-muted/40 p-2 text-sm">{d.notes}</p>}
        </Panel>
        <Panel title="OEE of the order's runs" className="lg:col-span-2" description="From the same sums as the production reports.">
          {d.oee.entries ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" id="order-oee">
              <Stat label="OEE" value={pct(d.oee.oee)} />
              <Stat label="Availability" value={pct(d.oee.availability)} />
              <Stat label="Performance" value={pct(d.oee.performance)} />
              <Stat label="Quality" value={pct(d.oee.quality)} />
              <Stat label="Run time" value={`${num(d.oee.runMinutes)} min`} />
              <Stat label="Down / changeover" value={`${num(d.oee.downtimeMinutes)} / ${num(d.oee.changeoverMinutes)} min`} />
              <Stat label="Output rate" value={`${num(d.oee.unitsPerHour)} / h`} />
              {can('reports.financial') || can('finance.view') ? <Stat label="Material cost" value={`₹${num(d.materialCost, 2)}`} /> : null}
            </div>
          ) : <p className="text-sm text-muted-foreground">No runs yet.</p>}
        </Panel>
      </div>

      <Panel title="Runs" description={`Active runs recorded against this order${d.correctedRuns ? ` (${d.correctedRuns} corrected: the corrected figures count, the originals are history)` : ''}.`} bodyClassName="p-0">
        {d.runs.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" id="order-runs">
              <thead className="border-b text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium">Date</th><th className="px-4 py-2 font-medium">Machine</th><th className="px-4 py-2 text-right font-medium">Total</th><th className="px-4 py-2 text-right font-medium">Scrap / rework</th><th className="px-4 py-2 text-right font-medium">Good to stock</th><th className="px-4 py-2 text-right font-medium">OEE</th></tr></thead>
              <tbody className="divide-y">
                {d.runs.map((r) => (
                  <tr key={r.productionId} data-run={r.productionId}>
                    <td className="px-4 py-2">{date(r.productionDate)} · {r.shift}{r.overrun && <span className="ml-1.5 rounded bg-warning/15 px-1.5 py-0.5 text-[11px] font-medium" data-badge="overrun">Over the order</span>}</td>
                    <td className="px-4 py-2">{r.machineId}{r.operatorName ? <div className="text-xs text-muted-foreground">{r.operatorName}</div> : null}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{num(r.totalUnitsProduced)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{num(r.scrapUnits)} / {num(r.reworkUnits)}</td>
                    <td className="px-4 py-2 text-right font-medium tabular-nums">{num(r.goodUnitsProduced)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{pct(r.oee)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <div className="p-4"><EmptyState icon={ClipboardList} title="No runs yet" description={d.status === 'released' ? 'Choose this order on the production run entry.' : 'Release the order to record runs against it.'} /></div>}
      </Panel>

      {d.materials.length > 0 && (
        <Panel title="Raw material" description="Used by the active runs, against the bill of materials for what was produced and for the planned quantity." bodyClassName="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm" id="order-materials">
              <thead className="border-b text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium">Material</th><th className="px-4 py-2 text-right font-medium">BOM for planned</th><th className="px-4 py-2 text-right font-medium">BOM for produced</th><th className="px-4 py-2 text-right font-medium">Used</th><th className="px-4 py-2 text-right font-medium">Variance</th></tr></thead>
              <tbody className="divide-y">
                {d.materials.map((m) => (
                  <tr key={m.code}>
                    <td className="px-4 py-2">{m.name} <span className="text-xs text-muted-foreground">({m.code})</span></td>
                    <td className="px-4 py-2 text-right tabular-nums">{num(m.bomForPlanned, 2)} {m.uom ?? ''}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{num(m.bomForProduced, 2)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{num(m.used, 2)}</td>
                    <td className={cn('px-4 py-2 text-right tabular-nums', m.variance > 0 ? 'text-destructive' : m.variance < 0 ? 'text-success' : undefined)}>{m.variance > 0 ? '+' : ''}{num(m.variance, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {d.overruns.length > 0 && (
        <Panel title="Authorised over-production" bodyClassName="p-0">
          <ul className="divide-y text-sm" id="order-overruns">
            {d.overruns.map((x) => (
              <li key={x.id} className="px-4 py-2.5" data-overrun={x.id}>
                <div className="font-medium">{num(x.excess)} over: {num(x.goodBefore)} → {num(x.goodAfter)} good of {num(x.ordered)} ordered <span className="text-xs font-normal text-muted-foreground">({x.source === 'correction' ? 'by a correction' : 'by a run'})</span></div>
                <div>Reason: {x.reason}</div>
                <div className="text-xs text-muted-foreground">Authorised by {x.authorisedBy} · {dateTime(x.authorisedAt)}</div>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <Panel title="History" bodyClassName="p-0">
        <ol className="divide-y text-sm" id="order-history">
          {d.history.map((h) => (
            <li key={h.id} className="px-4 py-2.5" data-event={h.action}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium">{HISTORY_LABEL[h.action] ?? h.action}{h.from && h.to ? ` · ${STATUS[h.from].label} → ${STATUS[h.to].label}` : ''}</span>
                <span className="text-xs text-muted-foreground">{dateTime(h.at)} · {h.by ?? 'system'}</span>
              </div>
              {h.note && <div className="mt-0.5 whitespace-pre-wrap">{h.note}</div>}
              {h.action === 'edited' && h.changes && (
                <ul className="mt-0.5 text-xs text-muted-foreground">
                  {Object.entries(h.changes as Record<string, { from: unknown; to: unknown }>).map(([k, c]) => <li key={k}>{k}: {String(c.from ?? '—')} → <span className="font-medium text-foreground">{String(c.to ?? '—')}</span></li>)}
                </ul>
              )}
            </li>
          ))}
        </ol>
        {plan && (
          <div className="flex gap-2 border-t p-3">
            <Textarea id="order-note" value={note} rows={2} maxLength={2000} onChange={(e) => setNote(e.target.value)} placeholder="Add a note to the order history" />
            <Button id="order-note-add" variant="outline" onClick={addNote} disabled={busy || !note.trim()}>Add note</Button>
          </div>
        )}
      </Panel>

      <p className="text-xs text-muted-foreground"><Link to="/production-orders" className="text-primary hover:underline">All production orders</Link></p>

      {acting && (
        <Dialog open onOpenChange={(x) => !x && !busy && setActing(null)}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader><DialogTitle>{ACTION[acting].label} {d.number}</DialogTitle><DialogDescription>{ACTION[acting].describe}</DialogDescription></DialogHeader>
            <div className="space-y-2">
              <label htmlFor="order-reason" className="text-sm font-medium">Reason <span className="text-destructive">*</span></label>
              <Textarea id="order-reason" value={reason} rows={3} maxLength={500} onChange={(e) => setReason(e.target.value)} />
              {acting === 'close' && <p className="text-xs text-muted-foreground">{num(p.good)} of {num(p.ordered)} good units made; {num(p.remaining)} will not be made on this order.</p>}
              {error && <p role="alert" className="text-sm font-medium text-destructive">{error}</p>}
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setActing(null)} disabled={busy}>Back</Button>
              <Button id="order-action-confirm" onClick={() => run(acting)} disabled={busy || !reason.trim()}>{busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}{ACTION[acting].label}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {editing && <OrderFormDialog order={d} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); o.reload(); toast({ title: `${d.number} updated` }); }} />}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="truncate text-xs text-muted-foreground">{label}</div>
      <div className="truncate font-semibold tabular-nums">{value}</div>
    </div>
  );
}
