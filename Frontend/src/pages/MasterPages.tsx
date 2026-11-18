import { useState } from 'react';
import { useAuth } from '@/lib/auth';
import { permissionForPath } from '@/lib/navigation';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, Box, Archive, Package, Building2, Handshake, Cog, Hand, ClipboardList, PackagePlus } from 'lucide-react';
import { useFetch } from '@/hooks/useFetch';
import { date, inr, inr2, inrUnit, num, relativeDays } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { PageHeader } from '@/components/common/PageHeader';
import { DataTable, type Column } from '@/components/common/DataTable';
import { RowActions } from '@/components/common/RowActions';
import { DetailSheet } from '@/components/common/DetailSheet';
import { StatusBadge, EmptyState, Meter, KpiTile } from '@/components/common/ui';
import type { Customer, Machine, ManualJob, Material, Product, StockIntake, Supplier } from '@/types';

/** Link button to an entry form, shown only to roles allowed to open that form. */
const AddButton = ({ to, label, variant }: { to: string; label: string; variant?: 'outline' }) => {
  const { can } = useAuth();
  const permission = permissionForPath(to);
  if (permission && !can(permission)) return null;
  return (
    <Button asChild variant={variant}>
      <Link to={to}>{variant ? <PackagePlus className="mr-1.5 h-4 w-4" /> : <Plus className="mr-1.5 h-4 w-4" />}{label}</Link>
    </Button>
  );
};

const stockTone = (stock: number, reorder: number, safety: number) => (stock <= safety ? 'bad' : stock <= reorder ? 'warn' : 'good');
const statusOf = (stock: number, reorder: number, safety: number) => (stock <= safety ? 'Critical' : stock <= reorder ? 'Reorder' : 'Healthy');
const refName = (x: unknown) => (typeof x === 'object' && x ? (x as { productName?: string; jobName?: string }).productName ?? (x as { jobName?: string }).jobName : undefined);

/* ===================================================================== */
/* Products                                                              */
/* ===================================================================== */

