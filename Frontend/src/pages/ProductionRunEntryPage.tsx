import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CalendarDays, CheckCircle2, ClipboardPen, FilePenLine, History, Loader2, Lock, PackageCheck, Pencil, Plus, RotateCw, Trash2 } from 'lucide-react';
import axios from 'axios';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { num, pct, today } from '@/lib/format';
import { cn } from '@/lib/utils';
import { clearPending, readPending, writePending, type PendingSubmission } from '@/lib/pendingSubmission';
import { useDraftForm, type Errors } from '@/hooks/useDraftForm';
import { useFetch } from '@/hooks/useFetch';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, LoadingState, Panel, StatusBadge } from '@/components/common/ui';
import { Combobox, DateField, Field, FieldGrid, NumberInput, PlainSelect } from '@/components/form/fields';
import {
  ChangeLines,
  DefectLines,
  Metric,
  StopLines,
  blankEntry,
  calcOee,
  oeeTone,
  shiftMinutes,
  validate as validateMachineEntries,
  type Entry,
} from '@/components/forms/ProductionInputForm';
import { CorrectionDialog, CorrectionHistoryDialog } from '@/components/production/CorrectionDialog';
import type { ProductionOrder } from '@/pages/production-orders/orderTypes';
import { SHIFTS, type DefectType, type DowntimeReason, type Machine, type Product, type Production } from '@/types';

/**
 * Production run entry (owner decision D8, slice 3). One entry per run — machine × product × shift — records the
 * machine time (OEE) and the stock movement together, with quantities typed once. Shown only to pilot / unified
 * companies; legacy companies keep the machine and product daily entries unchanged.
 *
 * Saving is idempotent: the exact request body and its key are stored in this browser before sending, the form
 * stays locked until the server answers, and an uncertain outcome (network error, timeout, server error) can only
 * be retried with the same key and body — the server saves it at most once.
 */

type Run = Entry & {
  /** Stable id of the run on this screen (React key, error mapping). */
  key: string;
  machineId: string;
  /** Actual raw material used, by material code; blank = the BOM estimate. */
  actualMaterialUsed: Record<string, number | null>;
  /** D8 slice 5: the production order the run is for (optional), and the reason when it goes over the order. */
  productionOrderId?: string;
  orderOverrideReason?: string;
};
type Values = { productionDate: string; shift: string; runs: Run[] };

interface Issue { run: number; message: string }
interface Preview {
  runs: Array<{ run: number; productName?: string; totalUnitsProduced?: number; scrapUnits?: number; goodUnitsAdded?: number }>;
  materials: Array<{ code: string; name: string; uom: string; inStock: number; consumed: number; after: number; short: boolean }>;
  products: Array<{ productId: string; code: string; name: string; inStock: number; added: number; consumed: number; after: number; short: boolean }>;
  shortages: Issue[];
  problems: Issue[];
  notices: Issue[];
  warnings: Issue[];
  /** D8 slice 5: each order's position after these runs (same rule as the save). */
  orders?: Array<{ orderId: string; number: string; ordered: number; goodBefore: number; goodAfter: number; remaining: number; excess: number; runs: number[]; overrunRuns: number[]; authorisation: 'not_needed' | 'not_allowed' | 'reason_needed' | 'given' }>;
  canSave: boolean;
  note: string;
}
interface SaveResult {
  message: string;
  replayed: boolean;
  runs: Array<{ productionId: string; machineId: string; productId: string; productionDate: string; shift: string; totalUnitsProduced: number; scrapUnits: number; reworkUnits: number; goodUnitsProduced: number }>;
}

const PENDING = 'production-runs';
const DEFINITIVE = new Set([400, 403, 404, 409, 422]);

/** Random key for one submission. `crypto.randomUUID` needs HTTPS; plant PCs on a LAN address may not have it. */
function newKey(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  return `run-${Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')}`;
}
const localId = () => newKey().replace(/-/g, '').slice(0, 12);

/** The server answered and refused: nothing was saved, so the user may edit and save again (with a new key). */
const isDefinitive = (err: unknown) => axios.isAxiosError(err) && !!err.response && DEFINITIVE.has(err.response.status);

/** Run → API entry. Fixed key order and nothing derived, so the same runs always give the same body. */
function toEntry(r: Run, productionDate: string, shift: string) {
  const actual = Object.keys(r.actualMaterialUsed ?? {})
    .sort()
    .filter((c) => r.actualMaterialUsed[c] !== null && r.actualMaterialUsed[c] !== undefined);
  return {
    machineId: r.machineId,
    productId: r.productId,
    productionDate,
    shift,
    operatorName: r.operatorName.trim(),
    availableMachineTime: r.availableMachineTime,
    plannedProductionTime: r.plannedProductionTime,
    totalDowntime: r.totalDowntime,
    changeoverTime: r.changeoverTime ?? 0,
    idealCycleTime: r.idealCycleTime,
    totalUnitsProduced: r.totalUnitsProduced,
    scrapUnits: r.scrapUnits,
    reworkUnits: r.reworkUnits ?? 0,
    defects: (r.defects ?? []).map((l) => ({ defectTypeId: l.defectTypeId, disposition: l.disposition, quantity: l.quantity })),
    downtimes: (r.downtimes ?? []).map((l) => ({ reasonId: l.reasonId, minutes: l.minutes })),
    changeovers: (r.changeovers ?? []).map((c) => ({
      fromProductId: c.fromProductId,
      toProductId: c.toProductId,
      internalMinutes: c.internalMinutes ?? 0,
      externalMinutes: c.externalMinutes ?? 0,
      totalMinutes: (c.internalMinutes ?? 0) + (c.externalMinutes ?? 0),
      activities: c.activities.map((a) => ({ description: a.description.trim(), minutes: a.minutes, kind: a.kind })),
    })),
    actualMaterialUsed: actual.length ? Object.fromEntries(actual.map((c) => [c, r.actualMaterialUsed[c]])) : undefined,
    // D8 slice 5 (left out when empty, so runs without an order send the same body as before).
    productionOrderId: r.productionOrderId || undefined,
    orderOverrideReason: r.productionOrderId && r.orderOverrideReason?.trim() ? r.orderOverrideReason.trim() : undefined,
  };
}

