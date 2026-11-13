import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '@/lib/api';

/**
 * GET `url` and keep { data, loading, error, reload }.
 * Pass `select` to pick part of the response (e.g. r => r.products).
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function useFetch<T>(url: string | null, select?: (r: any) => T, deps: unknown[] = []) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [loading, setLoading] = useState<boolean>(!!url);
  const [error, setError] = useState<string | null>(null);
  const selectRef = useRef(select);
  selectRef.current = select;

  const load = useCallback(async () => {
    if (!url) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(url);
      setData(selectRef.current ? selectRef.current(res.data) : (res.data as T));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, ...deps]);

  useEffect(() => {
    load();
  }, [load]);

  return { data, loading, error, reload: load, setData };
}
