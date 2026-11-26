import { useRecordingInfo } from '@/hooks/useRecordingMode';
import { UnifiedProductNotice } from '@/components/production/UnifiedNotice';
import { useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Layers, CalendarDays, Copy, FlaskConical, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { api } from '@/lib/api';
import { inr2, num, today } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useDraftForm, type Errors } from '@/hooks/useDraftForm';
import { useFetch } from '@/hooks/useFetch';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { FormShell, FormSection } from '@/components/form/FormShell';
import { Field, FieldGrid, NumberInput, PlainSelect, DateField } from '@/components/form/fields';
import { useSubmit } from '@/components/form/useSubmit';
import { SHIFTS, type Material, type Product, type Production } from '@/types';

type Row = { totalUnitsProduced: number | null; scrapUnits: number | null; reworkUnits: number | null };
type Values = {
  productionDate: string;
  shift: string;
  rows: Record<string, Row>;
  /** Actual total used per raw material code; empty = use the BOM estimate. */
  actual: Record<string, number | null>;
};

const blank: Row = { totalUnitsProduced: null, scrapUnits: null, reworkUnits: null };

const validate = (v: Values): Errors => {
  const e: Errors = {};
  if (!v.productionDate) e.productionDate = 'Choose the production date';
  else if (v.productionDate > today()) e.productionDate = 'Production date cannot be in the future';
  const filled = Object.entries(v.rows).filter(([, r]) => (r.totalUnitsProduced ?? 0) > 0);
  if (!filled.length) e.rows = 'Enter units produced for at least one product';
  for (const [id, r] of filled) {
    if ((r.scrapUnits ?? 0) > (r.totalUnitsProduced ?? 0)) e[`${id}.scrapUnits`] = 'More than produced';
    if ((r.reworkUnits ?? 0) > (r.totalUnitsProduced ?? 0) - (r.scrapUnits ?? 0)) e[`${id}.reworkUnits`] = 'More than good units';
  }
  for (const [code, val] of Object.entries(v.actual)) if (val !== null && val < 0) e[`actual.${code}`] = 'Cannot be negative';
  return e;
};

