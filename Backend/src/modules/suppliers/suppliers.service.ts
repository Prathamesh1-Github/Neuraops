import { Injectable, Optional } from '@nestjs/common';
import { withUniqueGuard } from '../../common/errors/prisma-errors';
import type { JsonObject } from '../../common/serialization/json';
import { PrismaService, type Tx } from '../../database/prisma.service';
import type { Supplier } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { MasterCrudService } from '../masters/master-crud.service';
import type { SupplierDto } from './supplier.dto';
import { serializeSupplier, supplierToDraft, validateSupplier } from './supplier.rules';

@Injectable()
export class SuppliersService extends MasterCrudService<Supplier, SupplierDto> {
  protected readonly names = { label: 'Supplier', listKey: 'suppliers', itemKey: 'supplier' };
  protected readonly auditEntity = 'supplier';

  constructor(prisma: PrismaService, @Optional() audit?: AuditService) {
    super(prisma, audit);
  }

  protected findAll(): Promise<Supplier[]> {
    return this.prisma.supplier.findMany({ orderBy: { supplierName: 'asc' } });
  }

  protected findById(id: string, db: Tx = this.prisma): Promise<Supplier | null> {
    return db.supplier.findUnique({ where: { id } });
  }

  protected toDraft(row: Supplier): SupplierDto {
    return supplierToDraft(row);
  }

  protected async write(tx: Tx, id: string | null, draft: SupplierDto): Promise<string> {
    const data = validateSupplier(draft);
    return withUniqueGuard(data, async () =>
      id ? (await tx.supplier.update({ where: { id }, data })).id : (await tx.supplier.create({ data })).id,
    );
  }

  protected serialize(row: Supplier): JsonObject {
    return serializeSupplier(row);
  }

  protected override async beforeDelete(s: Supplier): Promise<void> {
    await MasterCrudService.blockIf(
      this.prisma.stockIntake.count({ where: { supplierName: s.supplierName } }),
      `${s.supplierName} has stock intake records and cannot be deleted.`,
    );
    // GRNs match by name, so a renamed supplier is caught here: its payables point at it by id.
    await MasterCrudService.blockIf(
      this.prisma.purchaseLedger.count({ where: { supplierId: s.id } }),
      `${s.supplierName} has purchase ledger entries and cannot be deleted.`,
    );
  }

  protected async deleteRow(id: string, tx: Tx): Promise<void> {
    await tx.supplier.delete({ where: { id } });
  }
}
