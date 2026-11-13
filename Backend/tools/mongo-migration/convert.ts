import { createHash } from 'node:crypto';
import { Decimal128, Long, ObjectId } from 'mongodb';
import type { EnumCodec } from '../../src/common/enums';

/** A source document that cannot be mapped. The tool records it as a failure — never skips silently. */
export class TransformError extends Error {}

export type Doc = Record<string, unknown>;

const HEX24 = /^[0-9a-fA-F]{24}$/;

export function oid(v: unknown, path: string): string {
  if (v instanceof ObjectId) return v.toHexString();
  if (typeof v === 'string' && HEX24.test(v)) return v.toLowerCase();
  throw new TransformError(`${path}: expected an ObjectId, got ${JSON.stringify(v)}`);
}

export function optOid(v: unknown, path: string): string | null {
  return v === undefined || v === null || v === '' ? null : oid(v, path);
}

function toNumber(v: unknown): number | undefined {
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (v instanceof Long) return v.toNumber();
  if (v instanceof Decimal128) return Number(v.toString());
  if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) return Number(v);
  return undefined;
}

export function num(v: unknown, path: string): number {
  const n = toNumber(v);
  if (n === undefined) throw new TransformError(`${path}: required number missing or invalid (${JSON.stringify(v)})`);
  return n;
}

/** Optional number; missing values take `fallback` (the column default), as Mongoose defaults did. */
export function numOr(v: unknown, fallback: number): number {
  return toNumber(v) ?? fallback;
}

export function optNum(v: unknown): number | null {
  return toNumber(v) ?? null;
}

export function str(v: unknown, path: string): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  throw new TransformError(`${path}: required text missing`);
}

export function optStr(v: unknown): string | null {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return null;
}

export function strOr(v: unknown, fallback: string): string {
  return optStr(v) ?? fallback;
}

export function date(v: unknown, path: string): Date {
  const d = optDate(v);
  if (!d) throw new TransformError(`${path}: required date missing or invalid`);
  return d;
}

export function optDate(v: unknown): Date | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  if (typeof v === 'string' || typeof v === 'number') {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

export function boolOr(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

export function strList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x) => x !== null && x !== undefined).map((x) => String(x));
}

export function arr(v: unknown): Doc[] {
  return Array.isArray(v) ? (v.filter((x) => x && typeof x === 'object') as Doc[]) : [];
}

export function obj(v: unknown): Doc {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Doc) : {};
}

export function enumKey<K extends string, L extends string>(codec: EnumCodec<K, L>, v: unknown, path: string): K {
  const k = typeof v === 'string' ? codec.fromApi(v) : undefined;
  if (!k) throw new TransformError(`${path}: "${String(v)}" is not one of ${codec.labels.join(', ')}`);
  return k;
}

export function enumOr<K extends string, L extends string>(
  codec: EnumCodec<K, L>,
  v: unknown,
  path: string,
  fallback: K,
): K {
  return v === undefined || v === null ? fallback : enumKey(codec, v, path);
}

export function optEnum<K extends string, L extends string>(
  codec: EnumCodec<K, L>,
  v: unknown,
  path: string,
): K | null {
  return v === undefined || v === null || v === '' ? null : enumKey(codec, v, path);
}

/** Timestamps: keep the originals; documents without them use the ObjectId's creation time. */
export function timestamps(doc: Doc): { createdAt: Date; updatedAt: Date } {
  const fromId = doc._id instanceof ObjectId ? doc._id.getTimestamp() : new Date(0);
  const createdAt = optDate(doc.createdAt) ?? fromId;
  return { createdAt, updatedAt: optDate(doc.updatedAt) ?? createdAt };
}

/**
 * Child row id: the embedded element's own _id (kept), or — for elements that never had one, such as
 * map entries — a deterministic id (parent timestamp + hash), so re-running the migration is idempotent.
 */
export function childId(el: Doc, parentId: string, index: number, salt: string): string {
  if (el._id !== undefined && el._id !== null) return oid(el._id, `${salt}.${index}._id`);
  return derivedId(parentId, `${salt}:${index}`);
}

export function derivedId(parentId: string, key: string): string {
  return parentId.slice(0, 8) + createHash('md5').update(`${parentId}|${key}`).digest('hex').slice(0, 16);
}
