import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { loadSession } from '../../common/auth/access.guard';
import { hashPassword, hashToken, passwordProblem, randomToken, verifyPassword } from '../../common/auth/secrets';
import type { AccessTokenPayload, AuthSession } from '../../common/auth/session';
import { requestContext } from '../../common/context/request-context';
import { CodedError, ForbiddenError, UnauthorizedError, ValidationFailedError } from '../../common/errors/app-errors';
import { newObjectId } from '../../common/utils/object-id';
import type { AppConfig } from '../../config/configuration';
import { PrismaService } from '../../database/prisma.service';
import type { User } from '../../generated/prisma/client';
import { AccessService } from '../access/access.service';
import { AuditService } from '../audit/audit.service';
import { EmailService } from '../email/email.service';

export type Portal = 'company' | 'platform';

export interface ClientMeta {
  ip?: string;
  userAgent?: string;
}

export interface IssuedSession {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  rememberMe: boolean;
  /** Absolute expiry of the refresh token. */
  refreshExpiresAt: Date;
  scope: Portal;
  /** Where the frontend should go after sign-in. */
  home: string;
}

const MAX_FAILED_LOGINS = 5;
const LOCK_MINUTES = 15;
const RESET_TTL_MS = 60 * 60 * 1000;
const VERIFY_TTL_MS = 72 * 60 * 60 * 1000;
/** Two tabs refreshing at the same moment both present the same token; tolerate that briefly. */
const REFRESH_REUSE_GRACE_MS = 20_000;

const INVALID_CREDENTIALS =
  'Invalid email or password. After several failed attempts sign-in is paused for 15 minutes.';
export const GENERIC_RESET_MESSAGE =
  'If an account exists for that email, we have sent a link to reset the password. The link expires in 1 hour.';
export const GENERIC_VERIFY_MESSAGE = 'If that account needs confirming, we have sent a new confirmation link.';

