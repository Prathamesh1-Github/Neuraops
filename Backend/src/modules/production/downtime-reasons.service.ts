import { Injectable, Optional } from '@nestjs/common';
import { BadRequestError } from '../../common/errors/app-errors';
import { withUniqueGuard } from '../../common/errors/prisma-errors';
import type { JsonObject } from '../../common/serialization/json';
import { PrismaService, type Db, type Tx } from '../../database/prisma.service';
import type { DowntimeReason } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { MasterCrudService } from '../masters/master-crud.service';
import {
  downtimeReasonToDraft,
  serializeDowntimeReason,
  STANDARD_DOWNTIME_REASONS,
  validateDowntimeReason,
  type DowntimeReasonDto,
} from './downtime-reasons';

type Row = DowntimeReason & { _count: { lines: number } };
const withCount = { _count: { select: { lines: true } } } as const;

/**
 * Creates the company's missing standard reasons (idempotent: unique company + code). Runs inside the
 * company's own request context, so row-level security applies as for any other write.
 */
export async function ensureStandardDowntimeReasons(db: Db): Promise<void> {
  const have = new Set((await db.downtimeReason.findMany({ select: { code: true } })).map((r) => r.code));
  const missing = STANDARD_DOWNTIME_REASONS.filter((r) => !have.has(r.code));
  if (missing.length)
    await db.downtimeReason.createMany({ data: missing.map((r) => ({ ...r, standard: true })), skipDuplicates: true });
}

@Injectable()
export class DowntimeReasonsService extends MasterCrudService<Row, DowntimeReasonDto> {
  protected readonly names = { label: 'Downtime reason', listKey: 'downtimeReasons', itemKey: 'downtimeReason' };
  protected readonly auditEntity = 'downtime_reason';

  constructor(prisma: PrismaService, @Optional() audit?: AuditService) {
    super(prisma, audit);
  }

  override async list(): Promise<JsonObject> {
    await ensureStandardDowntimeReasons(this.prisma);
    return super.list();
  }

  protected findAll(): Promise<Row[]> {
    return this.prisma.downtimeReason.findMany({
      include: withCount,
      orderBy: [{ active: 'desc' }, { standard: 'desc' }, { code: 'asc' }],
    });
  }

  protected findById(id: string, db: Tx = this.prisma): Promise<Row | null> {
    return db.downtimeReason.findUnique({ where: { id }, include: withCount });
  }

  protected toDraft(row: Row): DowntimeReasonDto {
    return downtimeReasonToDraft(row);
  }

  protected async write(tx: Tx, id: string | null, draft: DowntimeReasonDto): Promise<string> {
    const existing = id ? await tx.downtimeReason.findUnique({ where: { id } }) : null;
    const data = validateDowntimeReason(draft, existing);
    return withUniqueGuard(data, async () =>
      id ? (await tx.downtimeReason.update({ where: { id }, data })).id : (await tx.downtimeReason.create({ data })).id,
    );
  }

  protected serialize(row: Row): JsonObject {
    return serializeDowntimeReason(row);
  }

  protected override async beforeDelete(r: Row): Promise<void> {
    if (r.standard) throw new BadRequestError(`${r.name} is a standard reason; deactivate it instead of deleting it.`);
    await MasterCrudService.blockIf(
      r._count.lines,
      `${r.code} is used on ${r._count.lines} downtime line(s) and cannot be deleted. Mark it inactive instead.`,
    );
  }

  protected async deleteRow(id: string, tx: Tx): Promise<void> {
    await tx.downtimeReason.delete({ where: { id } });
  }
}
