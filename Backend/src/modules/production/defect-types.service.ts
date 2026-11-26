import { Injectable, Optional } from '@nestjs/common';
import { withUniqueGuard } from '../../common/errors/prisma-errors';
import type { JsonObject } from '../../common/serialization/json';
import { PrismaService, type Tx } from '../../database/prisma.service';
import type { DefectType } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { MasterCrudService } from '../masters/master-crud.service';
import { defectTypeToDraft, serializeDefectType, validateDefectType, type DefectTypeDto } from './defect-types';

type Row = DefectType & { _count: { lines: number } };
const withCount = { _count: { select: { lines: true } } } as const;

@Injectable()
export class DefectTypesService extends MasterCrudService<Row, DefectTypeDto> {
  protected readonly names = { label: 'Defect type', listKey: 'defectTypes', itemKey: 'defectType' };
  protected readonly auditEntity = 'defect_type';

  constructor(prisma: PrismaService, @Optional() audit?: AuditService) {
    super(prisma, audit);
  }

  protected findAll(): Promise<Row[]> {
    return this.prisma.defectType.findMany({ include: withCount, orderBy: [{ active: 'desc' }, { code: 'asc' }] });
  }

  protected findById(id: string, db: Tx = this.prisma): Promise<Row | null> {
    return db.defectType.findUnique({ where: { id }, include: withCount });
  }

  protected toDraft(row: Row): DefectTypeDto {
    return defectTypeToDraft(row);
  }

  protected async write(tx: Tx, id: string | null, draft: DefectTypeDto): Promise<string> {
    const data = validateDefectType(draft);
    return withUniqueGuard(data, async () =>
      id ? (await tx.defectType.update({ where: { id }, data })).id : (await tx.defectType.create({ data })).id,
    );
  }

  protected serialize(row: Row): JsonObject {
    return serializeDefectType(row);
  }

  protected override async beforeDelete(t: Row): Promise<void> {
    await MasterCrudService.blockIf(
      t._count.lines,
      `${t.code} is used on ${t._count.lines} defect line(s) and cannot be deleted. Mark it inactive instead.`,
    );
  }

  protected async deleteRow(id: string, tx: Tx): Promise<void> {
    await tx.defectType.delete({ where: { id } });
  }
}
