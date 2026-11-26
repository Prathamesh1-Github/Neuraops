import { Injectable, Optional } from '@nestjs/common';
import { withUniqueGuard } from '../../common/errors/prisma-errors';
import type { JsonObject } from '../../common/serialization/json';
import { lockProducts } from '../../database/locks';
import { PrismaService, type Tx } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { MasterCrudService, recordOpeningStock, recordStockEdit } from '../masters/master-crud.service';
import { ProductCostService } from './product-cost.service';
import type { ProductCostPreviewDto, ProductDto } from './product.dto';
import { productToDraft, validateProduct } from './product.rules';
import { PRODUCT_INCLUDE, serializeProduct, type ProductRow } from './product.serializer';
import { INCLUDING_CORRECTED } from '../production/active-records';

@Injectable()
export class ProductsService extends MasterCrudService<ProductRow, ProductDto> {
  protected readonly names = { label: 'Product', listKey: 'products', itemKey: 'product' };
  protected readonly auditEntity = 'product';
  protected override readonly auditIgnore = ['currentStock'];

  constructor(
    prisma: PrismaService,
    private readonly costs: ProductCostService,
    @Optional() private readonly audit?: AuditService,
  ) {
    super(prisma, audit);
  }

  protected override async lockForUpdate(tx: Tx, id: string): Promise<void> {
    await lockProducts(tx, [id]);
  }

  protected override async afterCreate(tx: Tx, id: string): Promise<void> {
    const row = await tx.product.findUniqueOrThrow({ where: { id } });
    await recordOpeningStock(
      tx,
      {
        itemType: 'PRODUCT',
        entityType: 'Product',
        id,
        code: row.productId,
        name: row.productName,
        unitValue: row.totalProductionCost,
      },
      row.currentStock,
    );
  }

  protected override async afterUpdate(tx: Tx, before: ProductRow, id: string): Promise<void> {
    const after = await tx.product.findUniqueOrThrow({ where: { id } });
    await recordStockEdit(
      this.audit,
      tx,
      {
        itemType: 'PRODUCT',
        entityType: 'Product',
        id,
        code: after.productId,
        name: after.productName,
        unitValue: after.totalProductionCost,
      },
      before.currentStock,
      after.currentStock,
    );
  }

  protected findAll(): Promise<ProductRow[]> {
    return this.prisma.product.findMany({ include: PRODUCT_INCLUDE, orderBy: { productId: 'asc' } });
  }

  protected findById(id: string, db: Tx = this.prisma): Promise<ProductRow | null> {
    return db.product.findUnique({ where: { id }, include: PRODUCT_INCLUDE });
  }

  protected toDraft(row: ProductRow): ProductDto {
    return productToDraft(row);
  }

  /** Workflow steps are renumbered 1..n; BOM lines are normalised and all costs recalculated. */
  protected override async prepare(draft: ProductDto, existing: ProductRow | null, tx: Tx): Promise<ProductDto> {
    const productionWorkflow = Array.isArray(draft.productionWorkflow)
      ? draft.productionWorkflow.map((s, i) => ({ ...s, order: i + 1 }))
      : draft.productionWorkflow;
    const costs = await this.costs.compute(draft, existing?.id ?? null, tx);
    return { ...draft, productionWorkflow, ...costs };
  }

  protected async write(tx: Tx, id: string | null, draft: ProductDto): Promise<string> {
    const v = validateProduct(draft);
    return withUniqueGuard(v.data, async () => {
      const saved = id
        ? await tx.product.update({ where: { id }, data: v.data })
        : await tx.product.create({ data: v.data });
      const productId = saved.id;
      // One connection per transaction: statements run one after another.
      await tx.productRawMaterial.deleteMany({ where: { productId } });
      await tx.productComponent.deleteMany({ where: { productId } });
      await tx.productMachine.deleteMany({ where: { productId } });
      await tx.productManualJob.deleteMany({ where: { productId } });
      await tx.productWorkflowStep.deleteMany({ where: { productId } });
      const withParent = <T>(rows: T[]) => rows.map((r) => ({ ...r, productId }));
      if (v.rawMaterials.length) await tx.productRawMaterial.createMany({ data: withParent(v.rawMaterials) });
      if (v.components.length) await tx.productComponent.createMany({ data: withParent(v.components) });
      if (v.machines.length) await tx.productMachine.createMany({ data: withParent(v.machines) });
      if (v.manualJobs.length) await tx.productManualJob.createMany({ data: withParent(v.manualJobs) });
      if (v.workflow.length) await tx.productWorkflowStep.createMany({ data: withParent(v.workflow) });
      return productId;
    });
  }

  /** Products that use this one as a component are re-costed. */
  protected override async afterSave(tx: Tx, id: string): Promise<void> {
    await this.costs.refreshDependentCosts(tx, id);
  }

  protected serialize(row: ProductRow, populated: boolean): JsonObject {
    return serializeProduct(row, populated);
  }

  protected override async beforeDelete(p: ProductRow): Promise<void> {
    await MasterCrudService.blockIf(
      this.prisma.order.count({ where: { productId: p.id } }),
      `${p.productName} has orders and cannot be deleted.`,
    );
    await MasterCrudService.blockIf(
      // Corrected originals still name the product: they count (history is never orphaned).
      this.prisma.productProduction.count({ where: { productId: p.id, ...INCLUDING_CORRECTED } }),
      `${p.productName} has production records and cannot be deleted.`,
    );
    await MasterCrudService.blockIf(
      this.prisma.productionChangeover.count({ where: { OR: [{ fromProductId: p.id }, { toProductId: p.id }] } }),
      `${p.productName} appears in recorded changeovers and cannot be deleted.`,
    );
    await MasterCrudService.blockIf(
      this.prisma.productComponent.count({ where: { componentProductId: p.id } }),
      `${p.productName} is a component of another product. Remove it there first.`,
    );
  }

  protected async deleteRow(id: string, tx: Tx): Promise<void> {
    await tx.product.delete({ where: { id } });
  }

  /** POST /product/cost-preview — live cost breakdown for the product form (nothing is saved). */
  async costPreview(body: ProductCostPreviewDto): Promise<JsonObject> {
    const costs = await this.costs.compute(body ?? {}, body?._id ?? null, this.prisma);
    return {
      costs: {
        ...costs,
        rawMaterials: costs.rawMaterials.map(({ rawMaterialId, quantity }) => ({ rawMaterialId, quantity })),
        components: costs.components.map(({ productId, quantity }) => ({ productId, quantity })),
      },
    };
  }
}