/** Runs in machine order (then as added), with the screen key of each submitted entry. */
function buildBatch(v: Values, machines: Machine[]) {
  const order = new Map(machines.map((m, i) => [m.machineId, i]));
  const runs = v.runs
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (order.get(a.r.machineId) ?? 1e9) - (order.get(b.r.machineId) ?? 1e9) || a.i - b.i)
    .map((x) => x.r);
  return { entries: runs.map((r) => toEntry(r, v.productionDate, v.shift)), runKeys: runs.map((r) => r.key) };
}

/** Server field errors (`entries.<i>[.field]`) → screen errors (`<run key>[.field]`). */
function mapRunErrors(fields: Record<string, string>, runKeys: string[]): Errors {
  const out: Errors = {};
  for (const [k, msg] of Object.entries(fields)) {
    const m = /^entries\.(\d+)(?:\.(.+))?$/.exec(k);
    const key = m ? runKeys[Number(m[1])] : undefined;
    if (key) out[m![2] ? `${key}.${m![2]}` : `${key}.run`] = msg;
  }
  return out;
}

const validate = (v: Values): Errors => {
  const e: Errors = validateMachineEntries({
    productionDate: v.productionDate,
    shift: v.shift,
    entries: Object.fromEntries(v.runs.map((r) => [r.key, { ...r, ran: true }])),
  });
  delete e.entries;
  if (!v.runs.length) e.runs = 'Add at least one run';
  const seen = new Set<string>();
  for (const r of v.runs) {
    if (!r.productId) e[`${r.key}.productId`] = 'Choose the product made';
    else if (seen.has(`${r.machineId}:${r.productId}`)) e[`${r.key}.productId`] = 'This product is already entered for this machine and shift';
    seen.add(`${r.machineId}:${r.productId}`);
    if (r.totalUnitsProduced !== null && r.totalUnitsProduced !== undefined && r.totalUnitsProduced < 1) e[`${r.key}.totalUnitsProduced`] = 'Enter at least 1 unit';
    for (const [code, q] of Object.entries(r.actualMaterialUsed ?? {}))
      if (q !== null && q !== undefined && q < 0) e[`${r.key}.actualMaterialUsed`] = `Actual ${code} cannot be negative`;
  }
  return e;
};

export default function ProductionRunEntryPage() {
  const { company } = useAuth();
  const mode = useFetch<{ mode: string }>('/production/recording-mode');
  if (!company) return null;
  if (mode.loading && !mode.data) return <LoadingState />;
  if (mode.error) return <ErrorState message={mode.error} onRetry={mode.reload} />;
  if (mode.data?.mode === 'legacy')
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title="Production run entry" icon={ClipboardPen} />
        <EmptyState
          icon={ClipboardPen}
          title="Not enabled for this company"
          description="Production is recorded with the machine daily entry and the product daily entry."
          action={<div className="flex gap-2"><Button asChild variant="outline"><Link to="/production-entry">Machine daily entry</Link></Button><Button asChild variant="outline"><Link to="/productproduction-entry">Product daily entry</Link></Button></div>}
        />
      </div>
    );
  return <RunEntry userId={company.user.id} companyId={company.company.id} />;
}

