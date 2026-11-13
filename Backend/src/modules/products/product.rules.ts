import { WorkflowStepTypes } from '../../common/enums';
import { newObjectId } from '../../common/utils/object-id';
import { RecordValidator, validateList } from '../../common/validation/record-validator';
import type { Prisma } from '../../generated/prisma/client';
import type {
  ProductComponentLineDto,
  ProductDto,
  ProductMachineLineDto,
  ProductManualJobLineDto,
  ProductRawMaterialLineDto,
  ProductWorkflowStepDto,
} from './product.dto';
import type { ProductRow } from './product.serializer';

const NON_NEG: [number, string] = [0, 'Must be zero or more'];
const POSITIVE_QTY: [number, string] = [0, 'Quantity must be positive'];

type Line<T> = Omit<T, 'productId'>;

export interface ValidProduct {
  data: Prisma.ProductUncheckedCreateInput;
  rawMaterials: Array<Line<Prisma.ProductRawMaterialCreateManyInput>>;
  components: Array<Line<Prisma.ProductComponentCreateManyInput>>;
  machines: Array<Line<Prisma.ProductMachineCreateManyInput>>;
  manualJobs: Array<Line<Prisma.ProductManualJobCreateManyInput>>;
  workflow: Array<Line<Prisma.ProductWorkflowStepCreateManyInput>>;
}

/** Validate a merged product record (costs already computed) and return the rows to store. */
export function validateProduct(d: ProductDto): ValidProduct {
  const v = new RecordValidator(d);
  const reqNonNeg = (key: keyof ProductDto, message: string) =>
    v.requiredNumberWithDefault(key, 0, message, { min: NON_NEG });

  const data = {
    productId: v.requiredString('productId', 'Product code is required'),
    productName: v.requiredString('productName', 'Product name is required'),
    productCategory: v.requiredString('productCategory', 'Category is required'),
    productSKU: v.requiredString('productSKU', 'SKU is required'),
    productVariant: v.optionalString('productVariant'),
    sellingPrice: reqNonNeg('sellingPrice', 'Selling price is required'),
    batchSize: reqNonNeg('batchSize', 'Batch size is required'),
    productWeight: reqNonNeg('productWeight', 'Weight is required'),
    cycleTime: v.number('cycleTime', 0, { min: NON_NEG }),
    totalMaterialCost: v.number('totalMaterialCost', 0, { min: NON_NEG }),
    laborCost: v.number('laborCost', 0, { min: NON_NEG }),
    machineCost: v.number('machineCost', 0, { min: NON_NEG }),
    overheadCost: v.number('overheadCost', 0, { min: NON_NEG }),
    totalProductionCost: v.number('totalProductionCost', 0, { min: NON_NEG }),
    profitMargin: reqNonNeg('profitMargin', 'Target markup is required'),
    finalSellingPrice: v.number('finalSellingPrice', 0, { min: NON_NEG }),
    currentStock: v.number('currentStock', 0, { min: NON_NEG }),
    minimumStockLevel: reqNonNeg('minimumStockLevel', 'Minimum stock level is required'),
    reorderPoint: reqNonNeg('reorderPoint', 'Reorder point is required'),
    leadTime: reqNonNeg('leadTime', 'Lead time is required'),
    qualityCheckRequired: v.boolean('qualityCheckRequired', false),
    inspectionCriteria: v.optionalString('inspectionCriteria'),
    defectTolerance: v.number('defectTolerance', 0, { min: 0, max: 100 }),
  };

  const rawMaterials = validateList(
    v,
    'rawMaterials',
    d.rawMaterials,
    (lv: RecordValidator<ProductRawMaterialLineDto>, l, position) => ({
      id: l._id ?? newObjectId(),
      rawMaterialId: lv.requiredString('rawMaterialId'),
      quantity: lv.requiredNumber('quantity', undefined, { min: POSITIVE_QTY }),
      position,
    }),
  );
  const components = validateList(
    v,
    'components',
    d.components,
    (lv: RecordValidator<ProductComponentLineDto>, l, position) => ({
      id: l._id ?? newObjectId(),
      componentProductId: lv.requiredId('productId'),
      quantity: lv.requiredNumber('quantity', undefined, { min: POSITIVE_QTY }),
      position,
    }),
  );
  const machines = validateList(
    v,
    'machines',
    d.machines,
    (lv: RecordValidator<ProductMachineLineDto>, l, position) => ({
      id: l._id ?? newObjectId(),
      machineId: lv.requiredString('machineId'),
      cycleTime: lv.requiredNumber('cycleTime', undefined, { min: 0 }),
      position,
    }),
  );
  const manualJobs = validateList(
    v,
    'manualJobs',
    d.manualJobs,
    (lv: RecordValidator<ProductManualJobLineDto>, l, position) => ({
      id: l._id ?? newObjectId(),
      jobId: lv.requiredId('jobId'),
      expectedTimePerUnit: lv.optionalNumber('expectedTimePerUnit', { min: 0 }),
      position,
    }),
  );
  const workflow = validateList(
    v,
    'productionWorkflow',
    d.productionWorkflow,
    (lv: RecordValidator<ProductWorkflowStepDto>, l, position) => ({
      id: l._id ?? newObjectId(),
      type: lv.requiredEnum('type', WorkflowStepTypes),
      refId: lv.requiredString('refId'),
      stepName: lv.optionalString('stepName'),
      order: lv.requiredNumber('order'),
      position,
    }),
  );

  if (data.minimumStockLevel > data.reorderPoint && data.reorderPoint > 0) {
    v.invalidate('reorderPoint', 'Reorder point should be at or above the minimum stock level');
  }
  v.finish();
  return { data, rawMaterials, components, machines, manualJobs, workflow };
}

export function productToDraft(p: ProductRow): ProductDto {
  return {
    productId: p.productId,
    productName: p.productName,
    productCategory: p.productCategory,
    productSKU: p.productSKU,
    productVariant: p.productVariant,
    sellingPrice: p.sellingPrice,
    batchSize: p.batchSize,
    productWeight: p.productWeight,
    rawMaterials: p.rawMaterials.map((l) => ({ _id: l.id, rawMaterialId: l.rawMaterialId, quantity: l.quantity })),
    components: p.components.map((l) => ({ _id: l.id, productId: l.componentProductId, quantity: l.quantity })),
    machines: p.machines.map((l) => ({ _id: l.id, machineId: l.machineId, cycleTime: l.cycleTime })),
    cycleTime: p.cycleTime,
    manualJobs: p.manualJobs.map((l) => ({ _id: l.id, jobId: l.jobId, expectedTimePerUnit: l.expectedTimePerUnit })),
    productionWorkflow: p.productionWorkflow.map((s) => ({
      _id: s.id,
      type: WorkflowStepTypes.toApi(s.type),
      refId: s.refId,
      stepName: s.stepName,
      order: s.order,
    })),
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
  };
}
