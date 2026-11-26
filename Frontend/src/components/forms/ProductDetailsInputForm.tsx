import { useEffect, useMemo, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Box, Layers, Route, IndianRupee, Warehouse, ShieldCheck, Plus, Trash2, ArrowUp, ArrowDown, Cog, Hand, AlertTriangle } from 'lucide-react';
import { api } from '@/lib/api';
import { inrUnit, num } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useDraftForm } from '@/hooks/useDraftForm';
import { useFetch } from '@/hooks/useFetch';
import { Button } from '@/components/ui/button';
import { FormShell, FormSection } from '@/components/form/FormShell';
import { FieldGrid, TextField, TextAreaField, SelectField, NumberField, SwitchField, Computed, Combobox, NumberInput } from '@/components/form/fields';
import { useSubmit, sectionState, rules, collect } from '@/components/form/useSubmit';
import type { Machine, ManualJob, Material, Product } from '@/types';

type RawLine = { rawMaterialId: string; quantity: number | null };
type CompLine = { productId: string; quantity: number | null };
type Step = { type: 'machine' | 'manual'; refId: string; time: number | null };

type Values = {
  productId: string;
  productName: string;
  productCategory: string;
  productSKU: string;
  productVariant: string;
  productWeight: number | null;
  batchSize: number | null;
  rawMaterials: RawLine[];
  components: CompLine[];
  steps: Step[];
  laborCost: number | null;
  machineCost: number | null;
  overheadCost: number | null;
  profitMargin: number | null;
  sellingPrice: number | null;
  currentStock: number | null;
  minimumStockLevel: number | null;
  reorderPoint: number | null;
  leadTime: number | null;
  qualityCheckRequired: boolean;
  inspectionCriteria: string;
  defectTolerance: number | null;
};

const EMPTY: Values = {
  productId: '', productName: '', productCategory: '', productSKU: '', productVariant: '', productWeight: null, batchSize: null,
  rawMaterials: [], components: [], steps: [], laborCost: null, machineCost: null, overheadCost: null, profitMargin: 20, sellingPrice: null,
  currentStock: 0, minimumStockLevel: null, reorderPoint: null, leadTime: null, qualityCheckRequired: false, inspectionCriteria: '', defectTolerance: null,
};

const CATEGORIES = ['Preform', 'Closure / cap', 'Bottle', 'Jar', 'Container', 'Other'];

const validate = (v: Values) =>
  collect({
    productId: rules.required(v.productId, 'Product code'),
    productName: rules.required(v.productName, 'Product name'),
    productCategory: rules.required(v.productCategory, 'Category'),
    productSKU: rules.required(v.productSKU, 'SKU'),
    productWeight: rules.positive(v.productWeight, 'Weight'),
    batchSize: rules.positive(v.batchSize, 'Batch size'),
    rawMaterials:
      v.rawMaterials.length + v.components.length === 0
        ? 'Add at least one raw material or component'
        : v.rawMaterials.some((l) => !l.rawMaterialId || !(Number(l.quantity) > 0))
          ? 'Every material line needs a material and a quantity above 0'
          : new Set(v.rawMaterials.map((l) => l.rawMaterialId)).size !== v.rawMaterials.length ? 'A material is listed twice — combine the lines' : undefined,
    components: v.components.some((l) => !l.productId || !(Number(l.quantity) > 0)) ? 'Every component line needs a product and a quantity above 0' : undefined,
    steps: v.steps.some((s) => !s.refId || !(Number(s.time) > 0)) ? 'Every step needs a machine or job and a time above 0' : undefined,
    laborCost: rules.nonNegative(v.laborCost, 'Labour cost'),
    machineCost: rules.nonNegative(v.machineCost, 'Machine cost'),
    overheadCost: rules.nonNegative(v.overheadCost, 'Overhead'),
    profitMargin: rules.nonNegative(v.profitMargin, 'Target markup'),
    sellingPrice: rules.positive(v.sellingPrice, 'Selling price'),
    currentStock: rules.nonNegative(v.currentStock, 'Opening stock'),
    minimumStockLevel: rules.nonNegative(v.minimumStockLevel, 'Minimum stock'),
    reorderPoint: rules.nonNegative(v.reorderPoint, 'Reorder point') ??
      (Number(v.minimumStockLevel) > Number(v.reorderPoint) ? 'Reorder point should be at or above the minimum stock' : undefined),
    leadTime: rules.nonNegative(v.leadTime, 'Lead time'),
    defectTolerance: v.defectTolerance !== null && (v.defectTolerance < 0 || v.defectTolerance > 100) ? 'Enter a percentage between 0 and 100' : undefined,
  });

