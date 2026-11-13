import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarRange, TrendingUp, Factory, Building, Warehouse, Wallet, CalendarClock, Lightbulb, Sparkles, Plus, Trash2, Loader2 } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { previousPeriod } from '@/lib/dates';
import { inr, inrUnit, num, pct, periodLabel } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useDraftForm } from '@/hooks/useDraftForm';
import { useFetch } from '@/hooks/useFetch';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { FormShell, FormSection } from '@/components/form/FormShell';
import { Field, FieldGrid, NumberField, Computed, NumberInput, PlainSelect } from '@/components/form/fields';
import { useSubmit, collect } from '@/components/form/useSubmit';
import type { FinanceRecord } from '@/types';

const MONEY_KEYS = [
  'rawMaterialCost', 'packagingCost', 'laborCost', 'utilityCost', 'shippingLogisticsCost',
  'overheadCosts', 'machineMaintenanceCost', 'machineDepreciationCost', 'marketingAdvertisingExpense', 'warehousingStorageCost', 'otherFixedCost',
  'totalRevenue', 'openingInventoryValue', 'closingInventoryValue', 'monthlyInflow', 'monthlyOutflow',
] as const;
const UNIT_KEYS = ['totalProductionVolume', 'unitsSold', 'leadTimeForMaterialProcurement'] as const;
type NumKey = (typeof MONEY_KEYS)[number] | (typeof UNIT_KEYS)[number];

type Payment = { name: string; amount: number | null; dueInDays: number | null };
type Idea = { area: string; savingPerUnit: number | null; impact: string; description: string };
type Values = { period: string; upcomingPayments: Payment[]; costReductionSuggestions: Idea[] } & Record<NumKey, number | null>;

const EMPTY = {
  period: previousPeriod(),
  ...Object.fromEntries([...MONEY_KEYS, ...UNIT_KEYS].map((k) => [k, null])),
  upcomingPayments: [],
  costReductionSuggestions: [],
} as unknown as Values;

/** Same formulas as Backend/models/Finance.js. */
function financeCalc(v: Partial<Record<NumKey, number | null>>) {
  const n = (k: NumKey) => Number(v[k]) || 0;
  const variable = n('rawMaterialCost') + n('packagingCost') + n('laborCost') + n('utilityCost') + n('shippingLogisticsCost');
  const fixed = n('overheadCosts') + n('machineMaintenanceCost') + n('machineDepreciationCost') + n('marketingAdvertisingExpense') + n('warehousingStorageCost') + n('otherFixedCost');
  const production = n('rawMaterialCost') + n('packagingCost') + n('laborCost') + n('utilityCost') + n('overheadCosts') + n('machineMaintenanceCost') + n('machineDepreciationCost');
  const cogs = Math.max(n('openingInventoryValue') + production - n('closingInventoryValue'), 0);
  const opex = n('shippingLogisticsCost') + n('marketingAdvertisingExpense') + n('warehousingStorageCost') + n('otherFixedCost');
  const revenue = n('totalRevenue');
  const gross = revenue - cogs;
  const net = gross - opex;
  const vcu = n('totalProductionVolume') ? variable / n('totalProductionVolume') : 0;
  const spu = n('unitsSold') ? revenue / n('unitsSold') : 0;
  const contribution = spu - vcu;
  const bep = contribution > 0 ? Math.ceil(fixed / contribution) : 0;
  const avgInv = (n('openingInventoryValue') + n('closingInventoryValue')) / 2;
  return {
    variable, fixed, production, cogs, opex, revenue, gross, net,
    grossMargin: revenue ? (gross / revenue) * 100 : 0,
    netMargin: revenue ? (net / revenue) * 100 : 0,
    costPerUnit: n('totalProductionVolume') ? production / n('totalProductionVolume') : 0,
    vcu, spu, contribution, bep, bepRevenue: bep * spu,
    turnover: avgInv ? cogs / avgInv : 0,
    cash: n('monthlyInflow') - n('monthlyOutflow'),
  };
}

const validate = (v: Values) =>
  collect({
    period: !/^\d{4}-\d{2}$/.test(v.period) ? 'Choose a month' : undefined,
    totalRevenue: v.totalRevenue === null ? 'Revenue is required (0 if none)' : undefined,
    totalProductionVolume: v.totalProductionVolume === null ? 'Units produced is required' : undefined,
    unitsSold: v.unitsSold === null ? 'Units sold is required' : undefined,
    ...Object.fromEntries([...MONEY_KEYS, ...UNIT_KEYS].map((k) => [k, v[k] !== null && (v[k] as number) < 0 ? 'Cannot be negative' : undefined])),
    upcomingPayments: v.upcomingPayments.some((p) => !p.name || !(Number(p.amount) > 0) || p.dueInDays === null) ? 'Each payment needs a name, amount and days until due' : undefined,
    costReductionSuggestions: v.costReductionSuggestions.some((c) => !c.area || !c.description || c.savingPerUnit === null) ? 'Each idea needs an area, saving and description' : undefined,
  });

