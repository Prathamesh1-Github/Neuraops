import { useRef, useState } from 'react';
import { Factory, Loader2 } from 'lucide-react';
import { DetailList, ErrorState, LoadingState, Panel } from '@/components/common/ui';
import { Pill, useMutation } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useFetch } from '@/hooks/useFetch';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';

type Mode = 'legacy' | 'pilot' | 'unified';
interface ModeInfo {
  companyId: string;
  mode: Mode;
  changedAt: string | null;
  changedBy: string | null;
  reason: string | null;
  history: Array<{ at: string; by: string | null; role: string; from?: Mode; to?: Mode; reason?: string }>;
}

const LABEL: Record<Mode, string> = { legacy: 'Legacy', pilot: 'Pilot', unified: 'Unified' };
const TONE: Record<Mode, 'muted' | 'info' | 'good'> = { legacy: 'muted', pilot: 'info', unified: 'good' };
const MEANING: Record<Mode, string> = {
  legacy: 'Machine daily entry and product daily entry, as before. The production run entry is not available.',
  pilot: 'The production run entry is available alongside the old entries; the same run cannot be posted twice.',
  unified: 'Production is recorded only with the run entry.',
};
/** Allowed moves (enforced by the API). Unified needs the documented pilot verification, which is not built yet. */
const MOVES: Record<Mode, Array<{ to: Mode; label: string }>> = {
  legacy: [{ to: 'pilot', label: 'Start the pilot' }],
  pilot: [{ to: 'legacy', label: 'Back to legacy' }],
  unified: [{ to: 'pilot', label: 'Back to pilot' }],
};

/**
 * Super Admin: the company's production recording mode (D8 rollout, owner decision Q3). Shows only the mode and its
 * audited changes — no production, stock or other ERP data of the company.
 */
export function ProductionModePanel({ companyId, companyName }: { companyId: string; companyName: string }) {
  const info = useFetch<ModeInfo>(`/platform/companies/${companyId}/production-recording-mode`);
  const mutate = useMutation();
  const [move, setMove] = useState<{ to: Mode; label: string } | null>(null);
  // Keeps the dialog's text while it fades out after closing.
  const shown = useRef<{ to: Mode; label: string } | null>(null);
  if (move) shown.current = move;
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);

  if (info.loading && !info.data) return <LoadingState />;
  if (info.error || !info.data) return <ErrorState message={info.error ?? 'Not found'} onRetry={info.reload} />;
  const m = info.data;

  const confirm = async () => {
    if (!move) return;
    if (!reason.trim()) {
      setError('Give the reason for the change');
      return;
    }
    setSaving(true);
    const ok = await mutate(
      () => api.post(`/platform/companies/${companyId}/production-recording-mode`, { mode: move.to, reason: reason.trim() }),
      { success: `Production recording: ${LABEL[move.to]}`, description: companyName },
      (f) => setError(f.reason ?? f.mode),
    );
    setSaving(false);
    if (ok) {
      setMove(null);
      setError(undefined);
      info.reload();
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Panel title="Production recording mode" description="D8 rollout. Changed only by a Super Admin, with a reason; every change is audited.">
        <div className="space-y-4" id="production-mode-panel">
          <div className="flex items-center gap-2">
            <Factory className="h-4 w-4 text-muted-foreground" />
            <Pill label={LABEL[m.mode]} tone={TONE[m.mode]} />
          </div>
          <p className="text-sm text-muted-foreground">{MEANING[m.mode]}</p>
          <DetailList
            items={[
              ['Last changed', m.changedAt ? dateTime(m.changedAt) : 'Never (legacy since the start)'],
              ['By', m.changedBy ?? '—'],
              ['Reason', m.reason ?? '—'],
            ]}
          />
          <div className="flex flex-wrap gap-2">
            {MOVES[m.mode].map((x) => (
              <Button key={x.to} variant="outline" onClick={() => { setMove(x); setReason(''); setError(undefined); }} id={`mode-to-${x.to}`}>{x.label}</Button>
            ))}
            {m.mode === 'pilot' && <Button variant="outline" disabled title="Needs the documented pilot verification (not available yet)">Move to unified</Button>}
          </div>
          {m.mode === 'pilot' && <p className="text-xs text-muted-foreground">Moving to unified needs the documented pilot verification, which is not available yet.</p>}
        </div>
      </Panel>
      <Panel title="Changes" bodyClassName="p-0">
        {m.history.length ? (
          <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2 font-medium">When · by</th><th className="px-4 py-2 font-medium">Change</th><th className="px-4 py-2 font-medium">Reason</th></tr></thead>
            <tbody className="divide-y">
              {m.history.map((h, i) => (
                <tr key={i} className="align-top">
                  <td className="px-4 py-2"><div className="whitespace-nowrap">{dateTime(h.at)}</div><div className="text-xs text-muted-foreground">{h.by ?? h.role}</div></td>
                  <td className="px-4 py-2 whitespace-nowrap">{h.from ? LABEL[h.from] : '?'} → {h.to ? LABEL[h.to] : '?'}</td>
                  <td className="px-4 py-2 text-muted-foreground">{h.reason ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        ) : <p className="px-4 py-3 text-sm text-muted-foreground">No changes yet.</p>}
      </Panel>

      <Dialog open={!!move} onOpenChange={(o) => !o && setMove(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{shown.current?.label} · {companyName}</DialogTitle>
            <DialogDescription>{shown.current ? MEANING[shown.current.to] : ''} The change is recorded with your name, the time and the reason.</DialogDescription>
          </DialogHeader>
          <label className="space-y-1.5 text-sm" htmlFor="mode-reason">
            <span className="font-medium">Reason</span>
            <textarea id="mode-reason" className="min-h-[80px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Pilot agreed with the plant head" />
          </label>
          {error && <p className="text-xs font-medium text-destructive">{error}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setMove(null)}>Cancel</Button>
            <Button onClick={confirm} disabled={saving} id="mode-confirm">{saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}Confirm</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
