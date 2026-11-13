import { Controller } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CrudController } from '../masters/crud-controller.factory';
import { ManualJobDto } from './manual-job.dto';
import { ManualJobsService } from './manual-jobs.service';

@ApiTags('Manual jobs')
@Controller('manualjob')
export class ManualJobsController extends CrudController({
  dto: ManualJobDto,
  label: 'Manual job',
  listKey: 'jobs',
  itemKey: 'job',
  sortedBy: 'job name',
  deleteNote: 'Blocked (400) while a product routing uses the job.',
}) {
  constructor(protected readonly service: ManualJobsService) {
    super();
  }
}
