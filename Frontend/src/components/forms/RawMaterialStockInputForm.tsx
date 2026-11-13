import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { PackagePlus, Truck, IndianRupee, Warehouse } from 'lucide-react';
import { api } from '@/lib/api';
import { addDaysISO } from '@/lib/dates';
import { date, inr2, inrUnit, num, today } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useDraftForm } from '@/hooks/useDraftForm';
import { useFetch } from '@/hooks/useFetch';
import { FormShell, FormSection } from '@/components/form/FormShell';
import { FieldGrid, TextField, NumberField, DateField, Computed, ComboField, PlainSelect, Field } from '@/components/form/fields';
import { useSubmit, sectionState, rules, collect } from '@/components/form/useSubmit';
import type { Material, Supplier } from '@/types';

type Values = {
  materialType: 'raw' | 'packaging';
  rawMaterialId: string;
  supplierName: string;
  supplierInvoiceNumber: string;
  batchNumber: string;
  dateReceived: string;
  expiryDate: string;
  quantityReceived: number | null;
  pricePerUnit: number | null;
  gstRate: string;
  stockLocation: string;
};

const EMPTY: Values = {
  materialType: 'raw', rawMaterialId: '', supplierName: '', supplierInvoiceNumber: '', batchNumber: '', dateReceived: today(), expiryDate: '',
  quantityReceived: null, pricePerUnit: null, gstRate: '18', stockLocation: '',
};

const validate = (v: Values) =>
  collect({
    rawMaterialId: rules.required(v.rawMaterialId, 'Material'),
    supplierName: rules.required(v.supplierName, 'Supplier'),
    batchNumber: rules.required(v.batchNumber, 'Batch / lot number'),
    dateReceived: rules.required(v.dateReceived, 'Date received') ?? (v.dateReceived > today() ? 'Date received cannot be in the future' : undefined),
    expiryDate: v.expiryDate && v.dateReceived && v.expiryDate < v.dateReceived ? 'Expiry must be after the date received' : undefined,
    quantityReceived: rules.positive(v.quantityReceived, 'Quantity'),
    pricePerUnit: rules.positive(v.pricePerUnit, 'Price'),
    stockLocation: rules.required(v.stockLocation, 'Stock location'),
  });