export function ProductsPage() {
  const { data, loading, error, reload } = useFetch<Product[]>('/product', (r) => r.products);
  const raws = useFetch<Material[]>('/rawmaterial', (r) => r.rawMaterials);
  const [sel, setSel] = useState<Product | null>(null);
  const rawName = (code: string) => raws.data?.find((r) => r.rawMaterialCode === code);

  const columns: Column<Product>[] = [
    { key: 'name', header: 'Product', value: (p) => p.productName, cell: (p) => (<div><div className="font-medium">{p.productName}</div><div className="text-xs text-muted-foreground">{p.productId} · {p.productSKU}</div></div>) },
    { key: 'cat', header: 'Category', value: (p) => p.productCategory, cell: (p) => p.productCategory, hideOnMobile: true },
    { key: 'cost', header: 'Cost / unit', align: 'right', value: (p) => p.totalProductionCost, cell: (p) => inrUnit(p.totalProductionCost) },
    { key: 'price', header: 'Price / unit', align: 'right', value: (p) => p.sellingPrice, cell: (p) => inrUnit(p.sellingPrice) },
    {
      key: 'margin', header: 'Margin', align: 'right', value: (p) => p.actualMargin ?? 0,
      cell: (p) => <span className={cn('font-medium', (p.actualMargin ?? 0) < 0 ? 'text-destructive' : (p.actualMargin ?? 0) < 10 ? 'text-warning' : 'text-success')}>{(p.actualMargin ?? 0).toFixed(1)}%</span>,
    },
    { key: 'stock', header: 'In stock', align: 'right', value: (p) => p.currentStock, cell: (p) => num(p.currentStock) },
    { key: 'status', header: 'Stock', value: (p) => statusOf(p.currentStock, p.reorderPoint, p.minimumStockLevel), cell: (p) => <StatusBadge status={statusOf(p.currentStock, p.reorderPoint, p.minimumStockLevel)} />, hideOnMobile: true },
    { key: 'actions', header: '', cell: (p) => <RowActions name={p.productName} editTo={`/product-entry/${p._id}`} deleteUrl={`/product/${p._id}`} onDeleted={reload} />, className: 'w-10' },
  ];

  const value = (data ?? []).reduce((s, p) => s + p.currentStock * p.totalProductionCost, 0);
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Products" description="Preforms, caps and bottles with their bill of materials, cost and stock." icon={Box} actions={<AddButton to="/product-entry" label="Add product" />} />
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <KpiTile label="Products" value={num(data?.length ?? 0)} />
        <KpiTile label="Finished goods value" value={inr(value)} footer="Stock × production cost" />
        <KpiTile label="Below reorder point" value={num((data ?? []).filter((p) => p.currentStock <= p.reorderPoint).length)} to="/inventory" />
      </div>
      <DataTable rows={data} loading={loading} error={error} onRetry={reload} columns={columns} rowKey={(p) => p._id} onRowClick={setSel} exportName="products" searchPlaceholder="Search products…"
        empty={<EmptyState title="No products yet" description="Add your first preform, cap or bottle." action={<AddButton to="/product-entry" label="Add product" />} />} />
      {sel && (
        <DetailSheet
          open={!!sel}
          onOpenChange={(o) => !o && setSel(null)}
          title={sel.productName}
          subtitle={`${sel.productId} · ${sel.productCategory} · ${sel.productWeight} g`}
          editTo={`/product-entry/${sel._id}`}
          groups={[
            { title: 'Cost per unit', items: [['Materials', inrUnit(sel.totalMaterialCost)], ['Labour', inrUnit(sel.laborCost)], ['Machine', inrUnit(sel.machineCost)], ['Overhead', inrUnit(sel.overheadCost)], ['Production cost', <strong key="c">{inrUnit(sel.totalProductionCost)}</strong>], ['List price', inrUnit(sel.sellingPrice)], ['Margin', `${(sel.actualMargin ?? 0).toFixed(1)}%`], [`Suggested (${sel.profitMargin}% markup)`, inrUnit(sel.finalSellingPrice)]] },
            {
              title: 'Bill of materials',
              items: [
                ...sel.rawMaterials.map((l): [string, string] => { const m = rawName(l.rawMaterialId); return [m?.rawMaterialName ?? l.rawMaterialId, `${num(l.quantity, 5)} ${m?.purchaseUOM ?? ''} · ${inrUnit(l.quantity * (m?.pricePerUnit ?? 0))}`]; }),
                ...sel.components.map((c): [string, string] => [refName(c.productId) ?? 'Component', `${c.quantity} per unit`]),
              ],
            },
            { title: 'Process route', items: sel.productionWorkflow.slice().sort((a, b) => a.order - b.order).map((s): [string, string] => [`${s.order}. ${s.stepName ?? s.refId}`, s.type === 'machine' ? 'Machine' : 'Manual']).concat([['Total cycle time', `${num(sel.cycleTime, 3)} s/unit`]]) },
            { title: 'Inventory', items: [['In stock', num(sel.currentStock)], ['Stock value', inr2(sel.currentStock * sel.totalProductionCost)], ['Minimum', num(sel.minimumStockLevel)], ['Reorder point', num(sel.reorderPoint)], ['Lead time', `${sel.leadTime} days`], ['Batch size', num(sel.batchSize)]] },
            { title: 'Quality', items: [['QC required', sel.qualityCheckRequired ? 'Yes' : 'No'], ['Defect tolerance', `${sel.defectTolerance ?? 0}%`], ['Criteria', sel.inspectionCriteria || '—']] },
          ]}
        />
      )}
    </div>
  );
}

/* ===================================================================== */
/* Raw & packaging materials                                             */
/* ===================================================================== */

