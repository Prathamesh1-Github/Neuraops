import { Logger } from '@nestjs/common';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Resend } from 'resend';
import { NON_RETRYABLE_ERRORS } from './email.constants';

export interface OutgoingEmail {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  tags: Array<{ name: string; value: string }>;
}

export interface TransportResult {
  /** Provider message id. */
  id: string;
  /** False when the message was not handed to a real provider (development / test). */
  delivered: boolean;
}

export class TransportError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}

/** Where emails go. Swapped in tests to capture messages or simulate failures. */
export interface EmailTransport {
  readonly name: string;
  send(email: OutgoingEmail, idempotencyKey: string): Promise<TransportResult>;
}

export const EMAIL_TRANSPORT = Symbol('EMAIL_TRANSPORT');

/** Production transport: the official Resend SDK. */
export class ResendTransport implements EmailTransport {
  readonly name = 'resend';
  private readonly client: Resend;

  constructor(apiKey: string) {
    this.client = new Resend(apiKey);
  }

  async send(email: OutgoingEmail, idempotencyKey: string): Promise<TransportResult> {
    let response: Awaited<ReturnType<Resend['emails']['send']>>;
    try {
      response = await this.client.emails.send(
        {
          from: email.from,
          to: [email.to],
          subject: email.subject,
          html: email.html,
          text: email.text,
          tags: email.tags,
        },
        { idempotencyKey },
      );
    } catch (e) {
      // Network failure before Resend answered: safe to retry with the same idempotency key.
      throw new TransportError(e instanceof Error ? e.message : String(e), 'network_error', true);
    }
    if (response.error) {
      const { name, message } = response.error;
      throw new TransportError(message, name, !NON_RETRYABLE_ERRORS.has(name));
    }
    return { id: response.data.id, delivered: true };
  }
}

/**
 * Development without RESEND_API_KEY: each email is written to Backend/.dev-mailbox/ (git-ignored)
 * as HTML and text, so invitation and reset links can be opened locally. Never used in production.
 */
export class DevMailboxTransport implements EmailTransport {
  readonly name = 'dev-mailbox';
  private readonly logger = new Logger('DevMailbox');

  constructor(private readonly dir = join(process.cwd(), '.dev-mailbox')) {}

  send(email: OutgoingEmail, idempotencyKey: string): Promise<TransportResult> {
    mkdirSync(this.dir, { recursive: true });
    const id = `dev_${Date.now()}_${idempotencyKey.replace(/[^a-z0-9]+/gi, '-').slice(0, 40)}`;
    writeFileSync(join(this.dir, `${id}.html`), email.html);
    writeFileSync(join(this.dir, `${id}.txt`), `To: ${email.to}\nSubject: ${email.subject}\n\n${email.text}`);
    this.logger.log(
      `"${email.subject}" to ${email.to} written to .dev-mailbox/${id}.html (not sent: RESEND_API_KEY is not set)`,
    );
    return Promise.resolve({ id, delivered: false });
  }
}

/** Test transport: keeps messages in memory and can be told to fail. */
export class MemoryTransport implements EmailTransport {
  private static counter = 0;
  readonly name = 'memory';
  readonly sent: Array<OutgoingEmail & { idempotencyKey: string; id: string }> = [];
  /** Errors to throw on the next sends, in order. */
  failures: TransportError[] = [];

  send(email: OutgoingEmail, idempotencyKey: string): Promise<TransportResult> {
    const failure = this.failures.shift();
    if (failure) return Promise.reject(failure);
    const id = `mem_${++MemoryTransport.counter}`;
    this.sent.push({ ...email, idempotencyKey, id });
    return Promise.resolve({ id, delivered: true });
  }

  /** Last message sent to an address. */
  last(to: string): (OutgoingEmail & { id: string }) | undefined {
    return [...this.sent].reverse().find((m) => m.to === to.toLowerCase());
  }

  /** First link in the last message to an address whose path starts with `pathPrefix`. */
  link(to: string, pathPrefix: string): string | undefined {
    const text = this.last(to)?.text ?? '';
    const match = text.match(new RegExp(`https?://\\S*${pathPrefix.replace(/[/]/g, '\\/')}\\S*`));
    return match?.[0];
  }

  clear(): void {
    this.sent.length = 0;
    this.failures = [];
  }
}

/** Resend when RESEND_API_KEY is set; in-memory in tests; local mailbox in development; required in production. */
export function createEmailTransport(email: { apiKey: string }, nodeEnv: string): EmailTransport {
  if (email.apiKey) return new ResendTransport(email.apiKey);
  if (nodeEnv === 'test') return new MemoryTransport();
  if (nodeEnv === 'production') throw new Error('RESEND_API_KEY is required in production');
  new Logger('Email').warn(
    'RESEND_API_KEY is not set: emails are written to Backend/.dev-mailbox/ instead of being sent',
  );
  return new DevMailboxTransport();
}
