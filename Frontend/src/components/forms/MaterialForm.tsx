import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Archive, Package, ShoppingCart, Warehouse, ShieldCheck, Plus, Trash2 } from 'lucide-react';
import { api } from '@/lib/api';
import { inr2, num } from '@/lib/format';
import { useDraftForm } from '@/hooks/useDraftForm';
import { useFetch } from '@/hooks/useFetch';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/common/ui';
import { FormShell, FormSection } from '@/components/form/FormShell';
import { FieldGrid, TextField, TextAreaField, SelectField, NumberField, SwitchField, TagField, Computed, Combobox, NumberInput } from '@/components/form/fields';
import { useSubmit, sectionState, rules, collect } from '@/components/form/useSubmit';
import { UOMS, type Material, type Product, type Supplier } from '@/types';

type Mapping = { productId: string; unitsPerPackage: number | null };
type Values = {
  rawMaterialName: string;
  rawMaterialCode: string;
  category: string;
  preferredSuppliers: string[];
  supplierPartNumber: string;
  purchaseUOM: string;
  leadTime: number | null;
  minimumOrderQuantity: number | null;
  pricePerUnit: number | null;
  lastPurchasePrice: number | null;
  stockLocation: string;
  currentStockLevel: number | null;
  reorderPoint: number | null;
  safetyStockLevel: number | null;
  shelfLife: string;
  storageConditions: string;
  scrapWastageRate: number | null;
  qualityStandards: string[];
  testingRequirements: boolean;
  msds: string;
  productsUsedFor: Mapping[];
};

const EMPTY: Values = {
  rawMaterialName: '', rawMaterialCode: '', category: '', preferredSuppliers: [], supplierPartNumber: '', purchaseUOM: '',
  leadTime: null, minimumOrderQuantity: null, pricePerUnit: null, lastPurchasePrice: null, stockLocation: '', currentStockLevel: null,
  reorderPoint: null, safetyStockLevel: null, shelfLife: '', storageConditions: '', scrapWastageRate: null, qualityStandards: [],
  testingRequirements: false, msds: '', productsUsedFor: [],
};

const makeValidate = (packaging: boolean) => (v: Values) =>
  collect({
    rawMaterialName: rules.required(v.rawMaterialName, 'Material name'),
    rawMaterialCode: rules.required(v.rawMaterialCode, 'Material code'),
    category: rules.required(v.category, 'Category'),
    purchaseUOM: rules.required(v.purchaseUOM, 'Unit of measure'),
    leadTime: rules.nonNegative(v.leadTime, 'Lead time'),
    minimumOrderQuantity: rules.nonNegative(v.minimumOrderQuantity, 'Minimum order quantity'),
    pricePerUnit: rules.positive(v.pricePerUnit, 'Price per unit'),
    lastPurchasePrice: rules.optionalNonNegative(v.lastPurchasePrice, 'Last purchase price'),
    currentStockLevel: rules.nonNegative(v.currentStockLevel, 'Current stock'),
    reorderPoint: rules.nonNegative(v.reorderPoint, 'Reorder point') ??
      (Number(v.safetyStockLevel) > Number(v.reorderPoint) ? 'Reorder point should be at or above the safety stock' : undefined),
    safetyStockLevel: rules.nonNegative(v.safetyStockLevel, 'Safety stock'),
    scrapWastageRate: v.scrapWastageRate !== null && (v.scrapWastageRate < 0 || v.scrapWastageRate > 100) ? 'Enter a percentage between 0 and 100' : undefined,
    productsUsedFor: packaging && v.productsUsedFor.some((m) => !m.productId || !(Number(m.unitsPerPackage) >= 1))
      ? 'Choose a product and how many units fit in one package on every line'
      : undefined,
  });

const RAW_CATEGORIES = ['Polymer resin', 'Colourant', 'Additive', 'Regrind', 'Other'];
const PACK_CATEGORIES = ['Corrugated carton', 'Poly bag', 'Stretch film', 'Label', 'Pallet', 'Other'];

