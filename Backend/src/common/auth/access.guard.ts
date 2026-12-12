import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { requestContext } from '../context/request-context';
import { ForbiddenError, UnauthorizedError } from '../errors/app-errors';
import { PrismaService } from '../../database/prisma.service';
import { AccessService } from '../../modules/access/access.service';
import { MODULE_BY_KEY, PERMISSION_KEYS, moduleOfPermission, type ModuleKey } from '../../modules/access/catalog';
import { ACCESS_POLICY, ALLOW_ONBOARDING, MODULE_KEY, PERMISSION_KEY, type AccessPolicy } from './access.decorators';
import type { AccessTokenPayload, AuthSession, AuthedRequest } from './session';

const ACTION_BY_METHOD: Record<string, string> = {
  GET: 'view',
  POST: 'create',
  PUT: 'edit',
  PATCH: 'edit',
  DELETE: 'delete',
};

const COMPANY_STATUS_ERRORS = {
  SUSPENDED: ['Your company’s access to NeuraOps is suspended. Contact NeuraOps support.', 'COMPANY_SUSPENDED'],
  ARCHIVED: ['This company has been closed on NeuraOps.', 'COMPANY_ARCHIVED'],
  INVITED: ['Your company has not been set up yet.', 'COMPANY_NOT_ACTIVE'],
} as const;

export interface RoutePolicy {
  policy: AccessPolicy | undefined;
  permission: string | undefined;
  allowOnboarding: boolean;
}

/** The permission a route needs, from its decorators (exported for the route-coverage test). */
export function resolveRoutePolicy(reflector: Reflector, handler: object, cls: object, method: string): RoutePolicy {
  const targets = [handler, cls] as Array<() => void>;
  const policy = reflector.getAllAndOverride<AccessPolicy | undefined>(ACCESS_POLICY, targets);
  const explicit = reflector.getAllAndOverride<string | undefined>(PERMISSION_KEY, targets);
  const module = reflector.getAllAndOverride<ModuleKey | undefined>(MODULE_KEY, targets);
  const permission = explicit ?? (module ? `${module}.${ACTION_BY_METHOD[method] ?? 'view'}` : undefined);
  const allowOnboarding = reflector.getAllAndOverride<boolean | undefined>(ALLOW_ONBOARDING, targets) ?? false;
  return { policy, permission, allowOnboarding };
}

/**
 * The one global guard (after rate limiting). For every route:
 * 1. Reads the route's access policy — routes without one are refused (deny by default).
 * 2. Verifies the bearer access token and reloads the user, membership, role, company and
 *    entitlements from the database (never trusting client-supplied company ids or permissions).
 * 3. Applies the policy: platform vs company scope, company status, module entitlement, permission.
 * 4. Publishes the trusted tenant in the request context, which scopes every ERP query.
 */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== 'http') return false;
    const req = context.switchToHttp().getRequest<AuthedRequest>();
    const { policy, permission, allowOnboarding } = resolveRoutePolicy(
      this.reflector,
      context.getHandler(),
      context.getClass(),
      req.method,
    );
    if (!policy) throw new ForbiddenError('This route has no access policy', 'NO_ACCESS_POLICY');
    if (policy === 'public') return true;

    const session = await this.authenticate(req);
    req.auth = session;
    const ctx = requestContext();
    if (ctx) {
      ctx.scope = session.scope;
      ctx.userId = session.userId;
      ctx.email = session.email;
      ctx.role = session.scope === 'platform' ? 'SUPER_ADMIN' : (session.company?.roleKey ?? session.company?.roleName);
    }

    if (policy === 'platform') {
      if (session.scope !== 'platform') throw new ForbiddenError('Super Admin access only', 'PLATFORM_ONLY');
      return true;
    }
    if (session.scope === 'company' && ctx) ctx.companyId = session.company!.companyId;
    if (policy === 'authenticated') return true;

    // policy === 'company'
    if (session.scope !== 'company' || !session.company) {
      throw new ForbiddenError('Sign in with a company account to use the ERP', 'COMPANY_ONLY');
    }
    const company = session.company;
    if (company.companyStatus === 'ONBOARDING' && !allowOnboarding) {
      throw new ForbiddenError(
        'Finish setting up your company first (Settings › Company and Modules).',
        'COMPANY_ONBOARDING',
      );
    }
    if (!permission || !PERMISSION_KEYS.has(permission)) {
      throw new ForbiddenError(`Unknown permission "${permission}"`, 'NO_ACCESS_POLICY');
    }
    const moduleKey = moduleOfPermission(permission);
    const mod = company.modules.get(moduleKey);
    const moduleName = MODULE_BY_KEY.get(moduleKey)?.name ?? moduleKey;
    // Release availability comes first: no entitlement or permission makes an unreleased module usable.
    if (mod && !mod.release.available) {
      throw new ForbiddenError(`${moduleName} is not available in this release of NeuraOps.`, 'MODULE_NOT_RELEASED');
    }
    if (!mod?.effective) {
      const why =
        mod && !mod.isActive
          ? 'is currently unavailable'
          : mod?.status === 'SUSPENDED'
            ? 'is suspended for your company'
            : mod?.blockedBy.length
              ? `needs ${mod.blockedBy.map((b) => MODULE_BY_KEY.get(b)?.name ?? b).join(', ')}, which is not enabled`
              : 'is not enabled for your company';
      throw new ForbiddenError(`${moduleName} ${why}.`, 'MODULE_NOT_ENABLED');
    }
    if (!company.permissions.has(permission)) {
      throw new ForbiddenError(
        `You don't have permission for this (${moduleName}: ${permission.split('.')[1]}). Ask your Company Admin.`,
        'PERMISSION_DENIED',
      );
    }
    return true;
  }

  private async authenticate(req: AuthedRequest): Promise<AuthSession> {
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) throw new UnauthorizedError('Sign in to continue', 'UNAUTHENTICATED');
    let payload: AccessTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessTokenPayload>(token, { algorithms: ['HS256'], issuer: 'neuraops' });
    } catch (e) {
      const expired = (e as { name?: string }).name === 'TokenExpiredError';
      throw new UnauthorizedError(
        expired ? 'Your session expired' : 'Invalid session',
        expired ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN',
      );
    }
    return loadSession(this.prisma, this.access, payload);
  }
}

