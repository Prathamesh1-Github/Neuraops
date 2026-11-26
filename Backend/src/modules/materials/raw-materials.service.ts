import { Injectable, Optional } from '@nestjs/common';
import { withUniqueGuard } from '../../common/errors/prisma-errors';
import type { JsonObject } from '../../common/serialization/json';
import { lockRawMaterials } from '../../database/locks';
import { PrismaService, type Tx } from '../../database/prisma.service';
import type { RawMaterial } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { MasterCrudService, recordOpeningStock, recordStockEdit } from '../masters/master-crud.service';
import { ProductCostService } from '../products/product-cost.service';
import type { MaterialDto } from './material.dto';
import { materialToDraft, serializeRawMaterial, validateRawMaterial } from './material.rules';

@Injectable()
export class RawMaterialsService extends MasterCrudService<RawMaterial, MaterialDto> {
  protected readonly names = { label: 'Raw material', listKey: 'rawMaterials', itemKey: 'rawMaterial' };
  protected readonly auditEntity = 'raw_material';
  protected override readonly auditIgnore = ['currentStockLevel'];

  constructor(
    prisma: PrismaService,
    private readonly costs: ProductCostService,
    @Optional() private readonly audit?: AuditService,
  ) {
    super(prisma, audit);
  }

  protected override async lockForUpdate(tx: Tx, id: string): Promise<void> {
    await lockRawMaterials(tx, [id]);
  }

  protected override async afterCreate(tx: Tx, id: string): Promise<void> {
    const row = await tx.rawMaterial.findUniqueOrThrow({ where: { id } });
    await recordOpeningStock(
      tx,
      {
        itemType: 'RAW_MATERIAL',
        entityType: 'RawMaterial',
        id,
        code: row.rawMaterialCode,
        name: row.rawMaterialName,
        unitValue: row.pricePerUnit,
      },
      row.currentStockLevel,
    );
  }

  protected override async afterUpdate(tx: Tx, before: RawMaterial, id: string): Promise<void> {
    const after = await tx.rawMaterial.findUniqueOrThrow({ where: { id } });
    await recordStockEdit(
      this.audit,
      tx,
      {
        itemType: 'RAW_MATERIAL',
        entityType: 'RawMaterial',
        id,
        code: after.rawMaterialCode,
        name: after.rawMaterialName,
        unitValue: after.pricePerUnit,
      },
      before.currentStockLevel,
      after.currentStockLevel,
    );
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
      this.prisma.stockIntake.count({ where: { materialType: 'RAW', rawMaterialId: rm.rawMaterialCode } }),
      `${rm.rawMaterialName} has stock intake records and cannot be deleted.`,
    );
  }

  protected async deleteRow(id: string, tx: Tx): Promise<void> {
    await tx.rawMaterial.delete({ where: { id } });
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
