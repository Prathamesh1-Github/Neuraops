import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ModuleAccess } from '../../common/auth/access.decorators';
import { ApiOp } from '../../common/swagger';
import { CrudController } from '../masters/crud-controller.factory';
import { MaterialDto, PackagingMaterialDto } from './material.dto';
import { PackagingMaterialsService } from './packaging-materials.service';
import { RawMaterialsService } from './raw-materials.service';

@ApiTags('Raw materials')
@ModuleAccess('inventory')
@Controller('rawmaterial')
export class RawMaterialsController extends CrudController({
  dto: MaterialDto,
  label: 'Raw material',
  listKey: 'rawMaterials',
  itemKey: 'rawMaterial',
  sortedBy: 'material code',
  writeNote:
    'Saving re-costs every product whose bill of materials uses this material. Responses include stockValue and stockStatus. ' +
    'An update cannot change currentStockLevel (400 STOCK_EDIT_REFUSED): use POST /inventory/adjustments.',
  deleteNote: 'Blocked (400) while a product BOM or a stock intake references the material.',
}) {
  constructor(protected readonly service: RawMaterialsService) {
    super();
  }

  // Declared on the subclass so it is registered before `GET /rawmaterial/:id`.
  @Get('low-stock')
  @ApiOp('Raw materials at or below their reorder point')
  @ApiOkResponse({ description: '{ lowStockMaterials: RawMaterial[] }' })
  lowStock() {
    return this.service.lowStock();
  }
}

@ApiTags('Packaging materials')
@ModuleAccess('inventory')
@Controller('packaging-materials')
export class PackagingMaterialsController extends CrudController({
  dto: PackagingMaterialDto,
  label: 'Packaging material',
  listKey: 'materials',
  itemKey: 'material',
  sortedBy: 'material code',
  writeNote:
    'productsUsedFor maps products to how many units fit in one package; deliveries consume whole packages. ' +
    'An update cannot change currentStockLevel (400 STOCK_EDIT_REFUSED): use POST /inventory/adjustments.',
}) {
  constructor(protected readonly service: PackagingMaterialsService) {
    super();
  }
}
