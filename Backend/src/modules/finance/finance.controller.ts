import { Body, Controller, Delete, Get, HttpStatus, Param, Post, Put, Query, Res } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ModuleAccess } from '../../common/auth/access.decorators';
import type { Response } from 'express';
import { ObjectIdPipe } from '../../common/pipes/object-id.pipe';
import { ApiDuplicate, ApiIdParam, ApiNotFound, ApiOp, ApiValidationErrors } from '../../common/swagger';
import { FinanceDto, PeriodQueryDto } from './finance.dto';
import { FinanceService } from './finance.service';

@ApiTags('Monthly finance')
@ModuleAccess('finance')
@Controller('finance')
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  @Get('suggest')
  @ApiOp(
    'Suggest a month’s figures from system data',
    'Revenue, units sold, net production volume, material and packaging cost, cash in/out, opening/closing finished-goods inventory and upcoming supplier payments.',
  )
  @ApiOkResponse({ description: '{ period, suggestion, sources }' })
  @ApiValidationErrors()
  suggest(@Query() q: PeriodQueryDto) {
    return this.finance.suggest(q.period);
  }

  @Get('latest')
  @ApiOp('Latest month, with the previous month for comparison')
  @ApiOkResponse({ description: '{ record: { …finance, previous } | null }' })
  latest() {
    return this.finance.latest();
  }

  @Get()
  @ApiOp('All monthly records', 'Newest period first. Returned under both `Finances` and `records`.')
  @ApiOkResponse({ description: '{ Finances, records }' })
  list() {
    return this.finance.list();
  }

  @Post()
  @ApiOp(
    'Save a month',
    'Creates the record (201) or updates the existing record of that period (200). P&L fields are calculated.',
  )
  @ApiCreatedResponse({ description: '{ message, Finance, record }' })
  @ApiOkResponse({ description: '{ message, Finance, record } (period already existed)' })
  @ApiValidationErrors()
  async upsert(@Body() body: FinanceDto, @Res({ passthrough: true }) res: Response) {
    const { created, body: out } = await this.finance.upsert(body);
    res.status(created ? HttpStatus.CREATED : HttpStatus.OK);
    return out;
  }

  @Get(':id')
  @ApiOp('One monthly record, with the previous month')
  @ApiIdParam()
  @ApiOkResponse({ description: '{ Finance, record }' })
  @ApiNotFound('Finance record')
  get(@Param('id', ObjectIdPipe) id: string) {
    return this.finance.get(id);
  }

  @Put(':id')
  @ApiOp('Update a monthly record')
  @ApiIdParam()
  @ApiOkResponse({ description: '{ message, Finance, record }' })
  @ApiValidationErrors()
  @ApiNotFound('Finance record')
  @ApiDuplicate()
  update(@Param('id', ObjectIdPipe) id: string, @Body() body: FinanceDto) {
    return this.finance.update(id, body);
  }

  @Delete(':id')
  @ApiOp('Delete a monthly record')
  @ApiIdParam()
  @ApiOkResponse({ description: '{ message: "Finance record deleted" }' })
  @ApiNotFound('Finance record')
  remove(@Param('id', ObjectIdPipe) id: string) {
    return this.finance.remove(id);
  }
}
