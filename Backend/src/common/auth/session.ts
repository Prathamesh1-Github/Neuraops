import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import type { CompanyAccess } from '../../modules/access/access.service';

/** The authenticated caller, built by AccessGuard from the database on every request. */
export interface AuthSession {
  userId: string;
  email: string;
  name: string;
  scope: 'platform' | 'company';
  /** Company sessions only. */
  membershipId?: string;
  company?: CompanyAccess;
}

export interface AccessTokenPayload {
  sub: string;
  scope: 'platform' | 'company';
  /** User.tokenVersion when issued; a mismatch means the session was revoked. */
  ver: number;
}

export type AuthedRequest = Request & { auth?: AuthSession };

/** Injects the AuthSession (always present on non-public routes). */
export const Session = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthSession => {
  const auth = ctx.switchToHttp().getRequest<AuthedRequest>().auth;
  if (!auth) throw new Error('Session() used on a route without authentication');
  return auth;
});

/** Company id of a company session. Never taken from the request body or query. */
export function companyOf(session: AuthSession): string {
  if (!session.company) throw new Error('Company session required');
  return session.company.companyId;
}