export function MaterialsPage({ kind }: { kind: 'raw' | 'packaging' }) {
  const packaging = kind === 'packaging';
  const endpoint = packaging ? '/packaging-materials' : '/rawmaterial';
  const entry = packaging ? '/packaginrawmaterial-entry' : '/rawmaterial-entry';
  const navigate = useNavigate();
  const { data, loading, error, reload } = useFetch<Material[]>(endpoint, (r) => r.rawMaterials ?? r.materials);
  const [sel, setSel] = useState<Material | null>(null);

  const columns: Column<Material>[] = [
    { key: 'name', header: 'Material', value: (m) => m.rawMaterialName, cell: (m) => (<div><div className="font-medium">{m.rawMaterialName}</div><div className="text-xs text-muted-foreground">{m.rawMaterialCode} · {m.category}</div></div>) },
    {
      key: 'stock', header: 'Stock', value: (m) => m.currentStockLevel,
      cell: (m) => (
        <div className="min-w-[160px]">
          <div className="flex justify-between text-xs"><span className="font-medium tabular-nums">{num(m.currentStockLevel, 2)} {m.purchaseUOM}</span><span className="text-muted-foreground">ROP {num(m.reorderPoint)}</span></div>
          <Meter value={m.currentStockLevel} max={Math.max(m.reorderPoint * 2, m.currentStockLevel)} marker={m.reorderPoint} tone={stockTone(m.currentStockLevel, m.reorderPoint, m.safetyStockLevel)} className="mt-1" />
        </div>
      ),
    },
    { key: 'status', header: 'Status', value: (m) => m.stockStatus, cell: (m) => <StatusBadge status={m.stockStatus ?? statusOf(m.currentStockLevel, m.reorderPoint, m.safetyStockLevel)} /> },
    { key: 'price', header: 'Price', align: 'right', value: (m) => m.pricePerUnit, cell: (m) => `${inrUnit(m.pricePerUnit)}/${m.purchaseUOM}`, hideOnMobile: true },
    { key: 'value', header: 'Value', align: 'right', value: (m) => m.currentStockLevel * m.pricePerUnit, cell: (m) => inr(m.currentStockLevel * m.pricePerUnit) },
    { key: 'lead', header: 'Lead time', align: 'right', value: (m) => m.leadTime, cell: (m) => `${m.leadTime} d`, hideOnMobile: true },
    { key: 'actions', header: '', cell: (m) => <RowActions name={m.rawMaterialName} editTo={`${entry}/${m._id}`} deleteUrl={`${endpoint}/${m._id}`} onDeleted={reload} extra={[{ label: 'Receive stock', icon: PackagePlus, permission: 'grn.create', onSelect: () => navigate('/rawmaterialstock-entry') }]} />, className: 'w-10' },
  ];

  const total = (data ?? []).reduce((s, m) => s + m.currentStockLevel * m.pricePerUnit, 0);
  const low = (data ?? []).filter((m) => m.currentStockLevel <= m.reorderPoint).length;

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title={packaging ? 'Packaging materials' : 'Raw materials'}
        description={packaging ? 'Cartons and bags. Dispatches use them automatically according to the products they pack.' : 'Resins and masterbatches. Production consumes them according to each product\'s bill of materials.'}
        icon={packaging ? Package : Archive}
        actions={<>
          <AddButton to="/rawmaterialstock-entry" label="Receive stock" variant="outline" />
          <AddButton to={entry} label={packaging ? 'Add packaging' : 'Add material'} />
        </>}
      />
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <KpiTile label="Materials" value={num(data?.length ?? 0)} />
        <KpiTile label="Stock value" value={inr(total)} />
        <KpiTile label="At or below reorder point" value={num(low)} to="/inventory" />
      </div>
      <DataTable rows={data} loading={loading} error={error} onRetry={reload} columns={columns} rowKey={(m) => m._id} onRowClick={setSel} exportName={packaging ? 'packaging-materials' : 'raw-materials'}
        empty={<EmptyState title="No materials yet" action={<AddButton to={entry} label="Add material" />} />} />
      {sel && (
        <DetailSheet
          open={!!sel}
          onOpenChange={(o) => !o && setSel(null)}
          title={sel.rawMaterialName}
          subtitle={<span className="flex items-center gap-2">{sel.rawMaterialCode} · {sel.category} <StatusBadge status={sel.stockStatus ?? 'Healthy'} /></span>}
          editTo={`${entry}/${sel._id}`}
          groups={[
            { title: 'Stock', items: [['On hand', `${num(sel.currentStockLevel, 2)} ${sel.purchaseUOM}`], ['Value', inr2(sel.currentStockLevel * sel.pricePerUnit)], ['Reorder point', num(sel.reorderPoint)], ['Safety stock', num(sel.safetyStockLevel)], ['Location', sel.stockLocation], ['Shelf life', sel.shelfLife]] },
            { title: 'Procurement', items: [['Standard price', `${inrUnit(sel.pricePerUnit)} / ${sel.purchaseUOM}`], ['Last purchase', inrUnit(sel.lastPurchasePrice)], ['Lead time', `${sel.leadTime} days`], ['Minimum order', `${num(sel.minimumOrderQuantity)} ${sel.purchaseUOM}`], ['Preferred suppliers', sel.preferredSuppliers.join(', ') || '—'], ['Supplier part no.', sel.supplierPartNumber]] },
            ...(packaging ? [{ title: 'Packs', items: (sel.productsUsedFor ?? []).map((p): [string, string] => [refName(p.productId) ?? 'Product', `${num(p.unitsPerPackage)} per pack`]) }] : []),
            { title: 'Quality', items: [['Standards', sel.qualityStandards.join(', ') || '—'], ['Test before use', sel.testingRequirements ? 'Yes' : 'No'], ['Wastage', `${sel.scrapWastageRate ?? 0}%`], ['Storage', sel.storageConditions], ['MSDS', sel.msds]] },
          ]}
        />
      )}
    </div>
  );
}

