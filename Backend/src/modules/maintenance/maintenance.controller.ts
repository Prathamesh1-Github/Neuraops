import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../../common/auth/access.decorators';
import { Session, type AuthSession } from '../../common/auth/session';
import { BadRequestError } from '../../common/errors/app-errors';
import { ObjectIdPipe } from '../../common/pipes/object-id.pipe';
import { ApiNotFound, ApiOp, ApiValidationErrors } from '../../common/swagger';
import { MaintenanceActionDto, MaintenanceJobDto, MaintenanceQueryDto, ReleaseDto } from './maintenance.dto';
import { ACTIONS, type MaintenanceAction } from './maintenance.rules';
import { MaintenanceService, type Caller } from './maintenance.service';

const callerOf = (s: AuthSession): Caller => ({
  can: (p: string) => !!s.company?.permissions.has(p),
  userId: s.userId,
  email: s.email,
});

/**
 * Maintenance jobs (owner decision D10). Each route needs at least `maintenance.view` or `maintenance.create`;
 * the service checks the exact permission of each step (report / manage / approve & release).
 */
@ApiTags('Maintenance')
@Controller('maintenance')
export class MaintenanceController {
  constructor(private readonly maintenance: MaintenanceService) {}

  @Get('jobs')
  @RequirePermission('maintenance.view')
  @ApiOp('Maintenance jobs', 'Newest first. Filters: status (comma list), machine.')
  list(@Query() q: MaintenanceQueryDto) {
    return this.maintenance.list(q);
  }

  @Get('summary')
  @RequirePermission('maintenance.view')
  @ApiOp(
    'Maintenance by machine',
    'Dates, interval, overdue, open jobs, measured MTBF/MTTR (from breakdown jobs) next to the declared values.',
  )
  summary() {
    return this.maintenance.summary();
  }

  @Get('jobs/:id')
  @RequirePermission('maintenance.view')
  @ApiNotFound('Maintenance job')
  get(@Param('id', ObjectIdPipe) id: string) {
    return this.maintenance.get(id);
  }

  @Post('jobs')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('maintenance.create')
  @ApiOp(
    'Report a problem or create a job',
    'breakdown / request: maintenance.create; preventive / inspection: maintenance.manage. Numbered MJ-0001…',
  )
  @ApiValidationErrors()
  create(@Session() s: AuthSession, @Body() dto: MaintenanceJobDto) {
    return this.maintenance.create(dto, callerOf(s));
  }

  @Patch('jobs/:id')
  @RequirePermission('maintenance.manage')
  @ApiOp('Edit a job', 'Title, description, assignee, planned date. Not for approved or cancelled jobs.')
  @ApiValidationErrors()
  @ApiNotFound('Maintenance job')
  update(@Session() s: AuthSession, @Param('id', ObjectIdPipe) id: string, @Body() dto: MaintenanceJobDto) {
    return this.maintenance.update(id, dto, callerOf(s));
  }

  @Post('jobs/:id/release')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('maintenance.approve')
  @ApiOp(
    'Release the machine after inspection',
    'Approved work only; `inspection` is required. Sets the machine to Running and records who released it.',
  )
  @ApiValidationErrors()
  @ApiNotFound('Maintenance job')
  release(@Session() s: AuthSession, @Param('id', ObjectIdPipe) id: string, @Body() dto: ReleaseDto) {
    return this.maintenance.release(id, dto, callerOf(s));
  }

  @Post('jobs/:id/:action')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('maintenance.view')
  @ApiOp(
    'Move a job',
    'plan (plannedDate), start, complete (workDone), cancel (note) need maintenance.manage; approve (note optional) and reject (note) need maintenance.approve. Approval updates the machine’s maintenance dates; it does not declare the machine running.',
  )
  @ApiValidationErrors()
  @ApiNotFound('Maintenance job')
  act(
    @Session() s: AuthSession,
    @Param('id', ObjectIdPipe) id: string,
    @Param('action') action: string,
    @Body() dto: MaintenanceActionDto,
  ) {
    if (!(action in ACTIONS)) throw new BadRequestError(`Unknown action ${action}`, { action: 'Unknown' });
    return this.maintenance.act(id, action as MaintenanceAction, dto, callerOf(s));
  }
}
