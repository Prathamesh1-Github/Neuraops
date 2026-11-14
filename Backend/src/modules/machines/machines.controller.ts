import { Controller } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ModuleAccess } from '../../common/auth/access.decorators';
import { CrudController } from '../masters/crud-controller.factory';
import { MachineDto } from './machine.dto';
import { MachinesService } from './machines.service';

@ApiTags('Machines')
@ModuleAccess('machines')
@Controller('machine')
export class MachinesController extends CrudController({
  dto: MachineDto,
  label: 'Machine',
  listKey: 'machines',
  itemKey: 'machine',
  sortedBy: 'machine code',
  writeNote: 'maxProductionCapacity is recalculated from availableMachineTime and idealCycleTime.',
  deleteNote: 'Blocked (400) while production entries or product routings use the machine.',
}) {
  constructor(protected readonly service: MachinesService) {
    super();
  }
}