/* ===================================================================== */
/* Suppliers                                                             */
/* ===================================================================== */

export function SuppliersPage() {
  const { data, loading, error, reload } = useFetch<Supplier[]>('/suppliers', (r) => r.suppliers);
  const [sel, setSel] = useState<Supplier | null>(null);
  const columns: Column<Supplier>[] = [
    { key: 'name', header: 'Supplier', value: (s) => s.supplierName, cell: (s) => (<div><div className="font-medium">{s.supplierName}</div><div className="text-xs text-muted-foreground">{s.gstNumber}</div></div>) },
    { key: 'contact', header: 'Contact', value: (s) => s.contactPerson, cell: (s) => (<div><div>{s.contactPerson}</div><div className="text-xs text-muted-foreground">{s.phoneNumber}</div></div>), hideOnMobile: true },
    { key: 'email', header: 'Email', value: (s) => s.email, cell: (s) => <a href={`mailto:${s.email}`} onClick={(e) => e.stopPropagation()} className="text-primary hover:underline">{s.email}</a>, hideOnMobile: true },
    { key: 'terms', header: 'Terms', value: (s) => s.creditDays, cell: (s) => <StatusBadge status={s.paymentTerms} tone="muted" /> },
    { key: 'materials', header: 'Supplies', value: (s) => s.materialsSupplied.join(', '), cell: (s) => <span className="text-sm text-muted-foreground">{s.materialsSupplied.join(', ') || '—'}</span>, hideOnMobile: true },
    { key: 'actions', header: '', cell: (s) => <RowActions name={s.supplierName} editTo={`/supplier-entry/${s._id}`} deleteUrl={`/suppliers/${s._id}`} onDeleted={reload} />, className: 'w-10' },
  ];
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Suppliers" description="Vendors and their credit terms. Purchase-ledger due dates follow these terms." icon={Building2} actions={<AddButton to="/supplier-entry" label="Add supplier" />} />
      <DataTable rows={data} loading={loading} error={error} onRetry={reload} columns={columns} rowKey={(s) => s._id} onRowClick={setSel} exportName="suppliers" empty={<EmptyState title="No suppliers yet" action={<AddButton to="/supplier-entry" label="Add supplier" />} />} />
      {sel && (
        <DetailSheet open={!!sel} onOpenChange={(o) => !o && setSel(null)} title={sel.supplierName} subtitle={sel.gstNumber} editTo={`/supplier-entry/${sel._id}`}
          groups={[
            { title: 'Contact', items: [['Contact person', sel.contactPerson], ['Phone', sel.phoneNumber], ['Email', sel.email], ['Address', sel.address]] },
            { title: 'Terms', items: [['Payment terms', sel.paymentTerms], ['Credit days', `${sel.creditDays} days`], ['Materials', sel.materialsSupplied.join(', ') || '—']] },
          ]} />
      )}
    </div>
  );
}

/* ===================================================================== */
/* Customers                                                             */
/* ===================================================================== */