function RunEntry({ userId, companyId }: { userId: string; companyId: string }) {
  const { can } = useAuth();
  const { toast } = useToast();
  const machines = useFetch<Machine[]>('/machine', (r) => r.machines);
  const products = useFetch<Product[]>('/product', (r) => r.products);
  const defectTypes = useFetch<DefectType[]>('/defect-types', (r) => r.defectTypes);
  const downtimeReasons = useFetch<DowntimeReason[]>('/downtime-reasons', (r) => r.downtimeReasons);
  const openOrders = useFetch<{ items: ProductionOrder[] }>('/production-orders/open');
  const rawNames = useFetch<Record<string, string>>(can('inventory.view') ? '/rawmaterial' : null, (r) =>
    Object.fromEntries((r.rawMaterials ?? []).map((m: { rawMaterialCode: string; rawMaterialName: string }) => [m.rawMaterialCode, m.rawMaterialName])),
  );
  const form = useDraftForm<Values>({ key: 'production-runs:shift', initial: { productionDate: today(), shift: 'Day', runs: [] }, validate });
  const v = form.values;

  // A submission whose outcome is not known yet locks the form until it is retried and answered.
  const [pending, setPending] = useState<PendingSubmission | null>(() => {
    const p = readPending(userId, PENDING);
    return p && p.companyId === companyId ? p : null;
  });
  const [sending, setSending] = useState(false);
  const inFlight = useRef(false);
  const [review, setReview] = useState<{ body: string; runKeys: string[]; data: Preview } | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [result, setResult] = useState<SaveResult | null>(null);
  const locked = !!pending || sending;

  const productsFor = useMemo(() => {
    const map: Record<string, Product[]> = {};
    for (const p of products.data ?? []) for (const m of p.machines ?? []) (map[m.machineId] ||= []).push(p);
    return map;
  }, [products.data]);
  const productById = useMemo(() => new Map((products.data ?? []).map((p) => [p._id, p])), [products.data]);
  // Runs the last review found over their order (by screen key), so the reason field stays shown while editing.
  const overrunKeys = useMemo(
    () => new Set((review?.data.orders ?? []).flatMap((o) => o.overrunRuns.map((i) => review!.runKeys[i]))),
    [review],
  );
  const machineList = useMemo(() => machines.data ?? [], [machines.data]);

  const batch = useMemo(() => buildBatch(v, machineList), [v, machineList]);
  const draftBody = JSON.stringify({ entries: batch.entries });
  const reviewCurrent = !!review && review.body === draftBody;

  const setRun = (key: string, patch: Partial<Run>) => {
    form.setValues((prev) => ({ ...prev, runs: prev.runs.map((r) => (r.key === key ? { ...r, ...patch } : r)) }));
    const prefix = `${key}.`;
    if (Object.keys(form.errors).some((k) => k.startsWith(prefix) && form.errors[k]))
      form.setErrors(Object.fromEntries(Object.entries(form.errors).filter(([k]) => !k.startsWith(prefix))));
  };
  const addRun = (m: Machine) => {
    const used = new Set(v.runs.filter((r) => r.machineId === m.machineId).map((r) => r.productId));
    const options = productsFor[m.machineId]?.length ? productsFor[m.machineId] : products.data ?? [];
    const next = options.find((p) => !used.has(p._id))?._id ?? '';
    const base = blankEntry(m, v.shift, next);
    form.setValues((prev) => ({
      ...prev,
      runs: [...prev.runs, { ...base, ran: true, key: localId(), machineId: m.machineId, actualMaterialUsed: {} }],
    }));
    if (form.errors.runs) form.setErrors({ ...form.errors, runs: undefined });
  };
  const removeRun = (key: string) => form.setValues((prev) => ({ ...prev, runs: prev.runs.filter((r) => r.key !== key) }));
  const changeShift = (shift: string) => {
    form.setValues((prev) => ({
      ...prev,
      shift,
      runs: prev.runs.map((r) => {
        const available = shiftMinutes(shift, machineList.find((m) => m.machineId === r.machineId));
        return { ...r, availableMachineTime: available, plannedProductionTime: Math.min(r.plannedProductionTime ?? available - 30, available) };
      }),
    }));
  };

  const doReview = async () => {
    setRefusal(null);
    if (!form.validateAll()) {
      toast({ variant: 'destructive', title: 'Some fields need attention', description: 'Fix the highlighted fields, then review again.' });
      return;
    }
    const body = draftBody;
    const runKeys = batch.runKeys;
    setReviewing(true);
    try {
      const r = await api.post<Preview>('/production/runs/preview', body, { transformRequest: [(d) => d] });
      setReview({ body, runKeys, data: r.data });
    } catch (err) {
      setReview(null);
      form.setErrors({ ...form.errors, ...mapRunErrors(fieldErrors(err), runKeys) });
      setRefusal(errorMessage(err));
    } finally {
      setReviewing(false);
    }
  };

  /** Send a pending submission: its stored key and body, byte for byte. */
  const send = useCallback(
    async (p: PendingSubmission) => {
      if (inFlight.current) return; // a double click or a second retry never sends twice at once
      inFlight.current = true;
      setSending(true);
      setRefusal(null);
      try {
        const r = await api.post<SaveResult>('/production/runs', p.body, { transformRequest: [(d) => d], timeout: 60000 });
        clearPending(userId, PENDING);
        setPending(null);
        setReview(null);
        setResult(r.data);
        form.clearDraft();
        form.hydrate({ productionDate: form.values.productionDate, shift: form.values.shift, runs: [] });
        toast({ title: r.data.replayed ? 'Already saved' : r.data.message, description: r.data.replayed ? 'This submission was saved earlier; nothing was saved twice.' : 'Machine time, OEE and stock recorded together.' });
      } catch (err) {
        if (isDefinitive(err)) {
          // Refused: nothing was saved. Unlock the form; the next save gets a new key.
          clearPending(userId, PENDING);
          setPending(null);
          setReview(null);
          form.setErrors(mapRunErrors(fieldErrors(err), p.runKeys));
          setRefusal(errorMessage(err));
          toast({ variant: 'destructive', title: 'Not saved', description: errorMessage(err) });
        } else {
          toast({ variant: 'destructive', title: 'Saving not confirmed', description: 'Retry it — the same submission is sent again and is saved at most once.' });
        }
      } finally {
        inFlight.current = false;
        setSending(false);
      }
    },
    [form, toast, userId],
  );

  const save = async () => {
    if (locked || !review || !reviewCurrent || !review.data.canSave) return;
    const idempotencyKey = newKey();
    const p: PendingSubmission = {
      companyId,
      idempotencyKey,
      body: `{"idempotencyKey":${JSON.stringify(idempotencyKey)},${review.body.slice(1)}`,
      runKeys: review.runKeys,
      createdAt: Date.now(),
      label: `${v.productionDate} · ${v.shift} shift · ${review.runKeys.length} run${review.runKeys.length === 1 ? '' : 's'}`,
    };
    if (!writePending(userId, PENDING, p)) {
      toast({ variant: 'destructive', title: 'Cannot save safely', description: 'This browser does not allow storing the submission for a retry. Enable site storage and try again.' });
      return;
    }
    setPending(p);
    await send(p);
  };

  if (machines.loading || products.loading) return <LoadingState />;
  if (machines.error || products.error) return <ErrorState message={machines.error ?? products.error ?? ''} onRetry={() => { machines.reload(); products.reload(); }} />;

  const totals = v.runs.reduce(
    (a, r) => {
      const c = calcOee(r);
      a.planned += r.plannedProductionTime ?? 0;
      a.run += c.run;
      a.ideal += (r.idealCycleTime ?? 0) * (r.totalUnitsProduced ?? 0);
      a.total += r.totalUnitsProduced ?? 0;
      a.scrap += r.scrapUnits ?? 0;
      a.rework += r.reworkUnits ?? 0;
      a.good += c.good;
      a.down += r.totalDowntime ?? 0;
      a.change += r.changeoverTime ?? 0;
      return a;
    },
    { planned: 0, run: 0, ideal: 0, total: 0, scrap: 0, rework: 0, good: 0, down: 0, change: 0 },
  );
  const A = totals.planned ? totals.run / totals.planned : 0;
  const P = totals.run ? Math.min(totals.ideal / (totals.run * 60), 1) : 0;
  const Q = totals.total ? totals.good / totals.total : 0;
  const pendingEntries = pending ? (JSON.parse(pending.body) as { entries: ReturnType<typeof toEntry>[] }).entries : [];

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Production run entry"
        icon={ClipboardPen}
        description="One entry per run — machine, product and shift. The units you enter here are used for both OEE and stock; nothing is entered twice."
        actions={<StatusBadge status="Pilot" tone="info" />}
      />

      {pending && (
        <div role="status" className="mb-5 rounded-lg border border-warning/50 bg-warning/10 p-4">
          <div className="flex flex-wrap items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
            <div className="min-w-0 flex-1">
              <div className="font-semibold">{sending ? 'Saving…' : 'Saving not confirmed'}</div>
              <p className="text-sm text-muted-foreground">
                {pending.label} — sent {new Date(pending.createdAt).toLocaleString('en-IN')}.{' '}
                {sending ? 'Waiting for the server.' : 'The connection failed before the server answered, so it may or may not have been saved. Retry: the same submission is sent again and the server saves it at most once.'}
              </p>
              <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
                {pendingEntries.map((e, i) => (
                  <li key={i}>{e.machineId} · {productById.get(e.productId)?.productName ?? e.productId} · {num(e.totalUnitsProduced)} units, {num(e.scrapUnits)} scrap, {num(e.reworkUnits)} rework</li>
                ))}
              </ul>
            </div>
            <Button type="button" onClick={() => send(pending)} disabled={sending} id="retry-pending">
              {sending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RotateCw className="mr-1.5 h-4 w-4" />}Retry
            </Button>
          </div>
        </div>
      )}

      {result && <SavedResult result={result} products={productById} onClose={() => setResult(null)} />}

      {refusal && !pending && (
        <div role="alert" id="run-refusal" className="mb-5 flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          <div><div className="font-medium">Not saved</div><div>{refusal}</div></div>
        </div>
      )}

      <fieldset disabled={locked} className="space-y-5">
        {locked && <legend className="sr-only">Locked until the pending submission is answered</legend>}
        <section className="rounded-lg border bg-card p-4 shadow-sm">
          <div className="mb-3 flex items-center gap-2 text-sm font-medium"><CalendarDays className="h-4 w-4 text-muted-foreground" />Date & shift</div>
          <FieldGrid>
            <DateField form={form} name="productionDate" label="Production date" required max={today()} />
            <Field label="Shift" required>
              <PlainSelect value={v.shift} onChange={changeShift} options={[...SHIFTS].map((s) => ({ value: s, label: s === 'General' ? 'General (full day)' : `${s} shift (12 h)` }))} />
            </Field>
          </FieldGrid>
          {form.errors.runs && <p className="mt-3 text-xs font-medium text-destructive" data-field-error="true">{form.errors.runs}</p>}
        </section>

        {machineList.map((m) => {
          const runs = v.runs.filter((r) => r.machineId === m.machineId);
          const planned = runs.reduce((s, r) => s + (r.plannedProductionTime ?? 0), 0);
          const shiftMin = shiftMinutes(v.shift, m);
          return (
            <section key={m.machineId} id={`machine-${m.machineId}`} className={cn('rounded-lg border bg-card shadow-sm', !runs.length && 'bg-muted/30')}>
              <header className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{m.machineName}</span>
                    <span className="text-xs text-muted-foreground">{m.machineId}</span>
                    <StatusBadge status={m.status} />
                  </div>
                  <div className="text-xs text-muted-foreground">{runs.length ? `${runs.length} run${runs.length === 1 ? '' : 's'} · ${num(planned)} of ${num(shiftMin)} shift minutes planned` : 'No run this shift'}</div>
                </div>
                <Button type="button" variant="outline" className="h-10" onClick={() => addRun(m)} aria-label={`Add a run on ${m.machineName}`}>
                  <Plus className="mr-1 h-4 w-4" />{runs.length ? 'Add product' : 'Add run'}
                </Button>
              </header>
              {planned > shiftMin && (
                <p className="mx-4 mb-3 flex items-center gap-1.5 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-xs">
                  <AlertTriangle className="h-3.5 w-3.5 text-warning" />The runs on this machine plan {num(planned)} minutes, more than the {num(shiftMin)}-minute shift. Check the planned times.
                </p>
              )}
              {runs.map((r) => (
                <RunCard
                  key={r.key}
                  run={r}
                  machine={m}
                  products={productsFor[m.machineId]?.length ? productsFor[m.machineId] : products.data ?? []}
                  allProducts={products.data ?? []}
                  product={productById.get(r.productId)}
                  orders={(openOrders.data?.items ?? []).filter((o) => o.productId === r.productId)}
                  overOrder={overrunKeys.has(r.key)}
                  canOverride={can('production.override')}
                  rawNames={rawNames.data ?? {}}
                  defectTypes={defectTypes.data ?? []}
                  downtimeReasons={downtimeReasons.data ?? []}
                  errors={form.errors}
                  onChange={(patch) => setRun(r.key, patch)}
                  onRemove={() => removeRun(r.key)}
                />
              ))}
            </section>
          );
        })}
      </fieldset>

      {review && reviewCurrent && !locked && <ReviewPanel review={review} runs={v.runs} machines={machineList} />}

      <SavedRuns date={v.productionDate} shift={v.shift} products={productById} machines={machines.data ?? []} defectTypes={defectTypes.data ?? []} downtimeReasons={downtimeReasons.data ?? []} refreshKey={result} />

      <div className="sticky bottom-0 z-20 mt-6 rounded-t-lg border bg-background/95 shadow-sm backdrop-blur">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3">
          <div className="grid flex-1 grid-cols-3 gap-3 text-xs sm:grid-cols-6">
            <Mini label="Runs" value={num(v.runs.length)} />
            <Mini label="Units" value={num(totals.total)} />
            <Mini label="Scrap / rework" value={`${num(totals.scrap)} / ${num(totals.rework)}`} />
            <Mini label="Good" value={num(totals.good)} />
            <Mini label="Down / change" value={`${num(totals.down)} / ${num(totals.change)} min`} />
            <Mini label="Shift OEE" value={totals.total ? pct(A * P * Q * 100) : '—'} tone={totals.total ? oeeTone(A * P * Q * 100) : undefined} />
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={doReview} disabled={locked || reviewing || !v.runs.length} id="review-runs">
              {reviewing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <PackageCheck className="mr-1.5 h-4 w-4" />}Review stock impact
            </Button>
            <Button type="button" className="h-11" onClick={save} disabled={locked || !reviewCurrent || !review?.data.canSave} id="save-runs" title={!reviewCurrent ? 'Review the stock impact first' : undefined}>
              {sending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-1.5 h-4 w-4" />}Save {review && reviewCurrent ? `${review.runKeys.length} run${review.runKeys.length === 1 ? '' : 's'}` : 'runs'}
            </Button>
          </div>
        </div>
        {!locked && v.runs.length > 0 && !reviewCurrent && <p className="px-4 pb-2 text-[11px] text-muted-foreground">Review the stock impact before saving{review ? ' — the runs changed since the last review' : ''}.</p>}
      </div>
    </div>
  );
}

