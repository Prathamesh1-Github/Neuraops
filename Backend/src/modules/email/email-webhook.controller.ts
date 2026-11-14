import { Controller, HttpCode, HttpStatus, Logger, Post, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Resend } from 'resend';
import { Public } from '../../common/auth/access.decorators';
import { BadRequestError, NotFoundError } from '../../common/errors/app-errors';
import type { AppConfig } from '../../config/configuration';
import { EmailService } from './email.service';

/**
 * Resend delivery webhooks (configure in Resend: POST {API}/api/v1/webhooks/resend, events email.*).
 * The Svix signature is verified against RESEND_WEBHOOK_SECRET on the raw body; events are applied once.
 */
@ApiExcludeController()
@Controller('webhooks')
export class EmailWebhookController {
  private readonly logger = new Logger(EmailWebhookController.name);
  private readonly secret: string;
  private readonly verifier: Resend;

  constructor(
    private readonly email: EmailService,
    config: ConfigService<AppConfig, true>,
  ) {
    const cfg = config.get('email', { infer: true });
    this.secret = cfg.webhookSecret;
    // The SDK's verifier does not call the API; a placeholder key is enough when none is configured.
    this.verifier = new Resend(cfg.apiKey || 're_webhook_verification_only');
  }

  @Post('resend')
  @Public()
  @SkipThrottle()
  @HttpCode(HttpStatus.OK)
  async resend(@Req() req: Request & { rawBody?: Buffer }) {
    if (!this.secret) throw new NotFoundError('Webhooks are not configured');
    const id = req.headers['svix-id'];
    const timestamp = req.headers['svix-timestamp'];
    const signature = req.headers['svix-signature'];
    if (typeof id !== 'string' || typeof timestamp !== 'string' || typeof signature !== 'string' || !req.rawBody) {
      throw new BadRequestError('Missing webhook signature');
    }
    let event: { type: string; created_at?: string; data?: { email_id?: string } };
    try {
      event = this.verifier.webhooks.verify({
        payload: req.rawBody.toString('utf8'),
        headers: { id, timestamp, signature },
        webhookSecret: this.secret,
      }) as typeof event;
    } catch {
      this.logger.warn(`Rejected Resend webhook ${id}: invalid signature`);
      throw new BadRequestError('Invalid webhook signature');
    }
    const result = await this.email.applyWebhook(
      id,
      event.type,
      event.data?.email_id,
      new Date(event.created_at ?? Date.now()),
    );
    return { received: true, result };
  }
}