export const normalizeEmail = (email: string | null | undefined) => (email ?? '').trim().toLowerCase();

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly cfg: AppConfig['auth'];
  private readonly appUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly email: EmailService,
    config: ConfigService<AppConfig, true>,
  ) {
    this.cfg = config.get('auth', { infer: true });
    this.appUrl = config.get('appUrl', { infer: true });
  }

  // ───────────── Login, refresh, logout ─────────────

  async login(
    portal: Portal,
    emailInput: string,
    password: string,
    rememberMe: boolean,
    meta: ClientMeta,
  ): Promise<IssuedSession> {
    const email = normalizeEmail(emailInput);
    const user = await this.prisma.user.findUnique({ where: { email } });
    const locked = !!user?.lockedUntil && user.lockedUntil > new Date();
    const ok = await verifyPassword(user?.passwordHash, password); // always runs, so timing does not reveal the account
    const rightPortal = !!user && (portal === 'platform' ? user.isSuperAdmin : !user.isSuperAdmin);
    if (!user || !ok || locked || !rightPortal) {
      if (user && !ok && !locked) await this.recordFailedLogin(user);
      await this.audit.record({
        action: 'auth.login_failed',
        entityType: 'user',
        entityId: user?.id ?? null,
        actor: { id: user?.id ?? null, email, role: portal === 'platform' ? 'SUPER_ADMIN' : 'COMPANY_USER' },
        metadata: {
          portal,
          reason: !user ? 'unknown_email' : locked ? 'locked' : !ok ? 'wrong_password' : 'wrong_portal',
        },
      });
      throw new UnauthorizedError(INVALID_CREDENTIALS, 'INVALID_CREDENTIALS');
    }
    // Correct password: account and company status can now be shown without revealing anything.
    const session = await loadSession(this.prisma, this.access, { sub: user.id, scope: portal });
    await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
    await this.audit.record({
      action: 'auth.login',
      entityType: 'user',
      entityId: user.id,
      companyId: session.company?.companyId ?? null,
      actor: {
        id: user.id,
        email: user.email,
        role: portal === 'platform' ? 'SUPER_ADMIN' : (session.company?.roleKey ?? 'EMPLOYEE'),
      },
      metadata: { portal, rememberMe },
    });
    return this.issue(user, session, rememberMe, meta);
  }

  private async recordFailedLogin(user: User): Promise<void> {
    const failed = user.failedLoginCount + 1;
    await this.prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginCount: failed >= MAX_FAILED_LOGINS ? 0 : failed,
        ...(failed >= MAX_FAILED_LOGINS ? { lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) } : {}),
      },
    });
  }

  /** Access token + new refresh token. `familyId` continues an existing session on rotation. */
  async issue(
    user: Pick<User, 'id' | 'tokenVersion'>,
    session: AuthSession,
    rememberMe: boolean,
    meta: ClientMeta,
    family?: { id: string; expiresAt: Date },
  ): Promise<IssuedSession> {
    const payload: AccessTokenPayload = { sub: user.id, scope: session.scope, ver: user.tokenVersion };
    const accessToken = await this.jwt.signAsync(payload, {
      algorithm: 'HS256',
      issuer: 'neuraops',
      expiresIn: this.cfg.accessTtlSeconds,
    });
    const refreshToken = randomToken();
    const expiresAt = rememberMe
      ? new Date(Date.now() + this.cfg.rememberDays * 86_400_000)
      : (family?.expiresAt ?? new Date(Date.now() + this.cfg.sessionHours * 3_600_000));
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        familyId: family?.id ?? newObjectId(),
        tokenHash: hashToken(refreshToken),
        scope: session.scope,
        rememberMe,
        expiresAt,
        userAgent: meta.userAgent?.slice(0, 300) ?? null,
        ip: meta.ip ?? null,
      },
    });
    return {
      accessToken,
      expiresIn: this.cfg.accessTtlSeconds,
      refreshToken,
      rememberMe,
      refreshExpiresAt: expiresAt,
      scope: session.scope,
      home: homeFor(session),
    };
  }

  /**
   * Rotate a refresh token. A token that was already rotated (outside a short grace period) or revoked
   * means it was stolen or replayed: the whole session family is revoked.
   */
  async refresh(raw: string | undefined, meta: ClientMeta): Promise<IssuedSession> {
    if (!raw) throw new UnauthorizedError('Sign in to continue', 'UNAUTHENTICATED');
    const row = await this.prisma.refreshToken.findUnique({ where: { tokenHash: hashToken(raw) } });
    if (!row) throw new UnauthorizedError('Your session ended. Sign in again.', 'SESSION_EXPIRED');
    const now = Date.now();
    if (row.revokedAt || (row.rotatedAt && now - row.rotatedAt.getTime() > REFRESH_REUSE_GRACE_MS)) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: row.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      if (!row.revokedAt) {
        await this.audit.record({
          action: 'auth.refresh_token_reused',
          entityType: 'user',
          entityId: row.userId,
          actor: { id: row.userId, role: 'SYSTEM' },
          metadata: { familyId: row.familyId },
        });
      }
      throw new UnauthorizedError('Your session ended. Sign in again.', 'SESSION_REVOKED');
    }
    if (row.expiresAt.getTime() <= now)
      throw new UnauthorizedError('Your session expired. Sign in again.', 'SESSION_EXPIRED');
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: row.userId } });
    const session = await loadSession(this.prisma, this.access, { sub: user.id, scope: row.scope as Portal });
    if (!row.rotatedAt)
      await this.prisma.refreshToken.update({ where: { id: row.id }, data: { rotatedAt: new Date() } });
    return this.issue(user, session, row.rememberMe, meta, { id: row.familyId, expiresAt: row.expiresAt });
  }

  async logout(raw: string | undefined): Promise<void> {
    if (!raw) return;
    const row = await this.prisma.refreshToken.findUnique({ where: { tokenHash: hashToken(raw) } });
    if (!row) return;
    await this.prisma.refreshToken.updateMany({
      where: { familyId: row.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await this.audit.record({
      action: 'auth.logout',
      entityType: 'user',
      entityId: row.userId,
      actor: { id: row.userId, role: 'USER' },
    });
  }

  /** Sign the user out everywhere: old access tokens fail the version check, refresh tokens are revoked. */
  async revokeAllSessions(
    userId: string,
    db: Pick<PrismaService, 'user' | 'refreshToken'> = this.prisma,
  ): Promise<void> {
    await db.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } });
    await db.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  // ───────────── Session view ─────────────

  async me(session: AuthSession) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: session.userId },
      select: {
        id: true,
        email: true,
        name: true,
        phone: true,
        isSuperAdmin: true,
        lastLoginAt: true,
        emailVerifiedAt: true,
      },
    });
    if (session.scope === 'platform' || !session.company) {
      return { scope: 'platform' as const, user, home: '/super-admin' };
    }
    const c = session.company;
    const company = await this.prisma.company.findUniqueOrThrow({
      where: { id: c.companyId },
      select: {
        id: true,
        name: true,
        legalName: true,
        status: true,
        email: true,
        phone: true,
        gstin: true,
        pan: true,
        address: true,
        city: true,
        state: true,
        country: true,
        postalCode: true,
        logo: true,
        currency: true,
        financialYearStartMonth: true,
        gstRegistered: true,
        defaultGstRate: true,
        invoicePrefix: true,
        invoiceTerms: true,
        onboardingCompletedAt: true,
      },
    });
    return {
      scope: 'company' as const,
      user,
      company,
      role: { id: c.roleId, key: c.roleKey, name: c.roleName },
      permissions: [...c.permissions].sort(),
      modules: [...c.modules.values()].filter((m) => m.isVisible),
      home: homeFor(session),
    };
  }

  // ───────────── Password reset ─────────────

  /** Always answers the same way, and sends the email in the background so timing reveals nothing. */
  async forgotPassword(emailInput: string): Promise<{ message: string }> {
    const email = normalizeEmail(emailInput);
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (user && user.status === 'ACTIVE' && user.passwordHash) {
      void this.sendResetLink(user).catch((e: unknown) =>
        this.logger.error(
          `Password reset email for user ${user.id} failed: ${e instanceof Error ? e.message : String(e)}`,
        ),
      );
    }
    return { message: GENERIC_RESET_MESSAGE };
  }

  private async sendResetLink(user: User): Promise<void> {
    const recent = await this.prisma.authToken.findFirst({
      where: {
        userId: user.id,
        purpose: 'PASSWORD_RESET',
        usedAt: null,
        createdAt: { gt: new Date(Date.now() - 60_000) },
      },
    });
    if (recent) return; // at most one email a minute per account
    const token = randomToken();
    const expiresAt = new Date(Date.now() + RESET_TTL_MS);
    const row = await this.prisma.transaction(async (tx) => {
      // Only the newest link works.
      await tx.authToken.updateMany({
        where: { userId: user.id, purpose: 'PASSWORD_RESET', usedAt: null },
        data: { usedAt: new Date() },
      });
      return tx.authToken.create({
        data: { userId: user.id, purpose: 'PASSWORD_RESET', tokenHash: hashToken(token), expiresAt },
      });
    });
    await this.audit.record({
      action: 'auth.password_reset_requested',
      entityType: 'user',
      entityId: user.id,
      actor: { id: user.id, email: user.email, role: 'USER' },
    });
    await this.email.send({
      template: 'password-reset',
      to: user.email,
      data: { recipientName: user.name, actionUrl: `${this.appUrl}/reset-password/${token}`, expiresAt },
      dedupeKey: `password-reset:${row.id}`,
      related: { type: 'auth_token', id: row.id },
      containsSecret: true,
    });
  }

  private async findToken(token: string, purpose: 'PASSWORD_RESET' | 'EMAIL_VERIFICATION') {
    const row = token
      ? await this.prisma.authToken.findUnique({ where: { tokenHash: hashToken(token) }, include: { user: true } })
      : null;
    const what = purpose === 'PASSWORD_RESET' ? 'reset link' : 'confirmation link';
    if (!row || row.purpose !== purpose)
      throw new CodedError(HttpStatus.NOT_FOUND, `This ${what} is not valid.`, 'TOKEN_INVALID');
    if (row.usedAt)
      throw new CodedError(
        HttpStatus.GONE,
        `This ${what} has already been used or replaced by a newer one.`,
        'TOKEN_USED',
      );
    if (row.expiresAt <= new Date())
      throw new CodedError(HttpStatus.GONE, `This ${what} has expired.`, 'TOKEN_EXPIRED');
    if (row.user.status === 'SUSPENDED') throw new ForbiddenError('This account is suspended.', 'ACCOUNT_SUSPENDED');
    return row;
  }

  async checkResetToken(token: string) {
    const row = await this.findToken(token, 'PASSWORD_RESET');
    return { valid: true, email: row.user.email, expiresAt: row.expiresAt };
  }

  async resetPassword(token: string, password: string): Promise<{ message: string; email: string }> {
    const row = await this.findToken(token, 'PASSWORD_RESET');
    const problem = passwordProblem(password, row.user.email);
    if (problem) throw new ValidationFailedError({ password: problem });
    const passwordHash = await hashPassword(password);
    await this.prisma.transaction(async (tx) => {
      const claimed = await tx.authToken.updateMany({
        where: { id: row.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (claimed.count !== 1)
        throw new CodedError(HttpStatus.GONE, 'This reset link has already been used.', 'TOKEN_USED');
      await tx.user.update({
        where: { id: row.userId },
        // Following the emailed link proves the address.
        data: {
          passwordHash,
          passwordChangedAt: new Date(),
          failedLoginCount: 0,
          lockedUntil: null,
          emailVerifiedAt: row.user.emailVerifiedAt ?? new Date(),
        },
      });
      await this.revokeAllSessions(row.userId, tx);
      await this.audit.record(
        {
          action: 'auth.password_reset',
          entityType: 'user',
          entityId: row.userId,
          actor: { id: row.userId, email: row.user.email, role: 'USER' },
        },
        tx,
      );
    });
    await this.notifyPasswordChanged(row.user);
    return { message: 'Your password has been changed. Sign in with the new password.', email: row.user.email };
  }

  async changePassword(session: AuthSession, current: string, next: string, meta: ClientMeta): Promise<IssuedSession> {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: session.userId } });
    if (!(await verifyPassword(user.passwordHash, current))) {
      throw new ValidationFailedError({ currentPassword: 'Current password is not correct' });
    }
    const problem = passwordProblem(next, user.email);
    if (problem) throw new ValidationFailedError({ newPassword: problem });
    const passwordHash = await hashPassword(next);
    await this.prisma.transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash, passwordChangedAt: new Date() } });
      await this.revokeAllSessions(user.id, tx);
      await this.audit.record(
        {
          action: 'auth.password_changed',
          entityType: 'user',
          entityId: user.id,
          companyId: session.company?.companyId ?? null,
        },
        tx,
      );
    });
    await this.notifyPasswordChanged(user);
    // Keep this browser signed in with a fresh session; every other session is signed out.
    const fresh = await this.prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    return this.issue(
      fresh,
      await loadSession(this.prisma, this.access, { sub: user.id, scope: session.scope }),
      false,
      meta,
    );
  }

  private async notifyPasswordChanged(user: Pick<User, 'id' | 'email' | 'name'>): Promise<void> {
    await this.email.send({
      template: 'password-changed',
      to: user.email,
      data: { recipientName: user.name, actionUrl: `${this.appUrl}/forgot-password` },
      dedupeKey: `password-changed:${user.id}:${Date.now()}`,
    });
  }

  // ───────────── Email verification ─────────────

  /** Create a verification link (Super Admin accounts, or anyone whose address is not confirmed). */
  async sendVerification(user: Pick<User, 'id' | 'email' | 'name'>): Promise<void> {
    const token = randomToken();
    const expiresAt = new Date(Date.now() + VERIFY_TTL_MS);
    const row = await this.prisma.transaction(async (tx) => {
      await tx.authToken.updateMany({
        where: { userId: user.id, purpose: 'EMAIL_VERIFICATION', usedAt: null },
        data: { usedAt: new Date() },
      });
      return tx.authToken.create({
        data: { userId: user.id, purpose: 'EMAIL_VERIFICATION', tokenHash: hashToken(token), expiresAt },
      });
    });
    await this.email.send({
      template: 'email-verification',
      to: user.email,
      data: { recipientName: user.name, actionUrl: `${this.appUrl}/verify-email/${token}`, expiresAt },
      dedupeKey: `email-verification:${row.id}`,
      related: { type: 'auth_token', id: row.id },
      containsSecret: true,
    });
  }

  async checkVerificationToken(token: string) {
    const row = await this.findToken(token, 'EMAIL_VERIFICATION');
    return {
      valid: true,
      email: row.user.email,
      name: row.user.name,
      needsPassword: !row.user.passwordHash,
      expiresAt: row.expiresAt,
    };
  }

  async verifyEmail(
    token: string,
    password: string | undefined,
  ): Promise<{ message: string; email: string; portal: Portal }> {
    const row = await this.findToken(token, 'EMAIL_VERIFICATION');
    let passwordHash: string | undefined;
    if (!row.user.passwordHash) {
      const problem = passwordProblem(password ?? '', row.user.email);
      if (problem) throw new ValidationFailedError({ password: problem });
      passwordHash = await hashPassword(password!);
    }
    await this.prisma.transaction(async (tx) => {
      const claimed = await tx.authToken.updateMany({
        where: { id: row.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      if (claimed.count !== 1)
        throw new CodedError(HttpStatus.GONE, 'This confirmation link has already been used.', 'TOKEN_USED');
      await tx.user.update({
        where: { id: row.userId },
        data: {
          emailVerifiedAt: new Date(),
          ...(row.user.status === 'PENDING' ? { status: 'ACTIVE' } : {}),
          ...(passwordHash ? { passwordHash, passwordChangedAt: new Date() } : {}),
        },
      });
      await this.audit.record(
        {
          action: 'auth.email_verified',
          entityType: 'user',
          entityId: row.userId,
          actor: { id: row.userId, email: row.user.email, role: row.user.isSuperAdmin ? 'SUPER_ADMIN' : 'USER' },
        },
        tx,
      );
    });
    return {
      message: 'Email address confirmed. You can sign in now.',
      email: row.user.email,
      portal: row.user.isSuperAdmin ? 'platform' : 'company',
    };
  }

  async resendVerification(emailInput: string): Promise<{ message: string }> {
    const user = await this.prisma.user.findUnique({ where: { email: normalizeEmail(emailInput) } });
    if (user && !user.emailVerifiedAt && user.status !== 'SUSPENDED') {
      void this.sendVerification(user).catch((e: unknown) =>
        this.logger.error(
          `Verification email for user ${user.id} failed: ${e instanceof Error ? e.message : String(e)}`,
        ),
      );
    }
    return { message: GENERIC_VERIFY_MESSAGE };
  }
}

export function homeFor(session: AuthSession): string {
  if (session.scope === 'platform') return '/super-admin';
  if (session.company?.companyStatus === 'ONBOARDING') return '/onboarding';
  return '/dashboard';
}

export function clientMeta(): ClientMeta {
  const ctx = requestContext();
  return { ip: ctx?.ip, userAgent: ctx?.userAgent };
}
