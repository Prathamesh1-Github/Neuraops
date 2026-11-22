import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { ApiBody, ApiCreatedResponse, ApiOkResponse, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { ModuleAccess, RequirePermission } from '../../common/auth/access.decorators';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { ObjectIdPipe } from '../../common/pipes/object-id.pipe';
import { ApiIdParam, ApiNotFound, ApiOp, ApiValidationErrors } from '../../common/swagger';
import { DateRangeQueryDto, DaysQueryDto } from '../production/production.dto';
import { ProductProductionBatchDto, ProductProductionDto } from './product-production.dto';
import { ProductProductionService } from './product-production.service';

class ProductProductionQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ description: 'Product id' })
  @IsOptional()
  @IsString()
  productId?: string;

  @ApiPropertyOptional({ description: 'true = also list records replaced by a correction (D8), marked supersededAt' })
  @IsOptional()
  @IsIn(['true', 'false'])
  includeCorrected?: string;
}

const ESTIMATE_BODY = {
  description: 'Either an array of entries or `{ entries: [...] }`; each entry: { productId, totalUnitsProduced }',
  schema: {
    oneOf: [
      {
        type: 'array',
        items: {
          type: 'object',
          properties: { productId: { type: 'string' }, totalUnitsProduced: { type: 'number' } },
        },
      },
      { type: 'object', properties: { entries: { type: 'array', items: { type: 'object' } } } },
    ],
  },
};

@ApiTags('Product production (stock movements)')
@ModuleAccess('production')
@Controller('productproduction')
export class ProductProductionController {
  constructor(private readonly service: ProductProductionService) {}

  @Get('productproductionusage')
  @ApiOp('Raw-material consumption per day and daily average', 'Default window 30 days.')
  @ApiOkResponse({ description: '{ days, rawMaterialUsage, dailyRawMaterialUsage }' })
  usage(@Query() q: DaysQueryDto) {
    return this.service.usage(q.days);
  }

  @Post('estimated')
  @RequirePermission('production.view')
  @HttpCode(HttpStatus.OK)
  @ApiOp('Estimate material needs for planned production', 'Nothing is saved.')
  @ApiBody(ESTIMATE_BODY)
  @ApiOkResponse({ description: '{ perProduct, estimatedMaterialUsage }' })
  estimated(@Body() body: unknown) {
    return this.service.estimated(body);
  }

  @Post('actual')
  @RequirePermission('production.view')
  @HttpCode(HttpStatus.OK)
  @ApiOp('Sum actual material usage over posted entries (legacy helper)')
  @ApiBody({
    schema: { type: 'array', items: { type: 'object', properties: { actualMaterialUsed: { type: 'object' } } } },
  })
  @ApiOkResponse({ description: '{ actualMaterialUsage }' })
  actual(@Body() body: unknown) {
    return this.service.actual(body);
  }

  @Post('batch')
  @HttpCode(HttpStatus.CREATED)
  @ApiOp(
    'Save a day of product production',
    'All entries in one transaction; blocked (400) if any stock would go negative.',
  )
  @ApiCreatedResponse({ description: '{ message, productions }' })
  @ApiValidationErrors()
  createBatch(@Body() body: ProductProductionBatchDto) {
    return this.service.createBatch(body.entries);
  }

  @Get()
  @ApiOp(
    'List product production entries',
    'Newest first; product populated (productName, productId, productCategory).',
  )
  @ApiOkResponse({ description: '{ productions }' })
  list(@Query() q: ProductProductionQueryDto) {
    return this.service.list(q);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOp('Save one product production entry', 'Consumes raw materials and components, adds good units to stock.')
  @ApiCreatedResponse({ description: '{ message: "Production saved and stock updated", productionData }' })
  @ApiValidationErrors()
  create(@Body() body: ProductProductionDto) {
    return this.service.create(body);
  }

  @Delete(':id')
  @ApiOp('Delete an entry and reverse its stock movements', 'Blocked (400) if the produced units were already used.')
  @ApiIdParam()
  @ApiOkResponse({ description: '{ message: "Production entry deleted and stock restored" }' })
  @ApiValidationErrors()
  @ApiNotFound('Production entry')
  remove(@Param('id', ObjectIdPipe) id: string) {
    return this.service.remove(id);
  }
}
