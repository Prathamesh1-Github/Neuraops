import { BadRequestError } from '../../common/errors/app-errors';
import type { Db } from '../../database/prisma.service';
import { ProductCostService } from './product-cost.service';

/** Minimal in-memory stand-in for the Prisma client methods the costing reads. */
function fakeDb(data: {
  raws?: Array<{ rawMaterialCode: string; pricePerUnit: number }>;
  products?: Array<{ id: string; totalProductionCost: number }>;
  machines?: string[];
  jobs?: Array<{ id: string; expectedTimePerUnit: number }>;
}): Db {
  return {
    rawMaterial: {
      findMany: async ({ where }: { where: { rawMaterialCode: { in: string[] } } }) =>
        (data.raws ?? []).filter((r) => where.rawMaterialCode.in.includes(r.rawMaterialCode)),
    },
    product: {
      findMany: async ({ where }: { where: { id: { in: string[] } } }) =>
        (data.products ?? []).filter((p) => where.id.in.includes(p.id)),
    },
    machine: {
      count: async ({ where }: { where: { machineId: { in: string[] } } }) =>
        (data.machines ?? []).filter((m) => where.machineId.in.includes(m)).length,
    },
    manualJob: {
      findMany: async ({ where }: { where: { id: { in: string[] } } }) =>
        (data.jobs ?? []).filter((j) => where.id.in.includes(j.id)),
    },
  } as unknown as Db;
}

describe('ProductCostService.compute', () => {
  const service = new ProductCostService();
  const db = fakeDb({
    raws: [{ rawMaterialCode: 'RM-PET-001', pricePerUnit: 118 }],
    products: [
      { id: 'p1', totalProductionCost: 3.629 },
      { id: 'p2', totalProductionCost: 0.3 },
    ],
    machines: ['SBM-01'],
    jobs: [{ id: 'j1', expectedTimePerUnit: 0.003 }],
  });

  it('costs a bottle from raw material, components, conversion and markup', async () => {
    const costs = await service.compute(
      {
        rawMaterials: [{ rawMaterialId: 'rm-pet-001', quantity: 0.001 }],
        components: [
          { productId: 'p1', quantity: 1 },
          { productId: 'p2', quantity: 1 },
        ],
        machines: [{ machineId: 'SBM-01', cycleTime: 0.5 }],
        manualJobs: [{ jobId: 'j1' }],
        laborCost: 0.15,
        machineCost: 0.4,
        overheadCost: 0.12,
        profitMargin: 18,
      },
      null,
      db,
    );
    expect(costs).toEqual({
      rawMaterials: [{ rawMaterialId: 'RM-PET-001', quantity: 0.001 }],
      components: [
        { productId: 'p1', quantity: 1 },
        { productId: 'p2', quantity: 1 },
      ],
      totalMaterialCost: 4.047,
      totalProductionCost: 4.717,
      finalSellingPrice: 5.5661,
      cycleTime: 0.68,
    });
  });

  it('rejects unknown codes, missing components and self-reference', async () => {
    await expect(service.compute({ rawMaterials: [{ rawMaterialId: 'NOPE', quantity: 1 }] }, null, db)).rejects.toThrow(
      'Unknown raw material code(s): NOPE',
    );
    await expect(service.compute({ components: [{ productId: 'zz', quantity: 1 }] }, null, db)).rejects.toThrow(
      'One or more component products no longer exist',
    );
    await expect(service.compute({ components: [{ productId: 'p1', quantity: 1 }] }, 'p1', db)).rejects.toBeInstanceOf(
      BadRequestError,
    );
    await expect(service.compute({ machines: [{ machineId: 'X', cycleTime: 1 }] }, null, db)).rejects.toThrow(
      'One or more selected machines no longer exist',
    );
  });

  it('ignores empty lines', async () => {
    const costs = await service.compute(
      { rawMaterials: [{ rawMaterialId: '', quantity: 5 }], components: [{ productId: null }] },
      null,
      db,
    );
    expect(costs.rawMaterials).toEqual([]);
    expect(costs.totalProductionCost).toBe(0);
  });
});
