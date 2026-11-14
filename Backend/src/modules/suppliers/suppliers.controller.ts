import { Controller } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ModuleAccess } from '../../common/auth/access.decorators';
import { CrudController } from '../masters/crud-controller.factory';
import { SupplierDto } from './supplier.dto';
import { SuppliersService } from './suppliers.service';

@ApiTags('Suppliers')
@ModuleAccess('suppliers')
@Controller('suppliers')
export class SuppliersController extends CrudController({
  dto: SupplierDto,
  label: 'Supplier',
  listKey: 'suppliers',
  itemKey: 'supplier',
  sortedBy: 'supplier name',
  writeNote: 'creditDays is derived from paymentTerms; materialsSupplied accepts a list or comma-separated text.',
  deleteNote: 'Blocked (400) while stock intakes reference the supplier.',
}) {
  constructor(protected readonly service: SuppliersService) {
    super();
  }
}
