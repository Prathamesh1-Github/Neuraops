export type JsonObject = Record<string, unknown>;

/**
 * Drop keys whose value is null or undefined. Optional fields that were never set did not appear
 * in legacy (MongoDB) documents, so responses omit them as before.
 */
export function compact<T extends JsonObject>(o: T): T {
  const out: JsonObject = {};
  for (const [k, v] of Object.entries(o)) if (v !== null && v !== undefined) out[k] = v;
  return out as T;
}

/** Add the `id` alias that legacy models with virtuals enabled exposed next to `_id`. */
export function withVirtualId<T extends { _id: string }>(o: T): T & { id: string } {
  return { ...o, id: o._id };
}

/** Keep only `_id` plus the listed keys (legacy populate with a field selection). */
export function pick(o: JsonObject, keys: readonly string[]): JsonObject {
  const out: JsonObject = { _id: o._id };
  for (const k of keys) if (k in o && o[k] !== undefined && o[k] !== null) out[k] = o[k];
  return out;
}

/** Copy only the keys that were provided (undefined = "not sent"; null = "cleared"). */
export function mergeDefined<T extends object>(base: T, changes: Partial<T>): T {
  const out = { ...base } as Record<string, unknown>;
  for (const [k, v] of Object.entries(changes)) if (v !== undefined) out[k] = v;
  return out as T;
}
