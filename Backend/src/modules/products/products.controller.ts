import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ModuleAccess, RequirePermission } from '../../common/auth/access.decorators';
import { ApiOp, ApiValidationErrors } from '../../common/swagger';
import { CrudController } from '../masters/crud-controller.factory';
import { ProductCostPreviewDto, ProductDto } from './product.dto';
import { ProductsService } from './products.service';

@ApiTags('Products')
@ModuleAccess('products')
@Controller('product')
export class ProductsController extends CrudController({
  dto: ProductDto,
  label: 'Product',
  listKey: 'products',
  itemKey: 'product',
  sortedBy: 'product code',
  writeNote:
    'totalMaterialCost, totalProductionCost, finalSellingPrice and cycleTime are calculated from the BOM; workflow steps are renumbered. ' +
    'Products that use this product as a component are re-costed. ' +
    'An update cannot change currentStock (400 STOCK_EDIT_REFUSED): use POST /inventory/adjustments.',
  deleteNote: 'Blocked (400) while orders, production entries or other products (as a component) reference it.',
}) {
  constructor(protected readonly service: ProductsService) {
    super();
  }

  @Post('cost-preview')
  @RequirePermission('products.view')
  @HttpCode(HttpStatus.OK)
  @ApiOp('Preview product costs', 'Calculates costs for an unsaved product form. Nothing is stored.')
  @ApiOkResponse({
    schema: {
      type: 'object',
      example: {
        costs: {
          rawMaterials: [{ rawMaterialId: 'RM-PET-001', quantity: 0.0255 }],
          components: [],
          totalMaterialCost: 3.009,
          totalProductionCost: 3.629,
          finalSellingPrice: 4.3548,
          cycleTime: 0.395,
        },
      },
    },
  })
  @ApiValidationErrors()
  costPreview(@Body() body: ProductCostPreviewDto) {
    return this.service.costPreview(body);
  }
}