export function BusinessCustomersPage() {
  const { data, loading, error, reload } = useFetch<Customer[]>('/businessCustomer', (r) => r.customers);
  const [sel, setSel] = useState<Customer | null>(null);
  const columns: Column<Customer>[] = [
    { key: 'name', header: 'Customer', value: (c) => c.customerName, cell: (c) => (<div><div className="font-medium">{c.customerName}</div><div className="text-xs text-muted-foreground">{c.gstNumber}</div></div>) },
    { key: 'contact', header: 'Contact', value: (c) => c.contactPerson, cell: (c) => (<div><div>{c.contactPerson}</div><div className="text-xs text-muted-foreground">{c.phoneNumber}</div></div>), hideOnMobile: true },
    { key: 'terms', header: 'Terms', value: (c) => c.creditDays, cell: (c) => <StatusBadge status={c.preferredPaymentTerms} tone="muted" /> },
    { key: 'freq', header: 'Orders', value: (c) => c.orderFrequency, cell: (c) => c.orderFrequency, hideOnMobile: true },
    { key: 'products', header: 'Usually buys', value: (c) => c.productsOrdered.map((p) => p.productName).join(', '), cell: (c) => <span className="text-sm text-muted-foreground">{c.productsOrdered.map((p) => p.productName).join(', ') || '—'}</span>, hideOnMobile: true },
    { key: 'actions', header: '', cell: (c) => <RowActions name={c.customerName} editTo={`/businesscustomer-entry/${c._id}`} deleteUrl={`/businessCustomer/${c._id}`} onDeleted={reload} />, className: 'w-10' },
  ];
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Customers" description="Business customers, their payment terms and the products they usually buy." icon={Handshake}
        actions={<><Button variant="outline" asChild><Link to="/customerinsights">Customer insights</Link></Button><AddButton to="/businesscustomer-entry" label="Add customer" /></>} />
      <DataTable rows={data} loading={loading} error={error} onRetry={reload} columns={columns} rowKey={(c) => c._id} onRowClick={setSel} exportName="customers" empty={<EmptyState title="No customers yet" action={<AddButton to="/businesscustomer-entry" label="Add customer" />} />} />
      {sel && (
        <DetailSheet open={!!sel} onOpenChange={(o) => !o && setSel(null)} title={sel.customerName} subtitle={sel.gstNumber} editTo={`/businesscustomer-entry/${sel._id}`}
          groups={[
            { title: 'Contact', items: [['Contact person', sel.contactPerson], ['Phone', sel.phoneNumber], ['Email', sel.email], ['Address', sel.companyAddress]] },
            { title: 'Registration', items: [['GSTIN', sel.gstNumber], ['FSSAI', sel.fssaiNumber || '—'], ['CIN', sel.cinNumber || '—']] },
            { title: 'Terms', items: [['Payment terms', sel.preferredPaymentTerms], ['Credit', sel.creditOfPayment], ['Credit days', `${sel.creditDays} days`], ['Order frequency', sel.orderFrequency]] },
            { title: 'Usually buys', items: sel.productsOrdered.map((p): [string, string] => [p.productName, `~${num(p.averageQuantity)} per order`]) },
          ]}>
          <Button asChild size="sm"><Link to="/ordermanagement">New order</Link></Button>
        </DetailSheet>
      )}
    </div>
  );
}

/* ===================================================================== */
/* Machines                                                              */
/* ===================================================================== */

