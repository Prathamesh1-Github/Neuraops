import { Body, Controller, Get, HttpCode, HttpStatus, Post, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ModuleAccess, RequirePermission } from '../../common/auth/access.decorators';
import { ApiOp, ApiValidationErrors } from '../../common/swagger';
import { MovementQueryDto, StockAdjustmentDto } from './inventory.dto';
import { InventoryService } from './inventory.service';

@ApiTags('Inventory: stock ledger')
@ModuleAccess('inventory')
@Controller('inventory')
export class InventoryController {
  constructor(private readonly service: InventoryService) {}

  @Get('movements')
  @ApiOp(
    'Stock movements',
    'With itemType + itemId: the stock card of one item (newest first) with its balance and whether it reconciles. Without: the latest movements of every item.',
  )
  @ApiOkResponse({ description: '{ movements, item? }' })
  movements(@Query() q: MovementQueryDto) {
    return this.service.movements(q);
  }

  @Get('reconciliation')
  @ApiOp('Reconcile balances with the ledger', 'Every item whose balance differs from the sum of its movements.')
  @ApiOkResponse({ description: '{ items, reconciled, mismatches }' })
  reconciliation() {
    return this.service.reconciliation();
  }

  @Post('adjustments')
  @RequirePermission('inventory.edit')
  @HttpCode(HttpStatus.CREATED)
  @ApiOp(
    'Record a stock count',
    'The counted quantity becomes the balance; the difference is recorded as an adjustment with the reason, and audited.',
  )
  @ApiCreatedResponse({ description: '{ message, change, currentStock }' })
  @ApiValidationErrors()
  adjust(@Body() body: StockAdjustmentDto) {
    return this.service.adjust(body);
  }
}
