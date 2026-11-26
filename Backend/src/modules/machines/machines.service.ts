import { Injectable, Optional } from '@nestjs/common';
import { withUniqueGuard } from '../../common/errors/prisma-errors';
import type { JsonObject } from '../../common/serialization/json';
import type { Machine } from '../../generated/prisma/client';
import { PrismaService, type Tx } from '../../database/prisma.service';
import { lockMachine } from '../../database/locks';
import { AuditService } from '../audit/audit.service';
import { MasterCrudService } from '../masters/master-crud.service';
import type { MachineDto } from './machine.dto';
import { machineToDraft, serializeMachine, validateMachine } from './machine.rules';
import { INCLUDING_CORRECTED } from '../production/active-records';

@Injectable()
export class MachinesService extends MasterCrudService<Machine, MachineDto> {
  protected readonly names = { label: 'Machine', listKey: 'machines', itemKey: 'machine' };
  protected readonly auditEntity = 'machine';

  constructor(prisma: PrismaService, @Optional() audit?: AuditService) {
    super(prisma, audit);
  }

  protected findAll(): Promise<Machine[]> {
    return this.prisma.machine.findMany({ orderBy: { machineId: 'asc' } });
  }

  protected findById(id: string, db: Tx = this.prisma): Promise<Machine | null> {
    return db.machine.findUnique({ where: { id } });
  }

  protected toDraft(row: Machine): MachineDto {
    return machineToDraft(row);
  }

  protected async write(tx: Tx, id: string | null, draft: MachineDto): Promise<string> {
    const data = validateMachine(draft);
    return withUniqueGuard(data, async () =>
      id ? (await tx.machine.update({ where: { id }, data })).id : (await tx.machine.create({ data })).id,
    );
  }

  protected serialize(row: Machine): JsonObject {
    return serializeMachine(row);
  }

  /** Maintenance approval and release change this row; lock it so an edit cannot undo them. */
  protected override async lockForUpdate(tx: Tx, id: string): Promise<void> {
    await lockMachine(tx, { id });
  }

  protected override async beforeDelete(m: Machine): Promise<void> {
    await MasterCrudService.blockIf(
      // Corrected originals still name the machine: they count (history is never orphaned).
      this.prisma.production.count({ where: { machineId: m.machineId, ...INCLUDING_CORRECTED } }),
      `${m.machineName} has production records and cannot be deleted. Set its status to Idle instead.`,
    );
    await MasterCrudService.blockIf(
      this.prisma.productMachine.count({ where: { machineId: m.machineId } }),
      `${m.machineName} is used in a product routing. Remove it from those products first.`,
    );
    await MasterCrudService.blockIf(
      this.prisma.maintenanceJob.count({ where: { machineId: m.machineId } }),
      `${m.machineName} has maintenance history and cannot be deleted. Set its status to Idle instead.`,
    );
  }

  protected async deleteRow(id: string, tx: Tx): Promise<void> {
    await tx.machine.delete({ where: { id } });
  }
}
