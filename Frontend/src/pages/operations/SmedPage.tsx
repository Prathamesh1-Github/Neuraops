import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Repeat } from 'lucide-react';
import { useFetch } from '@/hooks/useFetch';
import { date, num, toInputDate, today } from '@/lib/format';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, LoadingState, Panel } from '@/components/common/ui';
import { PlainSelect } from '@/components/form/fields';
import type { Machine } from '@/types';
import { SectionLabel } from './shared';

interface Smed {
  period: { from: string; to: string };
  changeovers: number;
  internalMinutes: number;
  externalMinutes: number;
  internalShare: number | null;
  transitions: Array<{ machine: string; from: string; to: string; count: number; avgInternal: number; avgExternal: number; internalShare: number | null; bestInternal: number; gapToBest: number; last: string }>;
  coverage: { entriesWithChangeover: number; entriesWithDetail: number; changeoverMinutes: number };
  method: string[];
  limits: string[];
}

const PERIODS = { '30': 'Last 30 days', '90': 'Last 90 days', '180': 'Last 180 days' } as const;
const addDaysInput = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00`);
  x.setDate(x.getDate() + n);
  return toInputDate(x);
};

/** SMED: changeovers recorded with detail (owner decision D11), per machine and product transition. */
export default function SmedPage() {
  const [days, setDays] = useState<keyof typeof PERIODS>('90');
  const [machine, setMachine] = useState('');
  const machines = useFetch<Machine[]>('/machine', (r) => r.machines);
  const to = today();
  const res = useFetch<Smed>(`/operations/smed?from=${addDaysInput(to, -(Number(days) - 1))}&to=${to}${machine ? `&machine=${encodeURIComponent(machine)}` : ''}`);
  const r = res.data;
  return (
    <div className="mx-auto max-w-6xl">
      <Link to="/operations" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Operations</Link>
      <PageHeader
        title="SMED — changeovers"
        icon={Repeat}
        description="Changeovers recorded with detail on machine entries. Internal minutes stop the machine; SMED moves work to external and shortens what stays internal. The best recorded internal time per transition is a demonstrated benchmark, not a target."
        actions={
          <div className="flex flex-wrap gap-2">
            <PlainSelect value={days} onChange={(v) => setDays(v as keyof typeof PERIODS)} options={Object.entries(PERIODS).map(([value, label]) => ({ value, label }))} className="h-9 w-[150px]" />
            <PlainSelect value={machine || 'all'} onChange={(v) => setMachine(v === 'all' ? '' : v)} options={[{ value: 'all', label: 'All machines' }, ...(machines.data ?? []).map((m) => ({ value: m.machineId, label: `${m.machineId} · ${m.machineName}` }))]} className="h-9 w-[220px]" />
          </div>
        }
      />
      {res.loading && !r ? <LoadingState /> : res.error ? <ErrorState message={res.error} onRetry={res.reload} /> : r ? (
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-4">
            <Tile label="Changeovers with detail" value={num(r.changeovers)} sub={`${r.coverage.entriesWithDetail} of ${r.coverage.entriesWithChangeover} entries with changeover time`} />
            <Tile label="Internal (machine stopped)" value={`${num(r.internalMinutes)} min`} />
            <Tile label="External (machine running)" value={`${num(r.externalMinutes)} min`} />
            <Tile label="Internal share" value={r.internalShare === null ? '—' : `${r.internalShare}%`} />
          </div>
          {r.transitions.length ? (
            <Panel title="By machine and transition" description="Ranked by the gap to the transition's own best internal time." bodyClassName="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b text-left text-xs text-muted-foreground">
                    <tr><th className="px-4 py-2 font-medium">Machine</th><th className="px-4 py-2 font-medium">From → to</th><th className="px-4 py-2 text-right font-medium">Count</th><th className="px-4 py-2 text-right font-medium">Avg internal</th><th className="px-4 py-2 text-right font-medium">Avg external</th><th className="px-4 py-2 text-right font-medium">Internal share</th><th className="px-4 py-2 text-right font-medium">Best internal</th><th className="px-4 py-2 text-right font-medium">Gap to best</th><th className="px-4 py-2 font-medium">Last</th></tr>
                  </thead>
                  <tbody className="divide-y tabular-nums">
                    {r.transitions.map((x, i) => (
                      <tr key={i}>
                        <td className="px-4 py-2">{x.machine}</td>
                        <td className="px-4 py-2">{x.from} → {x.to}</td>
                        <td className="px-4 py-2 text-right">{x.count}</td>
                        <td className="px-4 py-2 text-right">{x.avgInternal} min</td>
                        <td className="px-4 py-2 text-right">{x.avgExternal} min</td>
                        <td className="px-4 py-2 text-right">{x.internalShare ?? '—'}%</td>
                        <td className="px-4 py-2 text-right">{x.bestInternal} min</td>
                        <td className="px-4 py-2 text-right font-semibold">{x.gapToBest} min</td>
                        <td className="px-4 py-2 text-xs text-muted-foreground">{date(x.last)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          ) : <EmptyState icon={Repeat} title="No changeover detail yet" description="Operators can add changeover detail (from/to product, internal and external minutes) on the machine daily entry." />}
          <Panel title="Method and limits">
            <div className="grid gap-4 text-sm md:grid-cols-2">
              <div><SectionLabel>How it is calculated</SectionLabel><ul className="list-disc space-y-1 pl-4">{r.method.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
              <div><SectionLabel>Limits</SectionLabel><ul className="list-disc space-y-1 pl-4 text-muted-foreground">{r.limits.map((x, i) => <li key={i}>{x}</li>)}</ul></div>
            </div>
          </Panel>
        </div>
      ) : null}
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-lg border bg-card p-3 shadow-sm">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="figure text-2xl">{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}