export function ProductDetailsInputForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const form = useDraftForm<Values>({ key: `product:${id ?? 'new'}`, initial: EMPTY, validate });
  const existing = useFetch<Product>(id ? `/product/${id}` : null, (r) => r.product);
  const raws = useFetch<Material[]>('/rawmaterial', (r) => r.rawMaterials);
  const products = useFetch<Product[]>('/product', (r) => r.products);
  const machines = useFetch<Machine[]>('/machine', (r) => r.machines);
  const jobs = useFetch<ManualJob[]>('/manualjob', (r) => r.jobs);

  useEffect(() => {
    const p = existing.data;
    if (!p) return;
    const refId = (x: unknown) => (typeof x === 'string' ? x : (x as { _id: string })?._id);
    const machineTime = Object.fromEntries((p.machines ?? []).map((m) => [m.machineId, m.cycleTime]));
    const jobTime = Object.fromEntries((p.manualJobs ?? []).map((j) => [refId(j.jobId), j.expectedTimePerUnit ?? null]));
    let steps: Step[] = (p.productionWorkflow ?? [])
      .slice()
      .sort((a, b) => a.order - b.order)
      .map((s) => ({ type: s.type, refId: s.refId, time: s.type === 'machine' ? machineTime[s.refId] ?? null : jobTime[s.refId] ?? null }));
    if (!steps.length) {
      steps = [
        ...(p.machines ?? []).map((m) => ({ type: 'machine' as const, refId: m.machineId, time: m.cycleTime })),
        ...(p.manualJobs ?? []).map((j) => ({ type: 'manual' as const, refId: refId(j.jobId), time: j.expectedTimePerUnit ?? null })),
      ];
    }
    form.hydrate({
      productId: p.productId, productName: p.productName, productCategory: p.productCategory, productSKU: p.productSKU, productVariant: p.productVariant ?? '',
      productWeight: p.productWeight, batchSize: p.batchSize,
      rawMaterials: (p.rawMaterials ?? []).map((l) => ({ rawMaterialId: l.rawMaterialId, quantity: l.quantity })),
      components: (p.components ?? []).map((c) => ({ productId: refId(c.productId), quantity: c.quantity })),
      steps,
      laborCost: p.laborCost, machineCost: p.machineCost, overheadCost: p.overheadCost, profitMargin: p.profitMargin, sellingPrice: p.sellingPrice,
      currentStock: p.currentStock, minimumStockLevel: p.minimumStockLevel, reorderPoint: p.reorderPoint, leadTime: p.leadTime,
      qualityCheckRequired: p.qualityCheckRequired, inspectionCriteria: p.inspectionCriteria ?? '', defectTolerance: p.defectTolerance ?? 0,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing.data]);

  const v = form.values;
  const rawByCode = useMemo(() => Object.fromEntries((raws.data ?? []).map((r) => [r.rawMaterialCode, r])), [raws.data]);
  const prodById = useMemo(() => Object.fromEntries((products.data ?? []).map((p) => [p._id, p])), [products.data]);
  const machineById = useMemo(() => Object.fromEntries((machines.data ?? []).map((m) => [m.machineId, m])), [machines.data]);
  const jobById = useMemo(() => Object.fromEntries((jobs.data ?? []).map((j) => [j._id, j])), [jobs.data]);

  // ---- Live costing (same formula as the server: services/productCost.js) ----
  const rawCost = v.rawMaterials.reduce((s, l) => s + (Number(l.quantity) || 0) * (rawByCode[l.rawMaterialId]?.pricePerUnit ?? 0), 0);
  const compCost = v.components.reduce((s, l) => s + (Number(l.quantity) || 0) * (prodById[l.productId]?.totalProductionCost ?? 0), 0);
  const materialCost = rawCost + compCost;
  const conversion = (v.laborCost ?? 0) + (v.machineCost ?? 0) + (v.overheadCost ?? 0);
  const productionCost = materialCost + conversion;
  const suggested = productionCost * (1 + (v.profitMargin ?? 0) / 100);
  const margin = v.sellingPrice ? ((v.sellingPrice - productionCost) / v.sellingPrice) * 100 : null;
  const machineSeconds = v.steps.filter((s) => s.type === 'machine').reduce((s, x) => s + (Number(x.time) || 0), 0);
  const manualSeconds = v.steps.filter((s) => s.type === 'manual').reduce((s, x) => s + (Number(x.time) || 0) * 60, 0);
  const slowestMachine = Math.max(0, ...v.steps.filter((s) => s.type === 'machine').map((s) => Number(s.time) || 0));

  // Weight check: material mass per unit vs the product's weight (only for Kg-measured materials + components).
  const kgPerUnit = v.rawMaterials.reduce((s, l) => s + (rawByCode[l.rawMaterialId]?.purchaseUOM === 'Kg' ? Number(l.quantity) || 0 : 0), 0);
  const compGrams = v.components.reduce((s, l) => s + (Number(l.quantity) || 0) * (prodById[l.productId]?.productWeight ?? 0), 0);
  const inputGrams = kgPerUnit * 1000 + compGrams;
  const weightGap = v.productWeight && inputGrams ? ((inputGrams - v.productWeight) / v.productWeight) * 100 : null;

  const setRaw = (i: number, patch: Partial<RawLine>) => form.set('rawMaterials', v.rawMaterials.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const setComp = (i: number, patch: Partial<CompLine>) => form.set('components', v.components.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const setStep = (i: number, patch: Partial<Step>) => form.set('steps', v.steps.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  const moveStep = (i: number, d: -1 | 1) => {
    const next = v.steps.slice();
    const [s] = next.splice(i, 1);
    next.splice(i + d, 0, s);
    form.set('steps', next);
  };

  const submit = useSubmit(form, {
    save: async (vals) => {
      const body = {
        productId: vals.productId, productName: vals.productName, productCategory: vals.productCategory, productSKU: vals.productSKU,
        productVariant: vals.productVariant, productWeight: vals.productWeight, batchSize: vals.batchSize,
        rawMaterials: vals.rawMaterials, components: vals.components,
        machines: vals.steps.filter((s) => s.type === 'machine').map((s) => ({ machineId: s.refId, cycleTime: s.time })),
        manualJobs: vals.steps.filter((s) => s.type === 'manual').map((s) => ({ jobId: s.refId, expectedTimePerUnit: s.time })),
        productionWorkflow: vals.steps.map((s, i) => ({
          type: s.type, refId: s.refId, order: i + 1,
          stepName: s.type === 'machine' ? machineById[s.refId]?.machineName : jobById[s.refId]?.jobName,
        })),
        laborCost: vals.laborCost, machineCost: vals.machineCost, overheadCost: vals.overheadCost, profitMargin: vals.profitMargin, sellingPrice: vals.sellingPrice,
        ...(id ? {} : { currentStock: vals.currentStock }),
        minimumStockLevel: vals.minimumStockLevel, reorderPoint: vals.reorderPoint, leadTime: vals.leadTime,
        qualityCheckRequired: vals.qualityCheckRequired, inspectionCriteria: vals.inspectionCriteria, defectTolerance: vals.defectTolerance,
      };
      return (id ? api.put(`/product/${id}`, body) : api.post('/product', body)).then((r) => r.data);
    },
    success: () => ({ title: id ? 'Product updated' : 'Product added', description: `${v.productName} — production cost ${inrUnit(productionCost)} per unit` }),
    onDone: () => navigate('/products'),
  });

  const rawOptions = (raws.data ?? []).map((r) => ({ value: r.rawMaterialCode, label: r.rawMaterialName, hint: `${r.rawMaterialCode} · ${inrUnit(r.pricePerUnit)}/${r.purchaseUOM}` }));
  const compOptions = (products.data ?? []).filter((p) => p._id !== id).map((p) => ({ value: p._id, label: p.productName, hint: `${p.productId} · cost ${inrUnit(p.totalProductionCost)}` }));
  const machineOptions = (machines.data ?? []).map((m) => ({ value: m.machineId, label: m.machineName, hint: `${m.machineId} · ideal ${m.idealCycleTime ?? '—'} s/unit` }));
  const jobOptions = (jobs.data ?? []).map((j) => ({ value: j._id, label: j.jobName, hint: `${j.department} · ${j.expectedTimePerUnit} min/unit` }));

  return (
    <FormShell
      title={id ? 'Edit product' : 'Add product'}
      description="Preforms, caps and bottles. The bill of materials drives stock consumption in daily production, and its cost flows into margins."
      icon={Box}
      loading={!!id && existing.loading}
      draft={form}
      onSubmit={submit}
      submitLabel={id ? 'Save changes' : 'Add product'}
      cancelTo="/products"
      sections={[
        { id: 'details', title: 'Product', ...sectionState(form, ['productId', 'productName', 'productCategory', 'productSKU', 'productWeight', 'batchSize']) },
        { id: 'bom', title: 'Bill of materials', complete: v.rawMaterials.length + v.components.length > 0 && !form.errors.rawMaterials && !form.errors.components, hasError: !!(form.errors.rawMaterials || form.errors.components) },
        { id: 'route', title: 'Process route', complete: v.steps.length > 0 && !form.errors.steps, hasError: !!form.errors.steps },
        { id: 'costing', title: 'Costing & price', ...sectionState(form, ['laborCost', 'machineCost', 'overheadCost', 'profitMargin', 'sellingPrice']) },
        { id: 'inventory', title: 'Inventory', ...sectionState(form, ['minimumStockLevel', 'reorderPoint', 'leadTime'], ['currentStock', 'minimumStockLevel', 'reorderPoint', 'leadTime']) },
        { id: 'quality', title: 'Quality', ...sectionState(form, [], ['defectTolerance']) },
      ]}
      aside={
        <div className="space-y-2.5 rounded-lg border bg-card p-3 text-sm">
          <div className="text-xs text-muted-foreground">Cost per unit</div>
          <Row label="Materials" value={inrUnit(materialCost)} />
          <Row label="Labour + machine + overhead" value={inrUnit(conversion)} />
          <div className="border-t pt-2">
            <Row label="Production cost" value={<span className="figure text-lg">{inrUnit(productionCost)}</span>} />
          </div>
          <Row label="Selling price" value={inrUnit(v.sellingPrice ?? 0)} />
          <Row
            label="Margin on price"
            value={<span className={cn('font-semibold', margin === null ? '' : margin < 0 ? 'text-destructive' : margin < 10 ? 'text-warning' : 'text-success')}>{margin === null ? '—' : `${margin.toFixed(1)}%`}</span>}
          />
        </div>
      }
    >
      <FormSection id="details" title="Product" icon={Box}>
        <FieldGrid cols={3}>
          <TextField form={form} name="productId" label="Product code" required uppercase autoFocus placeholder="PF-25-CLR" disabled={!!id} />
          <TextField form={form} name="productName" label="Product name" required className="sm:col-span-2" placeholder="Preform 25 g PCO 1881 — clear" />
          <SelectField form={form} name="productCategory" label="Category" required options={CATEGORIES} />
          <TextField form={form} name="productSKU" label="SKU" required uppercase placeholder="NX-PF25-1881-C" />
          <TextField form={form} name="productVariant" label="Variant" placeholder="28 mm neck, clear" />
          <NumberField form={form} name="productWeight" label="Unit weight" required suffix="g" />
          <NumberField form={form} name="batchSize" label="Standard batch size" required suffix="units" integer hint="Typical production run" />
        </FieldGrid>
      </FormSection>

      <FormSection
        id="bom"
        title="Bill of materials"
        description="What one finished unit consumes. Quantities are per unit, in each material's unit of measure."
        icon={Layers}
      >
        <div className="space-y-5">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-sm font-medium">Raw materials</h3>
              <Button type="button" size="sm" variant="outline" onClick={() => form.set('rawMaterials', [...v.rawMaterials, { rawMaterialId: '', quantity: null }])}>
                <Plus className="mr-1 h-4 w-4" /> Add material
              </Button>
            </div>
            {v.rawMaterials.length === 0 ? (
              <p className="text-sm text-muted-foreground">No raw materials. Bottles may only use components (preform + cap).</p>
            ) : (
              <div className="space-y-2">
                {v.rawMaterials.map((l, i) => {
                  const m = rawByCode[l.rawMaterialId];
                  return (
                    <div key={i} className="grid gap-2 rounded-md border p-2 sm:grid-cols-[1fr_170px_110px_36px] sm:items-center sm:border-0 sm:p-0">
                      <Combobox value={l.rawMaterialId} onChange={(val) => setRaw(i, { rawMaterialId: val })} options={rawOptions} placeholder="Choose raw material" />
                      <NumberInput value={l.quantity} onChange={(val) => setRaw(i, { quantity: val })} suffix={m ? `${m.purchaseUOM}/unit` : 'per unit'} aria-label="Quantity per unit" />
                      <span className="text-right text-sm tabular-nums text-muted-foreground">{inrUnit((Number(l.quantity) || 0) * (m?.pricePerUnit ?? 0))}</span>
                      <Button type="button" variant="ghost" size="icon" aria-label="Remove material" onClick={() => form.set('rawMaterials', v.rawMaterials.filter((_, j) => j !== i))}>
                        <Trash2 className="h-4 w-4 text-muted-foreground" />
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
            {form.errors.rawMaterials && <p className="mt-2 text-xs font-medium text-destructive" data-field-error="true">{form.errors.rawMaterials}</p>}
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-medium">Components</h3>
                <p className="text-xs text-muted-foreground">Products made in-house that go into this one, e.g. 1 preform + 1 cap per bottle.</p>
              </div>
              <Button type="button" size="sm" variant="outline" onClick={() => form.set('components', [...v.components, { productId: '', quantity: 1 }])}>
                <Plus className="mr-1 h-4 w-4" /> Add component
              </Button>
            </div>
            {v.components.length > 0 && (
              <div className="space-y-2">
                {v.components.map((l, i) => (
                  <div key={i} className="grid gap-2 rounded-md border p-2 sm:grid-cols-[1fr_170px_110px_36px] sm:items-center sm:border-0 sm:p-0">
                    <Combobox value={l.productId} onChange={(val) => setComp(i, { productId: val })} options={compOptions} placeholder="Choose product" />
                    <NumberInput value={l.quantity} onChange={(val) => setComp(i, { quantity: val })} suffix="per unit" aria-label="Component quantity" />
                    <span className="text-right text-sm tabular-nums text-muted-foreground">{inrUnit((Number(l.quantity) || 0) * (prodById[l.productId]?.totalProductionCost ?? 0))}</span>
                    <Button type="button" variant="ghost" size="icon" aria-label="Remove component" onClick={() => form.set('components', v.components.filter((_, j) => j !== i))}>
                      <Trash2 className="h-4 w-4 text-muted-foreground" />
                    </Button>
                  </div>
                ))}
              </div>
            )}
            {form.errors.components && <p className="mt-2 text-xs font-medium text-destructive" data-field-error="true">{form.errors.components}</p>}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Computed label="Material cost per unit" value={inrUnit(materialCost)} formula="Σ quantity × material price + Σ component × component cost" />
            <Computed
              label="Weight check"
              tone={weightGap === null ? 'default' : Math.abs(weightGap) > 15 ? 'bad' : weightGap < -0.5 ? 'warn' : 'good'}
              value={weightGap === null ? '—' : `${num(inputGrams, 2)} g in · ${num(v.productWeight ?? 0, 2)} g out`}
              formula={
                weightGap === null
                  ? 'Compares material going in with the unit weight'
                  : Math.abs(weightGap) > 15
                    ? `${weightGap > 0 ? '+' : ''}${weightGap.toFixed(1)}% — check units: quantities are per unit in Kg (25 g = 0.025)`
                    : `${weightGap > 0 ? '+' : ''}${weightGap.toFixed(1)}% process allowance`
              }
            />
          </div>
        </div>
      </FormSection>

      <FormSection
        id="route"
        title="Process route"
        description="The steps in order. Machine time is seconds per unit; manual time is minutes per unit."
        icon={Route}
        actions={
          <div className="flex gap-2">
            <Button type="button" size="sm" variant="outline" onClick={() => form.set('steps', [...v.steps, { type: 'machine', refId: '', time: null }])}>
              <Cog className="mr-1 h-4 w-4" /> Machine
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => form.set('steps', [...v.steps, { type: 'manual', refId: '', time: null }])}>
              <Hand className="mr-1 h-4 w-4" /> Manual job
            </Button>
          </div>
        }
      >
        {v.steps.length === 0 ? (
          <p className="text-sm text-muted-foreground">No steps yet. Add the machine that makes this product, then any manual steps after it.</p>
        ) : (
          <ol className="space-y-2">
            {v.steps.map((s, i) => (
              <li key={i} className="grid gap-2 rounded-md border bg-muted/20 p-2 sm:grid-cols-[28px_1fr_170px_auto] sm:items-center">
                <span className="figure flex h-7 w-7 items-center justify-center rounded-full bg-primary text-sm text-primary-foreground">{i + 1}</span>
                <Combobox
                  value={s.refId}
                  onChange={(val) => {
                    const def = s.type === 'machine' ? machineById[val]?.idealCycleTime : jobById[val]?.expectedTimePerUnit;
                    setStep(i, { refId: val, time: s.time ?? def ?? null });
                  }}
                  options={s.type === 'machine' ? machineOptions : jobOptions}
                  placeholder={s.type === 'machine' ? 'Choose machine' : 'Choose manual job'}
                />
                <NumberInput value={s.time} onChange={(val) => setStep(i, { time: val })} suffix={s.type === 'machine' ? 'sec/unit' : 'min/unit'} aria-label="Time per unit" />
                <div className="flex items-center justify-end gap-0.5">
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-8" disabled={i === 0} onClick={() => moveStep(i, -1)} aria-label="Move up"><ArrowUp className="h-4 w-4" /></Button>
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-8" disabled={i === v.steps.length - 1} onClick={() => moveStep(i, 1)} aria-label="Move down"><ArrowDown className="h-4 w-4" /></Button>
                  <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={() => form.set('steps', v.steps.filter((_, j) => j !== i))} aria-label="Remove step"><Trash2 className="h-4 w-4 text-muted-foreground" /></Button>
                </div>
              </li>
            ))}
          </ol>
        )}
        {form.errors.steps && <p className="mt-2 text-xs font-medium text-destructive" data-field-error="true">{form.errors.steps}</p>}
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <Computed label="Machine time" value={`${num(machineSeconds, 3)} s/unit`} />
          <Computed label="Total cycle time" value={`${num(machineSeconds + manualSeconds, 3)} s/unit`} formula="machine seconds + manual minutes × 60" />
          <Computed label="Line output (slowest machine)" value={slowestMachine ? `${num(3600 / slowestMachine)} / hr` : '—'} formula="3,600 ÷ slowest machine seconds" />
        </div>
      </FormSection>

      <FormSection id="costing" title="Costing & price" description="Per-unit conversion costs on top of materials." icon={IndianRupee}>
        <FieldGrid cols={3}>
          <NumberField form={form} name="laborCost" label="Labour" required prefix="₹" suffix="/ unit" />
          <NumberField form={form} name="machineCost" label="Machine & energy" required prefix="₹" suffix="/ unit" />
          <NumberField form={form} name="overheadCost" label="Overhead" required prefix="₹" suffix="/ unit" />
          <Computed label="Production cost" value={inrUnit(productionCost)} formula="materials + labour + machine + overhead" />
          <NumberField form={form} name="profitMargin" label="Target markup" required suffix="%" hint="Markup on cost" />
          <Computed label="Suggested price" value={inrUnit(suggested)} formula="production cost × (1 + markup)" />
          <NumberField form={form} name="sellingPrice" label="List selling price" required prefix="₹" suffix="/ unit" hint="Ex-GST, default price on new orders" />
          <Computed
            label="Margin on list price"
            tone={margin === null ? 'default' : margin < 0 ? 'bad' : margin < 10 ? 'warn' : 'good'}
            value={margin === null ? '—' : `${margin.toFixed(1)}% · ${inrUnit((v.sellingPrice ?? 0) - productionCost)} / unit`}
            formula="(price − cost) ÷ price"
          />
          {margin !== null && margin < 0 && (
            <p className="flex items-center gap-1.5 text-xs font-medium text-destructive sm:col-span-3">
              <AlertTriangle className="h-4 w-4" /> This price is below production cost — every unit sold loses money.
            </p>
          )}
        </FieldGrid>
      </FormSection>

      <FormSection id="inventory" title="Inventory" icon={Warehouse}>
        <FieldGrid cols={4}>
          <NumberField form={form} name="currentStock" label={id ? 'Current stock' : 'Opening stock'} suffix="units" integer disabled={!!id} hint={id ? 'Changes through production and dispatch; correct it with a count on the stock card' : undefined} />
          <NumberField form={form} name="minimumStockLevel" label="Minimum stock" required suffix="units" integer />
          <NumberField form={form} name="reorderPoint" label="Reorder point" required suffix="units" integer hint="Plan production at this level" />
          <NumberField form={form} name="leadTime" label="Lead time" required suffix="days" integer />
        </FieldGrid>
      </FormSection>

      <FormSection id="quality" title="Quality" icon={ShieldCheck}>
        <FieldGrid>
          <SwitchField form={form} name="qualityCheckRequired" label="Quality check required" hint="Inspect before stock is released" />
          <NumberField form={form} name="defectTolerance" label="Defect tolerance" suffix="%" />
          <TextAreaField form={form} name="inspectionCriteria" label="Inspection criteria" className="sm:col-span-2" rows={2} placeholder="Weight 25.0 ± 0.3 g; no haze; neck finish per PCO 1881 gauge" />
        </FieldGrid>
      </FormSection>
    </FormShell>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

export default ProductDetailsInputForm;
