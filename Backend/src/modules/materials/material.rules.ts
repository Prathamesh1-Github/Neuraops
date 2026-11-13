import { Uoms } from '../../common/enums';
import { compact, withVirtualId, type JsonObject } from '../../common/serialization/json';
import { newObjectId } from '../../common/utils/object-id';
import { RecordValidator, validateList } from '../../common/validation/record-validator';
import type {
  PackagingMaterial,
  PackagingProductUsage,
  Prisma,
  Product,
  RawMaterial,
} from '../../generated/prisma/client';
import { toList } from '../masters/master-crud.service';
import { productRef } from '../products/product.serializer';
import type { MaterialDto, PackagingMaterialDto, PackagingUsageDto } from './material.dto';

const NON_NEG: [number, string] = [0, 'Must be zero or more'];

export type MaterialData = Omit<Prisma.RawMaterialUncheckedCreateInput, 'id' | 'createdAt' | 'updatedAt'>;
export type PackagingRow = PackagingMaterial & {
  productsUsedFor: Array<PackagingProductUsage & { product?: Product | null }>;
};

/** Validate the fields shared by raw and packaging materials (legacy materialFields + rules). */
export function validateMaterialFields(v: RecordValidator<MaterialDto>, d: MaterialDto): MaterialData {
  const data: MaterialData = {
    rawMaterialName: v.requiredString('rawMaterialName', 'Material name is required'),
    rawMaterialCode: v.requiredString('rawMaterialCode', 'Material code is required'),
    category: v.requiredString('category', 'Category is required'),
    preferredSuppliers: toList(d.preferredSuppliers),
    supplierPartNumber: v.optionalString('supplierPartNumber'),
    purchaseUOM: v.requiredEnum('purchaseUOM', Uoms, 'Unit of measure is required'),
    leadTime: v.requiredNumberWithDefault('leadTime', 0, 'Lead time is required', { min: NON_NEG }),
    minimumOrderQuantity: v.requiredNumberWithDefault('minimumOrderQuantity', 0, 'Minimum order quantity is required', {
      min: NON_NEG,
    }),
    pricePerUnit: v.requiredNumberWithDefault('pricePerUnit', 0, 'Price per unit is required', { min: NON_NEG }),
    lastPurchasePrice: v.number('lastPurchasePrice', 0, { min: NON_NEG }),
    stockLocation: v.optionalString('stockLocation'),
    currentStockLevel: v.requiredNumberWithDefault('currentStockLevel', 0, 'Current stock is required', {
      min: NON_NEG,
    }),
    reorderPoint: v.number('reorderPoint', 0, { min: NON_NEG }),
    safetyStockLevel: v.number('safetyStockLevel', 0, { min: NON_NEG }),
    shelfLife: v.optionalString('shelfLife'),
    storageConditions: v.optionalString('storageConditions'),
    scrapWastageRate: v.number('scrapWastageRate', 0, { min: 0, max: 100 }),
    qualityStandards: toList(d.qualityStandards),
    testingRequirements: v.boolean('testingRequirements', false),
    msds: v.optionalString('msds'),
  };
  if ((data.safetyStockLevel ?? 0) > (data.reorderPoint ?? 0) && (data.reorderPoint ?? 0) > 0) {
    v.invalidate('reorderPoint', 'Reorder point should be at or above the safety stock level');
  }
  return data;
}

export function validateRawMaterial(d: MaterialDto): MaterialData {
  const v = new RecordValidator(d);
  const data = validateMaterialFields(v, d);
  v.finish();
  return data;
}

export interface ValidPackaging {
  data: MaterialData;
  usages: Array<Omit<Prisma.PackagingProductUsageCreateManyInput, 'packagingMaterialId'>>;
}

export function validatePackaging(d: PackagingMaterialDto): ValidPackaging {
  const v = new RecordValidator<PackagingMaterialDto>(d);
  const data = validateMaterialFields(v, d);
  const usages = validateList(
    v,
    'productsUsedFor',
    d.productsUsedFor,
    (lv: RecordValidator<PackagingUsageDto>, l, position) => ({
      id: l._id ?? newObjectId(),
      productId: lv.requiredId('productId'),
      unitsPerPackage: lv.requiredNumber('unitsPerPackage', undefined, {
        min: [1, 'Units per package must be at least 1'],
      }),
      position,
    }),
  );
  v.finish();
  return { data, usages };
}

/** Stock value and status virtuals shared by both material types. */
export function materialVirtuals(m: {
  currentStockLevel: number;
  pricePerUnit: number;
  safetyStockLevel: number;
  reorderPoint: number;
}) {
  const stock = m.currentStockLevel || 0;
  return {
    stockValue: Math.round(stock * (m.pricePerUnit || 0) * 100) / 100,
    stockStatus:
      stock <= (m.safetyStockLevel || 0) ? 'Critical' : stock <= (m.reorderPoint || 0) ? 'Reorder' : 'Healthy',
  };
}

export function materialToDraft(m: RawMaterial | PackagingMaterial): MaterialDto {
  const { id: _id, createdAt: _c, updatedAt: _u, purchaseUOM, ...rest } = m;
  return { ...rest, purchaseUOM: Uoms.toApi(purchaseUOM) };
}

export function serializeRawMaterial(m: RawMaterial): JsonObject {
  return withVirtualId(
    compact({
      _id: m.id,
      ...materialToDraft(m),
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
      ...materialVirtuals(m),
    }),
  );
}

export function packagingToDraft(m: PackagingRow): PackagingMaterialDto {
  const { productsUsedFor, ...material } = m;
  return {
    ...materialToDraft(material),
    productsUsedFor: productsUsedFor.map((u) => ({
      _id: u.id,
      productId: u.productId,
      unitsPerPackage: u.unitsPerPackage,
    })),
  };
}

/** `populated` expands productsUsedFor.productId to { _id, productId, productName } as list/get did. */
export function serializePackaging(m: PackagingRow, populated: boolean): JsonObject {
  const { productsUsedFor, ...material } = m;
  return withVirtualId(
    compact({
      _id: m.id,
      ...materialToDraft(material),
      productsUsedFor: productsUsedFor.map((u) =>
        withVirtualId({
          productId: populated ? productRef(u.product, ['productId', 'productName']) : u.productId,
          unitsPerPackage: u.unitsPerPackage,
          _id: u.id,
        }),
      ),
      createdAt: m.createdAt,
      updatedAt: m.updatedAt,
      ...materialVirtuals(m),
    }),
  );
}
