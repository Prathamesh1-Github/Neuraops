import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, BarChart3, ChevronDown, Download, FileWarning, Printer } from 'lucide-react';
import { useFetch } from '@/hooks/useFetch';
import { useAuth } from '@/lib/auth';
import { api, errorMessage } from '@/lib/api';
import { dateTime, toInputDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { PageHeader } from '@/components/common/PageHeader';
import { DataTable, type Column as TableColumn } from '@/components/common/DataTable';
import { ErrorState, LoadingState, Panel } from '@/components/common/ui';
import { ReportChart } from './ReportChart';
import { BasisTag, formatValue, SectionTitle, SeverityIcon, StatusLabel, TrendLabel } from './shared';
import { unreleasedModulesOf } from '@/lib/release';
import { UnderConstruction } from '@/components/common/UnderConstruction';
import type { Unit, Catalog, FilterKey, Finding, KpiDefinition, KpiValue, ReportDefinition, ReportResult, Row, TableSection } from './types';

const ALL = '__all';
const BASIS_SUFFIX = { standard: ' (std.)', estimate: ' (est.)', declared: ' (declared)', actual: '' } as const;

/** Date presets; the comparison period is always the same length just before (or last year). */
function preset(key: string): { from: string; to: string } {
  const now = new Date();
  const d = (y: number, m: number, day: number) => toInputDate(new Date(y, m, day));
  const today = toInputDate(now);
  const back = (n: number) => toInputDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (n - 1)));
  const q = Math.floor(now.getMonth() / 3) * 3;
  switch (key) {
    case '7d': return { from: back(7), to: today };
    case '90d': return { from: back(90), to: today };
    case 'month': return { from: d(now.getFullYear(), now.getMonth(), 1), to: today };
    case 'last-month': return { from: d(now.getFullYear(), now.getMonth() - 1, 1), to: d(now.getFullYear(), now.getMonth(), 0) };
    case 'quarter': return { from: d(now.getFullYear(), q, 1), to: today };
    case 'year': return { from: d(now.getFullYear(), 0, 1), to: today };
    default: return { from: back(30), to: today };
  }
}
const PRESETS = [
  ['7d', 'Last 7 days'],
  ['30d', 'Last 30 days'],
  ['90d', 'Last 90 days'],
  ['month', 'This month'],
  ['last-month', 'Last month'],
  ['quarter', 'This quarter'],
  ['year', 'This year'],
] as const;

interface Option { value: string; label: string }

/** Dimension options, loaded only for filters the report uses and the user may see. */
function useFilterOptions(filters: FilterKey[]) {
  const { can } = useAuth();
  const want = (k: FilterKey, perm: string) => filters.includes(k) && can(perm);
  const machines = useFetch<Option[]>(want('machine', 'machines.view') ? '/machine' : null, (r) => (r.machines ?? []).map((m: { machineId: string; machineName: string }) => ({ value: m.machineId, label: `${m.machineId} · ${m.machineName}` })));
  const products = useFetch<Option[]>(want('product', 'products.view') ? '/products' : null, (r) => (r.products ?? []).map((p: { _id: string; productName: string }) => ({ value: p._id, label: p.productName })));
  const customers = useFetch<Option[]>(want('customer', 'customers.view') ? '/businessCustomer' : null, (r) => (r.customers ?? []).map((c: { _id: string; customerName: string }) => ({ value: c._id, label: c.customerName })));
  const suppliers = useFetch<Option[]>(want('supplier', 'suppliers.view') ? '/suppliers' : null, (r) => (r.suppliers ?? []).map((s: { supplierName: string }) => ({ value: s.supplierName, label: s.supplierName })));
  const raws = useFetch<Option[]>(want('material', 'inventory.view') ? '/rawmaterial' : null, (r) => (r.rawMaterials ?? []).map((m: { rawMaterialCode: string; rawMaterialName: string }) => ({ value: m.rawMaterialCode, label: `${m.rawMaterialCode} · ${m.rawMaterialName}` })));
  const packs = useFetch<Option[]>(want('material', 'inventory.view') ? '/packaging-materials' : null, (r) => (r.materials ?? []).map((m: { rawMaterialCode: string; rawMaterialName: string }) => ({ value: m.rawMaterialCode, label: `${m.rawMaterialCode} · ${m.rawMaterialName}` })));
  const opts: Partial<Record<FilterKey, Option[]>> = {
    machine: machines.data,
    product: products.data,
    customer: customers.data,
    supplier: suppliers.data,
    material: raws.data || packs.data ? [...(raws.data ?? []), ...(packs.data ?? [])] : undefined,
    shift: filters.includes('shift') ? ['General', 'Day', 'Night'].map((s) => ({ value: s, label: s })) : undefined,
  };
  return opts;
}

