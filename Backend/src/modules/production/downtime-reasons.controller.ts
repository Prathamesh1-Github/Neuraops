import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ModuleAccess, RequirePermission } from '../../common/auth/access.decorators';
import { ObjectIdPipe } from '../../common/pipes/object-id.pipe';
import { ApiDuplicate, ApiIdParam, ApiNotFound, ApiOp, ApiValidationErrors } from '../../common/swagger';
import { DowntimeReasonDto } from './downtime-reasons';
import { DowntimeReasonsService } from './downtime-reasons.service';

/**
 * Anyone who can see production can read the list (operators pick from it on the machine entry). Changing
 * the list needs `production.edit`, so an operator who can only create entries cannot add reasons.
 */
@ApiTags('Downtime reasons')
@ModuleAccess('production')
@Controller('downtime-reasons')
export class DowntimeReasonsController {
  constructor(private readonly service: DowntimeReasonsService) {}

  @Get()
  @ApiOp(
    'List downtime reasons',
    'Creates the 7 standard reasons for the company if missing. Active first, standard first, then by code. Response: `{ downtimeReasons, count }`.',
  )
  @ApiOkResponse({ description: '{ downtimeReasons, count }' })
  list() {
    return this.service.list();
  }

  @Get(':id')
  @ApiOp('Get a downtime reason')
  @ApiIdParam()
  @ApiNotFound('Downtime reason')
  get(@Param('id', ObjectIdPipe) id: string) {
    return this.service.get(id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('production.edit')
  @ApiOp('Create a downtime reason')
  @ApiCreatedResponse({ description: '{ message: "Downtime reason saved", downtimeReason }' })
  @ApiValidationErrors()
  @ApiDuplicate()
  create(@Body() body: DowntimeReasonDto) {
    return this.service.create(body);
  }

  @Put(':id')
  @RequirePermission('production.edit')
  @ApiOp(
    'Update a downtime reason',
    'Standard reasons keep their code and name; they can be deactivated and their planned flag changed.',
  )
  @ApiIdParam()
  @ApiValidationErrors()
  @ApiNotFound('Downtime reason')
  @ApiDuplicate()
  update(@Param('id', ObjectIdPipe) id: string, @Body() body: DowntimeReasonDto) {
    return this.service.update(id, body);
  }

  @Delete(':id')
  @RequirePermission('production.edit')
  @ApiOp('Delete a downtime reason', 'Blocked (400) for standard reasons and while any machine entry uses it.')
  @ApiIdParam()
  @ApiNotFound('Downtime reason')
  remove(@Param('id', ObjectIdPipe) id: string) {
    return this.service.remove(id);
  }
}
