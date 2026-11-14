import { Injectable, Logger } from '@nestjs/common';
import { requestContext } from '../../common/context/request-context';
import { PrismaService, type Tx } from '../../database/prisma.service';
import type { Prisma } from '../../generated/prisma/client';

export interface AuditEntry {
  action: string;
  entityType: string;
  entityId?: string | null;
  /** Company the event belongs to (shown in that company's audit log). Platform events: null. */
  companyId?: string | null;
  /** Never put passwords, tokens or secrets here. */
  metadata?: Record<string, unknown>;
  /** Overrides for events without a signed-in actor (invitation acceptance, password reset). */
  actor?: { id?: string | null; email?: string | null; role: string };
}

const SECRET_KEYS = /pass(word)?|token|secret|hash|authorization|cookie/i;

function scrub(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [
        k,
        SECRET_KEYS.test(k) ? '[redacted]' : scrub(v),
      ]),
    );
  }
  return value;
}

/** Append-only audit trail (the table rejects UPDATE and DELETE). Actor and IP come from the request context. */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(entry: AuditEntry, db: Tx | PrismaService = this.prisma): Promise<void> {
    const ctx = requestContext();
    const data: Prisma.AuditLogUncheckedCreateInput = {
      companyId: entry.companyId ?? null,
      actorId: entry.actor ? (entry.actor.id ?? null) : (ctx?.userId ?? null),
      actorEmail: entry.actor ? (entry.actor.email ?? null) : (ctx?.email ?? null),
      actorRole: entry.actor?.role ?? ctx?.role ?? 'SYSTEM',
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      ip: ctx?.ip ?? null,
      metadata: entry.metadata ? (scrub(entry.metadata) as Prisma.InputJsonValue) : undefined,
    };
    try {
      await db.auditLog.create({ data });
    } catch (e) {
      // Inside a transaction the error must propagate (the change is rolled back with its audit record).
      if (db !== this.prisma) throw e;
      this.logger.error(`Could not write audit record ${entry.action}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
