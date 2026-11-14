import { Controller } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ModuleAccess } from '../../common/auth/access.decorators';
import { CrudController } from '../masters/crud-controller.factory';
import { CustomerDto } from './customer.dto';
import { CustomersService } from './customers.service';

@ApiTags('Business customers')
@ModuleAccess('customers')
@Controller('businessCustomer')
export class CustomersController extends CrudController({
  dto: CustomerDto,
  label: 'Customer',
  listKey: 'customers',
  itemKey: 'customer',
  sortedBy: 'customer name',
  writeNote: 'creditDays is derived from preferredPaymentTerms. Empty fssaiNumber / cinNumber are stored as not set.',
  deleteNote: 'Blocked (400) while the customer has orders.',
}) {
  constructor(protected readonly service: CustomersService) {
    super();
  }
}
