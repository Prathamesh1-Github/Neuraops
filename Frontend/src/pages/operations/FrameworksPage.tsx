import { Link } from 'react-router-dom';
import { ArrowLeft, Compass } from 'lucide-react';
import { useFetch } from '@/hooks/useFetch';
import { num } from '@/lib/format';
import { PageHeader } from '@/components/common/PageHeader';
import { ErrorState, LoadingState } from '@/components/common/ui';
import { ReadinessBadge, SectionLabel } from './shared';
import type { Readiness } from './types';

interface Framework {
  key: string;
  letter: string;
  name: string;
  readiness: Readiness;
  reason: string;
  usesData: string[];
  missingData: string[];
  availableIn: string[];
  phase: number;
  coverage: Array<{ label: string; count: number }>;
}

const ORDER: Readiness[] = ['ready', 'partial', 'not-ready'];
const HEADINGS: Record<Readiness, string> = {
  ready: 'Ready: the data NeuraOps holds is enough',
  partial: 'Partially ready: some calculations now, more data needed for the rest',
  'not-ready': 'Not ready: essential data or workflow is missing',
};

export default function FrameworksPage() {
  const { data, loading, error, reload } = useFetch<{ frameworks: Framework[]; summary: { ready: number; partial: number; notReady: number }; coverageWindowDays: number }>('/operations/frameworks');
  return (
    <div>
      <Link to="/operations" className="mb-3 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Operations</Link>
      <PageHeader
        title="Framework readiness"
        icon={Compass}
        description="The 26 operational-excellence frameworks, what each can do with the data NeuraOps records today, and what is missing. Record counts are your company’s data in the last 120 days."
      />
      {loading && !data ? <LoadingState /> : error ? <ErrorState message={error} onRetry={reload} /> : data ? (
        <div className="space-y-8">
          <p className="text-sm text-muted-foreground">{data.summary.ready} ready · {data.summary.partial} partially ready · {data.summary.notReady} not ready</p>
          {ORDER.map((r) => (
            <section key={r}>
              <h2 className="mb-3 text-[15px] font-semibold">{HEADINGS[r]}</h2>
              <div className="grid gap-3 md:grid-cols-2">
                {data.frameworks.filter((f) => f.readiness === r).map((f) => (
                  <article key={f.key} className="rounded-lg border bg-card p-4 shadow-sm">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="font-semibold"><span className="mr-1.5 text-muted-foreground">{f.letter}.</span>{f.name}</h3>
                      <ReadinessBadge readiness={f.readiness} />
                    </div>
                    <p className="mt-1.5 text-sm">{f.reason}</p>
                    <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                      {f.availableIn.length > 0 && <div><SectionLabel>In NeuraOps</SectionLabel><ul className="space-y-0.5">{f.availableIn.map((x) => <li key={x}>{x}</li>)}</ul></div>}
                      {f.missingData.length > 0 && <div><SectionLabel>Missing</SectionLabel><ul className="space-y-0.5 text-muted-foreground">{f.missingData.map((x) => <li key={x}>{x}</li>)}</ul></div>}
                    </div>
                    {f.coverage.length > 0 && (
                      <p className="mt-3 text-xs text-muted-foreground">Your data: {f.coverage.map((c) => `${num(c.count)} ${c.label}`).join(' · ')}</p>
                    )}
                    <p className="mt-1 text-xs text-muted-foreground">Planned phase {f.phase}</p>
                  </article>
                ))}
              </div>
            </section>
          ))}
        </div>
      ) : null}
    </div>
  );
}
