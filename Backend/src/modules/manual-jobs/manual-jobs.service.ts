import { Injectable, Optional } from '@nestjs/common';
import type { JsonObject } from '../../common/serialization/json';
import { PrismaService, type Tx } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MasterCrudService } from '../masters/master-crud.service';
import type { ManualJobDto } from './manual-job.dto';
import { manualJobToDraft, serializeManualJob, validateManualJob, type ManualJobRow } from './manual-job.rules';

const INCLUDE = { rawMaterials: { orderBy: { position: 'asc' } } } as const;

@Injectable()
export class ManualJobsService extends MasterCrudService<ManualJobRow, ManualJobDto> {
  protected readonly names = { label: 'Manual job', listKey: 'jobs', itemKey: 'job' };
  protected readonly auditEntity = 'manual_job';

  constructor(prisma: PrismaService, @Optional() audit?: AuditService) {
    super(prisma, audit);
  }

  protected findAll(): Promise<ManualJobRow[]> {
    return this.prisma.manualJob.findMany({ include: INCLUDE, orderBy: [{ jobName: 'asc' }, { id: 'asc' }] });
  }

  protected findById(id: string, db: Tx = this.prisma): Promise<ManualJobRow | null> {
    return db.manualJob.findUnique({ where: { id }, include: INCLUDE });
  }

  protected toDraft(row: ManualJobRow): ManualJobDto {
    return manualJobToDraft(row);
  }

  protected async write(tx: Tx, id: string | null, draft: ManualJobDto): Promise<string> {
    const { data, materials } = validateManualJob(draft);
    const saved = id ? await tx.manualJob.update({ where: { id }, data }) : await tx.manualJob.create({ data });
    await tx.manualJobRawMaterial.deleteMany({ where: { manualJobId: saved.id } });
    if (materials.length)
      await tx.manualJobRawMaterial.createMany({ data: materials.map((m) => ({ ...m, manualJobId: saved.id })) });
    return saved.id;
  }

  protected serialize(row: ManualJobRow): JsonObject {
    return serializeManualJob(row);
  }

  protected override async beforeDelete(j: ManualJobRow): Promise<void> {
    await MasterCrudService.blockIf(
      this.prisma.productManualJob.count({ where: { jobId: j.id } }),
      `${j.jobName} is used in a product routing. Remove it there first.`,
    );
  }

  protected async deleteRow(id: string, tx: Tx): Promise<void> {
    await tx.manualJob.delete({ where: { id } });
  }
}
