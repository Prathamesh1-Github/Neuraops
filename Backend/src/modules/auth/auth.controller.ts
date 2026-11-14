import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiHeader, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Authenticated, Public } from '../../common/auth/access.decorators';
import { Session, type AuthSession } from '../../common/auth/session';
import { ForbiddenError } from '../../common/errors/app-errors';
import { ApiOp, ApiValidationErrors } from '../../common/swagger';
import type { AppConfig } from '../../config/configuration';
import { PrismaService } from '../../database/prisma.service';
import { AccessService } from '../access/access.service';
import { loadSession } from '../../common/auth/access.guard';
import { InvitationsService } from '../invitations/invitations.service';
import {
  AcceptInvitationDto,
  ChangePasswordDto,
  EmailDto,
  LoginDto,
  ResetPasswordDto,
  VerifyEmailDto,
} from './auth.dto';
import { AuthService, clientMeta, type IssuedSession } from './auth.service';

export const REFRESH_COOKIE = 'neuraops_rt';
export const CSRF_HEADER = 'x-neuraops-csrf';
const MINUTE = 60_000;
/** Per-IP limits on sign-in and token endpoints. AUTH_RATE_LIMIT_SCALE (tests only) raises them. */
const perMinute = (n: number) => ({
  default: { limit: () => n * (Number(process.env.AUTH_RATE_LIMIT_SCALE) || 1), ttl: MINUTE },
});

const SESSION_EXAMPLE = { accessToken: 'eyJ…', expiresIn: 900, scope: 'company', home: '/dashboard' };

/**
 * Sign-in, sessions, password reset, email verification and invitation acceptance.
 * The refresh token lives only in an httpOnly, SameSite=Strict cookie scoped to /api/v1/auth; the
 * short-lived access token is returned in the body and kept in memory by the frontend.
 */
