import { Injectable, Optional } from '@nestjs/common';
import { withUniqueGuard } from '../../common/errors/prisma-errors';
import type { JsonObject } from '../../common/serialization/json';
import { PrismaService, type Tx } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MasterCrudService } from '../masters/master-crud.service';
import type { CustomerDto } from './customer.dto';
import { customerToDraft, serializeCustomer, validateCustomer, type CustomerRow } from './customer.rules';

const INCLUDE = { productsOrdered: { orderBy: { position: 'asc' } } } as const;

@Injectable()
export class CustomersService extends MasterCrudService<CustomerRow, CustomerDto> {
  protected readonly names = { label: 'Customer', listKey: 'customers', itemKey: 'customer' };
  protected readonly auditEntity = 'customer';

  constructor(prisma: PrismaService, @Optional() audit?: AuditService) {
    super(prisma, audit);
  }

  protected findAll(): Promise<CustomerRow[]> {
    return this.prisma.businessCustomer.findMany({ include: INCLUDE, orderBy: { customerName: 'asc' } });
  }

  protected findById(id: string, db: Tx = this.prisma): Promise<CustomerRow | null> {
    return db.businessCustomer.findUnique({ where: { id }, include: INCLUDE });
  }

  /** Bare customer document (GET /customers/:id). */
  async findSerialized(id: string): Promise<JsonObject | null> {
    const row = await this.findById(id);
    return row ? serializeCustomer(row) : null;
  }

  protected toDraft(row: CustomerRow): CustomerDto {
    return customerToDraft(row);
  }

  protected async write(tx: Tx, id: string | null, draft: CustomerDto): Promise<string> {
    const { data, products } = validateCustomer(draft);
    return withUniqueGuard(data, async () => {
      const saved = id
        ? await tx.businessCustomer.update({ where: { id }, data })
        : await tx.businessCustomer.create({ data });
      await tx.customerProduct.deleteMany({ where: { customerId: saved.id } });
      if (products.length)
        await tx.customerProduct.createMany({ data: products.map((p) => ({ ...p, customerId: saved.id })) });
      return saved.id;
    });
  }

  protected serialize(row: CustomerRow): JsonObject {
    return serializeCustomer(row);
  }

  protected override async beforeDelete(c: CustomerRow): Promise<void> {
    await MasterCrudService.blockIf(
      this.prisma.order.count({ where: { customerId: c.id } }),
      `${c.customerName} has orders and cannot be deleted.`,
    );
  }

  protected async deleteRow(id: string, tx: Tx): Promise<void> {
    await tx.businessCustomer.delete({ where: { id } });
  }
}