const FILTER_LABEL: Record<FilterKey, string> = { machine: 'Machine', product: 'Product', shift: 'Shift', customer: 'Customer', supplier: 'Supplier', material: 'Material' };

export default function ReportView() {
  const { key = '' } = useParams();
  const { can, module } = useAuth();
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  const catalog = useFetch<Catalog>('/intelligence/catalog');
  const kpiDefs = useFetch<KpiDefinition[]>('/intelligence/kpis', (r) => r.kpis);
  const def: ReportDefinition | undefined = useMemo(
    () => catalog.data?.sections.flatMap((s) => s.reports).find((r) => r.key === key),
    [catalog.data, key],
  );
  const query = params.toString();
  const report = useFetch<ReportResult>(key && def?.implemented !== false ? `/intelligence/reports/${key}${query ? `?${query}` : ''}` : null);
  const options = useFilterOptions(def?.filters ?? []);
  const [exporting, setExporting] = useState(false);

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '' || v === ALL) next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  };

  const exportCsv = async () => {
    setExporting(true);
    try {
      const res = await api.get(`/intelligence/reports/${key}/export${query ? `?${query}` : ''}`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data as Blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${key}_${report.data?.period.from ?? ''}_${report.data?.period.to ?? ''}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast({ title: 'Export failed', description: errorMessage(e), variant: 'destructive' });
    } finally {
      setExporting(false);
    }
  };

  // Not built yet, or needs a module the current release does not offer: the API refuses it; explain instead.
  const notInRelease = def ? unreleasedModulesOf(def, module) : [];
  if (def && (!def.implemented || notInRelease.length)) {
    return (
      <UnderConstruction
        name={def.title}
        planned={`${def.objective}${notInRelease.length ? ` It needs ${notInRelease.map((m) => m.name).join(', ')}.` : ''}`}
      />
    );
  }

  const r = report.data;
  const from = params.get('from') ?? r?.period.from ?? '';
  const to = params.get('to') ?? r?.period.to ?? '';

  return (
    <div className="print:text-[11px]">
      <Link to="/reports" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground print:hidden">
        <ArrowLeft className="h-4 w-4" /> All reports
      </Link>
      <PageHeader
        title={def?.title ?? r?.title ?? 'Report'}
        icon={BarChart3}
        description={
          <>
            {def?.objective ?? r?.objective}
            {r && <span className="ml-1 text-xs">({r.catalogId})</span>}
          </>
        }
        actions={
          <div className="flex gap-2 print:hidden">
            <Button variant="outline" size="sm" onClick={() => window.print()} disabled={!r}>
              <Printer className="mr-1.5 h-4 w-4" /> Print / PDF
            </Button>
            {can('reports.export') && (
              <Button size="sm" onClick={exportCsv} disabled={!r || exporting}>
                <Download className="mr-1.5 h-4 w-4" /> {exporting ? 'Exporting…' : 'Export CSV'}
              </Button>
            )}
          </div>
        }
      />

      {/* Filters — one row, above everything they affect. */}
      <div className="mb-6 flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3 shadow-sm print:hidden">
        <div className="space-y-1">
          <Label className="text-xs">Period</Label>
          <Select value="" onValueChange={(v) => set(preset(v))}>
            <SelectTrigger className="h-9 w-[150px]"><SelectValue placeholder="Quick range" /></SelectTrigger>
            <SelectContent>{PRESETS.map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="rep-from" className="text-xs">From</Label>
          <Input id="rep-from" type="date" className="h-9 w-[150px]" value={from} max={to || undefined} onChange={(e) => set({ from: e.target.value })} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="rep-to" className="text-xs">To</Label>
          <Input id="rep-to" type="date" className="h-9 w-[150px]" value={to} min={from || undefined} onChange={(e) => set({ to: e.target.value })} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Compare with</Label>
          <Select value={params.get('compare') ?? 'previous'} onValueChange={(v) => set({ compare: v === 'previous' ? null : v })}>
            <SelectTrigger className="h-9 w-[170px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="previous">Previous period</SelectItem>
              <SelectItem value="last-year">Same period last year</SelectItem>
              <SelectItem value="none">No comparison</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {(def?.filters ?? []).map((f) =>
          options[f] ? (
            <div key={f} className="space-y-1">
              <Label className="text-xs">{FILTER_LABEL[f]}</Label>
              <Select value={params.get(f) ?? ALL} onValueChange={(v) => set({ [f]: v })}>
                <SelectTrigger className="h-9 w-[190px]"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All</SelectItem>
                  {options[f]!.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          ) : null,
        )}
        {(def?.options ?? []).map((o) => (
          <div key={o.key} className="space-y-1">
            <Label htmlFor={`opt-${o.key}`} className="text-xs">{o.label}{o.unit ? ` (${o.unit})` : ''}</Label>
            <Input
              id={`opt-${o.key}`}
              type="number"
              className="h-9 w-[130px]"
              min={o.min}
              max={o.max}
              defaultValue={params.get(o.key) ?? o.default}
              onBlur={(e) => set({ [o.key]: e.target.value === String(o.default) ? null : e.target.value })}
            />
          </div>
        ))}
        {query && (
          <Button variant="ghost" size="sm" className="h-9" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
            Reset
          </Button>
        )}
      </div>

      {report.loading && !r ? (
        <LoadingState label="Calculating report…" />
      ) : report.error ? (
        <ErrorState message={report.error} onRetry={report.reload} />
      ) : r ? (
        <div className={cn('transition-opacity', report.loading && 'opacity-60')}>
          <Completeness r={r} />

          {r.kpis.length > 0 && (
            <>
              <SectionTitle aside={<span className="text-xs text-muted-foreground">{r.period.from} → {r.period.to}{r.comparison ? ` · vs ${r.comparison.label.toLowerCase()} (${r.comparison.from} → ${r.comparison.to})` : ''}</span>}>
                Key figures
              </SectionTitle>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {r.kpis.map((k) => <KpiCard key={k.id} k={k} hasComparison={!!r.comparison} />)}
              </div>
            </>
          )}

          {r.findings.length > 0 && (
            <>
              <SectionTitle>Findings and exceptions</SectionTitle>
              <div className="space-y-2">{r.findings.map((f, i) => <FindingCard key={i} f={f} />)}</div>
            </>
          )}

          <SectionTitle>Analysis</SectionTitle>
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {r.sections.map((s) =>
              s.kind === 'chart' ? <ReportChart key={s.id} section={s} /> : <ReportTable key={s.id} section={s} name={`${r.key}-${s.id}`} />,
            )}
          </div>

          <SectionTitle>Methodology</SectionTitle>
          <Methodology r={r} defs={kpiDefs.data ?? []} />
          <p className="mt-4 text-xs text-muted-foreground">
            Generated {dateTime(r.generatedAt)} · records used:{' '}
            {Object.entries(r.completeness.recordsUsed).map(([k, v]) => `${v.toLocaleString('en-IN')} ${k}`).join(', ') || '—'}
          </p>
        </div>
      ) : null}
    </div>
  );
}

function Completeness({ r }: { r: ReportResult }) {
  const [open, setOpen] = useState(r.completeness.status === 'insufficient');
  const c = r.completeness;
  const tone = c.status === 'complete' ? 'border-success/40 bg-success/5' : c.status === 'partial' ? 'border-primary/30 bg-primary/5' : 'border-warning/50 bg-warning/5';
  const label = c.status === 'complete' ? 'Complete data' : c.status === 'partial' ? 'Partial — read the notes' : 'Insufficient data';
  return (
    <div className={cn('mb-2 rounded-lg border px-4 py-3 text-sm', tone)}>
      <button type="button" className="flex w-full items-center justify-between gap-2 text-left" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <span className="inline-flex items-center gap-2 font-medium">
          <FileWarning className="h-4 w-4" aria-hidden /> Data completeness: {label}
          {c.missingInputs.length > 0 && <span className="font-normal text-muted-foreground">· {c.missingInputs.length} missing input{c.missingInputs.length === 1 ? '' : 's'}</span>}
        </span>
        <ChevronDown className={cn('h-4 w-4 transition-transform print:hidden', open && 'rotate-180')} />
      </button>
      {/* Always printed: a report on paper must carry its limits. */}
      {(
        <div className={cn('mt-3 gap-4 md:grid-cols-2', open ? 'grid' : 'hidden print:grid')}>
          <div>
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Notes and limits</div>
            <ul className="list-disc space-y-1 pl-4 text-muted-foreground">{c.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
          </div>
          {c.missingInputs.length > 0 && (
            <div>
              <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Inputs that would complete this report</div>
              <ul className="list-disc space-y-1 pl-4 text-muted-foreground">{c.missingInputs.map((m) => <li key={m}>{m}</li>)}</ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function KpiCard({ k, hasComparison }: { k: KpiValue; hasComparison: boolean }) {
  return (
    <div className="flex min-w-0 flex-col rounded-lg border bg-card p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <span className="text-sm font-medium text-muted-foreground">{k.name}</span>
        <BasisTag basis={k.basis} />
      </div>
      <div className="figure mt-2 text-[26px] leading-none text-foreground tabular-nums">{formatValue(k.value, k.unit)}</div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        {hasComparison && k.previous !== null && <TrendLabel trend={k.trend} change={k.change} changeUnit={k.changeUnit} />}
        <StatusLabel status={k.status} />
      </div>
      <div className="mt-auto pt-2 text-xs text-muted-foreground">
        {k.previous !== null && <>Comparison: {formatValue(k.previous, k.unit)}</>}
        {k.target !== null && <> · Target {formatValue(k.target, k.unit)}</>}
        {k.note && <div>{k.note}</div>}
      </div>
    </div>
  );
}

function FindingCard({ f }: { f: Finding }) {
  return (
    <div className="rounded-lg border bg-card p-4 shadow-sm">
      <div className="flex items-start gap-2">
        <SeverityIcon severity={f.severity} className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{f.title}</span>
            <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{f.severity}</span>
            <span className={cn('rounded border px-1.5 py-px text-[10px] font-medium', f.nature === 'association' ? 'border-dashed border-warning/60 text-warning' : 'text-muted-foreground')}>
              {f.nature === 'association' ? 'Association — not proof of cause' : 'Measured fact'}
            </span>
            <BasisTag basis={f.basis} />
          </div>
          <p className="mt-1 text-sm">{f.observation}</p>
          {f.evidence.length > 0 && (
            <ul className="mt-2 list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">{f.evidence.map((e, i) => <li key={i}>{e}</li>)}</ul>
          )}
          {f.recommendation && <p className="mt-2 text-sm"><span className="font-medium">Recommended: </span>{f.recommendation}</p>}
        </div>
      </div>
    </div>
  );
}

function ReportTable({ section, name }: { section: TableSection; name: string }) {
  const columns: TableColumn<Row>[] = section.columns.map((c, i) => {
    const numeric = !!c.unit && c.unit !== 'text' && c.unit !== 'date';
    return {
      key: c.key,
      header: `${c.label}${c.basis ? BASIS_SUFFIX[c.basis] : ''}`,
      align: numeric ? 'right' : 'left',
      value: (row) => row[c.key],
      cell: (row) => {
        const v = row[c.key];
        const unit = c.unit ?? (typeof row.unit === 'string' && c.key !== 'kpi' && typeof v === 'number' ? (row.unit as Unit) : undefined);
        return <span className={cn(numeric && 'tabular-nums', i === 0 && 'font-medium')}>{formatValue(v, unit)}</span>;
      },
      hideOnMobile: i > 3,
    };
  });
  const wide = section.columns.length > 6;
  return (
    <Panel title={section.title} description={section.description} className={cn(wide && 'xl:col-span-2')} bodyClassName="p-0">
      <DataTable rows={section.rows} columns={columns} rowKey={(row) => section.columns.map((c) => String(row[c.key] ?? '')).join('|')} pageSize={15} exportName={name} dense empty={<p className="p-6 text-center text-sm text-muted-foreground">Nothing to show for this period.</p>} />
    </Panel>
  );
}

function Methodology({ r, defs }: { r: ReportResult; defs: KpiDefinition[] }) {
  const used = defs.filter((d) => r.kpis.some((k) => k.id === d.id));
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="How this report is calculated">
        <ul className="list-disc space-y-1.5 pl-4 text-sm text-muted-foreground">{r.methodology.map((m, i) => <li key={i}>{m}</li>)}</ul>
      </Panel>
      <Panel title="KPI definitions" description={<Link to="/reports/kpis" className="underline">All KPI definitions</Link>}>
        <dl className="space-y-3 text-sm">
          {used.map((d) => (
            <div key={d.id}>
              <dt className="font-medium">{d.name} <span className="text-xs font-normal text-muted-foreground">v{d.version}</span></dt>
              <dd className="text-muted-foreground"><code className="text-xs">{d.formula}</code></dd>
            </div>
          ))}
        </dl>
      </Panel>
    </div>
  );
}
