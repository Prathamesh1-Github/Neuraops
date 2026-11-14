import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

const BASE = 'neuraops:draft:';
/**
 * Drafts belong to the signed-in user (set by AuthProvider), so on a shared PC one person's unsaved
 * order never appears for the next person — or for another company.
 */
let scope = 'anonymous';
export function setDraftScope(userId: string | null) {
  scope = userId ?? 'anonymous';
}
const draftPrefix = () => `${BASE}${scope}:`;

/** Remove every draft of a user (on sign-out). */
export function clearUserDrafts(userId: string) {
  try {
    Object.keys(localStorage)
      .filter((k) => {
        if (!k.startsWith(BASE)) return false;
        const owner = k.slice(BASE.length).split(':')[0];
        // This user's drafts, and drafts saved before drafts were per user (no 24-hex user id).
        return owner === userId || (owner !== 'anonymous' && !/^[a-f0-9]{24}$/.test(owner));
      })
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    /* ignore */
  }
}

interface StoredDraft<T> {
  values: T;
  savedAt: number;
}

export type Errors = Record<string, string | undefined>;

export interface DraftFormOptions<T> {
  /** Unique storage key, e.g. "machine:new" or `machine:${id}`. */
  key: string;
  initial: T;
  /** Return { field: message } for invalid fields. Runs on blur (per field) and on submit. */
  validate?: (values: T) => Errors;
}

function readDraft<T>(key: string): StoredDraft<T> | null {
  try {
    const raw = localStorage.getItem(draftPrefix() + key);
    return raw ? (JSON.parse(raw) as StoredDraft<T>) : null;
  } catch {
    return null;
  }
}

/** Shallow-ish deep equal good enough for form values (JSON-serialisable). */
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Form state that saves itself to the browser as you type (debounced), so a half-filled
 * form survives navigation, refresh or a closed tab. The draft is removed after a successful save.
 */
export function useDraftForm<T extends object>({ key, initial, validate }: DraftFormOptions<T>) {
  const stored = useMemo(() => readDraft<T>(key), [key]);
  const hasDraft = !!stored && !same(stored.values, initial);

  const [values, setValuesState] = useState<T>(() => (hasDraft ? { ...initial, ...stored!.values } : initial));
  const [errors, setErrors] = useState<Errors>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [savedAt, setSavedAt] = useState<number | null>(hasDraft ? stored!.savedAt : null);
  const [restored, setRestored] = useState<boolean>(hasDraft);
  const [dirty, setDirty] = useState<boolean>(hasDraft);
  const [submitting, setSubmitting] = useState(false);
  const baseline = useRef<T>(initial);
  const timer = useRef<number | undefined>(undefined);
  const valuesRef = useRef<T>(values);
  valuesRef.current = values;

  // Persist (debounced) whenever values change after the user has edited something.
  useEffect(() => {
    if (!dirty) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      try {
        if (same(values, baseline.current)) {
          localStorage.removeItem(draftPrefix() + key);
          setSavedAt(null);
        } else {
          const t = Date.now();
          localStorage.setItem(draftPrefix() + key, JSON.stringify({ values, savedAt: t }));
          setSavedAt(t);
        }
      } catch {
        /* storage full / disabled — the form still works, just without a draft */
      }
    }, 400);
    return () => window.clearTimeout(timer.current);
  }, [values, dirty, key]);

  const setValues = useCallback((updater: T | ((prev: T) => T)) => {
    setDirty(true);
    setValuesState((prev) => (typeof updater === 'function' ? (updater as (p: T) => T)(prev) : updater));
  }, []);

  const set = useCallback(<K extends keyof T>(name: K, value: T[K]) => {
    setDirty(true);
    setValuesState((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => (prev[name as string] ? { ...prev, [name as string]: undefined } : prev));
  }, []);

  const touch = useCallback(
    (name: string) => {
      setTouched((t) => ({ ...t, [name]: true }));
      if (validate) {
        const msg = validate(valuesRef.current)[name];
        setErrors((prev) => ({ ...prev, [name]: msg }));
      }
    },
    [validate]
  );

  /**
   * Load server data (edit mode). Keeps a newer local draft if one exists for this record.
   */
  const hydrate = useCallback(
    (server: T) => {
      baseline.current = server;
      const draft = readDraft<T>(key);
      if (draft && !same(draft.values, server)) {
        setValuesState({ ...server, ...draft.values });
        setRestored(true);
        setSavedAt(draft.savedAt);
      } else {
        setValuesState(server);
      }
    },
    [key]
  );

  const discardDraft = useCallback(() => {
    try {
      localStorage.removeItem(draftPrefix() + key);
    } catch {
      /* ignore */
    }
    setValuesState(baseline.current);
    setErrors({});
    setTouched({});
    setRestored(false);
    setSavedAt(null);
    setDirty(false);
  }, [key]);

  const clearDraft = useCallback(() => {
    window.clearTimeout(timer.current);
    try {
      localStorage.removeItem(draftPrefix() + key);
    } catch {
      /* ignore */
    }
    setRestored(false);
    setSavedAt(null);
    setDirty(false);
  }, [key]);

  /** Validate everything; returns true when valid. */
  const validateAll = useCallback((): boolean => {
    if (!validate) return true;
    const e = validate(values);
    const clean = Object.fromEntries(Object.entries(e).filter(([, v]) => v));
    setErrors(clean);
    setTouched(Object.fromEntries(Object.keys(clean).map((k) => [k, true])));
    return Object.keys(clean).length === 0;
  }, [validate, values]);

  return {
    values,
    setValues,
    set,
    errors,
    setErrors,
    touched,
    touch,
    hydrate,
    savedAt,
    restored,
    dirty,
    discardDraft,
    clearDraft,
    validateAll,
    submitting,
    setSubmitting,
  };
}

export type DraftForm<T extends object> = ReturnType<typeof useDraftForm<T>>;

/** Remove every saved draft whose key starts with `prefix` (used after batch saves). */
export function clearDraftsWithPrefix(prefix: string) {
  try {
    Object.keys(localStorage)
      .filter((k) => k.startsWith(draftPrefix() + prefix))
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    /* ignore */
  }
}