export function ProductProductionInputForm() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const products = useFetch<Product[]>('/product', (r) => r.products);
  const raws = useFetch<Material[]>('/rawmaterial', (r) => r.rawMaterials);
  const form = useDraftForm<Values>({ key: 'product-production:daily', initial: { productionDate: today(), shift: 'Day', rows: {}, actual: {} }, validate });
  const v = form.values;
  const machineEntries = useFetch<Production[]>(v.productionDate ? `/production?from=${v.productionDate}&to=${v.productionDate}` : null, (r) => r.productions);

  useEffect(() => {
    if (!products.data) return;
    const missing = products.data.filter((p) => !v.rows[p._id]);
    if (!missing.length) return;
    if (!form.restored) {
      // Fresh form: pre-fill rows without marking the form as edited.
      form.hydrate({ productionDate: today(), shift: 'Day', rows: Object.fromEntries(products.data.map((p) => [p._id, { ...blank }])), actual: {} });
      return;
    }
    form.setValues((prev) => ({ ...prev, rows: { ...prev.rows, ...Object.fromEntries(missing.map((p) => [p._id, { ...blank }])) } }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products.data]);

  const rawByCode = useMemo(() => Object.fromEntries((raws.data ?? []).map((r) => [r.rawMaterialCode, r])), [raws.data]);
  const prodById = useMemo(() => Object.fromEntries((products.data ?? []).map((p) => [p._id, p])), [products.data]);
  // Intermediates first (preforms, caps), then products that consume them (bottles).
  // D8 slice 7: in unified mode, machine-made products are recorded with the production run entry only.
  const recording = useRecordingInfo();
  const unified = recording?.mode === 'unified';
  const ordered = useMemo(() => {
    const machineMade = new Set(unified ? recording?.machineMadeProductIds : []);
    return (products.data ?? []).filter((p) => !machineMade.has(p._id)).sort((a, b) => (a.components?.length ?? 0) - (b.components?.length ?? 0));
  }, [products.data, unified, recording]);
  const listed = useMemo(() => new Set(ordered.map((p) => p._id)), [ordered]);
  const hiddenCount = (products.data?.length ?? 0) - ordered.length;

  // ---- Material and component requirements from the BOM ----
  const { estimate, perProduct, components } = useMemo(() => {
    const est: Record<string, number> = {};
    const per: Record<string, Record<string, number>> = {};
    const comp: Record<string, number> = {};
    for (const [pid, r] of Object.entries(v.rows)) {
      if (!listed.has(pid)) continue;
      const p = prodById[pid];
      const units = r.totalUnitsProduced ?? 0;
      if (!p || units <= 0) continue;
      per[pid] = {};
      for (const l of p.rawMaterials ?? []) {
        const q = l.quantity * units;
        per[pid][l.rawMaterialId] = q;
        est[l.rawMaterialId] = (est[l.rawMaterialId] ?? 0) + q;
      }
      for (const c of p.components ?? []) {
        const cid = typeof c.productId === 'string' ? c.productId : c.productId._id;
        comp[cid] = (comp[cid] ?? 0) + Math.ceil(c.quantity * units);
      }
    }
    return { estimate: est, perProduct: per, components: comp };
  }, [v.rows, prodById, listed]);

  const actualTotal = (code: string) => v.actual[code] ?? estimate[code] ?? 0;
  const materialRows = Object.keys(estimate).map((code) => {
    const m = rawByCode[code];
    const act = actualTotal(code);
    return { code, m, est: estimate[code], act, after: (m?.currentStockLevel ?? 0) - act, variance: estimate[code] ? ((act - estimate[code]) / estimate[code]) * 100 : 0 };
  });
  // Components produced today can be used today (e.g. preforms made and blown the same day).
  const componentRows = Object.entries(components).map(([cid, need]) => {
    const p = prodById[cid];
    const madeToday = Math.max((v.rows[cid]?.totalUnitsProduced ?? 0) - (v.rows[cid]?.scrapUnits ?? 0), 0);
    const available = (p?.currentStock ?? 0) + madeToday;
    return { cid, p, need, available, after: available - need };
  });
  const shortages = [...materialRows.filter((r) => r.after < -1e-6).map((r) => r.m?.rawMaterialName ?? r.code), ...componentRows.filter((r) => r.after < 0).map((r) => r.p?.productName ?? 'Component')];
  const materialValue = materialRows.reduce((s, r) => s + r.act * (r.m?.pricePerUnit ?? 0), 0);
  const filled = Object.entries(v.rows).filter(([pid, r]) => listed.has(pid) && (r.totalUnitsProduced ?? 0) > 0);
  const totalGood = filled.reduce((s, [, r]) => s + Math.max((r.totalUnitsProduced ?? 0) - (r.scrapUnits ?? 0), 0), 0);

  const setRow = (id: string, patch: Partial<Row>) => {
    form.setValues((prev) => ({ ...prev, rows: { ...prev.rows, [id]: { ...prev.rows[id], ...patch } } }));
    const keys = Object.keys(patch).map((f) => `${id}.${f}`).concat('rows');
    if (keys.some((k) => form.errors[k])) form.setErrors({ ...form.errors, ...Object.fromEntries(keys.map((k) => [k, undefined])) });
  };

  const copyFromMachines = () => {
    const entries = (machineEntries.data ?? []).filter((e) => e.shift === v.shift);
    if (!entries.length) {
      toast({ title: 'No machine entries for this shift', description: 'Record the machine daily entry first, or type the figures here.' });
      return;
    }
    const sums: Record<string, Row> = {};
    for (const e of entries) {
      const pid = typeof e.productId === 'string' ? e.productId : e.productId?._id;
      if (!pid) continue;
      const s = (sums[pid] ||= { totalUnitsProduced: 0, scrapUnits: 0, reworkUnits: 0 });
      s.totalUnitsProduced! += e.totalUnitsProduced;
      s.scrapUnits! += e.scrapUnits;
      s.reworkUnits! += e.reworkUnits ?? 0;
    }
    form.setValues((prev) => ({ ...prev, rows: { ...prev.rows, ...sums } }));
    toast({ title: `Copied from ${entries.length} machine entr${entries.length === 1 ? 'y' : 'ies'}`, description: 'Check the figures, then save.' });
  };

  const submit = useSubmit(form, {
    save: async (vals) =>
      api.post('/productproduction/batch', {
        // Intermediates first so bottles can use preforms and caps made in the same entry.
        entries: ordered
          .map((p) => [p._id, vals.rows[p._id]] as const)
          .filter(([, r]) => (r?.totalUnitsProduced ?? 0) > 0)
          .map(([productId, r]) => ({
            productId,
            productionDate: vals.productionDate,
            shift: vals.shift,
            totalUnitsProduced: r.totalUnitsProduced,
            scrapUnits: r.scrapUnits ?? 0,
            reworkUnits: r.reworkUnits ?? 0,
            // Split each material's actual total across products in proportion to their BOM estimate.
            actualMaterialUsed: Object.fromEntries(
              Object.entries(perProduct[productId] ?? {}).map(([code, est]) => [code, estimate[code] ? Math.round(((est / estimate[code]) * actualTotal(code)) * 10000) / 10000 : est])
            ),
          })),
      }).then((r) => r.data as { message: string }),
    success: (r) => ({ title: r.message, description: `${num(totalGood)} good units added to stock · ${inr2(materialValue)} of material consumed` }),
    onDone: () => navigate('/production'),
  });

  const machineCount = (machineEntries.data ?? []).filter((e) => e.shift === v.shift).length;

  return (
    <FormShell
      title="Product daily entry"
      description="Units made per product. Saving adds good units to stock and consumes raw materials and components — all products together, or nothing if stock is short."
      icon={Layers}
      loading={products.loading || raws.loading || !recording}
      draft={form}
      onSubmit={submit}
      submitLabel="Save production"
      cancelTo="/production"
      headerActions={
        unified ? undefined : (
          <Button type="button" variant="outline" onClick={copyFromMachines} disabled={machineEntries.loading}>
            <Copy className="mr-2 h-4 w-4" /> Copy from machine entry{machineCount ? ` (${machineCount})` : ''}
          </Button>
        )
      }
      sections={[
        { id: 'shift', title: 'Date & shift', complete: !!v.productionDate, hasError: !!form.errors.productionDate },
        { id: 'output', title: 'Output by product', complete: filled.length > 0, hasError: !!form.errors.rows || Object.keys(form.errors).some((k) => /\.(scrap|rework)Units$/.test(k) && form.errors[k]) },
        { id: 'materials', title: 'Material consumption', complete: materialRows.length > 0 && !shortages.length, hasError: shortages.length > 0 },
      ]}
      aside={
        <div className="space-y-2 rounded-lg border bg-card p-3 text-sm">
          <div className="text-xs text-muted-foreground">This entry</div>
          <div className="figure text-2xl">{num(totalGood)} <span className="text-sm font-normal text-muted-foreground">good units</span></div>
          <div className="text-xs text-muted-foreground">{filled.length} product{filled.length === 1 ? '' : 's'} · {inr2(materialValue)} material</div>
          {shortages.length > 0 ? (
            <div className="flex items-start gap-1.5 text-xs font-medium text-destructive"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Short: {shortages.join(', ')}</div>
          ) : filled.length > 0 ? (
            <div className="flex items-center gap-1.5 text-xs text-success"><CheckCircle2 className="h-3.5 w-3.5" /> Enough stock for everything</div>
          ) : null}
        </div>
      }
    >
      {unified && <UnifiedProductNotice hidden={hiddenCount} />}
      <FormSection id="shift" title="Date & shift" icon={CalendarDays}>
        <FieldGrid>
          <DateField form={form} name="productionDate" label="Production date" required max={today()} />
          <Field label="Shift" required>
            <PlainSelect value={v.shift} onChange={(s) => form.set('shift', s)} options={[...SHIFTS]} />
          </Field>
        </FieldGrid>
      </FormSection>

      <FormSection id="output" title="Output by product" description="Leave a product blank if it wasn't made. Good units = produced − scrap." icon={Layers}>
        <div className="scrollbar-thin -mx-5 overflow-x-auto px-5">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground">
                <th className="pb-2 font-medium">Product</th>
                <th className="w-36 pb-2 font-medium">Produced</th>
                <th className="w-32 pb-2 font-medium">Scrap</th>
                <th className="w-32 pb-2 font-medium">Reworked</th>
                <th className="w-28 pb-2 text-right font-medium">Good</th>
              </tr>
            </thead>
            <tbody>
              {ordered.map((p) => {
                const r = v.rows[p._id] ?? blank;
                const good = Math.max((r.totalUnitsProduced ?? 0) - (r.scrapUnits ?? 0), 0);
                const scrapPct = r.totalUnitsProduced ? ((r.scrapUnits ?? 0) / r.totalUnitsProduced) * 100 : 0;
                return (
                  <tr key={p._id} className="border-t">
                    <td className="py-2 pr-3">
                      <div className="font-medium">{p.productName}</div>
                      <div className="text-xs text-muted-foreground">{p.productId} · {num(p.currentStock)} in stock</div>
                    </td>
                    <td className="py-2 pr-2">
                      <NumberInput value={r.totalUnitsProduced} onChange={(val) => setRow(p._id, { totalUnitsProduced: val })} integer aria-label={`${p.productName} produced`} />
                    </td>
                    <td className="py-2 pr-2" data-field-error={form.errors[`${p._id}.scrapUnits`] ? 'true' : undefined}>
                      <NumberInput value={r.scrapUnits} onChange={(val) => setRow(p._id, { scrapUnits: val })} integer invalid={!!form.errors[`${p._id}.scrapUnits`]} aria-label={`${p.productName} scrap`} />
                      {form.errors[`${p._id}.scrapUnits`] && <div className="mt-0.5 text-[11px] text-destructive">{form.errors[`${p._id}.scrapUnits`]}</div>}
                    </td>
                    <td className="py-2 pr-2" data-field-error={form.errors[`${p._id}.reworkUnits`] ? 'true' : undefined}>
                      <NumberInput value={r.reworkUnits} onChange={(val) => setRow(p._id, { reworkUnits: val })} integer invalid={!!form.errors[`${p._id}.reworkUnits`]} aria-label={`${p.productName} rework`} />
                      {form.errors[`${p._id}.reworkUnits`] && <div className="mt-0.5 text-[11px] text-destructive">{form.errors[`${p._id}.reworkUnits`]}</div>}
                    </td>
                    <td className="py-2 text-right">
                      <div className="figure text-base">{good ? num(good) : '—'}</div>
                      {scrapPct > 0 && <div className={cn('text-[11px]', scrapPct > (p.defectTolerance ?? 2) ? 'text-destructive' : 'text-muted-foreground')}>{scrapPct.toFixed(1)}% scrap</div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {form.errors.rows && <p className="mt-3 text-xs font-medium text-destructive" data-field-error="true">{form.errors.rows}</p>}
      </FormSection>

      <FormSection
        id="materials"
        title="Material consumption"
        description="Estimated from each product's bill of materials (scrap consumes material too). Enter the actual quantity if it differs."
        icon={FlaskConical}
      >
        {materialRows.length === 0 && componentRows.length === 0 ? (
          <p className="text-sm text-muted-foreground">Enter units produced above to see the materials this will use.</p>
        ) : (
          <div className="space-y-5">
            {materialRows.length > 0 && (
              <div className="scrollbar-thin -mx-5 overflow-x-auto px-5">
                <table className="w-full min-w-[620px] text-sm">
                  <thead>
                    <tr className="text-left text-xs text-muted-foreground">
                      <th className="pb-2 font-medium">Raw material</th>
                      <th className="pb-2 text-right font-medium">Estimated</th>
                      <th className="w-40 pb-2 font-medium">Actual used</th>
                      <th className="pb-2 text-right font-medium">In stock</th>
                      <th className="pb-2 text-right font-medium">After</th>
                    </tr>
                  </thead>
                  <tbody>
                    {materialRows.map((r) => (
                      <tr key={r.code} className="border-t">
                        <td className="py-2 pr-3">
                          <div className="font-medium">{r.m?.rawMaterialName ?? r.code}</div>
                          <div className="text-xs text-muted-foreground">{r.code}</div>
                        </td>
                        <td className="py-2 text-right tabular-nums">{num(r.est, 2)} {r.m?.purchaseUOM}</td>
                        <td className="py-2 pl-3 pr-2">
                          <NumberInput
                            value={v.actual[r.code] ?? null}
                            placeholder={num(r.est, 2)}
                            onChange={(val) => form.setValues((prev) => ({ ...prev, actual: { ...prev.actual, [r.code]: val } }))}
                            aria-label={`${r.code} actual used`}
                          />
                          {Math.abs(r.variance) >= 0.5 && v.actual[r.code] !== null && v.actual[r.code] !== undefined && (
                            <div className={cn('mt-0.5 text-[11px]', r.variance > 3 ? 'text-destructive' : 'text-muted-foreground')}>{r.variance > 0 ? '+' : ''}{r.variance.toFixed(1)}% vs BOM</div>
                          )}
                        </td>
                        <td className="py-2 text-right tabular-nums text-muted-foreground">{num(r.m?.currentStockLevel ?? 0, 2)}</td>
                        <td className={cn('py-2 text-right font-medium tabular-nums', r.after < 0 ? 'text-destructive' : r.m && r.after <= r.m.reorderPoint ? 'text-warning' : '')}>
                          {num(r.after, 2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {componentRows.length > 0 && (
              <div>
                <h3 className="mb-2 text-sm font-medium">Components used</h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  {componentRows.map((r) => (
                    <div key={r.cid} className={cn('rounded-md border px-3 py-2 text-sm', r.after < 0 && 'border-destructive/50 bg-destructive/5')}>
                      <div className="font-medium">{r.p?.productName}</div>
                      <div className="text-xs text-muted-foreground">
                        Needs {num(r.need)} · available {num(r.available)} (incl. today's output) ·{' '}
                        <span className={cn('font-medium', r.after < 0 ? 'text-destructive' : 'text-foreground')}>{num(r.after)} left</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </FormSection>
    </FormShell>
  );
}

export default ProductProductionInputForm;
