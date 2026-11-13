import { Injectable } from '@nestjs/common';
import { withUniqueGuard } from '../../common/errors/prisma-errors';
import type { JsonObject } from '../../common/serialization/json';
import { PrismaService, type Tx } from '../../database/prisma.service';
import type { RawMaterial } from '../../generated/prisma/client';
import { MasterCrudService } from '../masters/master-crud.service';
import { ProductCostService } from '../products/product-cost.service';
import type { MaterialDto } from './material.dto';
import { materialToDraft, serializeRawMaterial, validateRawMaterial } from './material.rules';

@Injectable()
export class RawMaterialsService extends MasterCrudService<RawMaterial, MaterialDto> {
  protected readonly names = { label: 'Raw material', listKey: 'rawMaterials', itemKey: 'rawMaterial' };

  constructor(
    prisma: PrismaService,
    private readonly costs: ProductCostService,
  ) {
    super(prisma);
  }

  protected findAll(): Promise<RawMaterial[]> {
    return this.prisma.rawMaterial.findMany({ orderBy: { rawMaterialCode: 'asc' } });
  }

  protected findById(id: string, db: Tx = this.prisma): Promise<RawMaterial | null> {
    return db.rawMaterial.findUnique({ where: { id } });
  }

  protected toDraft(row: RawMaterial): MaterialDto {
    return materialToDraft(row);
  }

  protected async write(tx: Tx, id: string | null, draft: MaterialDto): Promise<string> {
    const data = validateRawMaterial(draft);
    return withUniqueGuard(data, async () =>
      id ? (await tx.rawMaterial.update({ where: { id }, data })).id : (await tx.rawMaterial.create({ data })).id,
    );
  }

  /** Price changes flow into every product that uses this material (and products built from those). */
  protected override async afterSave(tx: Tx, id: string): Promise<void> {
    const rm = await tx.rawMaterial.findUniqueOrThrow({ where: { id }, select: { rawMaterialCode: true } });
    await this.costs.recostProductsUsingMaterial(tx, rm.rawMaterialCode);
  }

  protected serialize(row: RawMaterial): JsonObject {
    return serializeRawMaterial(row);
  }

  protected override async beforeDelete(rm: RawMaterial): Promise<void> {
    await MasterCrudService.blockIf(
      this.prisma.productRawMaterial.count({ where: { rawMaterialId: rm.rawMaterialCode } }),
      `${rm.rawMaterialName} is used in a product's bill of materials. Remove it there first.`,
    );
    await MasterCrudService.blockIf(
      this.prisma.stockIntake.count({ where: { rawMaterialId: rm.rawMaterialCode } }),
      `${rm.rawMaterialName} has stock intake records and cannot be deleted.`,
    );
  }

  protected async deleteRow(id: string): Promise<void> {
    await this.prisma.rawMaterial.delete({ where: { id } });
  }

  /** GET /rawmaterial/low-stock — materials at or below their reorder point. */
  async lowStock(): Promise<JsonObject> {
    const rows = await this.prisma.rawMaterial.findMany({
      where: { currentStockLevel: { lte: this.prisma.rawMaterial.fields.reorderPoint } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return { lowStockMaterials: rows.map(serializeRawMaterial) };
  }
}