/**
 * Rebuild the session from the database and enforce account and company status.
 * Shared by the guard, login and refresh, so all three apply the same rules.
 */
export async function loadSession(
  prisma: PrismaService,
  access: AccessService,
  payload: Pick<AccessTokenPayload, 'sub' | 'scope'> & { ver?: number },
): Promise<AuthSession> {
  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    include: {
      membership: {
        include: {
          company: { select: { id: true, name: true, status: true } },
          role: { include: { permissions: { select: { permissionKey: true } } } },
        },
      },
    },
  });
  if (!user) throw new UnauthorizedError('Invalid session', 'INVALID_TOKEN');
  if (payload.ver !== undefined && payload.ver !== user.tokenVersion) {
    throw new UnauthorizedError('You were signed out. Sign in again.', 'SESSION_REVOKED');
  }
  if (user.status === 'SUSPENDED') throw new ForbiddenError('Your account is suspended.', 'ACCOUNT_SUSPENDED');
  if (user.status !== 'ACTIVE') throw new UnauthorizedError('Your account is not active yet.', 'ACCOUNT_NOT_ACTIVE');
  if (!user.emailVerifiedAt) throw new ForbiddenError('Confirm your email address first.', 'EMAIL_NOT_VERIFIED');

  const base = { userId: user.id, email: user.email, name: user.name };
  if (payload.scope === 'platform') {
    if (!user.isSuperAdmin) throw new ForbiddenError('Super Admin access only', 'PLATFORM_ONLY');
    return { ...base, scope: 'platform' };
  }
  const m = user.membership;
  if (!m) throw new ForbiddenError('Your account does not belong to a company.', 'NO_COMPANY');
  if (m.status !== 'ACTIVE')
    throw new ForbiddenError('Your account has been deactivated by your company.', 'ACCOUNT_DEACTIVATED');
  const status = m.company.status;
  if (status === 'SUSPENDED' || status === 'ARCHIVED' || status === 'INVITED') {
    const [message, code] = COMPANY_STATUS_ERRORS[status];
    throw new ForbiddenError(message, code);
  }
  if (status === 'ONBOARDING' && m.role.key !== 'COMPANY_ADMIN') {
    throw new ForbiddenError(
      'Your company is still being set up. You can sign in once it is active.',
      'COMPANY_ONBOARDING',
    );
  }
  const company = await access.companyAccess({
    companyId: m.company.id,
    companyName: m.company.name,
    companyStatus: status,
    role: m.role,
  });
  return { ...base, scope: 'company', membershipId: m.id, company };
}
