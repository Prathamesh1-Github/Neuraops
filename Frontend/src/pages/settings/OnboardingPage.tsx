import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Check, Clock, Loader2, Rocket } from 'lucide-react';
import { ErrorState, LoadingState, Panel } from '@/components/common/ui';
import { Button } from '@/components/ui/button';
import { useMutation } from '@/components/admin/kit';
import { useFetch } from '@/hooks/useFetch';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';
import { CompanySettingsPage } from './CompanySettingsPage';
import { ModulesPage } from './ModulesPage';

interface Onboarding {
  status: string;
  completedAt: string | null;
  steps: Array<{ key: string; title: string; done: boolean; missing?: string[] }>;
}

const FIELD_LABEL: Record<string, string> = { legalName: 'legal name', phone: 'phone', address: 'address', city: 'city', state: 'state', postalCode: 'PIN code' };

/** Company Admin's first steps: profile → modules → submit → NeuraOps approval → ACTIVE. */
export function OnboardingPage() {
  const auth = useAuth();
  const mutate = useMutation();
  const state = useFetch<Onboarding>('/company/onboarding');
  const [busy, setBusy] = useState(false);

  if (auth.company?.company.status === 'ACTIVE') return <Navigate to="/" replace />;
  if (state.loading && !state.data) return <LoadingState className="mt-16" />;
  if (state.error) return <ErrorState className="mt-16" message={state.error} onRetry={state.reload} />;
  const steps = state.data?.steps ?? [];
  const step = (k: string) => steps.find((s) => s.key === k);
  const doneCount = steps.filter((s) => s.done).length;
  const submitted = !!state.data?.completedAt;
  const ready = step('profile')?.done && step('modules')?.done;

  const complete = async () => {
    setBusy(true);
    const res = await mutate(() => api.post<Onboarding & { activated: boolean }>('/company/onboarding/complete'), {
      success: 'Submitted for review',
      description: 'You’ll get an email when NeuraOps approves your modules.',
      error: 'Not submitted',
    });
    setBusy(false);
    if (res) {
      state.reload();
      await auth.reload();
    }
  };

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-6 rounded-xl border bg-card p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-primary">Welcome to NeuraOps</p>
            <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight sm:text-[28px]">Set up {auth.company?.company.name}</h1>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">
              Confirm your company details and choose the modules your plant needs. The NeuraOps team approves them, and your ERP opens.
            </p>
          </div>
          <div className="text-right">
            <div className="font-display text-3xl font-semibold tabular-nums">{doneCount}/{steps.length}</div>
            <div className="text-xs text-muted-foreground">steps done</div>
          </div>
        </div>
        <div className="mt-5 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={doneCount} aria-valuemin={0} aria-valuemax={steps.length} aria-label="Onboarding progress">
          <div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${(doneCount / Math.max(steps.length, 1)) * 100}%` }} />
        </div>
        <ol className="mt-5 grid gap-3 sm:grid-cols-5">
          {steps.map((s, i) => (
            <li key={s.key} className="flex items-start gap-2 text-sm">
              <span className={cn('mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold', s.done ? 'bg-success text-success-foreground' : 'bg-muted text-muted-foreground')}>
                {s.done ? <Check className="h-3 w-3" /> : i + 1}
              </span>
              <span className={cn(s.done ? 'text-foreground' : 'text-muted-foreground')}>{s.title}</span>
            </li>
          ))}
        </ol>
      </div>

      {submitted ? (
        <Panel>
          <div className="flex items-start gap-3">
            <Clock className="mt-0.5 h-5 w-5 text-warning" />
            <div>
              <h2 className="font-medium">Waiting for the NeuraOps team</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Your company becomes active as soon as a module is approved — we’ll email you. Meanwhile you can invite employees from{' '}
                <Link className="font-medium text-primary hover:underline" to="/settings/employees">Employees</Link>; they can sign in once the company is active.
              </p>
            </div>
          </div>
          <div className="mt-6"><ModulesPage embedded onRequested={state.reload} /></div>
        </Panel>
      ) : (
        <div className="grid gap-8">
          <section aria-labelledby="ob-profile">
            <StepTitle id="ob-profile" n={1} done={!!step('profile')?.done} title="Company details" note={step('profile')?.missing?.length ? `Still needed: ${step('profile')!.missing!.map((m) => FIELD_LABEL[m] ?? m).join(', ')}` : undefined} />
            <CompanySettingsPage embedded onSaved={state.reload} />
          </section>
          <section aria-labelledby="ob-modules">
            <StepTitle id="ob-modules" n={2} done={!!step('modules')?.done} title="Choose your modules" note="Pick what your plant needs. Dependencies are added for you." />
            <ModulesPage embedded onRequested={state.reload} />
          </section>
          <section aria-labelledby="ob-submit" className="rounded-xl border bg-card p-6 shadow-sm">
            <StepTitle id="ob-submit" n={3} done={false} title="Submit for review" />
            <p className="text-sm text-muted-foreground">
              {ready ? 'Everything is in place. Submit and the NeuraOps team will review your module requests.' : 'Complete the company details and request at least one module first.'}
            </p>
            <Button className="mt-4" onClick={complete} disabled={!ready || busy}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Rocket className="mr-2 h-4 w-4" />}
              Submit for review
            </Button>
          </section>
        </div>
      )}
    </div>
  );
}

function StepTitle({ id, n, title, done, note }: { id: string; n: number; title: string; done: boolean; note?: string }) {
  return (
    <div className="mb-3 flex items-start gap-3">
      <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold', done ? 'bg-success text-success-foreground' : 'bg-primary text-primary-foreground')}>
        {done ? <Check className="h-4 w-4" /> : n}
      </span>
      <div>
        <h2 id={id} className="font-display text-lg font-semibold">{title}</h2>
        {note && <p className="text-sm text-muted-foreground">{note}</p>}
      </div>
    </div>
  );
}