export function RawMaterialStockInputForm() {
  const navigate = useNavigate();
  const form = useDraftForm<Values>({ key: 'grn:new', initial: EMPTY, validate });
  const raws = useFetch<Material[]>('/rawmaterial', (r) => r.rawMaterials);
  const packaging = useFetch<Material[]>('/packaging-materials', (r) => r.materials);
  const suppliers = useFetch<Supplier[]>('/suppliers', (r) => r.suppliers);

  const v = form.values;
  const list = v.materialType === 'raw' ? raws.data ?? [] : packaging.data ?? [];
  const material = list.find((m) => m.rawMaterialCode === v.rawMaterialId);
  const supplier = suppliers.data?.find((s) => s.supplierName === v.supplierName);
  const uom = material?.purchaseUOM ?? 'unit';

  // Preferred suppliers first.
  const supplierOptions = useMemo(() => {
    const preferred = new Set(material?.preferredSuppliers ?? []);
    return (suppliers.data ?? [])
      .slice()
      .sort((a, b) => Number(preferred.has(b.supplierName)) - Number(preferred.has(a.supplierName)))
      .map((s) => ({ value: s.supplierName, label: s.supplierName, hint: `${preferred.has(s.supplierName) ? 'Preferred · ' : ''}${s.paymentTerms}` }));
  }, [suppliers.data, material]);

  const qty = v.quantityReceived ?? 0;
  const price = v.pricePerUnit ?? 0;
  const net = qty * price;
  const gst = (net * Number(v.gstRate || 0)) / 100;
  const priceVar = material && price ? ((price - material.pricePerUnit) / material.pricePerUnit) * 100 : null;
  const due = supplier && v.dateReceived ? addDaysISO(v.dateReceived, supplier.creditDays) : null;

  const pickMaterial = (code: string) => {
    const m = list.find((x) => x.rawMaterialCode === code);
    if (!m) return;
    form.setValues((prev) => ({
      ...prev,
      rawMaterialId: code,
      pricePerUnit: m.lastPurchasePrice || m.pricePerUnit,
      stockLocation: m.stockLocation || prev.stockLocation,
      supplierName: prev.supplierName || m.preferredSuppliers?.[0] || '',
    }));
  };

  const submit = useSubmit(form, {
    save: async (vals) =>
      api.post('/rawmaterialstock', {
        ...vals,
        gstRate: Number(vals.gstRate),
        expiryDate: vals.expiryDate || undefined,
        unitOfMeasurement: uom,
      }).then((r) => r.data as { message: string }),
    success: (r) => ({ title: 'Stock received', description: r.message }),
    onDone: () => navigate('/stock-intake'),
  });

  return (
    <FormShell
      title="Stock intake (GRN)"
      description="Record material received from a supplier. Stock goes up immediately and a payable opens in the purchase ledger."
      icon={PackagePlus}
      draft={form}
      onSubmit={submit}
      submitLabel="Receive stock"
      cancelTo="/stock-intake"
      sections={[
        { id: 'material', title: 'Material', ...sectionState(form, ['rawMaterialId', 'batchNumber', 'dateReceived'], ['rawMaterialId', 'batchNumber', 'dateReceived', 'expiryDate']) },
        { id: 'supplier', title: 'Supplier & price', ...sectionState(form, ['supplierName', 'quantityReceived', 'pricePerUnit']) },
        { id: 'storage', title: 'Storage', ...sectionState(form, ['stockLocation']) },
      ]}
      aside={
        <div className="space-y-2 rounded-lg border bg-card p-3 text-sm">
          <div className="text-xs text-muted-foreground">Goods received note</div>
          <div className="flex justify-between"><span className="text-muted-foreground">Net value</span><span className="tabular-nums">{inr2(net)}</span></div>
          <div className="flex justify-between"><span className="text-muted-foreground">GST {v.gstRate}%</span><span className="tabular-nums">{inr2(gst)}</span></div>
          <div className="flex items-baseline justify-between border-t pt-2"><span className="font-medium">Payable</span><span className="figure text-xl">{inr2(net + gst)}</span></div>
          {due && <div className="text-xs text-muted-foreground">Due {date(due)} ({supplier?.paymentTerms})</div>}
        </div>
      }
    >
      <FormSection id="material" title="Material" icon={PackagePlus}>
        <FieldGrid>
          <Field label="Material type" required>
            <div className="grid grid-cols-2 gap-1 rounded-md border p-1">
              {(['raw', 'packaging'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => form.setValues((p) => ({ ...p, materialType: t, rawMaterialId: '', pricePerUnit: null, stockLocation: '' }))}
                  className={cn('rounded px-3 py-1.5 text-sm font-medium', v.materialType === t ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted')}
                >
                  {t === 'raw' ? 'Raw material' : 'Packaging'}
                </button>
              ))}
            </div>
          </Field>
          <ComboField
            form={form}
            name="rawMaterialId"
            label="Material"
            required
            options={list.map((m) => ({ value: m.rawMaterialCode, label: m.rawMaterialName, hint: `${m.rawMaterialCode} · ${num(m.currentStockLevel, 2)} ${m.purchaseUOM} in stock` }))}
            placeholder="Choose material"
            onPicked={pickMaterial}
          />
          <TextField form={form} name="batchNumber" label="Batch / lot number" required placeholder="From the supplier's label" />
          <DateField form={form} name="dateReceived" label="Date received" required max={today()} />
          {v.materialType === 'raw' && <DateField form={form} name="expiryDate" label="Expiry date" min={v.dateReceived || undefined} hint="Leave blank if not applicable" />}
        </FieldGrid>
      </FormSection>

      <FormSection id="supplier" title="Supplier & price" icon={Truck}>
        <FieldGrid cols={3}>
          <ComboField form={form} name="supplierName" label="Supplier" required options={supplierOptions} placeholder="Choose supplier" className="sm:col-span-2" />
          <TextField form={form} name="supplierInvoiceNumber" label="Supplier invoice no." />
          <NumberField form={form} name="quantityReceived" label="Quantity received" required suffix={uom} />
          <NumberField form={form} name="pricePerUnit" label="Price" required prefix="₹" suffix={`/ ${uom}`} hint={material ? `Standard ${inrUnit(material.pricePerUnit)} · last ${inrUnit(material.lastPurchasePrice)}` : undefined} />
          <Field label="GST rate" required>
            <PlainSelect value={v.gstRate} onChange={(g) => form.set('gstRate', g)} options={['0', '5', '12', '18', '28'].map((g) => ({ value: g, label: `${g}%` }))} />
          </Field>
          <Computed label="Value before GST" value={inr2(net)} formula="quantity × price" />
          <Computed label="Total payable" value={inr2(net + gst)} formula="value + GST" />
          <Computed
            label="Price vs standard"
            tone={priceVar === null ? 'default' : priceVar > 3 ? 'warn' : priceVar < 0 ? 'good' : 'default'}
            value={priceVar === null ? '—' : `${priceVar > 0 ? '+' : ''}${priceVar.toFixed(1)}%`}
            formula="Large increases affect product costs"
          />
        </FieldGrid>
      </FormSection>

      <FormSection id="storage" title="Storage" icon={Warehouse}>
        <FieldGrid cols={3}>
          <TextField form={form} name="stockLocation" label="Stock location" required placeholder="Silo A1" />
          <Computed label="Stock now" value={material ? `${num(material.currentStockLevel, 2)} ${uom}` : '—'} />
          <Computed
            label="Stock after this intake"
            tone="good"
            value={material ? `${num(material.currentStockLevel + qty, 2)} ${uom}` : '—'}
            formula={material ? `Reorder point ${num(material.reorderPoint)} ${uom}` : undefined}
          />
        </FieldGrid>
        <p className={cn('mt-3 flex items-center gap-1.5 text-xs text-muted-foreground')}>
          <IndianRupee className="h-3.5 w-3.5" />
          Saving records the GRN, updates the last purchase price and opens a payable for {v.supplierName || 'the supplier'}.
        </p>
      </FormSection>
    </FormShell>
  );
}

export default RawMaterialStockInputForm;
