/**
 * Input casting rules that mirror how the legacy (Mongoose) API interpreted request values,
 * so the frontend's payloads keep meaning exactly the same thing:
 *   - `undefined`      → field not provided (left unchanged on update)
 *   - `null` / `''`    → field cleared (number / date / reference fields)
 *   - numeric strings  → numbers, `"true"`/`"false"` → booleans, date strings → Date
 *   - invalid values are returned untouched so the validator reports them.
 */
export type Maybe<T> = T | null | undefined;

export function castNumber(value: unknown): unknown {
  if (value === undefined || value === null) return value;
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const s = value.trim();
    if (s === '') return null;
    const n = Number(s);
    return Number.isNaN(n) ? value : n;
  }
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value;
}

export function castString(value: unknown, opts: { trim?: boolean; upper?: boolean; lower?: boolean } = {}): unknown {
  if (value === undefined || value === null) return value;
  let s: string;
  if (typeof value === 'string') s = value;
  else if (typeof value === 'number' || typeof value === 'boolean') s = String(value);
  else return value;
  if (opts.trim) s = s.trim();
  if (opts.upper) s = s.toUpperCase();
  if (opts.lower) s = s.toLowerCase();
  return s;
}

export function castDate(value: unknown): unknown {
  if (value === undefined || value === null) return value;
  if (value instanceof Date) return value;
  if (value === '') return null;
  if (typeof value === 'string' || typeof value === 'number') return new Date(value);
  return value;
}

const TRUE_VALUES = new Set<unknown>([true, 'true', 1, '1', 'yes']);
const FALSE_VALUES = new Set<unknown>([false, 'false', 0, '0', 'no']);

export function castBoolean(value: unknown): unknown {
  if (value === undefined || value === null) return value;
  if (value === '') return null;
  if (TRUE_VALUES.has(value)) return true;
  if (FALSE_VALUES.has(value)) return false;
  return value;
}

/** References may arrive as an id string or as a populated object `{ _id, … }`. */
export function castId(value: unknown): unknown {
  if (value === undefined || value === null) return value;
  if (value === '') return null;
  if (typeof value === 'object' && '_id' in value) return castId(value._id);
  if (typeof value === 'string') return value.trim().toLowerCase();
  return value;
}

/** String lists may arrive as an array or a single value. */
export function castStringArray(value: unknown, opts: { trim?: boolean } = {}): unknown {
  if (value === undefined || value === null) return value;
  const list = Array.isArray(value) ? value : [value];
  return list.map((v) => castString(v, opts));
}

export const isValidDate = (d: unknown): d is Date => d instanceof Date && !Number.isNaN(d.getTime());
