import { useMemo, useState } from 'react';
import { isAxiosError } from 'axios';
import { AlertTriangle, CheckCircle2, History, Loader2, ScrollText } from 'lucide-react';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { date as fmtDate, num, pct, toInputDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useFetch } from '@/hooks/useFetch';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { EmptyState, ErrorState, LoadingState } from '@/components/common/ui';
import { Combobox, Field, FieldGrid, NumberInput, PlainSelect } from '@/components/form/fields';
import { DefectLines, type DefectLine, type Entry } from '@/components/forms/ProductionInputForm';
import { SHIFTS, type DefectType, type Machine, type Product, type Production } from '@/types';

/**
 * D8 slice 4b: authorised correction of a linked run (owner decisions Q1/Q2, slice 4 decisions 1–7). The server
 * keeps the original run as history and replaces it, reversing and re-posting stock in one transaction. The
 * dialog asks the server for a preview first (a rolled-back run of the same correction): what changes, the net
 * stock effect, the reporting periods and saved finance records to review. Saving needs a current review, and an
 * explicit confirmation when a previous period is touched.
 */

interface RunSnapshot {
  productionId: string;
  productEntryId: string;
  productId: string;
  productCode: string | null;
  productName: string | null;
  machineId: string;
  productionDate: string;
  shift: string;
  totalUnitsProduced: number;
  scrapUnits: number;
  reworkUnits: number;
  goodUnitsProduced: number;
  idealCycleTime: number;
  oee: number;
  materialCost: number;
}
interface StockChange { itemType: 'product' | 'raw'; id: string; code: string; name: string; uom?: string; before: number; after: number; change: number }
interface Periods { original: string; replacement: string; current: string; previous: string[]; confirmationRequired: boolean; confirmed?: boolean }
interface CorrectionResult {
  changedFields: string[];
  before: RunSnapshot;
  after: RunSnapshot;
  stockEffect: StockChange[];
  periods: Periods;
  financeReview: { note: string; records: Array<{ period: string; figures: string[] }> };
  /** D8 slice 5: the run's production order before and after the correction. */
  productionOrder?: { id: string; number: string; ordered: number; goodBefore: number; goodAfter: number; excess: number; needsOverride: boolean; canOverride: boolean } | null;
}
type Preview = ({ canCorrect: true } & CorrectionResult & { note: string }) | { canCorrect: false; refusal: { status: number; message: string; fields: Record<string, string> } };

const FIGURE_LABELS: Record<string, string> = {
  rawMaterialCost: 'raw-material cost',
  totalProductionVolume: 'production volume',
  openingInventoryValue: 'opening inventory value',
  closingInventoryValue: 'closing inventory value',
};
const FIELD_LABELS: Record<string, string> = {
  productId: 'Product',
  machineId: 'Machine',
  productionDate: 'Date',
  shift: 'Shift',
  totalUnitsProduced: 'Total units',
  scrapUnits: 'Scrap',
  reworkUnits: 'Rework',
  idealCycleTime: 'Ideal cycle time',
  materials: 'Material used',
};

const productIdOf = (p: Production) => (typeof p.productId === 'object' && p.productId ? p.productId._id : String(p.productId ?? ''));

/** Local date + the original time of day, so the run keeps its shift time when only the day moves. */
function withTimeOf(day: string, original: string): string {
  const o = new Date(original);
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, o.getHours(), o.getMinutes()).toISOString();
}

