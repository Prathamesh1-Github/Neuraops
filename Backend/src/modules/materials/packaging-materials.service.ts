import { Injectable, Optional } from '@nestjs/common';
import { withUniqueGuard } from '../../common/errors/prisma-errors';
import type { JsonObject } from '../../common/serialization/json';
import { lockPackagingMaterials } from '../../database/locks';
import { PrismaService, type Tx } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MasterCrudService, recordOpeningStock, recordStockEdit } from '../masters/master-crud.service';
import type { PackagingMaterialDto } from './material.dto';
import { packagingToDraft, serializePackaging, validatePackaging, type PackagingRow } from './material.rules';

const INCLUDE = { productsUsedFor: { orderBy: { position: 'asc' }, include: { product: true } } } as const;

@Injectable()
export class PackagingMaterialsService extends MasterCrudService<PackagingRow, PackagingMaterialDto> {
  protected readonly names = { label: 'Packaging material', listKey: 'materials', itemKey: 'material' };
  protected readonly auditEntity = 'packaging_material';
  protected override readonly auditIgnore = ['currentStockLevel'];

  constructor(
    prisma: PrismaService,
    @Optional() private readonly audit?: AuditService,
  ) {
    super(prisma, audit);
  }

  protected override async lockForUpdate(tx: Tx, id: string): Promise<void> {
    await lockPackagingMaterials(tx, [id]);
  }

  protected override async afterCreate(tx: Tx, id: string): Promise<void> {
    const row = await tx.packagingMaterial.findUniqueOrThrow({ where: { id } });
    await recordOpeningStock(
      tx,
      {
        itemType: 'PACKAGING',
        entityType: 'PackagingMaterial',
        id,
        code: row.rawMaterialCode,
        name: row.rawMaterialName,
        unitValue: row.pricePerUnit,
      },
      row.currentStockLevel,
    );
  }

  protected override async afterUpdate(tx: Tx, before: PackagingRow, id: string): Promise<void> {
    const after = await tx.packagingMaterial.findUniqueOrThrow({ where: { id } });
    await recordStockEdit(
      this.audit,
      tx,
      {
        itemType: 'PACKAGING',
        entityType: 'PackagingMaterial',
        id,
        code: after.rawMaterialCode,
        name: after.rawMaterialName,
        unitValue: after.pricePerUnit,
      },
      before.currentStockLevel,
      after.currentStockLevel,
    );
  }

  /** Same rule as raw materials: receipt history must keep pointing at a real material. */
  protected override async beforeDelete(m: PackagingRow): Promise<void> {
    await MasterCrudService.blockIf(
      this.prisma.stockIntake.count({ where: { materialType: 'PACKAGING', rawMaterialId: m.rawMaterialCode } }),
      `${m.rawMaterialName} has stock intake records and cannot be deleted.`,
    );
  }

  protected findAll(): Promise<PackagingRow[]> {
    return this.prisma.packagingMaterial.findMany({ include: INCLUDE, orderBy: { rawMaterialCode: 'asc' } });
  }

  protected findById(id: string, db: Tx = this.prisma): Promise<PackagingRow | null> {
    return db.packagingMaterial.findUnique({ where: { id }, include: INCLUDE });
  }

  protected toDraft(row: PackagingRow): PackagingMaterialDto {
    return packagingToDraft(row);
  }

  /** Lines without a product are dropped (the form may send empty rows). */
  protected override prepare(draft: PackagingMaterialDto): PackagingMaterialDto {
    if (!Array.isArray(draft.productsUsedFor)) return draft;
    return { ...draft, productsUsedFor: draft.productsUsedFor.filter((u) => u && u.productId) };
  }

  protected async write(tx: Tx, id: string | null, draft: PackagingMaterialDto): Promise<string> {
    const { data, usages } = validatePackaging(draft);
    return withUniqueGuard(data, async () => {
      const saved = id
        ? await tx.packagingMaterial.update({ where: { id }, data })
        : await tx.packagingMaterial.create({ data });
      await tx.packagingProductUsage.deleteMany({ where: { packagingMaterialId: saved.id } });
      if (usages.length) {
        await tx.packagingProductUsage.createMany({
          data: usages.map((u) => ({ ...u, packagingMaterialId: saved.id })),
        });
      }
      return saved.id;
    });
  }

  protected serialize(row: PackagingRow, populated: boolean): JsonObject {
    return serializePackaging(row, populated);
  }

  protected async deleteRow(id: string, tx: Tx): Promise<void> {
    await tx.packagingMaterial.delete({ where: { id } });
  }
}
