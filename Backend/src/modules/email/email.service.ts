import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isPrismaError } from '../../common/errors/prisma-errors';
import type { AppConfig } from '../../config/configuration';
import { PrismaService } from '../../database/prisma.service';
import type { EmailMessage, EmailStatus, Prisma } from '../../generated/prisma/client';
import { MAX_SEND_ATTEMPTS, WEBHOOK_STATUS, type EmailTemplate } from './email.constants';
import { renderEmail, type TemplateData } from './email.templates';
import { EMAIL_TRANSPORT, TransportError, type EmailTransport } from './email.transport';

export interface SendEmailInput {
  template: EmailTemplate;
  to: string;
  data: TemplateData;
  /**
   * One logical email = one key (e.g. `invitation:<id>:send:<n>`). Sending again with the same key
   * does nothing once it was accepted, and Resend receives it as the idempotency key.
   */
  dedupeKey: string;
  companyId?: string | null;
  related?: { type: string; id: string };
  /** The email carries a secret link: its data is not stored, so it cannot be retried — only re-issued. */
  containsSecret?: boolean;
}

/** Delivery status safe to show users. SENT means accepted by Resend, not delivered. */
export interface EmailDeliveryView {
  id: string;
  status: EmailStatus;
  attempts: number;
  lastError: string | null;
  sentAt: Date | null;
  deliveredAt: Date | null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function deliveryView(m: EmailMessage | null | undefined): EmailDeliveryView | null {
  if (!m) return null;
  return {
    id: m.id,
    status: m.status,
    attempts: m.attempts,
    lastError: m.lastError,
    sentAt: m.sentAt,
    deliveredAt: m.deliveredAt,
  };
}

/**
 * Transactional email through Resend, with an outbox (`email_messages`):
 * the row is written before Resend is called, retried with backoff on transient errors, and its status
 * follows Resend's answer and later webhooks. Failures never throw to the caller — the business action
 * (an invitation, a module decision) is already saved; the status shows whether the email went out.
 */
@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly from: string;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService<AppConfig, true>,
    @Inject(EMAIL_TRANSPORT) private readonly transport: EmailTransport,
  ) {
    const email = config.get('email', { infer: true });
    this.from = `${email.fromName} <${email.fromEmail || 'no-reply@neuraops.local'}>`;
  }

  get transportName(): string {
    return this.transport.name;
  }

  async send(input: SendEmailInput): Promise<EmailMessage | null> {
    try {
      return await this.sendOrThrow(input);
    } catch (e) {
      // The business action is already saved; an email problem must never undo or fail it.
      this.logger.error(
        `Email ${input.template} (${input.dedupeKey.split(':')[0]}) could not be processed: ${e instanceof Error ? e.message : String(e)}`,
      );
      await this.prisma.emailMessage
        .updateMany({
          where: { dedupeKey: input.dedupeKey, status: 'QUEUED' },
          data: { status: 'FAILED', lastError: 'internal_error' },
        })
        .catch(() => undefined);
      return null;
    }
  }

  private async sendOrThrow(input: SendEmailInput): Promise<EmailMessage> {
    const to = input.to.trim().toLowerCase();
    const rendered = renderEmail(input.template, input.data);
    const existing = await this.prisma.emailMessage.findUnique({ where: { dedupeKey: input.dedupeKey } });
    if (existing && ['SENT', 'DELIVERED', 'DELAYED', 'SKIPPED'].includes(existing.status)) return existing; // duplicate
    const row =
      existing ??
      (await this.prisma.emailMessage.create({
        data: {
          companyId: input.companyId ?? null,
          template: input.template,
          toEmail: to,
          subject: rendered.subject,
          dedupeKey: input.dedupeKey,
          relatedType: input.related?.type ?? null,
          relatedId: input.related?.id ?? null,
          payload: input.containsSecret ? undefined : (input.data as Prisma.InputJsonValue),
        },
      }));
    return this.deliver(row, { to, ...rendered }, input.template);
  }

  /** Retry a FAILED notification (only emails without secret links keep the data needed to retry). */
  async retry(id: string): Promise<EmailMessage> {
    const row = await this.prisma.emailMessage.findUniqueOrThrow({ where: { id } });
    if (row.status !== 'FAILED' && row.status !== 'QUEUED') return row;
    if (!row.payload)
      throw new Error('This email contained a one-time link; re-issue it instead (e.g. resend the invitation).');
    const rendered = renderEmail(row.template as EmailTemplate, row.payload as TemplateData);
    return this.deliver(row, { to: row.toEmail, ...rendered }, row.template);
  }

  private async deliver(
    row: EmailMessage,
    msg: { to: string; subject: string; html: string; text: string },
    template: string,
  ): Promise<EmailMessage> {
    let attempts = row.attempts;
    let lastError = '';
    for (let i = 0; i < MAX_SEND_ATTEMPTS; i++) {
      attempts++;
      try {
        const result = await this.transport.send(
          { from: this.from, ...msg, tags: [{ name: 'template', value: template }] },
          row.dedupeKey,
        );
        const status: EmailStatus = result.delivered ? 'SENT' : 'SKIPPED';
        this.logger.log(
          `Email ${row.id} (${template}) ${status === 'SENT' ? 'accepted by Resend' : 'kept locally'}: ${result.id}`,
        );
        return this.prisma.emailMessage.update({
          where: { id: row.id },
          data: { status, providerId: result.id, attempts, lastError: null, sentAt: new Date() },
        });
      } catch (e) {
        const err = e instanceof TransportError ? e : new TransportError(String(e), 'unknown', true);
        lastError = `${err.code}: ${err.message}`.slice(0, 500);
        this.logger.warn(`Email ${row.id} (${template}) attempt ${attempts} failed — ${lastError}`);
        if (!err.retryable) break;
        if (i < MAX_SEND_ATTEMPTS - 1) await sleep(250 * 4 ** i);
      }
    }
    return this.prisma.emailMessage.update({
      where: { id: row.id },
      data: { status: 'FAILED', attempts, lastError },
    });
  }

  /**
   * Apply a verified Resend webhook event once (by svix-id). Only email status events change anything;
   * an event never moves a message back from DELIVERED/BOUNCED/COMPLAINED to an earlier state.
   */
  async applyWebhook(
    eventId: string,
    type: string,
    providerId: string | undefined,
    at: Date,
  ): Promise<'applied' | 'duplicate' | 'ignored'> {
    const status = WEBHOOK_STATUS[type];
    try {
      await this.prisma.emailWebhookEvent.create({ data: { id: eventId, type, providerId: providerId ?? null } });
    } catch (e) {
      if (isPrismaError(e, 'P2002')) return 'duplicate';
      throw e;
    }
    if (!status || !providerId) return 'ignored';
    const final: EmailStatus[] = ['DELIVERED', 'BOUNCED', 'COMPLAINED'];
    const { count } = await this.prisma.emailMessage.updateMany({
      where: {
        providerId,
        ...(status === 'DELAYED'
          ? { status: { notIn: final } }
          : { status: { notIn: final.filter((s) => s !== status) } }),
      },
      data: {
        status,
        lastEventAt: at,
        ...(status === 'DELIVERED' ? { deliveredAt: at } : {}),
        ...(status === 'BOUNCED' || status === 'FAILED' || status === 'COMPLAINED' ? { lastError: type } : {}),
      },
    });
    return count ? 'applied' : 'ignored';
  }
}
