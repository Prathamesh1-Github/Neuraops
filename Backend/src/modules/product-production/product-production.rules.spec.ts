import { estimateUsage } from './product-production.rules';

describe('estimateUsage', () => {
  it('scales raw materials (4 dp) and rounds components up to whole units', () => {
    const bom = {
      rawMaterials: [
        { rawMaterialId: 'RM-PET-001', quantity: 0.0255 },
        { rawMaterialId: 'RM-PET-001', quantity: 0.00001 },
      ],
      components: [{ componentProductId: 'cap', quantity: 1.001 }],
    };
    expect(estimateUsage(bom, 1000)).toEqual({ materials: { 'RM-PET-001': 25.51 }, components: { cap: 1001 } });
  });

  it('returns empty maps for an empty BOM', () => {
    expect(estimateUsage({ rawMaterials: [], components: [] }, 500)).toEqual({ materials: {}, components: {} });
  });
});
