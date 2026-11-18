import { AsyncLocalStorage } from 'node:async_hooks';

export type ActorScope = 'platform' | 'company' | 'system';

/**
 * Who is making the current request. Set only by the authentication guard (from the database, never
 * from client input) or by trusted scripts via `runAsCompany`. Read by PrismaService to scope every
 * ERP query to `companyId`.
 */
export interface RequestContext {
  scope?: ActorScope;
  userId?: string;
  email?: string;
  /** Tenant of the request. Absent for platform (Super Admin) requests. */
  companyId?: string;
  /** Role key or name, for audit records. */
  role?: string;
  ip?: string;
  userAgent?: string;
  /** Correlates log lines and error responses with one request (X-Request-Id). */
  requestId?: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

/** Start an empty context for a request (middleware) — later filled in by the auth guard. */
export function runWithContext<T>(ctx: RequestContext, fn: () => T): T {
  return storage.run(ctx, fn);
}

export function requestContext(): RequestContext | undefined {
  return storage.getStore();
}

export function currentCompanyId(): string | undefined {
  return storage.getStore()?.companyId;
}

/** Run trusted code (scripts, tests, background work) as a company. */
export function runAsCompany<T>(companyId: string, fn: () => T): T {
  return storage.run({ scope: 'system', companyId, role: 'SYSTEM' }, fn);
}

/** Run trusted code with no tenant (platform data only). */
export function runAsPlatform<T>(fn: () => T): T {
  return storage.run({ scope: 'system', role: 'SYSTEM' }, fn);
}
