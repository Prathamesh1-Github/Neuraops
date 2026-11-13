import { Controller } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CrudController } from '../masters/crud-controller.factory';
import { MachineDto } from './machine.dto';
import { MachinesService } from './machines.service';

@ApiTags('Machines')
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
