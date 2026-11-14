import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import * as argon2 from 'argon2';

/** 256-bit random token, URL-safe. Used for invitations, password resets, verification and refresh tokens. */
export function randomToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Only this hash is stored; the token itself exists in the email / cookie only. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// OWASP-recommended Argon2id parameters (19 MiB, 2 iterations, 1 lane).
const ARGON2 = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const;

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, ARGON2);
}

/** Precomputed so that "unknown email" takes as long as "wrong password". */
let dummyHash: Promise<string> | null = null;

export async function verifyPassword(hash: string | null | undefined, password: string): Promise<boolean> {
  if (!hash) {
    dummyHash ??= argon2.hash('not-a-real-password-0000', ARGON2);
    await argon2.verify(await dummyHash, password).catch(() => false);
    return false;
  }
  return argon2.verify(hash, password).catch(() => false);
}

const COMMON = new Set([
  'password',
  'password1',
  'password123',
  '1234567890',
  '12345678910',
  'qwertyuiop',
  'qwerty12345',
  'iloveyou12',
  'letmein123',
  'welcome123',
  'admin12345',
  'administrator',
  'neuraops123',
  'changeme123',
  'abcdefghij',
  'passw0rd123',
]);

/**
 * Password policy, the same rules as the strength meter in the frontend: 10–128 characters, at least
 * three kinds of character (lower case, upper case, digits, symbols) unless it is 16+ characters long,
 * not a common password and not containing the email name. Returns an error message or null.
 */
export function passwordProblem(password: string, email?: string): string | null {
  if (typeof password !== 'string' || password.length < 10) return 'Use at least 10 characters';
  if (password.length > 128) return 'Use at most 128 characters';
  const kinds = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(password)).length;
  if (password.length < 16 && kinds < 3) {
    return 'Mix at least three of: lower-case letters, capitals, numbers and symbols — or use 16+ characters';
  }
  const lower = password.toLowerCase();
  if (COMMON.has(lower) || /^(.)\1+$/.test(password)) return 'This password is too common';
  const name = email?.split('@')[0]?.toLowerCase();
  if (name && name.length >= 4 && lower.includes(name)) return 'Do not use your email address in the password';
  return null;
}
