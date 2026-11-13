import { Injectable } from '@nestjs/common';
import { BadRequestError } from '../../common/errors/app-errors';
import { round4 } from '../../common/utils/math';
import type { Db, Tx } from '../../database/prisma.service';
import { PRODUCT_INCLUDE, type ProductRow } from './product.serializer';

export interface CostInputLine {
  _id?: string | null;
  rawMaterialId?: string | null;
  productId?: string | null;
  machineId?: string | null;
  jobId?: string | null;
  quantity?: number | null;
  cycleTime?: number | null;
  expectedTimePerUnit?: number | null;
}

export interface ProductCostInput {
  rawMaterials?: CostInputLine[] | null;
  components?: CostInputLine[] | null;
  machines?: CostInputLine[] | null;
  manualJobs?: CostInputLine[] | null;
  laborCost?: number | null;
  machineCost?: number | null;
  overheadCost?: number | null;
  profitMargin?: number | null;
}

export interface ProductCosts {
  rawMaterials: Array<{ _id?: string; rawMaterialId: string; quantity: number }>;
  components: Array<{ _id?: string; productId: string; quantity: number }>;
  totalMaterialCost: number;
  totalProductionCost: number;
  finalSellingPrice: number;
  cycleTime: number;
}

/**
 * Product costing (port of the legacy services/productCost.js):
 *   totalMaterialCost   = Σ(raw qty × raw price) + Σ(component qty × component production cost)
 *   totalProductionCost = material + labour + machine + overhead
 *   finalSellingPrice   = production cost × (1 + markup%)
 *   cycleTime           = Σ machine seconds/unit + Σ manual minutes/unit × 60
 * Also validates that every referenced material, component and machine exists.
 */
@Injectable()
export class ProductCostService {
  async compute(data: ProductCostInput, selfId: string | null, db: Db): Promise<ProductCosts> {
    const rawLines = (data.rawMaterials ?? []).filter((l) => l && l.rawMaterialId);
    const compLines = (data.components ?? []).filter((l) => l && l.productId);
    const machineLines = (data.machines ?? []).filter((l) => l && l.machineId);
    const jobLines = (data.manualJobs ?? []).filter((l) => l && l.jobId);

    const codes = rawLines.map((l) => String(l.rawMaterialId).toUpperCase());
    const raws = await db.rawMaterial.findMany({ where: { rawMaterialCode: { in: codes } } });
    const rawByCode = new Map(raws.map((r) => [r.rawMaterialCode, r]));
    const missing = codes.filter((c) => !rawByCode.has(c));
    if (missing.length) throw new BadRequestError(`Unknown raw material code(s): ${missing.join(', ')}`);

    const compIds = compLines.map((l) => String(l.productId));
    if (selfId && compIds.includes(selfId)) throw new BadRequestError('A product cannot be a component of itself');
    const comps = await db.product.findMany({ where: { id: { in: compIds } } });
    const compById = new Map(comps.map((p) => [p.id, p]));
    if (compIds.some((id) => !compById.has(id)))
      throw new BadRequestError('One or more component products no longer exist');

    const machineCodes = machineLines.map((l) => String(l.machineId).toUpperCase());
    const machineCount = await db.machine.count({ where: { machineId: { in: machineCodes } } });
    if (machineCount !== new Set(machineCodes).size)
      throw new BadRequestError('One or more selected machines no longer exist');

    const jobs = await db.manualJob.findMany({ where: { id: { in: jobLines.map((j) => String(j.jobId)) } } });
    const jobById = new Map(jobs.map((j) => [j.id, j]));

    const rawCost = rawLines.reduce(
      (s, l) => s + Number(l.quantity) * (rawByCode.get(String(l.rawMaterialId).toUpperCase())?.pricePerUnit ?? 0),
      0,
    );
    const compCost = compLines.reduce(
      (s, l) => s + Number(l.quantity) * (compById.get(String(l.productId))?.totalProductionCost || 0),
      0,
    );
    const totalMaterialCost = rawCost + compCost;
    const totalProductionCost =
      totalMaterialCost +
      (Number(data.laborCost) || 0) +
      (Number(data.machineCost) || 0) +
      (Number(data.overheadCost) || 0);
    const markup = Number(data.profitMargin) || 0;

    const machineSeconds = machineLines.reduce((s, l) => s + (Number(l.cycleTime) || 0), 0);
    const manualSeconds = jobLines.reduce((s, l) => {
      const minutes = l.expectedTimePerUnit ?? jobById.get(String(l.jobId))?.expectedTimePerUnit ?? 0;
      return s + Number(minutes) * 60;
    }, 0);

    return {
      rawMaterials: rawLines.map((l) => ({
        ...(l._id ? { _id: l._id } : {}),
        rawMaterialId: String(l.rawMaterialId).toUpperCase(),
        quantity: Number(l.quantity),
      })),
      components: compLines.map((l) => ({
        ...(l._id ? { _id: l._id } : {}),
        productId: String(l.productId),
        quantity: Number(l.quantity),
      })),
      totalMaterialCost: round4(totalMaterialCost),
      totalProductionCost: round4(totalProductionCost),
      finalSellingPrice: round4(totalProductionCost * (1 + markup / 100)),
      cycleTime: round4(machineSeconds + manualSeconds),
    };
  }

  /** Re-cost one stored product (after a material price or component cost changed). */
  async recost(tx: Tx, productId: string): Promise<void> {
    const p = await tx.product.findUnique({ where: { id: productId }, include: PRODUCT_INCLUDE });
    if (!p) return;
    const costs = await this.compute(costInputOf(p), p.id, tx);
    await tx.product.update({
      where: { id: p.id },
      data: {
        totalMaterialCost: costs.totalMaterialCost,
        totalProductionCost: costs.totalProductionCost,
        finalSellingPrice: costs.finalSellingPrice,
        cycleTime: costs.cycleTime,
      },
    });
  }

  /** Recalculate every product that uses `productId` as a component (one level, as before). */
  async refreshDependentCosts(tx: Tx, productId: string): Promise<void> {
    const dependents = await tx.productComponent.findMany({
      where: { componentProductId: productId },
      select: { productId: true },
      distinct: ['productId'],
      orderBy: { productId: 'asc' },
    });
    for (const d of dependents) await this.recost(tx, d.productId);
  }

  /** A material's price changed: re-cost the products using it, and their dependants. */
  async recostProductsUsingMaterial(tx: Tx, materialCode: string): Promise<void> {
    const users = await tx.productRawMaterial.findMany({
      where: { rawMaterialId: materialCode },
      select: { productId: true },
      distinct: ['productId'],
      orderBy: { productId: 'asc' },
    });
    for (const u of users) {
      await this.recost(tx, u.productId);
      await this.refreshDependentCosts(tx, u.productId);
    }
  }
}

export function costInputOf(p: ProductRow): ProductCostInput {
  return {
    rawMaterials: p.rawMaterials.map((l) => ({ _id: l.id, rawMaterialId: l.rawMaterialId, quantity: l.quantity })),
    components: p.components.map((l) => ({ _id: l.id, productId: l.componentProductId, quantity: l.quantity })),
    machines: p.machines.map((l) => ({ machineId: l.machineId, cycleTime: l.cycleTime })),
    manualJobs: p.manualJobs.map((l) => ({ jobId: l.jobId, expectedTimePerUnit: l.expectedTimePerUnit })),
    laborCost: p.laborCost,
    machineCost: p.machineCost,
    overheadCost: p.overheadCost,
    profitMargin: p.profitMargin,
  };
}