@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  private readonly secureCookie: boolean;
  private readonly origins: string[];

  constructor(
    private readonly auth: AuthService,
    private readonly invitations: InvitationsService,
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
    config: ConfigService<AppConfig, true>,
  ) {
    this.secureCookie = config.get('auth', { infer: true }).cookieSecure;
    this.origins = config.get('corsOrigins', { infer: true });
  }

  private respond(res: Response, s: IssuedSession) {
    res.cookie(REFRESH_COOKIE, s.refreshToken, {
      httpOnly: true,
      secure: this.secureCookie,
      sameSite: 'strict',
      path: '/api/v1/auth',
      ...(s.rememberMe ? { expires: s.refreshExpiresAt } : {}),
    });
    res.setHeader('Cache-Control', 'no-store');
    return { accessToken: s.accessToken, expiresIn: s.expiresIn, scope: s.scope, home: s.home };
  }

  private clear(res: Response) {
    res.clearCookie(REFRESH_COOKIE, {
      httpOnly: true,
      secure: this.secureCookie,
      sameSite: 'strict',
      path: '/api/v1/auth',
    });
  }

  /**
   * Cookie-authenticated routes need a custom header (a cross-site form cannot send one, and CORS only
   * lets the configured origins add it), plus a matching Origin when the browser sends one.
   */
  private assertSameOrigin(req: Request) {
    const origin = req.headers.origin;
    if (req.headers[CSRF_HEADER] !== '1' || (origin && !this.origins.includes(origin))) {
      throw new ForbiddenError('Request blocked (missing CSRF header or unknown origin)', 'CSRF');
    }
  }

  @Post('login')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle(perMinute(10))
  @ApiOp(
    'Sign in (Company Admins and employees)',
    'Sets the refresh cookie and returns a 15-minute access token. Errors (401/403, with `code`): INVALID_CREDENTIALS, ' +
      'EMAIL_NOT_VERIFIED, ACCOUNT_SUSPENDED, ACCOUNT_DEACTIVATED, COMPANY_SUSPENDED, COMPANY_ARCHIVED, COMPANY_ONBOARDING. ' +
      'Status errors are only returned after a correct password. Super Admin accounts must use /auth/platform/login.',
  )
  @ApiOkResponse({ schema: { example: SESSION_EXAMPLE } })
  async login(@Body() body: LoginDto, @Res({ passthrough: true }) res: Response) {
    return this.respond(
      res,
      await this.auth.login('company', body.email, body.password, body.rememberMe ?? false, clientMeta()),
    );
  }

  @Post('platform/login')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle(perMinute(10))
  @ApiOp('Sign in to the Super Admin portal', 'Only Super Admin accounts. Same errors as /auth/login.')
  @ApiOkResponse({ schema: { example: { ...SESSION_EXAMPLE, scope: 'platform', home: '/super-admin' } } })
  async platformLogin(@Body() body: LoginDto, @Res({ passthrough: true }) res: Response) {
    return this.respond(
      res,
      await this.auth.login('platform', body.email, body.password, body.rememberMe ?? false, clientMeta()),
    );
  }

  @Post('refresh')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle(perMinute(60))
  @ApiHeader({ name: CSRF_HEADER, required: true, description: 'Must be `1`' })
  @ApiOp(
    'Get a new access token',
    'Uses and rotates the refresh cookie. Re-using a rotated token revokes the whole session (401 SESSION_REVOKED). ' +
      'Account and company status are checked again.',
  )
  @ApiOkResponse({ schema: { example: SESSION_EXAMPLE } })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.assertSameOrigin(req);
    try {
      return this.respond(
        res,
        await this.auth.refresh(req.cookies?.[REFRESH_COOKIE] as string | undefined, clientMeta()),
      );
    } catch (e) {
      this.clear(res);
      throw e;
    }
  }

  @Post('logout')
  @Public()
  @HttpCode(HttpStatus.OK)
  @ApiHeader({ name: CSRF_HEADER, required: true, description: 'Must be `1`' })
  @ApiOp('Sign out', 'Revokes this browser’s session and clears the cookie.')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.assertSameOrigin(req);
    await this.auth.logout(req.cookies?.[REFRESH_COOKIE] as string | undefined);
    this.clear(res);
    return { message: 'Signed out' };
  }

  @Get('me')
  @Authenticated()
  @ApiOp(
    'Current session',
    'User, scope and — for company users — company profile, role, effective permissions and module statuses. ' +
      'The frontend builds navigation from this; the API enforces the same rules on every request.',
  )
  me(@Session() session: AuthSession) {
    return this.auth.me(session);
  }

  @Post('password/change')
  @Authenticated()
  @HttpCode(HttpStatus.OK)
  @ApiOp('Change password', 'Signs out every other session and returns a fresh one for this browser.')
  @ApiValidationErrors()
  async changePassword(
    @Session() session: AuthSession,
    @Body() body: ChangePasswordDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.respond(
      res,
      await this.auth.changePassword(session, body.currentPassword, body.newPassword, clientMeta()),
    );
  }

  @Post('password/forgot')
  @Public()
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle(perMinute(5))
  @ApiOp(
    'Request a password reset link',
    'Always answers 202 with the same message, whether or not the account exists.',
  )
  forgot(@Body() body: EmailDto) {
    return this.auth.forgotPassword(body.email);
  }

  @Get('password/reset/:token')
  @Public()
  @Throttle(perMinute(30))
  @ApiOp('Check a reset link', '404 TOKEN_INVALID, 410 TOKEN_EXPIRED / TOKEN_USED.')
  checkReset(@Param('token') token: string) {
    return this.auth.checkResetToken(token);
  }

  @Post('password/reset')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle(perMinute(10))
  @ApiOp('Set a new password with a reset link', 'Single use. Signs the account out everywhere.')
  @ApiValidationErrors()
  reset(@Body() body: ResetPasswordDto) {
    return this.auth.resetPassword(body.token, body.password);
  }

  @Get('email/verify/:token')
  @Public()
  @Throttle(perMinute(30))
  @ApiOp(
    'Check an email confirmation link',
    '`needsPassword` is true for new Super Admin accounts, which set a password here.',
  )
  checkVerify(@Param('token') token: string) {
    return this.auth.checkVerificationToken(token);
  }

  @Post('email/verify')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle(perMinute(10))
  @ApiOp('Confirm an email address')
  @ApiValidationErrors()
  verify(@Body() body: VerifyEmailDto) {
    return this.auth.verifyEmail(body.token, body.password);
  }

  @Post('email/resend')
  @Public()
  @HttpCode(HttpStatus.ACCEPTED)
  @Throttle(perMinute(5))
  @ApiOp('Send a new confirmation link', 'Always answers 202 with the same message.')
  resendVerification(@Body() body: EmailDto) {
    return this.auth.resendVerification(body.email);
  }

  @Get('invitations/:token')
  @Public()
  @Throttle(perMinute(30))
  @ApiOp(
    'Open an invitation',
    'Company, invited email, role and expiry. 404 INVITATION_INVALID; 410 INVITATION_EXPIRED / INVITATION_REVOKED / INVITATION_ACCEPTED.',
  )
  lookup(@Param('token') token: string) {
    return this.invitations.lookup(token);
  }

  @Post('invitations/accept')
  @Public()
  @HttpCode(HttpStatus.OK)
  @Throttle(perMinute(10))
  @ApiOp(
    'Accept an invitation',
    'Creates the account (email confirmed by the invitation) and signs it in when the company allows it. ' +
      'Employees of a company that is still onboarding can sign in once it is active (`signedIn: false`).',
  )
  @ApiValidationErrors()
  async accept(@Body() body: AcceptInvitationDto, @Res({ passthrough: true }) res: Response) {
    const { user } = await this.invitations.accept(body.token, body);
    try {
      const session = await loadSession(this.prisma, this.access, { sub: user.id, scope: 'company' });
      const issued = await this.auth.issue(user, session, false, clientMeta());
      return { signedIn: true, ...this.respond(res, issued) };
    } catch (e) {
      if (e instanceof ForbiddenError) {
        return { signedIn: false, message: (e.getResponse() as { message: string }).message, home: '/login' };
      }
      throw e;
    }
  }
}
