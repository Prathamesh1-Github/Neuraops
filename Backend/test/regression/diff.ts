/**
 * Structural JSON comparison used by the regression harness (legacy API vs new API).
 */

export interface DiffOptions {
  /** Keys ignored everywhere (e.g. Mongoose's `__v` version key). */
  ignoreKeys?: ReadonlySet<string>;
  /** Paths (dot notation, `*` matches one segment) ignored entirely. */
  ignorePaths?: readonly string[];
  /** Replace values matching these predicates before comparing (e.g. freshly generated ids). */
  normalize?: (path: string, value: unknown) => unknown;
}

export interface Difference {
  path: string;
  legacy: unknown;
  next: unknown;
}

const matches = (path: string, pattern: string): boolean => {
  const a = path.split('.');
  const b = pattern.split('.');
  return a.length === b.length && b.every((seg, i) => seg === '*' || seg === a[i]);
};

export function diffJson(legacy: unknown, next: unknown, opts: DiffOptions = {}, path = '$'): Difference[] {
  if (opts.ignorePaths?.some((p) => matches(path, p))) return [];
  const l = opts.normalize ? opts.normalize(path, legacy) : legacy;
  const n = opts.normalize ? opts.normalize(path, next) : next;

  if (Array.isArray(l) && Array.isArray(n)) {
    const out: Difference[] = [];
    if (l.length !== n.length) out.push({ path: `${path}.length`, legacy: l.length, next: n.length });
    for (let i = 0; i < Math.min(l.length, n.length); i++) out.push(...diffJson(l[i], n[i], opts, `${path}.${i}`));
    return out;
  }
  if (l && n && typeof l === 'object' && typeof n === 'object' && !Array.isArray(l) && !Array.isArray(n)) {
    const out: Difference[] = [];
    const keys = new Set([...Object.keys(l), ...Object.keys(n)]);
    for (const k of [...keys].sort()) {
      if (opts.ignoreKeys?.has(k)) continue;
      const lv = (l as Record<string, unknown>)[k];
      const nv = (n as Record<string, unknown>)[k];
      if (!(k in l)) out.push({ path: `${path}.${k}`, legacy: '<absent>', next: nv });
      else if (!(k in n)) out.push({ path: `${path}.${k}`, legacy: lv, next: '<absent>' });
      else out.push(...diffJson(lv, nv, opts, `${path}.${k}`));
    }
    return out;
  }
  if (typeof l === 'number' && typeof n === 'number') {
    return Math.abs(l - n) <= 1e-9 * Math.max(1, Math.abs(l)) ? [] : [{ path, legacy: l, next: n }];
  }
  return Object.is(l, n) ? [] : [{ path, legacy: l, next: n }];
}