function Mini({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="min-w-0">
      <div className="truncate text-[11px] text-muted-foreground">{label}</div>
      <div className={cn('truncate font-semibold tabular-nums', tone)}>{value}</div>
    </div>
  );
}

function RunCard({ run: r, machine: m, products, allProducts, product, orders, overOrder, canOverride, rawNames, defectTypes, downtimeReasons, errors, onChange, onRemove }: {
  run: Run;
  machine: Machine;
  products: Product[];
  allProducts: Product[];
  product?: Product;
  orders: ProductionOrder[];
  overOrder: boolean;
  canOverride: boolean;
  rawNames: Record<string, string>;
  defectTypes: DefectType[];
  downtimeReasons: DowntimeReason[];
  errors: Errors;
  onChange: (patch: Partial<Run>) => void;
  onRemove: () => void;
}) {
  const [showActual, setShowActual] = useState(Object.values(r.actualMaterialUsed ?? {}).some((x) => x !== null));
  const c = calcOee(r);
  const err = (f: string) => errors[`${r.key}.${f}`];
  const runError = errors[`${r.key}.run`];
  const number = (f: keyof Entry, label: string, suffix: string, opts: { integer?: boolean; hint?: string; optional?: boolean } = {}) => (
    <Field label={label} error={err(f)} hint={opts.hint} required={!opts.optional} htmlFor={`${r.key}-${f}`}>
      <NumberInput id={`${r.key}-${f}`} value={r[f] as number | null} onChange={(val) => onChange({ [f]: val } as Partial<Run>)} suffix={suffix} integer={opts.integer} invalid={!!err(f)} aria-label={label} />
    </Field>
  );
  const bom = product?.rawMaterials ?? [];
  return (
    <div className="border-t px-4 py-4" data-run={r.key}>
      {runError && (
        <div role="alert" className="mb-3 flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm" data-field-error="true">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />{runError}
        </div>
      )}
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-[2fr_1.4fr_1fr_auto] sm:items-end">
          <Field label="Product made" required error={err('productId')}>
            <Combobox value={r.productId} onChange={(val) => onChange({ productId: val, actualMaterialUsed: {}, productionOrderId: '', orderOverrideReason: '' })} options={products.map((p) => ({ value: p._id, label: p.productName, hint: p.productId }))} placeholder="Choose product" invalid={!!err('productId')} />
          </Field>
          <Field label="Operator" htmlFor={`${r.key}-operator`}>
            <input id={`${r.key}-operator`} className="flex h-10 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-60" value={r.operatorName} onChange={(ev) => onChange({ operatorName: ev.target.value })} placeholder="Name" />
          </Field>
          {number('idealCycleTime', 'Ideal time per unit', 'sec', { hint: 'From the machine master' })}
          <Button type="button" variant="ghost" size="icon" className="h-10 w-10" onClick={onRemove} aria-label={`Remove this run on ${m.machineName}`}><Trash2 className="h-4 w-4" /></Button>
        </div>

        {(orders.length > 0 || r.productionOrderId) && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Production order" error={err('productionOrderId')} hint="Optional: the released order this run is for">
              <div id={`${r.key}-order`}>
                <PlainSelect
                  value={r.productionOrderId || 'none'}
                  onChange={(val) => onChange({ productionOrderId: val === 'none' ? '' : val, orderOverrideReason: '' })}
                  options={[{ value: 'none', label: 'No order' }, ...orders.map((o) => ({ value: o.id, label: `${o.number} · ${num(o.progress.remaining)} of ${num(o.progress.ordered)} still to make` }))]}
                  invalid={!!err('productionOrderId')}
                />
              </div>
            </Field>
            {r.productionOrderId && (overOrder || !!r.orderOverrideReason || !!err('orderOverrideReason')) && (
              canOverride ? (
                <Field label="Reason for producing more than ordered" required error={err('orderOverrideReason')} htmlFor={`${r.key}-override`} hint="Recorded on the order with your name">
                  <input id={`${r.key}-override`} aria-label="Reason for over-production" maxLength={500} className="flex h-10 w-full rounded-md border border-warning bg-transparent px-3 text-sm shadow-sm" value={r.orderOverrideReason ?? ''} onChange={(ev) => onChange({ orderOverrideReason: ev.target.value })} placeholder="e.g. Customer asked for 500 extra" />
                </Field>
              ) : (
                <p role="alert" className="self-end rounded-md border border-warning/50 bg-warning/10 px-3 py-2 text-xs" data-override="not-allowed">
                  This run takes the order above its quantity. A Production Manager must authorise over-production: ask them, or record the run without the order.
                </p>
              )
            )}
          </div>
        )}

        <div>
          <div className="mb-2 text-sm font-medium">Machine time <span className="font-normal text-muted-foreground">— minutes</span></div>
          <FieldGrid cols={4}>
            {number('availableMachineTime', 'Available', 'min', { integer: true })}
            {number('plannedProductionTime', 'Planned production', 'min', { integer: true, hint: 'Available minus breaks' })}
            {number('totalDowntime', 'Breakdown / stops', 'min', { integer: true })}
            {number('changeoverTime', 'Mould / colour change', 'min', { integer: true, optional: true })}
          </FieldGrid>
        </div>

        {((r.changeoverTime ?? 0) > 0 || (r.changeovers ?? []).length > 0) && (
          <ChangeLines entry={r} products={allProducts} errors={errors} prefix={r.key} onChange={(changeovers) => onChange({ changeovers })} />
        )}
        {downtimeReasons.some((x) => x.active) && ((r.totalDowntime ?? 0) + (r.changeoverTime ?? 0) > 0 || (r.downtimes ?? []).length > 0) && (
          <StopLines entry={r} reasons={downtimeReasons} errors={errors} prefix={r.key} onChange={(downtimes) => onChange({ downtimes })} />
        )}

        <div>
          <div className="mb-2 text-sm font-medium">Output <span className="font-normal text-muted-foreground">— units, used for both OEE and stock</span></div>
          <FieldGrid cols={4}>
            {number('totalUnitsProduced', 'Total produced', 'units', { integer: true, hint: c.capacity ? `Ideal max ${num(c.capacity)}` : undefined })}
            {number('scrapUnits', 'Scrap / rejects', 'units', { integer: true })}
            {number('reworkUnits', 'Reworked', 'units', { integer: true, hint: 'Good after rework', optional: true })}
            <div className="rounded-md border border-dashed bg-muted/40 px-3 py-2">
              <div className="text-xs text-muted-foreground">Good units → finished stock</div>
              <div className="figure text-lg">{num(c.good)}</div>
              <div className="text-[11px] text-muted-foreground">{num(c.firstPass)} right first time</div>
            </div>
          </FieldGrid>
        </div>

        {defectTypes.some((t) => t.active) && ((r.scrapUnits ?? 0) + (r.reworkUnits ?? 0) > 0 || (r.defects ?? []).length > 0) && (
          <DefectLines entry={r} types={defectTypes} errors={errors} prefix={r.key} onChange={(defects) => onChange({ defects })} />
        )}

        {bom.length > 0 && (
          <div data-field-error={err('actualMaterialUsed') ? 'true' : undefined}>
            <button type="button" className="text-sm font-medium text-primary hover:underline disabled:opacity-60" onClick={() => setShowActual((s) => !s)}>
              {showActual ? 'Hide' : 'Enter'} actual material used <span className="font-normal text-muted-foreground">— optional; blank uses the bill of materials</span>
            </button>
            {showActual && (
              <div className="mt-2 grid gap-2 sm:grid-cols-3">
                {bom.map((l) => {
                  const estimate = Math.round(l.quantity * (r.totalUnitsProduced ?? 0) * 10000) / 10000;
                  return (
                    <Field key={l.rawMaterialId} label={rawNames[l.rawMaterialId] ? `${rawNames[l.rawMaterialId]} (${l.rawMaterialId})` : l.rawMaterialId} hint={`BOM estimate ${num(estimate, 2)}`} htmlFor={`${r.key}-actual-${l.rawMaterialId}`}>
                      <NumberInput id={`${r.key}-actual-${l.rawMaterialId}`} value={r.actualMaterialUsed?.[l.rawMaterialId] ?? null} onChange={(val) => onChange({ actualMaterialUsed: { ...r.actualMaterialUsed, [l.rawMaterialId]: val } })} placeholder={String(estimate)} aria-label={`Actual ${l.rawMaterialId} used`} />
                    </Field>
                  );
                })}
              </div>
            )}
            {err('actualMaterialUsed') && <p className="mt-1 text-xs font-medium text-destructive">{err('actualMaterialUsed')}</p>}
          </div>
        )}

        <div className="grid grid-cols-3 gap-2 rounded-md bg-muted/40 p-3 text-center sm:grid-cols-6">
          <Metric label="Run time" value={`${num(c.run)} min`} sub="planned − stops − change" />
          <Metric label="Downtime" value={`${num(r.totalDowntime ?? 0)} min`} sub={`changeover ${num(r.changeoverTime ?? 0)} min`} />
          <Metric label="Availability" value={pct(c.availability)} sub="run ÷ planned" />
          <Metric label="Performance" value={pct(c.performance)} sub="ideal × units ÷ run" />
          <Metric label="Quality" value={pct(c.quality)} sub="good ÷ total" />
          <Metric label="OEE" value={(r.totalUnitsProduced ?? 0) > 0 ? pct(c.oee) : '—'} sub="A × P × Q" tone={(r.totalUnitsProduced ?? 0) > 0 ? oeeTone(c.oee) : undefined} />
        </div>
        {c.overSpeed && (
          <p className="flex items-center gap-1.5 text-xs text-warning"><AlertTriangle className="h-3.5 w-3.5" /> Output is faster than the ideal cycle allows — check the units or the ideal cycle time. Performance is capped at 100%.</p>
        )}
      </div>
    </div>
  );
}

