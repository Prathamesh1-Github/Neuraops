import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Search, Sigma } from 'lucide-react';
import { useFetch } from '@/hooks/useFetch';
import { Input } from '@/components/ui/input';
import { PageHeader } from '@/components/common/PageHeader';
import { ErrorState, LoadingState } from '@/components/common/ui';
import { BasisTag } from './shared';
import type { KpiDefinition } from './types';

const GROUPS: Record<string, string> = {
  prod: 'Production', oee: 'OEE', machine: 'Machine', time: 'Time', cycle: 'Cycle time', loss: 'Losses', quality: 'Quality',
  energy: 'Energy', inv: 'Inventory', mat: 'Materials', proc: 'Procurement', cost: 'Costing', profit: 'Profitability',
  sales: 'Sales', fulfil: 'Delivery',
};
const DIRECTION = { 'higher-better': 'Higher is better', 'lower-better': 'Lower is better', neutral: 'Context-dependent' } as const;

export default function KpiRegistryPage() {
  const kpis = useFetch<KpiDefinition[]>('/intelligence/kpis', (r) => r.kpis);
  const [q, setQ] = useState('');
  const groups = useMemo(() => {
    const term = q.trim().toLowerCase();
    const list = (kpis.data ?? []).filter((k) => !term || `${k.id} ${k.name} ${k.description} ${k.formula}`.toLowerCase().includes(term));
    const out = new Map<string, KpiDefinition[]>();
    for (const k of list) {
      const g = GROUPS[k.id.split('.')[0]] ?? 'Other';
      out.set(g, [...(out.get(g) ?? []), k]);
    }
    return [...out];
  }, [kpis.data, q]);

  return (
    <div>
      <Link to="/reports" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> All reports</Link>
      <PageHeader
        title="KPI definitions"
        icon={Sigma}
        description="Every KPI the reports show, with its formula, inputs and aggregation. Ratios are always calculated from sums, never by averaging percentages. Thresholds are NeuraOps defaults or values your company set — not industry benchmarks."
      />
      <div className="relative mb-6 w-full max-w-sm">
        <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search KPIs" className="pl-8" aria-label="Search KPIs" />
      </div>
      {kpis.loading && !kpis.data ? <LoadingState /> : kpis.error ? <ErrorState message={kpis.error} onRetry={kpis.reload} /> : (
        groups.map(([group, list]) => (
          <section key={group} className="mb-8">
            <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground">{group}</h2>
            <div className="grid gap-3 lg:grid-cols-2">
              {list.map((k) => (
                <article key={k.id} className="rounded-lg border bg-card p-4 shadow-sm">
                  <header className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-medium">{k.name}</h3>
                      <div className="text-xs text-muted-foreground"><code>{k.id}</code> · v{k.version} · {k.unit} · {DIRECTION[k.direction]}</div>
                    </div>
                    <BasisTag basis={k.basis} />
                  </header>
                  <p className="mt-2 text-sm text-muted-foreground">{k.description}</p>
                  <div className="mt-3 rounded-md bg-muted/60 px-3 py-2 font-mono text-xs">{k.formula}</div>
                  <dl className="mt-3 grid grid-cols-[110px_1fr] gap-x-3 gap-y-1 text-xs">
                    <dt className="text-muted-foreground">Inputs</dt><dd>{k.inputs.join('; ')}</dd>
                    <dt className="text-muted-foreground">Aggregation</dt><dd>{k.aggregation} · {k.frequency}</dd>
                    <dt className="text-muted-foreground">Dimensions</dt><dd>{k.dimensions.join(', ')}</dd>
                    <dt className="text-muted-foreground">Target</dt>
                    <dd>{k.thresholds ? `${k.thresholds.target} (critical beyond ${k.thresholds.critical}) — ${k.thresholds.source}` : 'Not configured'}</dd>
                    {k.reference && (<><dt className="text-muted-foreground">Reference</dt><dd>{k.reference}</dd></>)}
                  </dl>
                </article>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
