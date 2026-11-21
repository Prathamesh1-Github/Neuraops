import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ModuleAccess, RequirePermission } from '../../common/auth/access.decorators';
import { ObjectIdPipe } from '../../common/pipes/object-id.pipe';
import { ApiDuplicate, ApiIdParam, ApiNotFound, ApiOp, ApiValidationErrors } from '../../common/swagger';
import { DefectTypeDto } from './defect-types';
import { DefectTypesService } from './defect-types.service';

/**
 * Anyone who can see production can read the list (operators pick from it on the machine entry). Changing
 * the list needs `production.edit`, so an operator who can only create entries cannot add defect types.
 */
@ApiTags('Defect types')
@ModuleAccess('production')
@Controller('defect-types')
export class DefectTypesController {
  constructor(private readonly service: DefectTypesService) {}

  @Get()
  @ApiOp('List defect types', 'Active first, then by code. Response: `{ defectTypes, count }`.')
  @ApiOkResponse({ description: '{ defectTypes, count }' })
  list() {
    return this.service.list();
  }

  @Get(':id')
  @ApiOp('Get a defect type')
  @ApiIdParam()
  @ApiNotFound('Defect type')
  get(@Param('id', ObjectIdPipe) id: string) {
    return this.service.get(id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('production.edit')
  @ApiOp('Create a defect type')
  @ApiCreatedResponse({ description: '{ message: "Defect type saved", defectType }' })
  @ApiValidationErrors()
  @ApiDuplicate()
  create(@Body() body: DefectTypeDto) {
    return this.service.create(body);
  }

  @Put(':id')
  @RequirePermission('production.edit')
  @ApiOp('Update a defect type', 'Only the provided fields change. Deactivate a type instead of deleting it.')
  @ApiIdParam()
  @ApiValidationErrors()
  @ApiNotFound('Defect type')
  @ApiDuplicate()
  update(@Param('id', ObjectIdPipe) id: string, @Body() body: DefectTypeDto) {
    return this.service.update(id, body);
  }

  @Delete(':id')
  @RequirePermission('production.edit')
  @ApiOp('Delete a defect type', 'Blocked (400) while any machine entry uses it.')
  @ApiIdParam()
  @ApiNotFound('Defect type')
  remove(@Param('id', ObjectIdPipe) id: string) {
    return this.service.remove(id);
  }
}