export function MaterialForm({ kind }: { kind: 'raw' | 'packaging' }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const packaging = kind === 'packaging';
  const endpoint = packaging ? '/packaging-materials' : '/rawmaterial';
  const listPath = packaging ? '/packaging' : '/rawmaterial';
  const noun = packaging ? 'packaging material' : 'raw material';

  const form = useDraftForm<Values>({ key: `${kind}-material:${id ?? 'new'}`, initial: EMPTY, validate: makeValidate(packaging) });
  const existing = useFetch<Material>(id ? `${endpoint}/${id}` : null, (r) => r.rawMaterial ?? r.material);
  const suppliers = useFetch<Supplier[]>('/suppliers', (r) => r.suppliers);
  const products = useFetch<Product[]>(packaging ? '/product' : null, (r) => r.products);

  useEffect(() => {
    const m = existing.data;
    if (!m) return;
    form.hydrate({
      rawMaterialName: m.rawMaterialName, rawMaterialCode: m.rawMaterialCode, category: m.category, preferredSuppliers: m.preferredSuppliers ?? [],
      supplierPartNumber: m.supplierPartNumber ?? '', purchaseUOM: m.purchaseUOM, leadTime: m.leadTime, minimumOrderQuantity: m.minimumOrderQuantity,
      pricePerUnit: m.pricePerUnit, lastPurchasePrice: m.lastPurchasePrice ?? null, stockLocation: m.stockLocation ?? '', currentStockLevel: m.currentStockLevel,
      reorderPoint: m.reorderPoint ?? 0, safetyStockLevel: m.safetyStockLevel ?? 0, shelfLife: m.shelfLife ?? '', storageConditions: m.storageConditions ?? '',
      scrapWastageRate: m.scrapWastageRate ?? 0, qualityStandards: m.qualityStandards ?? [], testingRequirements: !!m.testingRequirements, msds: m.msds ?? '',
      productsUsedFor: (m.productsUsedFor ?? []).map((p) => ({ productId: typeof p.productId === 'string' ? p.productId : p.productId?._id, unitsPerPackage: p.unitsPerPackage })),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing.data]);

  const v = form.values;
  const stockValue = (Number(v.currentStockLevel) || 0) * (Number(v.pricePerUnit) || 0);
  const status = v.currentStockLevel === null ? null : Number(v.currentStockLevel) <= Number(v.safetyStockLevel || 0) ? 'Critical' : Number(v.currentStockLevel) <= Number(v.reorderPoint || 0) ? 'Reorder' : 'Healthy';
  const uom = v.purchaseUOM || 'unit';
  const lines = v.productsUsedFor;
  const setLine = (i: number, patch: Partial<Mapping>) => form.set('productsUsedFor', lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const submit = useSubmit(form, {
    save: async (vals) => {
      const body: Record<string, unknown> = { ...vals };
      if (!packaging) delete body.productsUsedFor;
      if (id) delete body.currentStockLevel; // the API refuses stock changes on edit (A8): stock card count
      return (id ? api.put(`${endpoint}/${id}`, body) : api.post(endpoint, body)).then((r) => r.data);
    },
    success: () => ({ title: id ? `${packaging ? 'Packaging material' : 'Raw material'} updated` : `${packaging ? 'Packaging material' : 'Raw material'} added`, description: `${v.rawMaterialName} (${v.rawMaterialCode})` }),
    onDone: () => navigate(listPath),
  });

  const sections = [
    { id: 'details', title: 'Material', ...sectionState(form, ['rawMaterialName', 'rawMaterialCode', 'category', 'purchaseUOM']) },
    { id: 'procurement', title: 'Procurement & price', ...sectionState(form, ['leadTime', 'minimumOrderQuantity', 'pricePerUnit']) },
    { id: 'stock', title: 'Stock levels', ...sectionState(form, ['currentStockLevel', 'reorderPoint', 'safetyStockLevel']) },
    ...(packaging ? [{ id: 'mapping', title: 'Products packed', complete: lines.length > 0 && !form.errors.productsUsedFor, hasError: !!form.errors.productsUsedFor }] : []),
    { id: 'quality', title: 'Quality & storage', ...sectionState(form, []) },
  ];

  return (
    <FormShell
      title={id ? `Edit ${noun}` : `Add ${noun}`}
      description={packaging
        ? 'Cartons, bags and film used to dispatch finished goods. Map each one to the products it packs so dispatches consume it automatically.'
        : 'Resins, masterbatches and additives. Prices here drive every product cost that uses this material.'}
      icon={packaging ? Package : Archive}
      loading={!!id && existing.loading}
      draft={form}
      onSubmit={submit}
      submitLabel={id ? 'Save changes' : `Add ${noun}`}
      cancelTo={listPath}
      sections={sections}
      aside={
        <div className="space-y-2 rounded-lg border bg-card p-3">
          <div className="text-xs text-muted-foreground">Stock value</div>
          <div className="figure text-2xl">{inr2(stockValue)}</div>
          <div className="text-xs text-muted-foreground">{num(v.currentStockLevel ?? 0, 2)} {uom} × {inr2(v.pricePerUnit ?? 0)}</div>
          {status && <StatusBadge status={status} />}
        </div>
      }
    >
      <FormSection id="details" title="Material" icon={packaging ? Package : Archive}>
        <FieldGrid>
          <TextField form={form} name="rawMaterialName" label="Material name" required autoFocus placeholder={packaging ? 'e.g. Preform carton, 5-ply (2,000 pcs)' : 'e.g. PET Resin — bottle grade (IV 0.80)'} />
          <TextField form={form} name="rawMaterialCode" label="Material code" required uppercase placeholder={packaging ? 'PK-CTN-PF' : 'RM-PET-001'} hint={id ? 'Products refer to this code' : 'Unique — used in product BOMs and stock intake'} disabled={!!id} />
          <SelectField form={form} name="category" label="Category" required options={packaging ? PACK_CATEGORIES : RAW_CATEGORIES} />
          <SelectField form={form} name="purchaseUOM" label="Unit of measure" required options={[...UOMS]} hint="All quantities and prices for this material use this unit" />
        </FieldGrid>
      </FormSection>

      <FormSection id="procurement" title="Procurement & price" icon={ShoppingCart}>
        <FieldGrid cols={3}>
          <NumberField form={form} name="pricePerUnit" label="Standard price" required prefix="₹" suffix={`/ ${uom}`} hint="Used for product costing" />
          <NumberField form={form} name="lastPurchasePrice" label="Last purchase price" prefix="₹" suffix={`/ ${uom}`} hint="Updated automatically by stock intake" />
          <Computed
            label="Price change vs last purchase"
            value={v.lastPurchasePrice && v.pricePerUnit ? `${(((v.pricePerUnit - v.lastPurchasePrice) / v.lastPurchasePrice) * 100).toFixed(1)}%` : '—'}
            formula="(standard − last) ÷ last"
          />
          <NumberField form={form} name="leadTime" label="Lead time" required suffix="days" integer />
          <NumberField form={form} name="minimumOrderQuantity" label="Minimum order quantity" required suffix={uom} />
          <TextField form={form} name="supplierPartNumber" label="Supplier part number" />
          <TagField
            form={form}
            name="preferredSuppliers"
            label="Preferred suppliers"
            className="sm:col-span-3"
            suggestions={(suppliers.data ?? []).map((s) => s.supplierName)}
          />
        </FieldGrid>
      </FormSection>

      <FormSection id="stock" title="Stock levels" icon={Warehouse}>
        <FieldGrid cols={3}>
          <NumberField
            form={form}
            name="currentStockLevel"
            label={id ? 'Current stock' : 'Opening stock'}
            required
            suffix={uom}
            disabled={!!id}
            hint={id ? 'Changes through stock intake, production and dispatch; correct it with a count on the stock card' : 'Quantity on hand today'}
          />
          <NumberField form={form} name="reorderPoint" label="Reorder point" required suffix={uom} hint="Order more when stock falls to this" />
          <NumberField form={form} name="safetyStockLevel" label="Safety stock" required suffix={uom} hint="Never plan to go below this" />
          <TextField form={form} name="stockLocation" label="Stock location" placeholder={packaging ? 'Packing store' : 'Silo A1 / Bay B2'} />
          <NumberField form={form} name="scrapWastageRate" label="Process wastage" suffix="%" hint="Typical loss in processing" />
          <TextField form={form} name="shelfLife" label="Shelf life" placeholder="e.g. 24 months" />
        </FieldGrid>
      </FormSection>

      {packaging && (
        <FormSection
          id="mapping"
          title="Products packed"
          description="Each dispatch of these products uses whole packages: 5,000 preforms at 2,000 per carton uses 3 cartons."
          icon={Package}
          actions={
            <Button type="button" size="sm" variant="outline" onClick={() => form.set('productsUsedFor', [...lines, { productId: '', unitsPerPackage: null }])}>
              <Plus className="mr-1 h-4 w-4" /> Add product
            </Button>
          }
        >
          {lines.length === 0 ? (
            <p className="text-sm text-muted-foreground">Not linked to any product yet — dispatches won't use this packaging until you add one.</p>
          ) : (
            <div className="space-y-2">
              {lines.map((l, i) => (
                <div key={i} className="grid gap-2 sm:grid-cols-[1fr_200px_40px] sm:items-center">
                  <Combobox value={l.productId} onChange={(val) => setLine(i, { productId: val })} options={(products.data ?? []).map((p) => ({ value: p._id, label: p.productName, hint: p.productId }))} placeholder="Choose product" />
                  <NumberInput value={l.unitsPerPackage} onChange={(val) => setLine(i, { unitsPerPackage: val })} suffix="per pack" integer aria-label="Units per package" />
                  <Button type="button" variant="ghost" size="icon" aria-label="Remove" onClick={() => form.set('productsUsedFor', lines.filter((_, j) => j !== i))}>
                    <Trash2 className="h-4 w-4 text-muted-foreground" />
                  </Button>
                </div>
              ))}
            </div>
          )}
          {form.errors.productsUsedFor && <p className="mt-2 text-xs font-medium text-destructive" data-field-error="true">{form.errors.productsUsedFor}</p>}
        </FormSection>
      )}

      <FormSection id="quality" title="Quality & storage" icon={ShieldCheck}>
        <FieldGrid>
          <TagField form={form} name="qualityStandards" label="Quality standards" suggestions={packaging ? ['Food-grade LDPE', 'BCT ≥ 450 kgf'] : ['IS 12252', 'FDA 21 CFR 177.1630', 'EU 10/2011']} />
          <TextField form={form} name="msds" label="MSDS reference" placeholder="Document number or link" />
          <TextAreaField form={form} name="storageConditions" label="Storage conditions" rows={2} placeholder="e.g. Dry silo, below 35 °C" />
          <SwitchField form={form} name="testingRequirements" label="Test before use" hint="Incoming lots must pass QC before release" />
        </FieldGrid>
      </FormSection>
    </FormShell>
  );
}

export function RawMaterialInputForm() {
  return <MaterialForm kind="raw" />;
}

export function PackagingRawMaterialForm() {
  return <MaterialForm kind="packaging" />;
}
