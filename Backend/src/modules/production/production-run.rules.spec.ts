import { simulateRuns, type PreviewMaterial, type PreviewProduct } from './production-run.rules';

const product = (id: string, stock: number, bom: Partial<PreviewProduct> = {}): [string, PreviewProduct] => [
  id,
  { id, code: id.toUpperCase(), name: `Product ${id}`, currentStock: stock, rawMaterials: [], components: [], ...bom },
];
const material = (code: string, stock: number): [string, PreviewMaterial] => [
  code,
  { code, name: `Material ${code}`, uom: 'Kg', currentStock: stock },
];

describe('simulateRuns (run entry stock preview)', () => {
  const products = new Map([
    product('pre', 0, { rawMaterials: [{ rawMaterialId: 'PET', quantity: 0.025 }] }),
    product('cap', 500),
    product('bot', 0, {
      components: [
        { componentProductId: 'pre', quantity: 1 },
        { componentProductId: 'cap', quantity: 1 },
      ],
    }),
  ]);
  const materials = new Map([material('PET', 100)]);

  it('makes components first, adds good units and consumes BOM quantities for total units', () => {
    const r = simulateRuns(
      [
        { productId: 'bot', totalUnitsProduced: 400, scrapUnits: 4 },
        { productId: 'pre', totalUnitsProduced: 2000, scrapUnits: 20 },
      ],
      products,
      materials,
    );
    expect(r.shortages).toEqual([]);
    expect(r.problems).toEqual([]);
    expect(r.materials).toEqual([
      { code: 'PET', name: 'Material PET', uom: 'Kg', inStock: 100, consumed: 50, after: 50, short: false },
    ]);
    const byId = Object.fromEntries(r.products.map((x) => [x.productId, x]));
    expect(byId.pre).toMatchObject({ inStock: 0, added: 1980, consumed: 400, after: 1580 });
    expect(byId.bot).toMatchObject({ added: 396, consumed: 0, after: 396 });
    expect(byId.cap).toMatchObject({ added: 0, consumed: 400, after: 100 });
    // Results stay in the submitted order.
    expect(r.runs.map((x) => x.productId)).toEqual(['bot', 'pre']);
  });

  it('uses the actual material given, and the estimate when it is blank', () => {
    const actual = simulateRuns(
      [{ productId: 'pre', totalUnitsProduced: 1000, actualMaterialUsed: { PET: 30, OTHER: 5 } }],
      products,
      materials,
    );
    expect(actual.materials[0].consumed).toBe(30);
    const blank = simulateRuns(
      [{ productId: 'pre', totalUnitsProduced: 1000, actualMaterialUsed: { PET: '' } }],
      products,
      materials,
    );
    expect(blank.materials[0].consumed).toBe(25);
  });

  it('flags a shortage against what is left after earlier runs of the batch', () => {
    const r = simulateRuns(
      [
        { productId: 'pre', totalUnitsProduced: 3000 },
        { productId: 'pre', totalUnitsProduced: 2000 },
      ],
      products,
      materials,
    );
    expect(r.shortages).toEqual([{ run: 1, message: expect.stringMatching(/need 50 Kg, have 25/) }]);
    expect(r.materials[0]).toMatchObject({ consumed: 125, after: -25, short: true });
    const caps = simulateRuns([{ productId: 'bot', totalUnitsProduced: 600 }], products, materials);
    expect(caps.shortages.map((s) => s.message)).toEqual([
      expect.stringMatching(/Product pre — need 600, have 0/),
      expect.stringMatching(/Product cap — need 600, have 500/),
    ]);
  });

  it('reports a negative actual and an unknown product as problems; an unknown material only as a notice', () => {
    const r = simulateRuns(
      [
        { productId: 'pre', totalUnitsProduced: 10, actualMaterialUsed: { PET: -1 } },
        { productId: 'nope', totalUnitsProduced: 10 },
      ],
      products,
      materials,
    );
    expect(r.problems.map((x) => x.run)).toEqual([0, 1]);
    const noMaster = simulateRuns([{ productId: 'pre', totalUnitsProduced: 10 }], products, new Map());
    expect(noMaster.problems).toEqual([]);
    expect(noMaster.notices).toEqual([{ run: 0, message: expect.stringMatching(/not in the material master/) }]);
  });
});