/** What saving will do to stock, from the server's read-only preview. */
function ReviewPanel({ review, runs, machines }: { review: { runKeys: string[]; data: Preview }; runs: Run[]; machines: Machine[] }) {
  const d = review.data;
  const label = (i: number) => {
    const r = runs.find((x) => x.key === review.runKeys[i]);
    const m = machines.find((x) => x.machineId === r?.machineId);
    return `${m?.machineName ?? r?.machineId ?? 'Run'} · ${d.runs[i]?.productName ?? ''}`;
  };
  const issues: Array<{ tone: 'destructive' | 'warning' | 'muted'; title: string; list: Issue[] }> = [
    { tone: 'destructive', title: 'Not enough stock', list: d.shortages },
    { tone: 'destructive', title: 'Would be refused', list: [...d.problems, ...d.warnings] },
    { tone: 'muted', title: 'Notes', list: d.notices },
  ];
  return (
    <Panel title="Stock impact" description={d.note} className="mt-5" bodyClassName="space-y-4">
      <div id="review-panel" className="space-y-4">
        {issues.filter((x) => x.list.length).map((x) => (
          <div key={x.title} role={x.tone === 'destructive' ? 'alert' : undefined} className={cn('rounded-md border p-3 text-sm', x.tone === 'destructive' ? 'border-destructive/40 bg-destructive/10' : 'bg-muted/40')}>
            <div className="mb-1 font-medium">{x.title}</div>
            <ul className="space-y-0.5">{x.list.map((i, n) => <li key={n}><span className="text-muted-foreground">{label(i.run)}:</span> {i.message}</li>)}</ul>
          </div>
        ))}
        {d.canSave && <p className="flex items-center gap-1.5 text-sm text-success"><CheckCircle2 className="h-4 w-4" />Ready to save. The save checks stock again when it runs.</p>}
        {!!d.orders?.length && (
          <div className="overflow-x-auto rounded-md border" id="review-orders">
            <div className="border-b px-3 py-2 text-sm font-medium">Production orders</div>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="px-3 py-1.5 font-medium">Order</th><th className="px-3 py-1.5 text-right font-medium">Ordered</th><th className="px-3 py-1.5 text-right font-medium">Good before</th><th className="px-3 py-1.5 text-right font-medium">Good after</th><th className="px-3 py-1.5 text-right font-medium">Over the order</th></tr></thead>
              <tbody className="divide-y">
                {d.orders.map((o) => (
                  <tr key={o.orderId} data-order={o.number} data-authorisation={o.authorisation} className={o.excess > 0 ? 'bg-warning/10' : undefined}>
                    <td className="px-3 py-1.5">{o.number}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{num(o.ordered)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{num(o.goodBefore)}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">{num(o.goodAfter)}</td>
                    <td className={cn('px-3 py-1.5 text-right tabular-nums', o.excess > 0 && 'font-semibold text-warning')}>{o.excess > 0 ? `+${num(o.excess)}` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="grid gap-4 lg:grid-cols-2">
          <ImpactTable
            title="Raw materials used"
            head={['Material', 'In stock', 'Uses', 'After']}
            rows={d.materials.map((m) => ({ key: m.code, short: m.short, cells: [`${m.name} (${m.code})`, `${num(m.inStock, 2)} ${m.uom}`, num(m.consumed, 2), num(m.after, 2)] }))}
          />
          <ImpactTable
            title="Finished goods and components"
            head={['Product', 'In stock', 'Made / used', 'After']}
            rows={d.products.map((p) => ({ key: p.productId, short: p.short, cells: [`${p.name} (${p.code})`, num(p.inStock), `+${num(p.added)} / −${num(p.consumed)}`, num(p.after)] }))}
          />
        </div>
      </div>
    </Panel>
  );
}

function ImpactTable({ title, head, rows }: { title: string; head: string[]; rows: Array<{ key: string; short: boolean; cells: string[] }> }) {
  return (
    <div className="overflow-x-auto rounded-md border">
      <div className="border-b px-3 py-2 text-sm font-medium">{title}</div>
      {rows.length ? (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground"><tr>{head.map((h, i) => <th key={h} className={cn('px-3 py-1.5 font-medium', i && 'text-right')}>{h}</th>)}</tr></thead>
          <tbody className="divide-y">
            {rows.map((r) => (
              <tr key={r.key} className={r.short ? 'bg-destructive/10' : undefined}>
                {r.cells.map((c, i) => <td key={i} className={cn('px-3 py-1.5', i && 'text-right tabular-nums', i === 3 && r.short && 'font-semibold text-destructive')}>{c}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="px-3 py-2 text-xs text-muted-foreground">None</p>}
    </div>
  );
}

function SavedResult({ result, products, onClose }: { result: SaveResult; products: Map<string, Product>; onClose: () => void }) {
  return (
    <div role="status" id="save-result" className="mb-5 rounded-lg border border-success/40 bg-success/10 p-4">
      <div className="flex items-start gap-3">
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" />
        <div className="min-w-0 flex-1">
          <div className="font-semibold">{result.replayed ? 'Already saved — nothing was saved twice' : result.message}</div>
          <ul className="mt-1 space-y-0.5 text-sm">
            {result.runs.map((r) => (
              <li key={r.productionId}>{r.machineId} · {products.get(r.productId)?.productName ?? r.productId} · {num(r.totalUnitsProduced)} units ({num(r.scrapUnits)} scrap, {num(r.reworkUnits)} rework) → {num(r.goodUnitsProduced)} good to stock</li>
            ))}
          </ul>
        </div>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>Close</Button>
      </div>
    </div>
  );
}

/**
 * Runs already saved with the run entry for this date and shift: times are edited with a reason (Q6); quantities,
 * product, machine, date, shift and ideal cycle time with an authorised correction (D8 slice 4).
 */
function SavedRuns({ date, shift, products, machines, defectTypes, downtimeReasons, refreshKey }: {
  date: string;
  shift: string;
  products: Map<string, Product>;
  machines: Machine[];
  defectTypes: DefectType[];
  downtimeReasons: DowntimeReason[];
  refreshKey: unknown;
}) {
  const { can } = useAuth();
  const list = useFetch<Production[]>(date ? `/production?from=${date}&to=${date}` : null, (r) => r.productions, [refreshKey]);
  const [editing, setEditing] = useState<Production | null>(null);
  const [correcting, setCorrecting] = useState<Production | null>(null);
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  const rows = (list.data ?? []).filter((p) => p.recordedVia === 'run_entry' && p.shift === shift);
  if (!rows.length) return null;
  const productName = (p: Production) => (typeof p.productId === 'object' && p.productId ? p.productId.productName : products.get(String(p.productId ?? ''))?.productName ?? '—');
  return (
    <Panel title={`Saved runs · ${date} · ${shift} shift`} description="Saved runs can't be deleted. Times are edited with a reason; quantities, product, machine, date and shift are fixed with an authorised correction, which keeps the original." className="mt-5" bodyClassName="p-0">
      <div className="overflow-x-auto">
        <table className="w-full text-sm" id="saved-runs">
          <thead className="border-b text-left text-xs text-muted-foreground">
            <tr><th className="px-4 py-2 font-medium">Machine</th><th className="px-4 py-2 font-medium">Product</th><th className="px-4 py-2 text-right font-medium">Units</th><th className="px-4 py-2 text-right font-medium">Scrap / rework</th><th className="px-4 py-2 text-right font-medium">Run / down / change</th><th className="px-4 py-2 text-right font-medium">OEE</th><th className="px-4 py-2" /></tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((p) => (
              <tr key={p._id}>
                <td className="px-4 py-2 font-medium">{p.machineId}{p.correctedFromId && <span className="ml-1.5 rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">Corrected</span>}{p.operatorName ? <div className="text-xs font-normal text-muted-foreground">{p.operatorName}</div> : null}</td>
                <td className="px-4 py-2">{productName(p)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{num(p.totalUnitsProduced)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{num(p.scrapUnits)} / {num(p.reworkUnits)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{num(p.actualMachineRunTime)} / {num(p.totalDowntime)} / {num(p.changeoverTime)} min</td>
                <td className={cn('px-4 py-2 text-right font-semibold', oeeTone(p.oee))}>{pct(p.oee)}</td>
                <td className="px-4 py-2 text-right">
                  <div className="flex items-center justify-end gap-1">
                    <Lock className="h-3.5 w-3.5 text-muted-foreground" aria-label="Cannot be deleted" />
                    {can('production.edit') && <Button type="button" variant="outline" size="sm" onClick={() => setEditing(p)} aria-label={`Edit times of ${p.machineId} ${productName(p)}`}><Pencil className="mr-1 h-3.5 w-3.5" />Edit times</Button>}
                    {can('production.correct') && p.productEntryId && <Button type="button" variant="outline" size="sm" onClick={() => setCorrecting(p)} aria-label={`Correct ${p.machineId} ${productName(p)}`}><FilePenLine className="mr-1 h-3.5 w-3.5" />Correct</Button>}
                    {p.correctedFromId && <Button type="button" variant="ghost" size="sm" onClick={() => setHistoryOf(p._id)} aria-label={`Correction history of ${p.machineId} ${productName(p)}`}><History className="h-3.5 w-3.5" /></Button>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && (
        <EditTimesDialog run={editing} products={[...products.values()]} defectTypes={defectTypes} downtimeReasons={downtimeReasons} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload(); }} />
      )}
      {correcting && (
        <CorrectionDialog run={correcting} machines={machines} products={[...products.values()]} defectTypes={defectTypes} onClose={() => setCorrecting(null)} onCorrected={() => { setCorrecting(null); list.reload(); }} onListStale={() => list.reload()} />
      )}
      {historyOf && <CorrectionHistoryDialog productionId={historyOf} onClose={() => setHistoryOf(null)} />}
    </Panel>
  );
}

/** Production run → the editable machine-entry shape (lines keep their saved notes). */
function toEntryDraft(p: Production): Entry {
  return {
    ran: true,
    productId: typeof p.productId === 'object' && p.productId ? p.productId._id : String(p.productId ?? ''),
    operatorName: p.operatorName ?? '',
    availableMachineTime: p.availableMachineTime,
    plannedProductionTime: p.plannedProductionTime,
    totalDowntime: p.totalDowntime,
    changeoverTime: p.changeoverTime,
    idealCycleTime: p.idealCycleTime,
    totalUnitsProduced: p.totalUnitsProduced,
    scrapUnits: p.scrapUnits,
    reworkUnits: p.reworkUnits,
    defects: (p.defects ?? []).map((l) => ({ defectTypeId: l.defectTypeId, disposition: l.disposition, quantity: l.quantity })),
    downtimes: (p.downtimes ?? []).map((l) => ({ reasonId: l.reasonId, minutes: l.minutes, ...(l.note ? { note: l.note } : {}) })),
    changeovers: (p.changeovers ?? []).map((c) => ({ fromProductId: c.fromProductId, toProductId: c.toProductId, internalMinutes: c.internalMinutes, externalMinutes: c.externalMinutes, activities: c.activities })),
  };
}

/** Q6: operator, times and defect / stop / changeover lines change in place, with a mandatory reason; audited by the server. */
function EditTimesDialog({ run, products, defectTypes, downtimeReasons, onClose, onSaved }: {
  run: Production;
  products: Product[];
  defectTypes: DefectType[];
  downtimeReasons: DowntimeReason[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const [e, setE] = useState<Entry>(() => toEntryDraft(run));
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => setE(toEntryDraft(run)), [run]);
  const patch = (x: Partial<Entry>) => setE((prev) => ({ ...prev, ...x }));
  const field = (f: 'availableMachineTime' | 'plannedProductionTime' | 'totalDowntime' | 'changeoverTime', label: string) => (
    <Field label={label} error={errors[`edit.${f}`] ?? errors[f]} htmlFor={`edit-${f}`}>
      <NumberInput id={`edit-${f}`} value={e[f]} onChange={(val) => patch({ [f]: val })} suffix="min" integer aria-label={label} />
    </Field>
  );
  const submit = async () => {
    setMessage(null);
    const errs = validateMachineEntries({ productionDate: run.productionDate.slice(0, 10), shift: run.shift, entries: { edit: e } });
    delete errs.productionDate;
    if (!reason.trim()) errs.reason = 'Give the reason for the change';
    const clean = Object.fromEntries(Object.entries(errs).filter(([, x]) => x));
    setErrors(clean);
    if (Object.keys(clean).length) return;
    setSaving(true);
    try {
      await api.put(`/production/${run._id}`, {
        operatorName: e.operatorName.trim(),
        availableMachineTime: e.availableMachineTime,
        plannedProductionTime: e.plannedProductionTime,
        totalDowntime: e.totalDowntime,
        changeoverTime: e.changeoverTime ?? 0,
        defects: (e.defects ?? []).map((l) => ({ defectTypeId: l.defectTypeId, disposition: l.disposition, quantity: l.quantity })),
        downtimes: (e.downtimes ?? []).map((l) => ({ reasonId: l.reasonId, minutes: l.minutes, note: (l as { note?: string }).note })),
        changeovers: (e.changeovers ?? []).map((c) => ({
          fromProductId: c.fromProductId,
          toProductId: c.toProductId,
          internalMinutes: c.internalMinutes ?? 0,
          externalMinutes: c.externalMinutes ?? 0,
          totalMinutes: (c.internalMinutes ?? 0) + (c.externalMinutes ?? 0),
          activities: c.activities.map((a) => ({ description: a.description.trim(), minutes: a.minutes, kind: a.kind })),
        })),
        reason: reason.trim(),
      });
      toast({ title: 'Run times updated', description: 'The change and its reason are recorded in the audit log.' });
      onSaved();
    } catch (err) {
      setErrors(fieldErrors(err));
      setMessage(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit run times · {run.machineId}</DialogTitle>
          <DialogDescription>Operator, times and the defect, stop and changeover lines. Units, product, machine, date, shift and ideal cycle time are fixed with <em>Correct</em>, which keeps the original run. The reason and the before/after values are kept in the audit log.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Field label="Operator" htmlFor="edit-operator">
            <input id="edit-operator" className="flex h-10 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-sm" value={e.operatorName} onChange={(ev) => patch({ operatorName: ev.target.value })} />
          </Field>
          <FieldGrid cols={4}>
            {field('availableMachineTime', 'Available')}
            {field('plannedProductionTime', 'Planned production')}
            {field('totalDowntime', 'Breakdown / stops')}
            {field('changeoverTime', 'Mould / colour change')}
          </FieldGrid>
          {((e.changeoverTime ?? 0) > 0 || (e.changeovers ?? []).length > 0) && <ChangeLines entry={e} products={products} errors={errors} prefix="edit" onChange={(changeovers) => patch({ changeovers })} />}
          {downtimeReasons.some((x) => x.active) && <StopLines entry={e} reasons={downtimeReasons} errors={errors} prefix="edit" onChange={(downtimes) => patch({ downtimes })} />}
          {defectTypes.some((t) => t.active) && (e.scrapUnits ?? 0) + (e.reworkUnits ?? 0) > 0 && <DefectLines entry={e} types={defectTypes} errors={errors} prefix="edit" onChange={(defects) => patch({ defects })} />}
          <Field label="Reason for the change" required error={errors.reason} htmlFor="edit-reason">
            <textarea id="edit-reason" className="min-h-[70px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm" value={reason} maxLength={500} onChange={(ev) => setReason(ev.target.value)} placeholder="e.g. Stop log read wrongly at shift end" />
          </Field>
          {message && <p role="alert" className="text-sm font-medium text-destructive">{message}</p>}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="button" onClick={submit} disabled={saving} id="edit-save">{saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Save change</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
