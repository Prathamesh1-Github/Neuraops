import { randomBytes } from 'node:crypto';

const OBJECT_ID = /^[0-9a-fA-F]{24}$/;

/** True for a 24-character hex id (the format of every primary key). */
export const isObjectId = (value: unknown): value is string => typeof value === 'string' && OBJECT_ID.test(value);

/** Normalise an id for lookups (ObjectIds are case-insensitive hex; stored lowercase). */
export const normalizeId = (value: string): string => value.toLowerCase();

/**
 * Generate an ObjectId-compatible id: 4-byte big-endian timestamp + 8 random bytes.
 * Same format as the database default `generate_object_id()`; used when an id is needed
 * before the row is written (e.g. two rows that reference each other).
 */
export const newObjectId = (): string =>
  Math.floor(Date.now() / 1000)
    .toString(16)
    .padStart(8, '0') + randomBytes(8).toString('hex');
