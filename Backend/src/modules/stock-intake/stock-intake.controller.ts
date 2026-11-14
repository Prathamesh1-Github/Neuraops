import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ModuleAccess } from '../../common/auth/access.decorators';
import { ApiOp, ApiValidationErrors } from '../../common/swagger';
import { StockIntakeDto } from './stock-intake.dto';
import { StockIntakeService } from './stock-intake.service';

@ApiTags('Stock intake (GRN)')
@ModuleAccess('grn')
@Controller('rawmaterialstock')
export class StockIntakeController {
  constructor(private readonly service: StockIntakeService) {}

  @Get()
  @ApiOp('List goods received notes', 'Newest first.')
  @ApiOkResponse({ description: '{ stockEntries }' })
  list() {
    return this.service.list();
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOp(
    'Record a goods received note',
    'Adds stock, sets the last purchase price and opens a supplier payable due after the supplier’s credit days. GRN number GRN-YYYYMM-NNN.',
  )
  @ApiCreatedResponse({ description: '{ message, stockEntry, purchaseLedger }' })
  @ApiValidationErrors()
  create(@Body() body: StockIntakeDto) {
    return this.service.create(body);
  }
}
