import { applyDecorators, SetMetadata } from '@nestjs/common';
import { ApiBearerAuth, ApiForbiddenResponse, ApiUnauthorizedResponse } from '@nestjs/swagger';
import type { ModuleKey, PermissionKey } from '../../modules/access/catalog';
import { ERROR_SCHEMA } from '../swagger';

/**
 * Every route declares who may call it. A route with none of these is refused (deny by default), and a
 * unit test checks that every route has one.
 *
 * - `@Public()`              no session (login, invitation acceptance, webhooks, health)
 * - `@Authenticated()`       any signed-in user, platform or company (e.g. GET /auth/me)
 * - `@PlatformOnly()`        Super Admins only
 * - `@ModuleAccess('sales')` company users; permission derived from the HTTP method
 *                            (GET → view, POST → create, PUT/PATCH → edit, DELETE → delete)
 * - `@RequirePermission('sales.cancel')` company users; explicit permission (overrides the derived one)
 */
export const ACCESS_POLICY = 'neuraops:access-policy';
export const MODULE_KEY = 'neuraops:module';
export const PERMISSION_KEY = 'neuraops:permission';
export const ALLOW_ONBOARDING = 'neuraops:allow-onboarding';

export type AccessPolicy = 'public' | 'authenticated' | 'platform' | 'company';

const unauthorized = () =>
  ApiUnauthorizedResponse({ description: 'Missing, expired or revoked access token', schema: ERROR_SCHEMA });
const forbidden = (description: string) => ApiForbiddenResponse({ description, schema: ERROR_SCHEMA });

export const Public = () => SetMetadata(ACCESS_POLICY, 'public' satisfies AccessPolicy);

export const Authenticated = () =>
  applyDecorators(SetMetadata(ACCESS_POLICY, 'authenticated' satisfies AccessPolicy), ApiBearerAuth(), unauthorized());

export const PlatformOnly = () =>
  applyDecorators(
    SetMetadata(ACCESS_POLICY, 'platform' satisfies AccessPolicy),
    ApiBearerAuth(),
    unauthorized(),
    forbidden('Not a Super Admin session'),
  );

/** Class or method: the module the route belongs to. */
export const ModuleAccess = (module: ModuleKey) =>
  applyDecorators(
    SetMetadata(ACCESS_POLICY, 'company' satisfies AccessPolicy),
    SetMetadata(MODULE_KEY, module),
    ApiBearerAuth(),
    unauthorized(),
    forbidden(
      `Company session required with the \`${module}\` module enabled and the matching \`${module}.*\` permission`,
    ),
  );

/** Method: exact permission required (its module must be enabled for the company). */
export const RequirePermission = (permission: PermissionKey) =>
  applyDecorators(
    SetMetadata(ACCESS_POLICY, 'company' satisfies AccessPolicy),
    SetMetadata(PERMISSION_KEY, permission),
    ApiBearerAuth(),
    unauthorized(),
    forbidden(`Requires permission \`${permission}\` (and its module enabled for the company)`),
  );

/** The route also works while the company is still ONBOARDING (settings, module requests, employees). */
export const AllowDuringOnboarding = () => SetMetadata(ALLOW_ONBOARDING, true);