export function FinanceForm() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { toast } = useToast();
  const form = useDraftForm<Values>({ key: 'finance:entry', initial: { ...EMPTY, period: params.get('period') ?? EMPTY.period }, validate });
  const records = useFetch<FinanceRecord[]>('/finance', (r) => r.records);
  const [filling, setFilling] = useState(false);
  const [sources, setSources] = useState<Record<string, unknown> | null>(null);
  const v = form.values;
  const existing = records.data?.find((r) => r.period === v.period);

  // When a month that already has a record is chosen, load it for editing.
  useEffect(() => {
    if (!existing || form.restored) return;
    form.hydrate({
      ...(Object.fromEntries([...MONEY_KEYS, ...UNIT_KEYS].map((k) => [k, existing[k] ?? 0])) as Record<NumKey, number>),
      period: existing.period,
      upcomingPayments: existing.upcomingPayments ?? [],
      costReductionSuggestions: existing.costReductionSuggestions ?? [],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing?._id]);

  const fillFromSystem = async () => {
    setFilling(true);
    try {
      const { data } = await api.get('/finance/suggest', { params: { period: v.period } });
      const s = data.suggestion;
      form.setValues((prev) => ({
        ...prev,
        totalRevenue: s.totalRevenue, unitsSold: s.unitsSold, totalProductionVolume: s.totalProductionVolume,
        rawMaterialCost: s.rawMaterialCost, packagingCost: s.packagingCost,
        openingInventoryValue: s.openingInventoryValue, closingInventoryValue: s.closingInventoryValue,
        monthlyInflow: s.monthlyInflow, monthlyOutflow: prev.monthlyOutflow ?? s.monthlyOutflow,
        leadTimeForMaterialProcurement: s.leadTimeForMaterialProcurement,
        upcomingPayments: s.upcomingPayments?.length ? s.upcomingPayments : prev.upcomingPayments,
      }));
      setSources(data.sources);
      toast({ title: `Filled from ${periodLabel(v.period)} data`, description: `${data.sources.invoices} invoices · ${data.sources.productionEntries} production entries · ${data.sources.stockIntakes} stock intakes. Add labour, utilities and other costs.` });
    } catch (e) {
      toast({ variant: 'destructive', title: 'Could not load system data', description: errorMessage(e) });
    } finally {
      setFilling(false);
    }
  };

  const c = financeCalc(v);

  const submit = useSubmit(form, {
    save: async (vals) => api.post('/finance', vals).then((r) => r.data as { message: string }),
    success: (r) => ({ title: r.message, description: `Net profit ${inr(c.net)} (${pct(c.netMargin)})` }),
    onDone: () => navigate('/financialdashboard'),
  });

  const money = (k: NumKey, label: string, hint?: string) => <NumberField form={form} name={k} label={label} prefix="₹" hint={hint} />;
  const payments = v.upcomingPayments;
  const ideas = v.costReductionSuggestions;

  return (
    <FormShell
      title="Monthly finance"
      description="Month-end figures. Revenue, volumes, material cost and inventory can be filled from system data; add labour, utilities and other costs from your books."
      icon={CalendarRange}
      draft={form}
      onSubmit={submit}
      submitLabel={existing ? 'Update month' : 'Save month'}
      cancelTo="/financialdashboard"
      headerActions={
        <Button type="button" variant="outline" onClick={fillFromSystem} disabled={filling}>
          {filling ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />} Fill from system data
        </Button>
      }
      sections={[
        { id: 'period', title: 'Month', complete: !!v.period },
        { id: 'revenue', title: 'Revenue & volume', complete: v.totalRevenue !== null && v.unitsSold !== null && v.totalProductionVolume !== null, hasError: !!(form.errors.totalRevenue || form.errors.unitsSold || form.errors.totalProductionVolume) },
        { id: 'variable', title: 'Variable costs', complete: v.rawMaterialCost !== null && v.laborCost !== null },
        { id: 'fixed', title: 'Fixed costs', complete: v.overheadCosts !== null && v.machineDepreciationCost !== null },
        { id: 'inventory', title: 'Inventory', complete: v.openingInventoryValue !== null && v.closingInventoryValue !== null },
        { id: 'cash', title: 'Cash flow', complete: v.monthlyInflow !== null && v.monthlyOutflow !== null },
        { id: 'payments', title: 'Upcoming payments', complete: payments.length > 0, hasError: !!form.errors.upcomingPayments },
        { id: 'ideas', title: 'Cost reduction', complete: ideas.length > 0, hasError: !!form.errors.costReductionSuggestions },
      ]}
      aside={
        <div className="space-y-2 rounded-lg border bg-card p-3 text-sm">
          <div className="text-xs text-muted-foreground">{periodLabel(v.period)}</div>
          <Row label="Revenue" value={inr(c.revenue)} />
          <Row label="Cost of goods sold" value={`− ${inr(c.cogs)}`} />
          <Row label="Gross profit" value={<span className={cn(c.gross < 0 && 'text-destructive')}>{inr(c.gross)}</span>} />
          <Row label="Operating expenses" value={`− ${inr(c.opex)}`} />
          <div className="flex items-baseline justify-between border-t pt-2">
            <span className="font-medium">Net profit</span>
            <span className={cn('figure text-xl', c.net < 0 ? 'text-destructive' : 'text-success')}>{inr(c.net)}</span>
          </div>
          <Row label="Net margin" value={pct(c.netMargin)} />
          <Row label="Break-even" value={c.bep ? `${num(c.bep)} units` : '—'} />
        </div>
      }
    >
      <FormSection id="period" title="Month" icon={CalendarRange}>
        <FieldGrid>
          <Field label="Month" required error={form.errors.period}>
            <Input type="month" value={v.period} max={new Date().toISOString().slice(0, 7)} onChange={(e) => form.set('period', e.target.value)} />
          </Field>
          <div className="rounded-md border bg-muted/30 px-3 py-2 text-sm">
            {existing ? (
              <span>A record for <strong>{periodLabel(v.period)}</strong> exists — saving updates it.</span>
            ) : (
              <span>No record for {periodLabel(v.period)} yet. Use <strong>Fill from system data</strong> to start.</span>
            )}
            {sources && (
              <div className="mt-1 text-xs text-muted-foreground">
                Pulled from {String(sources.invoices)} invoices, {String(sources.productionEntries)} production entries, {String(sources.stockIntakes)} stock intakes.
              </div>
            )}
          </div>
        </FieldGrid>
      </FormSection>

      <FormSection id="revenue" title="Revenue & volume" icon={TrendingUp}>
        <FieldGrid cols={3}>
          {money('totalRevenue', 'Sales revenue (ex-GST)', 'Invoiced in the month')}
          <NumberField form={form} name="unitsSold" label="Units sold" required suffix="units" integer />
          <NumberField form={form} name="totalProductionVolume" label="Units produced" required suffix="units" integer hint="Net saleable output (excludes preforms/caps used in bottles)" />
          <Computed label="Average selling price" value={inrUnit(c.spu)} formula="revenue ÷ units sold" />
          <Computed label="Production cost per unit" value={inrUnit(c.costPerUnit)} formula="production cost ÷ units produced" />
          <NumberField form={form} name="leadTimeForMaterialProcurement" label="Avg. procurement lead time" suffix="days" integer />
        </FieldGrid>
      </FormSection>

      <FormSection id="variable" title="Variable costs" description="Rise and fall with volume." icon={Factory}>
        <FieldGrid cols={3}>
          {money('rawMaterialCost', 'Raw material consumed', 'Actual usage × price')}
          {money('packagingCost', 'Packaging')}
          {money('laborCost', 'Labour (wages)')}
          {money('utilityCost', 'Power & utilities')}
          {money('shippingLogisticsCost', 'Freight & logistics')}
          <Computed label="Total variable" value={inr(c.variable)} formula={`${inrUnit(c.vcu)} per unit produced`} />
        </FieldGrid>
      </FormSection>

      <FormSection id="fixed" title="Fixed costs" description="Roughly the same every month." icon={Building}>
        <FieldGrid cols={3}>
          {money('overheadCosts', 'Factory overheads')}
          {money('machineMaintenanceCost', 'Machine maintenance')}
          {money('machineDepreciationCost', 'Depreciation')}
          {money('marketingAdvertisingExpense', 'Sales & marketing')}
          {money('warehousingStorageCost', 'Warehousing')}
          {money('otherFixedCost', 'Other (rent, admin)')}
          <Computed label="Total fixed" value={inr(c.fixed)} />
          <Computed label="Break-even volume" value={c.bep ? `${num(c.bep)} units` : '—'} formula="fixed ÷ (price per unit − variable cost per unit)" />
          <Computed label="Break-even revenue" value={c.bep ? inr(c.bepRevenue) : '—'} formula={c.contribution <= 0 ? 'Price per unit is below variable cost' : `Contribution ${inrUnit(c.contribution)} per unit`} tone={c.contribution <= 0 && c.spu > 0 ? 'bad' : 'default'} />
        </FieldGrid>
      </FormSection>

      <FormSection id="inventory" title="Finished-goods inventory" description="Value of stock on hand at the start and end of the month." icon={Warehouse}>
        <FieldGrid cols={3}>
          {money('openingInventoryValue', 'Opening value')}
          {money('closingInventoryValue', 'Closing value')}
          <Computed label="Cost of goods sold" value={inr(c.cogs)} formula="opening + production cost − closing" />
          <Computed label="Production cost" value={inr(c.production)} formula="materials + packaging + labour + utilities + overheads + maintenance + depreciation" className="sm:col-span-2" />
          <Computed label="Inventory turnover" value={c.turnover ? `${c.turnover.toFixed(2)}×` : '—'} formula="COGS ÷ average inventory" />
        </FieldGrid>
      </FormSection>

      <FormSection id="cash" title="Cash flow" icon={Wallet}>
        <FieldGrid cols={3}>
          {money('monthlyInflow', 'Money in', 'Customer receipts')}
          {money('monthlyOutflow', 'Money out', 'Supplier payments + wages + expenses')}
          <Computed label="Net cash flow" value={inr(c.cash)} tone={c.cash < 0 ? 'bad' : 'good'} formula="in − out" />
        </FieldGrid>
      </FormSection>

      <FormSection
        id="payments"
        title="Upcoming payments"
        icon={CalendarClock}
        actions={<Button type="button" size="sm" variant="outline" onClick={() => form.set('upcomingPayments', [...payments, { name: '', amount: null, dueInDays: null }])}><Plus className="mr-1 h-4 w-4" /> Add</Button>}
      >
        {payments.length === 0 ? (
          <p className="text-sm text-muted-foreground">None. "Fill from system data" adds supplier payables due in the next 30 days.</p>
        ) : (
          <div className="space-y-2">
            {payments.map((p, i) => (
              <div key={i} className="grid gap-2 sm:grid-cols-[1fr_160px_120px_36px] sm:items-center">
                <Input value={p.name} placeholder="Payee / purpose" onChange={(e) => form.set('upcomingPayments', payments.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} aria-label="Payment name" />
                <NumberInput value={p.amount} prefix="₹" onChange={(val) => form.set('upcomingPayments', payments.map((x, j) => (j === i ? { ...x, amount: val } : x)))} aria-label="Amount" />
                <NumberInput value={p.dueInDays} suffix="days" integer onChange={(val) => form.set('upcomingPayments', payments.map((x, j) => (j === i ? { ...x, dueInDays: val } : x)))} aria-label="Due in days" />
                <Button type="button" variant="ghost" size="icon" aria-label="Remove" onClick={() => form.set('upcomingPayments', payments.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4 text-muted-foreground" /></Button>
              </div>
            ))}
            <p className="text-xs text-muted-foreground">Total {inr(payments.reduce((s, p) => s + (p.amount ?? 0), 0))}</p>
          </div>
        )}
        {form.errors.upcomingPayments && <p className="mt-2 text-xs font-medium text-destructive" data-field-error="true">{form.errors.upcomingPayments}</p>}
      </FormSection>

      <FormSection
        id="ideas"
        title="Cost reduction ideas"
        icon={Lightbulb}
        actions={<Button type="button" size="sm" variant="outline" onClick={() => form.set('costReductionSuggestions', [...ideas, { area: '', savingPerUnit: null, impact: 'Medium', description: '' }])}><Plus className="mr-1 h-4 w-4" /> Add</Button>}
      >
        {ideas.length === 0 ? (
          <p className="text-sm text-muted-foreground">Note savings opportunities to track on the dashboard.</p>
        ) : (
          <div className="space-y-3">
            {ideas.map((c2, i) => (
              <div key={i} className="grid gap-2 rounded-md border p-2 sm:grid-cols-[1fr_150px_130px_36px]">
                <Input value={c2.area} placeholder="Area, e.g. Preform weight" onChange={(e) => form.set('costReductionSuggestions', ideas.map((x, j) => (j === i ? { ...x, area: e.target.value } : x)))} aria-label="Area" />
                <NumberInput value={c2.savingPerUnit} prefix="₹" suffix="/unit" onChange={(val) => form.set('costReductionSuggestions', ideas.map((x, j) => (j === i ? { ...x, savingPerUnit: val } : x)))} aria-label="Saving per unit" />
                <PlainSelect value={c2.impact} onChange={(val) => form.set('costReductionSuggestions', ideas.map((x, j) => (j === i ? { ...x, impact: val } : x)))} options={['High', 'Medium', 'Low']} />
                <Button type="button" variant="ghost" size="icon" aria-label="Remove" onClick={() => form.set('costReductionSuggestions', ideas.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4 text-muted-foreground" /></Button>
                <Input className="sm:col-span-4" value={c2.description} placeholder="What to change" onChange={(e) => form.set('costReductionSuggestions', ideas.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} aria-label="Description" />
              </div>
            ))}
          </div>
        )}
        {form.errors.costReductionSuggestions && <p className="mt-2 text-xs font-medium text-destructive" data-field-error="true">{form.errors.costReductionSuggestions}</p>}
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

export default FinanceForm;
