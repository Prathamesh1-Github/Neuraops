import { HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { hashPassword, hashToken, passwordProblem, randomToken } from '../../common/auth/secrets';
import { CodedError, ConflictError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import type { AppConfig } from '../../config/configuration';
import { advisoryLock } from '../../database/locks';
import { PrismaService, type Tx } from '../../database/prisma.service';
import type { Invitation, InvitationKind, Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { normalizeEmail } from '../auth/auth.service';
import { deliveryView, EmailService, type EmailDeliveryView } from '../email/email.service';

export interface CreateInvitationInput {
  kind: InvitationKind;
  companyId: string;
  email: string;
  name: string;
  roleId: string;
  jobTitle?: string | null;
  invitedBy: { id: string; name: string } | null;
}

export type InvitationState = 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';

export interface InvitationView {
  id: string;
  kind: InvitationKind;
  companyId: string;
  companyName?: string;
  email: string;
  name: string;
  jobTitle: string | null;
  role: { id: string; name: string; key: string | null };
  state: InvitationState;
  expiresAt: Date;
  createdAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  sendCount: number;
  lastSentAt: Date | null;
  delivery: EmailDeliveryView | null;
}

const INCLUDE = {
  role: { select: { id: true, name: true, key: true } },
  company: { select: { id: true, name: true, status: true } },
} satisfies Prisma.InvitationInclude;

type InvitationRow = Prisma.InvitationGetPayload<{ include: typeof INCLUDE }>;

export const stateOf = (i: Pick<Invitation, 'status' | 'expiresAt'>): InvitationState =>
  i.status === 'PENDING' && i.expiresAt <= new Date() ? 'EXPIRED' : i.status;

/**
 * Invitations for Company Admins (from a Super Admin) and employees (from a Company Admin).
 * The invitation is saved before the email is sent and stays valid if sending fails — it can be resent,
 * which issues a new link (the old one stops working).
 */
@Injectable()
export class InvitationsService {
  private readonly ttlDays: number;
  private readonly appUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly email: EmailService,
    private readonly audit: AuditService,
    config: ConfigService<AppConfig, true>,
  ) {
    this.ttlDays = config.get('auth', { infer: true }).invitationTtlDays;
    this.appUrl = config.get('appUrl', { infer: true });
  }

  /** Create inside the caller's transaction (e.g. together with a new company). Send afterwards with `send`. */
  async createInTx(tx: Tx, input: CreateInvitationInput): Promise<{ invitation: Invitation; token: string }> {
    const email = normalizeEmail(input.email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw new ValidationFailedError({ email: 'Enter a valid email address' });
    await advisoryLock(tx, `invite:${email}`);
    if (await tx.user.findUnique({ where: { email }, select: { id: true } })) {
      throw new ConflictError('This email address already has a NeuraOps account.', {
        email: 'Already has an account',
      });
    }
    const pending = await tx.invitation.findFirst({
      where: { companyId: input.companyId, email, status: 'PENDING', expiresAt: { gt: new Date() } },
      select: { id: true },
    });
    if (pending) {
      throw new ConflictError('An invitation is already pending for this email. Resend it instead.', {
        email: 'Invitation already pending',
      });
    }
    const role = await tx.role.findFirst({
      where: { id: input.roleId, companyId: input.companyId },
      select: { id: true },
    });
    if (!role) throw new ValidationFailedError({ roleId: 'Choose a role of this company' });
    const token = randomToken();
    const invitation = await tx.invitation.create({
      data: {
        kind: input.kind,
        companyId: input.companyId,
        email,
        name: input.name.trim(),
        roleId: role.id,
        jobTitle: input.jobTitle?.trim() || null,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + this.ttlDays * 86_400_000),
        invitedById: input.invitedBy?.id ?? null,
      },
    });
    await this.audit.record(
      {
        action: input.kind === 'COMPANY_ADMIN' ? 'company.admin_invited' : 'employee.invited',
        entityType: 'invitation',
        entityId: invitation.id,
        companyId: input.companyId,
        metadata: { email, roleId: role.id },
      },
      tx,
    );
    return { invitation, token };
  }

  async create(input: CreateInvitationInput): Promise<InvitationView> {
    const { invitation, token } = await this.prisma.transaction((tx) => this.createInTx(tx, input));
    await this.send(invitation.id, token, input.invitedBy?.name);
    return this.view(invitation.id);
  }

  /** Email the link (after the invitation is committed). Never throws: the delivery status says what happened. */
  async send(id: string, token: string, invitedByName?: string | null): Promise<void> {
    const inv = await this.prisma.invitation.update({
      where: { id },
      data: { sendCount: { increment: 1 }, lastSentAt: new Date() },
      include: INCLUDE,
    });
    await this.email.send({
      template: inv.kind === 'COMPANY_ADMIN' ? 'company-invitation' : 'employee-invitation',
      to: inv.email,
      data: {
        recipientName: inv.name,
        companyName: inv.company.name,
        roleName: inv.role.name,
        invitedBy: invitedByName ?? undefined,
        actionUrl: `${this.appUrl}/accept-invitation/${token}`,
        expiresAt: inv.expiresAt,
      },
      dedupeKey: `invitation:${inv.id}:${inv.sendCount}`,
      companyId: inv.companyId,
      related: { type: 'invitation', id: inv.id },
      containsSecret: true,
    });
  }

  /** New link and new expiry; the previous link stops working. `companyId` limits it to one company. */
  async resend(id: string, companyId: string | null, invitedBy: { id: string; name: string }): Promise<InvitationView> {
    const inv = await this.require(id, companyId);
    if (inv.status !== 'PENDING') {
      throw new CodedError(
        HttpStatus.CONFLICT,
        `This invitation was ${inv.status.toLowerCase()}; create a new one instead.`,
        'INVITATION_CLOSED',
      );
    }
    const token = randomToken();
    await this.prisma.invitation.update({
      where: { id: inv.id },
      data: { tokenHash: hashToken(token), expiresAt: new Date(Date.now() + this.ttlDays * 86_400_000) },
    });
    await this.audit.record({
      action: 'invitation.resent',
      entityType: 'invitation',
      entityId: inv.id,
      companyId: inv.companyId,
    });
    await this.send(inv.id, token, invitedBy.name);
    return this.view(inv.id);
  }

  async revoke(id: string, companyId: string | null, by: { id: string }): Promise<InvitationView> {
    const inv = await this.require(id, companyId);
    const { count } = await this.prisma.invitation.updateMany({
      where: { id: inv.id, status: 'PENDING' },
      data: { status: 'REVOKED', revokedAt: new Date(), revokedById: by.id },
    });
    if (!count)
      throw new CodedError(HttpStatus.CONFLICT, 'Only pending invitations can be revoked.', 'INVITATION_CLOSED');
    await this.audit.record({
      action: 'invitation.revoked',
      entityType: 'invitation',
      entityId: inv.id,
      companyId: inv.companyId,
    });
    return this.view(inv.id);
  }

  async list(where: Prisma.InvitationWhereInput, take = 200): Promise<InvitationView[]> {
    const rows = await this.prisma.invitation.findMany({
      where,
      include: INCLUDE,
      orderBy: { createdAt: 'desc' },
      take,
    });
    const deliveries = await this.latestDeliveries(rows.map((r) => r.id));
    return rows.map((r) => toView(r, deliveries.get(r.id) ?? null));
  }

  async view(id: string): Promise<InvitationView> {
    const row = await this.prisma.invitation.findUniqueOrThrow({ where: { id }, include: INCLUDE });
    return toView(row, (await this.latestDeliveries([id])).get(id) ?? null);
  }

  private async latestDeliveries(ids: string[]): Promise<Map<string, EmailDeliveryView>> {
    if (!ids.length) return new Map();
    const emails = await this.prisma.emailMessage.findMany({
      where: { relatedType: 'invitation', relatedId: { in: ids } },
      orderBy: { createdAt: 'desc' },
    });
    const out = new Map<string, EmailDeliveryView>();
    for (const e of emails) if (e.relatedId && !out.has(e.relatedId)) out.set(e.relatedId, deliveryView(e)!);
    return out;
  }

  private async require(id: string, companyId: string | null): Promise<Invitation> {
    const inv = await this.prisma.invitation.findFirst({ where: { id, ...(companyId ? { companyId } : {}) } });
    if (!inv) throw new NotFoundError('Invitation not found');
    return inv;
  }

  // ───────────── Public: open and accept ─────────────

  private async byToken(token: string): Promise<InvitationRow> {
    const inv = token
      ? await this.prisma.invitation.findUnique({ where: { tokenHash: hashToken(token) }, include: INCLUDE })
      : null;
    if (!inv)
      throw new CodedError(
        HttpStatus.NOT_FOUND,
        'This invitation link is not valid. It may have been replaced by a newer one.',
        'INVITATION_INVALID',
      );
    const state = stateOf(inv);
    if (state === 'ACCEPTED')
      throw new CodedError(
        HttpStatus.GONE,
        'This invitation has already been accepted. Sign in instead.',
        'INVITATION_ACCEPTED',
      );
    if (state === 'REVOKED')
      throw new CodedError(HttpStatus.GONE, 'This invitation was cancelled. Ask for a new one.', 'INVITATION_REVOKED');
    if (state === 'EXPIRED')
      throw new CodedError(HttpStatus.GONE, 'This invitation has expired. Ask for a new one.', 'INVITATION_EXPIRED');
    if (inv.company.status === 'SUSPENDED' || inv.company.status === 'ARCHIVED') {
      throw new CodedError(HttpStatus.FORBIDDEN, 'This company is not active on NeuraOps.', 'COMPANY_SUSPENDED');
    }
    return inv;
  }

  async lookup(token: string) {
    const inv = await this.byToken(token);
    return {
      kind: inv.kind,
      email: inv.email,
      name: inv.name,
      company: { name: inv.company.name },
      role: { name: inv.role.name },
      expiresAt: inv.expiresAt,
      requiresTerms: inv.kind === 'COMPANY_ADMIN',
    };
  }

  /** Create the account and membership. The token is claimed atomically, so it works exactly once. */
  async accept(token: string, input: { name?: string; password: string; acceptTerms?: boolean }) {
    const inv = await this.byToken(token);
    const fields: Record<string, string> = {};
    const problem = passwordProblem(input.password, inv.email);
    if (problem) fields.password = problem;
    if (inv.kind === 'COMPANY_ADMIN' && input.acceptTerms !== true)
      fields.acceptTerms = 'Accept the terms of service to continue';
    const name = (input.name ?? inv.name).trim();
    if (!name) fields.name = 'Name is required';
    if (Object.keys(fields).length) throw new ValidationFailedError(fields);
    const passwordHash = await hashPassword(input.password);

    const user = await this.prisma.transaction(async (tx) => {
      await advisoryLock(tx, `invite:${inv.email}`);
      const claimed = await tx.invitation.updateMany({
        where: { id: inv.id, status: 'PENDING', tokenHash: hashToken(token), expiresAt: { gt: new Date() } },
        data: { status: 'ACCEPTED', acceptedAt: new Date() },
      });
      if (claimed.count !== 1)
        throw new CodedError(HttpStatus.GONE, 'This invitation is no longer valid.', 'INVITATION_INVALID');
      if (await tx.user.findUnique({ where: { email: inv.email }, select: { id: true } })) {
        throw new ConflictError('This email address already has a NeuraOps account. Sign in instead.');
      }
      const created = await tx.user.create({
        data: {
          email: inv.email,
          name,
          passwordHash,
          status: 'ACTIVE',
          emailVerifiedAt: new Date(),
          passwordChangedAt: new Date(),
        },
      });
      await tx.companyMembership.create({
        data: {
          companyId: inv.companyId,
          userId: created.id,
          roleId: inv.roleId,
          jobTitle: inv.jobTitle,
          invitedById: inv.invitedById,
        },
      });
      await tx.invitation.update({ where: { id: inv.id }, data: { acceptedUserId: created.id } });
      if (inv.kind === 'COMPANY_ADMIN' && inv.company.status === 'INVITED') {
        await tx.company.update({ where: { id: inv.companyId }, data: { status: 'ONBOARDING' } });
      }
      // Other pending invitations to this address are now pointless.
      await tx.invitation.updateMany({
        where: { email: inv.email, status: 'PENDING', id: { not: inv.id } },
        data: { status: 'REVOKED', revokedAt: new Date() },
      });
      await this.audit.record(
        {
          action: 'invitation.accepted',
          entityType: 'invitation',
          entityId: inv.id,
          companyId: inv.companyId,
          actor: { id: created.id, email: created.email, role: inv.role.key ?? 'EMPLOYEE' },
          metadata: { kind: inv.kind, roleId: inv.roleId },
        },
        tx,
      );
      return created;
    });

    if (inv.invitedById) {
      const inviter = await this.prisma.user.findUnique({
        where: { id: inv.invitedById },
        select: { email: true, name: true },
      });
      if (inviter) {
        await this.email.send({
          template: 'invitation-accepted',
          to: inviter.email,
          data: {
            recipientName: inviter.name,
            acceptedBy: user.name,
            companyName: inv.company.name,
            roleName: inv.role.name,
            appUrl: this.appUrl,
          },
          dedupeKey: `invitation-accepted:${inv.id}`,
          companyId: inv.companyId,
        });
      }
    }
    return { user, invitation: inv };
  }
}

function toView(r: InvitationRow, delivery: EmailDeliveryView | null): InvitationView {
  return {
    id: r.id,
    kind: r.kind,
    companyId: r.companyId,
    companyName: r.company.name,
    email: r.email,
    name: r.name,
    jobTitle: r.jobTitle,
    role: r.role,
    state: stateOf(r),
    expiresAt: r.expiresAt,
    createdAt: r.createdAt,
    acceptedAt: r.acceptedAt,
    revokedAt: r.revokedAt,
    sendCount: r.sendCount,
    lastSentAt: r.lastSentAt,
    delivery,
  };
}