export function MachinesPage() {
  const { data, loading, error, reload } = useFetch<Machine[]>('/machine', (r) => r.machines);
  const [sel, setSel] = useState<Machine | null>(null);
  const columns: Column<Machine>[] = [
    { key: 'name', header: 'Machine', value: (m) => m.machineName, cell: (m) => (<div><div className="font-medium">{m.machineName}</div><div className="text-xs text-muted-foreground">{m.machineId} · {m.machineType}</div></div>) },
    { key: 'status', header: 'Status', value: (m) => m.status, cell: (m) => <StatusBadge status={m.status} /> },
    { key: 'cycle', header: 'Ideal s/unit', align: 'right', value: (m) => m.idealCycleTime, cell: (m) => num(m.idealCycleTime, 4), hideOnMobile: true },
    { key: 'cap', header: 'Capacity / day', align: 'right', value: (m) => m.maxProductionCapacity, cell: (m) => num(m.maxProductionCapacity) },
    {
      key: 'maint', header: 'Next maintenance', value: (m) => m.nextScheduledMaintenanceDate,
      cell: (m) => {
        const days = Math.ceil((new Date(m.nextScheduledMaintenanceDate).getTime() - Date.now()) / 86400000);
        return <span className={cn(days < 0 ? 'text-destructive' : days <= 7 ? 'text-warning' : '')}>{date(m.nextScheduledMaintenanceDate)} <span className="text-xs text-muted-foreground">({relativeDays(m.nextScheduledMaintenanceDate)})</span></span>;
      },
    },
    { key: 'loc', header: 'Location', value: (m) => m.machineLocation, cell: (m) => m.machineLocation, hideOnMobile: true },
    { key: 'actions', header: '', cell: (m) => <RowActions name={m.machineName} editTo={`/machine-entry/${m._id}`} deleteUrl={`/machine/${m._id}`} onDeleted={reload} />, className: 'w-10' },
  ];
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Machines" description="Moulding and blowing machines, their ideal speed and maintenance schedule." icon={Cog}
        actions={<><Button variant="outline" asChild><Link to="/production">Machine performance</Link></Button><AddButton to="/machine-entry" label="Add machine" /></>} />
      <DataTable rows={data} loading={loading} error={error} onRetry={reload} columns={columns} rowKey={(m) => m._id} onRowClick={setSel} exportName="machines" empty={<EmptyState title="No machines yet" action={<AddButton to="/machine-entry" label="Add machine" />} />} />
      {sel && (
        <DetailSheet open={!!sel} onOpenChange={(o) => !o && setSel(null)} title={sel.machineName} subtitle={<span className="flex items-center gap-2">{sel.machineId} · {sel.manufacturer} {sel.modelNumber} <StatusBadge status={sel.status} /></span>} editTo={`/machine-entry/${sel._id}`}
          groups={[
            { title: 'Capacity', items: [['Cavities', num(sel.numberOfCavities)], ['Ideal time per unit', `${num(sel.idealCycleTime, 4)} s`], ['Rated output', sel.idealCycleTime ? `${num(3600 / sel.idealCycleTime)} / hr` : '—'], ['Available', `${sel.availableMachineTime ?? '—'} hrs/day`], ['Capacity', `${num(sel.maxProductionCapacity)} / day`]] },
            { title: 'Specifications', items: [['Type', sel.machineType], ['Year', sel.yearOfManufacture ?? '—'], ['Location', sel.machineLocation], ['Power', sel.powerRequirement ? `${sel.powerRequirement} kW` : '—'], ['Supply', sel.voltagePhase], ['Pressure', sel.operatingPressure ? `${sel.operatingPressure} bar` : '—'], ['Cooling', sel.coolingSystemType], ['Chiller', sel.chillerRequirement ? `${sel.chillerRequirement} TR` : '—'], ['Compressed air', sel.compressedAirRequirement ? `${sel.compressedAirRequirement} CFM` : '—']] },
            { title: 'Maintenance', items: [['Last', date(sel.lastMaintenanceDate)], ['Next', `${date(sel.nextScheduledMaintenanceDate)} (${relativeDays(sel.nextScheduledMaintenanceDate)})`], ['Frequency', sel.maintenanceFrequency], ['MTBF / MTTR', `${sel.mtbf ?? '—'} h / ${sel.mttr ?? '—'} h`], ['Predictive', sel.predictiveMaintenanceSystem ? 'Yes' : 'No'], ['Service contact', sel.supplierContact]] },
            { title: 'Costing', items: [['Purchase cost', inr(sel.initialMachineCost)], ['Annual maintenance', inr(sel.annualMaintenanceCost)], ['Energy / month', inr(sel.totalEnergyCostPerMonth)], ['Energy / unit', sel.energyConsumptionPerUnit ? `${sel.energyConsumptionPerUnit} kWh` : '—']] },
            ...(sel.additionalNotes ? [{ title: 'Notes', items: [['', sel.additionalNotes]] as [string, string][] }] : []),
          ]} />
      )}
    </div>
  );
}

/* ===================================================================== */
/* Manual jobs                                                           */
/* ===================================================================== */

