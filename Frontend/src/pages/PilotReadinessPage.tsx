import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, CircleX, Loader2, ShieldCheck } from 'lucide-react';
import { api, errorMessage, fieldErrors } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFetch } from '@/hooks/useFetch';
import { useToast } from '@/hooks/use-toast';
import { date, dateTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, LoadingState, Panel, StatusBadge } from '@/components/common/ui';

interface Check { id: string; label: string; passed: boolean; detail: string }
interface Signoff { id: string; at: string; by: string | null; role: string | null; note: string; pilotStartedAt: string; report: Check[] }
interface Report {
  mode: 'legacy' | 'pilot' | 'unified';
  pilotStartedAt: string | null;
  ready: boolean;
  minimumDays: number;
  checks: Check[];
  signoff: { at: string; by: string | null; note: string } | null;
  signoffs: Signoff[];
}

/**
 * D8 slice 7 (owner decision 2026-11-25): the checks a company must pass before a Super Admin may move it from the
 * pilot to unified production recording, computed by the server, and the Production Manager's sign-off.
 */
export default function PilotReadinessPage() {
  const { can } = useAuth();
  const { toast } = useToast();
  const report = useFetch<Report>('/production-readiness');
  const [note, setNote] = useState('');
  const [ready, setReady] = useState(false);
  const [attest, setAttest] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (report.loading && !report.data) return <LoadingState />;
  if (report.error || !report.data) return <ErrorState message={report.error ?? 'Not found'} onRetry={report.reload} />;
  const r = report.data;
  const others = r.checks.filter((c) => c.id !== 'signoff');
  const othersPass = others.length > 0 && others.every((c) => c.passed);

  const signOff = async () => {
    setError(null);
    if (!note.trim()) return setError('Say what you reviewed.');
    if (!ready) return setError('Confirm that the plant is operationally ready.');
    if (!attest) return setError('Confirm that no critical production workflow defect is open.');
    setBusy(true);
    try {
      await api.post('/production-readiness/signoff', { note: note.trim(), operationalReadiness: true, noCriticalDefects: true });
      toast({ title: 'Pilot verification signed off', description: 'A Super Admin can now move the company to unified production recording.' });
      setNote('');
      setReady(false);
      setAttest(false);
      report.reload();
    } catch (e) {
      const f = fieldErrors(e);
      setError(f.note ?? f.operationalReadiness ?? f.noCriticalDefects ?? errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Pilot readiness"
        icon={ShieldCheck}
        description="Before a Super Admin moves the company to unified production recording, every check below must pass and a Production Manager must sign off the report. The checks are computed from your records each time you open this page."
      />

      {r.mode === 'legacy' && (
        <Panel title="Not in the pilot"><EmptyState icon={ShieldCheck} title="The production run entry pilot has not started" description="A Super Admin starts the pilot; the checks appear here then." /></Panel>
      )}

      {r.mode === 'unified' && (
        <Panel title="Unified production recording" description="The pilot is complete. Machine-made production is recorded with the production run entry only.">
          <p className="text-sm text-muted-foreground" id="readiness-unified">The company passed the pilot verification. The sign-offs below are kept as the record of it.</p>
        </Panel>
      )}

      {r.mode === 'pilot' && (
        <>
          <Panel
            title="Verification"
            description={`Pilot started ${r.pilotStartedAt ? date(r.pilotStartedAt) : '—'}. At least ${r.minimumDays} production days with unified runs are needed.`}
            actions={<StatusBadge status={r.ready ? 'Ready for unified' : 'Not ready'} tone={r.ready ? 'good' : 'warn'} />}
            bodyClassName="p-0"
          >
            <ul className="divide-y" id="readiness-checks" data-ready={r.ready ? 'true' : 'false'}>
              {r.checks.map((c) => (
                <li key={c.id} className="flex items-start gap-3 px-4 py-3" data-check={c.id} data-passed={c.passed ? 'true' : 'false'}>
                  {c.passed ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" /> : <CircleX className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />}
                  <div className="min-w-0">
                    <div className={cn('text-sm font-medium', !c.passed && 'text-destructive')}>{c.label}</div>
                    <div className="text-xs text-muted-foreground">{c.detail}</div>
                    {c.id === 'unlinked_entries' && !c.passed && <Link to="/run-links" className="text-xs text-primary hover:underline">Review on Run links</Link>}
                  </div>
                </li>
              ))}
            </ul>
          </Panel>

          {can('production.signoff') ? (
            <Panel title="Sign off" description="Production Manager or Company Admin: confirm operational readiness. Your name, role, the time, your note, both confirmations and this report are recorded; a sign-off cannot be changed or deleted.">
              <div className="space-y-3" id="signoff-form">
                {!othersPass && <p className="text-sm text-muted-foreground" id="signoff-blocked">Every check above must pass before the report can be signed off.</p>}
                <label className="block space-y-1.5 text-sm" htmlFor="signoff-note">
                  <span className="font-medium">What you reviewed</span>
                  <Textarea id="signoff-note" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Reviewed the report with the shift leads; reconciliation and run links checked" disabled={!othersPass} />
                </label>
                <label className="flex items-start gap-2 text-sm">
                  <input id="signoff-ready" type="checkbox" className="mt-0.5 h-4 w-4" checked={ready} onChange={(e) => setReady(e.target.checked)} disabled={!othersPass} />
                  <span>The plant is operationally ready to record machine production with the production run entry only.</span>
                </label>
                <label className="flex items-start gap-2 text-sm">
                  <input id="signoff-defects" type="checkbox" className="mt-0.5 h-4 w-4" checked={attest} onChange={(e) => setAttest(e.target.checked)} disabled={!othersPass} />
                  <span>No critical production workflow defect is open (nothing that stops the plant recording production correctly with the run entry).</span>
                </label>
                {error && <p role="alert" id="signoff-error" className="text-sm font-medium text-destructive">{error}</p>}
                <Button id="signoff-submit" onClick={signOff} disabled={!othersPass || busy}>{busy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Sign off the pilot verification</Button>
              </div>
            </Panel>
          ) : (
            <p className="text-sm text-muted-foreground">A Production Manager or Company Admin signs off the report.</p>
          )}
        </>
      )}

      <Panel title="Sign-offs" bodyClassName="p-0">
        {r.signoffs.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" id="signoff-history">
              <thead className="border-b text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium">When · by</th><th className="px-4 py-2 font-medium">Note</th><th className="px-4 py-2 font-medium">Checks</th></tr></thead>
              <tbody className="divide-y">
                {r.signoffs.map((s) => (
                  <tr key={s.id} className="align-top">
                    <td className="px-4 py-2"><div className="whitespace-nowrap">{dateTime(s.at)}</div><div className="text-xs text-muted-foreground">{s.by ?? '—'}{s.role ? ` · ${s.role}` : ''}</div></td>
                    <td className="px-4 py-2">{s.note}</td>
                    <td className="px-4 py-2 whitespace-nowrap text-muted-foreground">{s.report.filter((c) => c.passed).length} of {s.report.length} passed</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <p className="px-4 py-3 text-sm text-muted-foreground">No sign-offs yet.</p>}
      </Panel>
    </div>
  );
}
