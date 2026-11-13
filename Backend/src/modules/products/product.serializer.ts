import { WorkflowStepTypes } from '../../common/enums';
import { compact, pick, withVirtualId, type JsonObject } from '../../common/serialization/json';
import type {
  ManualJob,
  Product,
  ProductComponent,
  ProductMachine,
  ProductManualJob,
  ProductRawMaterial,
  ProductWorkflowStep,
} from '../../generated/prisma/client';

export type ProductRow = Product & {
  rawMaterials: ProductRawMaterial[];
  components: Array<ProductComponent & { component?: Product | null }>;
  machines: ProductMachine[];
  manualJobs: Array<ProductManualJob & { job?: ManualJob | null }>;
  productionWorkflow: ProductWorkflowStep[];
};

export const PRODUCT_INCLUDE = {
  rawMaterials: { orderBy: { position: 'asc' } },
  components: { orderBy: { position: 'asc' }, include: { component: true } },
  machines: { orderBy: { position: 'asc' } },
  manualJobs: { orderBy: { position: 'asc' }, include: { job: true } },
  productionWorkflow: { orderBy: { position: 'asc' } },
} as const;

type ProductScalarField = Exclude<keyof Product, 'id' | 'createdAt' | 'updatedAt'>;

interface CostFields {
  sellingPrice?: unknown;
  totalProductionCost?: unknown;
  currentStock?: unknown;
}

/** Legacy virtual: actual margin on the entered selling price, as % of selling price. */
export function productActualMargin(p: CostFields): number {
  const price = Number(p.sellingPrice);
  if (!price) return 0;
  return Math.round(((price - (Number(p.totalProductionCost) || 0)) / price) * 10000) / 100;
}

/** Legacy virtual: stock value at production cost. */
export function productStockValue(p: CostFields): number {
  return Math.round((Number(p.currentStock) || 0) * (Number(p.totalProductionCost) || 0) * 100) / 100;
}

/**
 * A product reference as the legacy API rendered a populated product with a field selection:
 * the selected fields, the virtuals recomputed from *only those fields* (so e.g. actualMargin is 0
 * when sellingPrice was not selected), and the `id` alias.
 */
export function productRef(p: Product | null | undefined, fields: readonly ProductScalarField[]): JsonObject | null {
  if (!p) return null;
  const picked = pick({ _id: p.id, ...p }, fields);
  return { ...picked, actualMargin: productActualMargin(picked), stockValue: productStockValue(picked), id: p.id };
}

export const COMPONENT_REF_FIELDS = ['productName', 'productId', 'totalProductionCost', 'currentStock'] as const;

/** Full product JSON. `populated` expands components and manual jobs as the list/get routes did. */
export function serializeProduct(p: ProductRow, populated: boolean): JsonObject {
  const line = <T extends JsonObject & { _id: string }>(o: T) => withVirtualId(compact(o));
  const base = compact({
    _id: p.id,
    productId: p.productId,
    productName: p.productName,
    productCategory: p.productCategory,
    productSKU: p.productSKU,
    productVariant: p.productVariant,
    sellingPrice: p.sellingPrice,
    batchSize: p.batchSize,
    productWeight: p.productWeight,
    rawMaterials: p.rawMaterials.map((l) => line({ rawMaterialId: l.rawMaterialId, quantity: l.quantity, _id: l.id })),
    components: p.components.map((l) =>
      line({
        productId: populated ? productRef(l.component, COMPONENT_REF_FIELDS) : l.componentProductId,
        quantity: l.quantity,
        _id: l.id,
      }),
    ),
    machines: p.machines.map((l) => line({ machineId: l.machineId, cycleTime: l.cycleTime, _id: l.id })),
    cycleTime: p.cycleTime,
    manualJobs: p.manualJobs.map((l) =>
      line({
        jobId:
          populated && l.job
            ? { _id: l.job.id, jobName: l.job.jobName, expectedTimePerUnit: l.job.expectedTimePerUnit, id: l.job.id }
            : populated
              ? null
              : l.jobId,
        expectedTimePerUnit: l.expectedTimePerUnit,
        _id: l.id,
      }),
    ),
    productionWorkflow: p.productionWorkflow.map((s) =>
      line({ type: WorkflowStepTypes.toApi(s.type), refId: s.refId, stepName: s.stepName, order: s.order, _id: s.id }),
    ),
    totalMaterialCost: p.totalMaterialCost,
    laborCost: p.laborCost,
    machineCost: p.machineCost,
    overheadCost: p.overheadCost,
    totalProductionCost: p.totalProductionCost,
    profitMargin: p.profitMargin,
    finalSellingPrice: p.finalSellingPrice,
    currentStock: p.currentStock,
    minimumStockLevel: p.minimumStockLevel,
    reorderPoint: p.reorderPoint,
    leadTime: p.leadTime,
    qualityCheckRequired: p.qualityCheckRequired,
    inspectionCriteria: p.inspectionCriteria,
    defectTolerance: p.defectTolerance,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  });
  return { ...base, actualMargin: productActualMargin(p), stockValue: productStockValue(p), id: p.id };
}
