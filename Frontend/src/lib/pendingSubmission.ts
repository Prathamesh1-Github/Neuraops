/**
 * Submissions whose outcome is not known yet (network error, timeout, server error), kept in this browser for the
 * signed-in user so a retry after a reload or a closed tab sends **exactly** the same idempotency key and request
 * body — the server then saves it at most once (D8 slice 3). Cleared when the server answers definitively, and,
 * for this user only, on sign-out.
 */
const BASE = 'neuraops:pending:';
const keyFor = (userId: string, name: string) => `${BASE}${userId}:${name}`;

export interface PendingSubmission {
  /** Company the submission belongs to (a pending submission is never shown in another company). */
  companyId: string;
  idempotencyKey: string;
  /** The exact serialized request body that was sent; a retry sends this string unchanged. */
  body: string;
  /** Which on-screen run each submitted entry came from, so errors can be shown on the right run. */
  runKeys: string[];
  createdAt: number;
  /** For the banner, e.g. "2026-11-21 · Day shift · 3 runs". */
  label: string;
}

export function readPending(userId: string, name: string): PendingSubmission | null {
  try {
    const raw = localStorage.getItem(keyFor(userId, name));
    if (!raw) return null;
    const p = JSON.parse(raw) as PendingSubmission;
    return typeof p?.body === 'string' && typeof p.idempotencyKey === 'string' ? p : null;
  } catch {
    return null;
  }
}

/** Store before sending, so a crash or closed tab mid-request still leaves the retry with the same key and body. */
export function writePending(userId: string, name: string, p: PendingSubmission): boolean {
  try {
    localStorage.setItem(keyFor(userId, name), JSON.stringify(p));
    return true;
  } catch {
    return false;
  }
}

export function clearPending(userId: string, name: string) {
  try {
    localStorage.removeItem(keyFor(userId, name));
  } catch {
    /* ignore */
  }
}

/** On sign-out: remove this user's pending submissions, and nobody else's. */
export function clearUserPending(userId: string) {
  try {
    const prefix = `${BASE}${userId}:`;
    Object.keys(localStorage)
      .filter((k) => k.startsWith(prefix))
      .forEach((k) => localStorage.removeItem(k));
  } catch {
    /* ignore */
  }
}