export function CorrectionDialog({ run, machines, products, defectTypes, onClose, onCorrected, onListStale }: {
  run: Production;
  machines: Machine[];
  products: Product[];
  defectTypes: DefectType[];
  onClose: () => void;
  onCorrected: () => void;
  /** A save refused with 409 (e.g. someone else corrected this run first): the list behind the dialog is out of date. */
  onListStale?: () => void;
}) {
  const { toast } = useToast();
  const original = useMemo(
    () => ({
      productId: productIdOf(run),
      machineId: run.machineId,
      productionDate: toInputDate(run.productionDate),
      shift: run.shift,
      totalUnitsProduced: run.totalUnitsProduced as number | null,
      scrapUnits: run.scrapUnits as number | null,
      reworkUnits: run.reworkUnits as number | null,
      idealCycleTime: run.idealCycleTime as number | null,
      defects: (run.defects ?? []).map((l) => ({ defectTypeId: l.defectTypeId, disposition: l.disposition, quantity: l.quantity })) as DefectLine[],
    }),
    [run],
  );
  const [v, setV] = useState(original);
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [review, setReview] = useState<{ key: string; data: Preview } | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [busy, setBusy] = useState<'review' | 'save' | null>(null);
  const patch = (x: Partial<typeof v>) => setV((prev) => ({ ...prev, ...x }));

  /** Only what changed, plus the reason; the server keeps everything else from the original. */
  const body = useMemo(() => {
    const b: Record<string, unknown> = { reason: reason.trim() };
    if (v.productId !== original.productId) b.productId = v.productId;
    if (v.machineId !== original.machineId) b.machineId = v.machineId;
    if (v.productionDate !== original.productionDate) b.productionDate = withTimeOf(v.productionDate, run.productionDate);
    if (v.shift !== original.shift) b.shift = v.shift;
    for (const k of ['totalUnitsProduced', 'scrapUnits', 'reworkUnits', 'idealCycleTime'] as const) if (v[k] !== original[k]) b[k] = v[k];
    if (JSON.stringify(v.defects) !== JSON.stringify(original.defects)) b.defects = v.defects.map((l) => ({ defectTypeId: l.defectTypeId, disposition: l.disposition, quantity: l.quantity }));
    return b;
  }, [v, reason, original, run.productionDate]);
  const key = JSON.stringify(body);
  const current = review && review.key === key ? review.data : null;
  const needsConfirm = !!current && current.canCorrect && current.periods.confirmationRequired;
  // D8 slice 5: over the order needs production.override and a reason (sent with the save, like the confirmation).
  const order = current && current.canCorrect ? current.productionOrder : null;
  const overrideOk = !order?.needsOverride || (order.canOverride && !!overrideReason.trim());
  const canSave = !!current && current.canCorrect && (!needsConfirm || confirmed) && overrideOk && !busy;

  const localErrors = () => {
    const e: Record<string, string> = {};
    if (!reason.trim()) e.reason = 'Give the reason for the correction';
    if (!v.productionDate) e.productionDate = 'Choose the date';
    if (v.totalUnitsProduced === null || v.totalUnitsProduced < 1) e.totalUnitsProduced = 'Enter at least 1 unit';
    if ((v.scrapUnits ?? 0) > (v.totalUnitsProduced ?? 0)) e.scrapUnits = 'Scrap cannot exceed total units';
    if ((v.reworkUnits ?? 0) > (v.totalUnitsProduced ?? 0) - (v.scrapUnits ?? 0)) e.reworkUnits = 'Rework cannot exceed good units';
    return e;
  };
  /** Server field names → this dialog's field ids (defect lines use the shared prefix). */
  const mapFields = (f: Record<string, string>) =>
    Object.fromEntries(Object.entries(f).map(([k, x]) => [k.startsWith('defects') ? `correct.${k}` : k, x]));

  const doReview = async () => {
    setMessage(null);
    const e = localErrors();
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy('review');
    try {
      const res = await api.post<Preview>(`/production/${run._id}/corrections/preview`, body);
      setReview({ key, data: res.data });
      setConfirmed(false);
      if (!res.data.canCorrect) setErrors(mapFields(res.data.refusal.fields));
    } catch (err) {
      setErrors(mapFields(fieldErrors(err)));
      setMessage(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  const doSave = async () => {
    if (!canSave) return;
    setBusy('save');
    setMessage(null);
    try {
      await api.post(`/production/${run._id}/corrections`, {
        ...body,
        confirmPreviousPeriod: needsConfirm ? confirmed : undefined,
        orderOverrideReason: order?.needsOverride ? overrideReason.trim() : undefined,
      });
      toast({ title: 'Run corrected', description: 'The original run is kept as correction history.' });
      onCorrected();
    } catch (err) {
      setErrors(mapFields(fieldErrors(err)));
      setMessage(errorMessage(err));
      setReview(null);
      if (isAxiosError(err) && err.response?.status === 409) onListStale?.();
    } finally {
      setBusy(null);
    }
  };

  const entry = { ...v, ran: true, operatorName: '', availableMachineTime: 0, plannedProductionTime: 0, totalDowntime: 0, changeoverTime: 0, downtimes: [], changeovers: [] } as unknown as Entry;
  const productOptions = products.map((p) => ({ value: p._id, label: `${p.productName} (${p.productId})` }));
  const machineOptions = machines.map((m) => ({ value: m.machineId, label: `${m.machineName} (${m.machineId})` }));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Correct run · {run.machineId} · {fmtDate(run.productionDate)} · {run.shift} shift</DialogTitle>
          <DialogDescription>
            The original run is kept as history and replaced by the corrected one in every report. Its stock is reversed and the corrected run posted in one step. Times, operator and stop lines are edited on the run, not here.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4" id="correction-form">
          <FieldGrid cols={4}>
            <Field label="Product" error={errors.productId} htmlFor="correct-product">
              <Combobox id="correct-product" value={v.productId} onChange={(x) => patch({ productId: x })} options={productOptions} invalid={!!errors.productId} />
            </Field>
            <Field label="Machine" error={errors.machineId}>
              <div id="correct-machine"><PlainSelect value={v.machineId} onChange={(x) => patch({ machineId: x })} options={machineOptions} invalid={!!errors.machineId} /></div>
            </Field>
            <Field label="Date" error={errors.productionDate} htmlFor="correct-date">
              <input id="correct-date" type="date" className={cn('flex h-10 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-sm', errors.productionDate && 'border-destructive')} value={v.productionDate} onChange={(e) => patch({ productionDate: e.target.value })} />
            </Field>
            <Field label="Shift" error={errors.shift}>
              <div id="correct-shift"><PlainSelect value={v.shift} onChange={(x) => patch({ shift: x })} options={[...SHIFTS]} invalid={!!errors.shift} /></div>
            </Field>
          </FieldGrid>
          <FieldGrid cols={4}>
            <Field label="Total units" error={errors.totalUnitsProduced} htmlFor="correct-total">
              <NumberInput id="correct-total" value={v.totalUnitsProduced} onChange={(x) => patch({ totalUnitsProduced: x })} integer invalid={!!errors.totalUnitsProduced} aria-label="Corrected total units" />
            </Field>
            <Field label="Scrap / rejects" error={errors.scrapUnits} htmlFor="correct-scrap">
              <NumberInput id="correct-scrap" value={v.scrapUnits} onChange={(x) => patch({ scrapUnits: x })} integer invalid={!!errors.scrapUnits} aria-label="Corrected scrap units" />
            </Field>
            <Field label="Reworked" error={errors.reworkUnits} htmlFor="correct-rework">
              <NumberInput id="correct-rework" value={v.reworkUnits} onChange={(x) => patch({ reworkUnits: x })} integer invalid={!!errors.reworkUnits} aria-label="Corrected rework units" />
            </Field>
            <Field label="Ideal cycle time" hint="Sets OEE performance" error={errors.idealCycleTime} htmlFor="correct-ideal">
              <NumberInput id="correct-ideal" value={v.idealCycleTime} onChange={(x) => patch({ idealCycleTime: x })} suffix="s" invalid={!!errors.idealCycleTime} aria-label="Corrected ideal cycle time" />
            </Field>
          </FieldGrid>
          {defectTypes.some((t) => t.active) && ((v.scrapUnits ?? 0) + (v.reworkUnits ?? 0) > 0 || v.defects.length > 0) && (
            <DefectLines entry={entry} types={defectTypes} errors={errors} prefix="correct" onChange={(defects) => patch({ defects })} />
          )}
          <Field label="Reason for the correction" required error={errors.reason} htmlFor="correct-reason">
            <textarea id="correct-reason" className="min-h-[70px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Counter read twice at shift end" />
          </Field>
          {message && <p role="alert" id="correction-error" className="text-sm font-medium text-destructive">{message}</p>}
          {review && !current && <p className="text-xs text-muted-foreground">You changed the correction after the review: review it again before saving.</p>}
          {current && <ReviewPanel data={current} confirmed={confirmed} onConfirm={setConfirmed} />}
          {order && (
            <div id="correction-order" className={cn('rounded-md border p-3 text-sm', order.needsOverride ? 'border-warning/50 bg-warning/10' : 'bg-muted/40')}>
              <div className="font-medium">Production order {order.number}</div>
              <div>{num(order.ordered)} good units ordered · good units {num(order.goodBefore)} → <span className="font-semibold">{num(order.goodAfter)}</span>{order.excess > 0 ? ` · ${num(order.excess)} over the order` : ''}</div>
              {order.needsOverride && (order.canOverride ? (
                <label className="mt-2 block space-y-1">
                  <span className="font-medium">Reason for producing more than ordered <span className="text-destructive">*</span></span>
                  <input id="correct-order-override" className="flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm" maxLength={500} value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} placeholder="Recorded on the order with your name" />
                </label>
              ) : (
                <p role="alert" className="mt-1 font-medium text-destructive">This correction takes the order above its quantity. Only a user who can authorise over-production can save it.</p>
              ))}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="button" variant="outline" onClick={doReview} disabled={!!busy} id="correct-review">
            {busy === 'review' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Review correction
          </Button>
          <Button type="button" onClick={doSave} disabled={!canSave} id="correct-save">
            {busy === 'save' && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Save correction
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ReviewPanel({ data, confirmed, onConfirm }: { data: Preview; confirmed: boolean; onConfirm: (v: boolean) => void }) {
  if (!data.canCorrect)
    return (
      <div role="alert" id="correction-refusal" className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
        <div className="mb-0.5 font-medium">This correction would be refused</div>
        {data.refusal.message}
      </div>
    );
  const b = data.before;
  const a = data.after;
  const changed = new Set(data.changedFields);
  const rows: Array<[string, string, string, boolean]> = [
    ['Product', `${b.productName ?? ''} (${b.productCode ?? ''})`, `${a.productName ?? ''} (${a.productCode ?? ''})`, changed.has('productId')],
    ['Machine', b.machineId, a.machineId, changed.has('machineId')],
    ['Date', b.productionDate, a.productionDate, changed.has('productionDate')],
    ['Shift', b.shift, a.shift, changed.has('shift')],
    ['Total units', num(b.totalUnitsProduced), num(a.totalUnitsProduced), changed.has('totalUnitsProduced')],
    ['Scrap', num(b.scrapUnits), num(a.scrapUnits), changed.has('scrapUnits')],
    ['Rework', num(b.reworkUnits), num(a.reworkUnits), changed.has('reworkUnits')],
    ['Good units to stock', num(b.goodUnitsProduced), num(a.goodUnitsProduced), b.goodUnitsProduced !== a.goodUnitsProduced],
    ['Ideal cycle time', `${num(b.idealCycleTime, 3)} s`, `${num(a.idealCycleTime, 3)} s`, changed.has('idealCycleTime')],
    ['OEE', pct(b.oee), pct(a.oee), b.oee !== a.oee],
    ['Material cost', `₹${num(b.materialCost, 2)}`, `₹${num(a.materialCost, 2)}`, b.materialCost !== a.materialCost],
  ];
  const p = data.periods;
  return (
    <div className="space-y-4 rounded-lg border p-4" id="correction-review">
      <p className="flex items-center gap-1.5 text-sm text-success"><CheckCircle2 className="h-4 w-4" />Can be saved. Changes: {data.changedFields.map((f) => FIELD_LABELS[f] ?? f).join(', ')}.</p>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="overflow-x-auto rounded-md border">
          <div className="border-b px-3 py-2 text-sm font-medium">Original and corrected run</div>
          <table className="w-full text-sm" id="correction-compare">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="px-3 py-1.5 font-medium" /><th className="px-3 py-1.5 font-medium">Original</th><th className="px-3 py-1.5 font-medium">Corrected</th></tr></thead>
            <tbody className="divide-y">
              {rows.map(([label, x, y, diff]) => (
                <tr key={label} data-changed={diff ? 'true' : undefined} className={diff ? 'bg-warning/10' : undefined}>
                  <td className="px-3 py-1.5 text-muted-foreground">{label}</td>
                  <td className={cn('px-3 py-1.5 tabular-nums', diff && 'text-muted-foreground line-through')}>{x}</td>
                  <td className={cn('px-3 py-1.5 tabular-nums', diff && 'font-semibold')}>{y}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="overflow-x-auto rounded-md border">
          <div className="border-b px-3 py-2 text-sm font-medium">Stock impact (net)</div>
          {data.stockEffect.length ? (
            <table className="w-full text-sm" id="correction-stock">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="px-3 py-1.5 font-medium">Item</th><th className="px-3 py-1.5 text-right font-medium">Now</th><th className="px-3 py-1.5 text-right font-medium">Change</th><th className="px-3 py-1.5 text-right font-medium">After</th></tr></thead>
              <tbody className="divide-y">
                {data.stockEffect.map((s) => (
                  <tr key={`${s.itemType}:${s.id}`} data-code={s.code}>
                    <td className="px-3 py-1.5">{s.name} <span className="text-xs text-muted-foreground">({s.code})</span></td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{num(s.before, 2)}</td>
                    <td className={cn('px-3 py-1.5 text-right font-medium tabular-nums', s.change < 0 ? 'text-destructive' : 'text-success')}>{s.change > 0 ? '+' : ''}{num(s.change, 2)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{num(s.after, 2)} {s.uom ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="px-3 py-2 text-xs text-muted-foreground">No stock changes</p>}
        </div>
      </div>
      {p.confirmationRequired && (
        <div role="alert" id="correction-period" className="space-y-2 rounded-md border border-warning/50 bg-warning/10 p-3 text-sm">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <div>
              <div className="font-medium">This correction changes a previous reporting period</div>
              {p.original === p.replacement ? (
                <div>The run is in <strong>{p.original}</strong>, before the current period ({p.current}). Reports for {p.original} will change.</div>
              ) : (
                <div>Original run: <strong>{p.original}</strong>. Corrected run: <strong>{p.replacement}</strong>. Current period: {p.current}. Reports for both periods will change.</div>
              )}
            </div>
          </div>
          <label className="flex items-center gap-2 font-medium">
            <input id="correct-confirm-period" type="checkbox" className="h-4 w-4" checked={confirmed} onChange={(e) => onConfirm(e.target.checked)} />
            I confirm the correction of {p.previous.join(' and ')}
          </label>
        </div>
      )}
      {data.financeReview.records.length > 0 && (
        <div className="rounded-md border bg-muted/40 p-3 text-sm" id="correction-finance">
          <div className="mb-1 font-medium">Saved month-end figures to review</div>
          <ul className="space-y-0.5">{data.financeReview.records.map((r) => <li key={r.period}><span className="font-medium">{r.period}:</span> {r.figures.map((f) => FIGURE_LABELS[f] ?? f).join(', ')}</li>)}</ul>
          <p className="mt-1 text-xs text-muted-foreground">{data.financeReview.note}</p>
        </div>
      )}
    </div>
  );
}

interface HistoryResponse {
  currentProductionId: string | null;
  corrections: Array<{
    _id: string;
    originalProductionId: string;
    replacementProductionId: string;
    reason: string;
    changedFields: string[];
    before: Partial<RunSnapshot>;
    after: Partial<RunSnapshot>;
    originalPeriod: string;
    replacementPeriod: string;
    previousPeriodConfirmed: boolean;
    correctedBy: string | null;
    correctedAt: string;
  }>;
}

const shown = (k: string, s: Partial<RunSnapshot>) =>
  k === 'productId' ? `${s.productName ?? ''} (${s.productCode ?? ''})` : k === 'idealCycleTime' ? `${num(s.idealCycleTime, 3)} s` : String((s as Record<string, unknown>)[k] ?? '—');

/** Every correction in the chain of this run: when, who, why, and what changed. */
export function CorrectionHistoryDialog({ productionId, onClose }: { productionId: string; onClose: () => void }) {
  const h = useFetch<HistoryResponse>(`/production/${productionId}/corrections`);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><ScrollText className="h-5 w-5" />Correction history</DialogTitle>
          <DialogDescription>Every authorised correction of this run, oldest first. Originals are kept unchanged.</DialogDescription>
        </DialogHeader>
        <div id="correction-history">
          {h.loading && !h.data ? <LoadingState /> : h.error ? <ErrorState message={h.error} onRetry={h.reload} /> : !h.data?.corrections.length ? (
            <EmptyState icon={History} title="No corrections" description="This run has not been corrected." />
          ) : (
            <ol className="space-y-3">
              {h.data.corrections.map((c, i) => (
                <li key={c._id} className="rounded-md border p-3 text-sm" data-correction={i + 1}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="font-medium">Correction {i + 1}: {c.reason}</div>
                    <div className="text-xs text-muted-foreground">{fmtDate(c.correctedAt)} {new Date(c.correctedAt).toLocaleTimeString()} · {c.correctedBy ?? '—'}</div>
                  </div>
                  <ul className="mt-1.5 space-y-0.5">
                    {c.changedFields.map((f) => (
                      <li key={f}><span className="text-muted-foreground">{FIELD_LABELS[f] ?? f}:</span> {shown(f, c.before)} → <span className="font-medium">{shown(f, c.after)}</span></li>
                    ))}
                    <li className="text-xs text-muted-foreground">Good units to stock {num(c.before.goodUnitsProduced)} → {num(c.after.goodUnitsProduced)} · OEE {pct(c.before.oee)} → {pct(c.after.oee)}</li>
                  </ul>
                  <div className="mt-1 text-xs text-muted-foreground">
                    Period {c.originalPeriod === c.replacementPeriod ? c.originalPeriod : `${c.originalPeriod} → ${c.replacementPeriod}`}
                    {c.previousPeriodConfirmed ? ' · previous period confirmed' : ''}
                    {c.replacementProductionId === h.data!.currentProductionId ? ' · current record' : ''}
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
        <DialogFooter><Button type="button" variant="outline" onClick={onClose}>Close</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
