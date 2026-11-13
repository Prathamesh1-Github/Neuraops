import { Injectable } from '@nestjs/common';
import { withUniqueGuard } from '../../common/errors/prisma-errors';
import type { JsonObject } from '../../common/serialization/json';
import { PrismaService, type Tx } from '../../database/prisma.service';
import { MasterCrudService } from '../masters/master-crud.service';
import type { PackagingMaterialDto } from './material.dto';
import { packagingToDraft, serializePackaging, validatePackaging, type PackagingRow } from './material.rules';

const INCLUDE = { productsUsedFor: { orderBy: { position: 'asc' }, include: { product: true } } } as const;

@Injectable()
export class PackagingMaterialsService extends MasterCrudService<PackagingRow, PackagingMaterialDto> {
  protected readonly names = { label: 'Packaging material', listKey: 'materials', itemKey: 'material' };

  constructor(prisma: PrismaService) {
    super(prisma);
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

  protected async deleteRow(id: string): Promise<void> {
    await this.prisma.packagingMaterial.delete({ where: { id } });
  }
}
