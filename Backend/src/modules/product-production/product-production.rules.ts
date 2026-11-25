import { Shifts } from '../../common/enums';
import { compact, type JsonObject } from '../../common/serialization/json';
import { round4 } from '../../common/utils/math';
import type {
  Product,
  ProductProduction,
  ProductProductionComponent,
  ProductProductionMaterial,
} from '../../generated/prisma/client';
import { productRef } from '../products/product.serializer';

export type ProductProductionRow = ProductProduction & {
  materials: ProductProductionMaterial[];
  components: ProductProductionComponent[];
};

export const PRODUCT_PRODUCTION_INCLUDE = {
  materials: { orderBy: { position: 'asc' } },
  components: { orderBy: { position: 'asc' } },
} as const;

export interface BomLike {
  rawMaterials: ReadonlyArray<{ rawMaterialId: string; quantity: number }>;
  components: ReadonlyArray<{ componentProductId: string; quantity: number }>;
}

/**
 * Material needed for `totalUnits` of a product (scrap still consumes material):
 * raw materials by code (4 decimals), components by product id (whole units, rounded up).
 */
export function estimateUsage(
  product: BomLike,
  totalUnits: number,
): { materials: Record<string, number>; components: Record<string, number> } {
  const materials: Record<string, number> = {};
  for (const l of product.rawMaterials) {
    materials[l.rawMaterialId] = round4((materials[l.rawMaterialId] || 0) + l.quantity * totalUnits);
  }
  const components: Record<string, number> = {};
  for (const c of product.components) {
    components[c.componentProductId] = Math.ceil((components[c.componentProductId] || 0) + c.quantity * totalUnits);
  }
  return { materials, components };
}

const mapOf = (entries: Array<[string, number | null]>): Record<string, number> =>
  Object.fromEntries(entries.filter((e): e is [string, number] => e[1] !== null));

/** Entry JSON; maps are rendered as objects. With `product`, productId is populated. */
export function serializeProductProduction(p: ProductProductionRow, product?: Product | null): JsonObject {
  return compact({
    _id: p.id,
    productId:
      product === undefined ? p.productId : productRef(product, ['productName', 'productId', 'productCategory']),
    machineId: p.machineId,
    productionDate: p.productionDate,
    shift: Shifts.toApi(p.shift),
    totalUnitsProduced: p.totalUnitsProduced,
    scrapUnits: p.scrapUnits,
    reworkUnits: p.reworkUnits,
    goodUnitsProduced: p.goodUnitsProduced,
    goodUnitsWithoutRework: p.goodUnitsWithoutRework,
    estimatedMaterialUsed: mapOf(p.materials.map((m) => [m.materialCode, m.estimatedQuantity])),
    actualMaterialUsed: mapOf(p.materials.map((m) => [m.materialCode, m.actualQuantity])),
    componentsConsumed: mapOf(p.components.map((c) => [c.componentProductId, c.quantity])),
    materialCost: p.materialCost,
    notes: p.notes,
    // D8 slice 4: set only on a record replaced by a correction (kept as history).
    supersededAt: p.supersededAt ?? undefined,
    supersededById: p.supersededById ?? undefined,
    // D8 slice 5: the production order of the run, if any.
    productionOrderId: p.productionOrderId ?? undefined,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  });
}
