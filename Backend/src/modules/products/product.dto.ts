import { WorkflowStepTypes } from '../../common/enums';
import {
  BooleanField,
  EnumField,
  IdField,
  NestedArrayField,
  NumberField,
  StringField,
} from '../../common/validation/fields';

const UPPER = { trim: true, upper: true };
const LINE_ID = { description: 'Existing line id (kept when re-sent)' };

export class ProductRawMaterialLineDto {
  @IdField(LINE_ID) _id?: string | null;
  @StringField(UPPER, { description: 'Raw material CODE, e.g. RM-PET-001' }) rawMaterialId?: string | null;
  @NumberField({ description: 'Per finished unit, in the material purchase UOM' }) quantity?: number | null;
}

export class ProductComponentLineDto {
  @IdField(LINE_ID) _id?: string | null;
  @IdField({ description: 'Component product id' }) productId?: string | null;
  @NumberField() quantity?: number | null;
}

export class ProductMachineLineDto {
  @IdField(LINE_ID) _id?: string | null;
  @StringField(UPPER, { description: 'Machine CODE, e.g. IMM-01' }) machineId?: string | null;
  @NumberField({ description: 'Seconds per unit' }) cycleTime?: number | null;
}

export class ProductManualJobLineDto {
  @IdField(LINE_ID) _id?: string | null;
  @IdField({ description: 'Manual job id' }) jobId?: string | null;
  @NumberField({ description: 'Minutes per unit (defaults to the job’s time)' }) expectedTimePerUnit?: number | null;
}

export class ProductWorkflowStepDto {
  @IdField(LINE_ID) _id?: string | null;
  @EnumField(WorkflowStepTypes) type?: string | null;
  @StringField({}, { description: 'Machine code or manual job id' }) refId?: string | null;
  @StringField({}) stepName?: string | null;
  @NumberField({ description: 'Renumbered 1..n on save' }) order?: number | null;
}

export class ProductDto {
  @StringField(UPPER, { description: 'Product code (unique)' }) productId?: string | null;
  @StringField() productName?: string | null;
  @StringField() productCategory?: string | null;
  @StringField(UPPER, { description: 'SKU (unique)' }) productSKU?: string | null;
  @StringField() productVariant?: string | null;
  @NumberField({ description: '₹ per unit, ex-GST' }) sellingPrice?: number | null;
  @NumberField() batchSize?: number | null;
  @NumberField({ description: 'Grams' }) productWeight?: number | null;

  @NestedArrayField(() => ProductRawMaterialLineDto) rawMaterials?: ProductRawMaterialLineDto[] | null;
  @NestedArrayField(() => ProductComponentLineDto) components?: ProductComponentLineDto[] | null;
  @NestedArrayField(() => ProductMachineLineDto) machines?: ProductMachineLineDto[] | null;
  @NumberField({ description: 'Calculated: total seconds per unit' }) cycleTime?: number | null;
  @NestedArrayField(() => ProductManualJobLineDto) manualJobs?: ProductManualJobLineDto[] | null;
  @NestedArrayField(() => ProductWorkflowStepDto) productionWorkflow?: ProductWorkflowStepDto[] | null;

  @NumberField({ description: 'Calculated from the BOM' }) totalMaterialCost?: number | null;
  @NumberField() laborCost?: number | null;
  @NumberField() machineCost?: number | null;
  @NumberField() overheadCost?: number | null;
  @NumberField({ description: 'Calculated' }) totalProductionCost?: number | null;
  @NumberField({ description: 'Target markup % on cost' }) profitMargin?: number | null;
  @NumberField({ description: 'Calculated: cost × (1 + markup%)' }) finalSellingPrice?: number | null;

  @NumberField() currentStock?: number | null;
  @NumberField() minimumStockLevel?: number | null;
  @NumberField() reorderPoint?: number | null;
  @NumberField({ description: 'Days' }) leadTime?: number | null;

  @BooleanField() qualityCheckRequired?: boolean | null;
  @StringField() inspectionCriteria?: string | null;
  @NumberField({ description: '%' }) defectTolerance?: number | null;
}

/** Body of POST /product/cost-preview: a (possibly unsaved) product, optionally with its id. */
export class ProductCostPreviewDto extends ProductDto {
  @IdField({ description: 'Id of the product being edited (prevents self-reference)' }) _id?: string | null;
}