export function ManualJobsPage() {
  const { data, loading, error, reload } = useFetch<ManualJob[]>('/manualjob', (r) => r.jobs);
  const perUnit = (j: ManualJob) => (j.costType === 'Hourly' ? ((j.costRate ?? 0) * j.expectedTimePerUnit) / 60 : j.costType === 'Per Unit' ? j.costRate ?? 0 : null);
  const columns: Column<ManualJob>[] = [
    { key: 'name', header: 'Job', value: (j) => j.jobName, cell: (j) => (<div><div className="font-medium">{j.jobName}</div><div className="text-xs text-muted-foreground">{j.jobDescription}</div></div>) },
    { key: 'dept', header: 'Department', value: (j) => j.department, cell: (j) => j.department },
    { key: 'type', header: 'Type', value: (j) => j.jobType, cell: (j) => <StatusBadge status={j.jobType} tone="muted" /> },
    { key: 'time', header: 'Min / unit', align: 'right', value: (j) => j.expectedTimePerUnit, cell: (j) => num(j.expectedTimePerUnit, 4) },
    { key: 'cost', header: 'Cost / unit', align: 'right', value: (j) => perUnit(j) ?? 0, cell: (j) => (perUnit(j) === null ? `${inr(j.costRate)} fixed` : inrUnit(perUnit(j))) },
    { key: 'tools', header: 'Tools', value: (j) => j.toolRequirement.join(', '), cell: (j) => <span className="text-sm text-muted-foreground">{j.toolRequirement.join(', ') || '—'}</span>, hideOnMobile: true },
    { key: 'actions', header: '', cell: (j) => <RowActions name={j.jobName} editTo={`/manualjob-entry/${j._id}`} deleteUrl={`/manualjob/${j._id}`} onDeleted={reload} />, className: 'w-10' },
  ];
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Manual jobs" description="Inspection, packing and other manual steps used in product routes." icon={Hand} actions={<AddButton to="/manualjob-entry" label="Add manual job" />} />
      <DataTable rows={data} loading={loading} error={error} onRetry={reload} columns={columns} rowKey={(j) => j._id} exportName="manual-jobs" empty={<EmptyState title="No manual jobs yet" action={<AddButton to="/manualjob-entry" label="Add manual job" />} />} />
    </div>
  );
}

/* ===================================================================== */
/* Stock intake history                                                  */
/* ===================================================================== */

export function StockIntakePage() {
  const { data, loading, error, reload } = useFetch<StockIntake[]>('/rawmaterialstock', (r) => r.stockEntries);
  const columns: Column<StockIntake>[] = [
    { key: 'grn', header: 'GRN', value: (g) => g.grnNumber, cell: (g) => (<div><div className="font-medium">{g.grnNumber}</div><div className="text-xs text-muted-foreground">{date(g.dateReceived)}</div></div>) },
    { key: 'mat', header: 'Material', value: (g) => g.materialName, cell: (g) => (<div><div>{g.materialName}</div><div className="text-xs text-muted-foreground">{g.rawMaterialId} · batch {g.batchNumber}</div></div>) },
    { key: 'sup', header: 'Supplier', value: (g) => g.supplierName, cell: (g) => (<div><div>{g.supplierName}</div>{g.supplierInvoiceNumber && <div className="text-xs text-muted-foreground">Inv {g.supplierInvoiceNumber}</div>}</div>), hideOnMobile: true },
    { key: 'qty', header: 'Quantity', align: 'right', value: (g) => g.quantityReceived, cell: (g) => `${num(g.quantityReceived, 2)} ${g.unitOfMeasurement}` },
    { key: 'price', header: 'Price', align: 'right', value: (g) => g.pricePerUnit, cell: (g) => inrUnit(g.pricePerUnit), hideOnMobile: true },
    { key: 'total', header: 'Total incl. GST', align: 'right', value: (g) => g.grandTotal, cell: (g) => <span className="font-medium">{inr2(g.grandTotal)}</span> },
  ];
  const month = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const thisMonth = (data ?? []).filter((g) => new Date(g.dateReceived) >= month);
  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader title="Stock intake history" description="Every goods received note. Each one added stock and opened a payable in the purchase ledger." icon={ClipboardList}
        actions={<><Button variant="outline" asChild><Link to="/ledgermanagement?tab=purchase">Supplier payables</Link></Button><AddButton to="/rawmaterialstock-entry" label="Receive stock" /></>} />
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <KpiTile label="GRNs this month" value={num(thisMonth.length)} />
        <KpiTile label="Purchased this month" value={inr(thisMonth.reduce((s, g) => s + g.grandTotal, 0))} footer="Incl. GST" />
        <KpiTile label="All-time GRNs" value={num(data?.length ?? 0)} />
      </div>
      <DataTable rows={data} loading={loading} error={error} onRetry={reload} columns={columns} rowKey={(g) => g._id} exportName="stock-intake" initialSort={{ key: 'grn', dir: 'desc' }}
        empty={<EmptyState title="No stock received yet" action={<AddButton to="/rawmaterialstock-entry" label="Receive stock" />} />} />
    </div>
  );
}
