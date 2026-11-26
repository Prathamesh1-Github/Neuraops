import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export type RecordingMode = 'legacy' | 'pilot' | 'unified';

export interface RecordingInfo {
  mode: RecordingMode;
  /** Unified only (D8 slice 7): products whose production is recorded with the run entry only. */
  machineMadeProductIds: string[];
}

const LEGACY: RecordingInfo = { mode: 'legacy', machineMadeProductIds: [] };

/** One request per company per page load; the mode only changes when a Super Admin moves the company (D8). */
const cache = new Map<string, Promise<RecordingInfo>>();

/**
 * The company's production recording mode (D8): `legacy` keeps the machine and product daily entries only;
 * `pilot` adds the production run entry; `unified` makes it the only entry for machine-made products. `null`
 * while loading. Hiding or closing a screen is a convenience: the API refuses the same writes.
 */
export function useRecordingInfo(): RecordingInfo | null {
  const { company, can } = useAuth();
  const companyId = company?.company.id;
  const allowed = can('production.view');
  const [info, setInfo] = useState<RecordingInfo | null>(null);
  useEffect(() => {
    if (!companyId || !allowed) {
      setInfo(LEGACY);
      return;
    }
    let live = true;
    let p = cache.get(companyId);
    if (!p) {
      p = api
        .get<{ mode: RecordingMode; machineMadeProductIds?: string[] }>('/production/recording-mode')
        .then((r) => ({ mode: r.data.mode, machineMadeProductIds: r.data.machineMadeProductIds ?? [] }))
        .catch(() => {
          cache.delete(companyId);
          return LEGACY;
        });
      cache.set(companyId, p);
    }
    p.then((m) => live && setInfo(m));
    return () => {
      live = false;
    };
  }, [companyId, allowed]);
  return info;
}

export function useRecordingMode(): RecordingMode | null {
  return useRecordingInfo()?.mode ?? null;
}

/** True when the company records production with the run entry (pilot or unified). */
export function useRunEntryEnabled(): boolean {
  const mode = useRecordingMode();
  return mode === 'pilot' || mode === 'unified';
}
