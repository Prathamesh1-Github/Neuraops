import { Uoms } from '../../common/enums';
import {
  BooleanField,
  EnumField,
  IdField,
  LooseListField,
  NestedArrayField,
  NumberField,
  StringField,
} from '../../common/validation/fields';

/** Fields shared by raw materials and packaging materials. */
export class MaterialDto {
  @StringField() rawMaterialName?: string | null;
  @StringField({ trim: true, upper: true }, { description: 'Material code (unique per material type)' })
  rawMaterialCode?: string | null;
  @StringField() category?: string | null;

  @LooseListField({ description: 'List, or comma/semicolon separated text' }) preferredSuppliers?: unknown;
  @StringField() supplierPartNumber?: string | null;
  @EnumField(Uoms) purchaseUOM?: string | null;
  @NumberField({ description: 'Days' }) leadTime?: number | null;
  @NumberField() minimumOrderQuantity?: number | null;

  @NumberField({ description: '₹ per purchase UOM' }) pricePerUnit?: number | null;
  @NumberField() lastPurchasePrice?: number | null;

  @StringField() stockLocation?: string | null;
  @NumberField() currentStockLevel?: number | null;
  @NumberField() reorderPoint?: number | null;
  @NumberField() safetyStockLevel?: number | null;
  @StringField() shelfLife?: string | null;
  @StringField() storageConditions?: string | null;
  @NumberField({ description: '%' }) scrapWastageRate?: number | null;

  @LooseListField({ description: 'List, or comma/semicolon separated text' }) qualityStandards?: unknown;
  @BooleanField() testingRequirements?: boolean | null;
  @StringField() msds?: string | null;
}

export class PackagingUsageDto {
  @IdField({ description: 'Existing line id (kept when re-sent)' }) _id?: string | null;
  @IdField({ description: 'Product id (a populated product object is accepted)' }) productId?: string | null;
  @NumberField({ description: 'How many product units fit in one package' }) unitsPerPackage?: number | null;
}

export class PackagingMaterialDto extends MaterialDto {
  @NestedArrayField(() => PackagingUsageDto) productsUsedFor?: PackagingUsageDto[] | null;
}
