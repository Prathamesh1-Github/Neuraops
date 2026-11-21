import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export type RecordingMode = 'legacy' | 'pilot' | 'unified';

/** One request per company per page load; the mode only changes when a Super Admin moves the company (D8). */
const cache = new Map<string, Promise<RecordingMode>>();

/**
 * The company's production recording mode (D8): `legacy` keeps the machine and product daily entries only;
 * `pilot` / `unified` add the production run entry. `null` while loading. Hiding a screen is a convenience:
 * the API refuses run entry for legacy companies.
 */
export function useRecordingMode(): RecordingMode | null {
  const { company, can } = useAuth();
  const companyId = company?.company.id;
  const allowed = can('production.view');
  const [mode, setMode] = useState<RecordingMode | null>(null);
  useEffect(() => {
    if (!companyId || !allowed) {
      setMode('legacy');
      return;
    }
    let live = true;
    let p = cache.get(companyId);
    if (!p) {
      p = api
        .get<{ mode: RecordingMode }>('/production/recording-mode')
        .then((r) => r.data.mode)
        .catch(() => {
          cache.delete(companyId);
          return 'legacy' as const;
        });
      cache.set(companyId, p);
    }
    p.then((m) => live && setMode(m));
    return () => {
      live = false;
    };
  }, [companyId, allowed]);
  return mode;
}

/** True when the company records production with the run entry (pilot or unified). */
export function useRunEntryEnabled(): boolean {
  const mode = useRecordingMode();
  return mode === 'pilot' || mode === 'unified';
}
