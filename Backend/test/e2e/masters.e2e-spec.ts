import { createTestApp, resetDatabase, url, type TestApp } from './app';
import { buildPlant, day, type Plant } from './fixtures';

describe('Master data (e2e)', () => {
  let t: TestApp;
  let p: Plant;

  beforeAll(async () => {
    t = await createTestApp();
    await resetDatabase(t);
    p = await buildPlant(t);
  });
  afterAll(() => t.close());

  it('lists sorted by business code with counts', async () => {
    const res = await t.api().get(url('/rawmaterial')).expect(200);
    expect(res.body.count).toBe(2);
    expect(res.body.rawMaterials.map((m: { rawMaterialCode: string }) => m.rawMaterialCode)).toEqual([
      'RM-HDPE',
      'RM-PET',
    ]);
    expect(res.body.rawMaterials[1]).toMatchObject({
      stockValue: 100000,
      stockStatus: 'Healthy',
      id: res.body.rawMaterials[1]._id,
    });
  });

  it('normalises codes and derives values on create', async () => {
    const res = await t
      .api()
      .post(url('/suppliers'))
      .send({
        supplierName: ' Pack Co ',
        contactPerson: 'X',
        phoneNumber: '3',
        email: 'X@PACK.example',
        address: 'Z',
        gstNumber: 'g3',
        paymentTerms: 'Net 60',
        materialsSupplied: 'a, b; c',
      })
      .expect(201);
    expect(res.body.message).toBe('Supplier saved');
    expect(res.body.supplier).toMatchObject({
      supplierName: 'Pack Co',
      email: 'x@pack.example',
      gstNumber: 'G3',
      creditDays: 60,
      materialsSupplied: ['a', 'b', 'c'],
    });
  });

  it('reports every missing field at once (legacy message order)', async () => {
    const res = await t
      .api()
      .post(url('/machine'))
      .send({ machineId: 'x', numberOfCavities: 0, status: 'Bad' })
      .expect(400);
    expect(res.body.message).toBe('Service contact is required');
    expect(res.body.fields).toMatchObject({
      status: 'Choose one of: Running, Idle, Under Maintenance, Breakdown',
      numberOfCavities: 'Path `numberOfCavities` (0) is less than minimum allowed value (1).',
      machineName: 'Machine name is required',
    });
  });

  it('rejects duplicates with 409 naming the field and value', async () => {
    const res = await t
      .api()
      .post(url('/rawmaterial'))
      .send({ rawMaterialName: 'Dup', rawMaterialCode: 'rm-pet', category: 'R', purchaseUOM: 'Kg' })
      .expect(409);
    expect(res.body).toEqual({
      message: 'A record with rawMaterialCode "RM-PET" already exists',
      fields: { rawMaterialCode: 'Must be unique — this value is already used' },
    });
  });

  it('updates only the provided fields and validates the merged record', async () => {
    const res = await t
      .api()
      .patch(url(`/rawmaterial/${p.resinId}`))
      .send({ safetyStockLevel: 400 })
      .expect(400);
    expect(res.body.message).toBe('Reorder point should be at or above the safety stock level');
    const ok = await t
      .api()
      .put(url(`/rawmaterial/${p.resinId}`))
      .send({ storageConditions: 'Dry' })
      .expect(200);
    expect(ok.body.rawMaterial).toMatchObject({ storageConditions: 'Dry', currentStockLevel: 1000 });
    expect(ok.body.message).toBe('Raw material updated');
  });

  it('calculates product costs from the BOM and populates references on read', async () => {
    const bottle = (
      await t
        .api()
        .get(url(`/product/${p.bottleId}`))
        .expect(200)
    ).body.product;
    // preform: 0.025 × 100 + 0.1 labour = 2.6; cap: 0.002 × 80 = 0.16; bottle: 2.76 material + 0.2 machine
    expect(bottle).toMatchObject({
      totalMaterialCost: 2.76,
      totalProductionCost: 2.96,
      finalSellingPrice: 3.552,
      actualMargin: 50.67,
    });
    expect(bottle.components[0].productId).toMatchObject({
      productId: 'PF',
      productName: 'Preform',
      totalProductionCost: 2.6,
      actualMargin: 0,
    });
    const preform = (
      await t
        .api()
        .get(url(`/product/${p.preformId}`))
        .expect(200)
    ).body.product;
    expect(preform.manualJobs[0].jobId).toMatchObject({ jobName: 'Inspection', id: p.jobId });
    expect(preform.cycleTime).toBe(0.85); // 0.25 s machine + 0.01 min × 60
  });

  it('re-costs products and their dependants when a material price changes', async () => {
    await t
      .api()
      .put(url(`/rawmaterial/${p.resinId}`))
      .send({ pricePerUnit: 120 })
      .expect(200);
    const preform = (await t.api().get(url(`/product/${p.preformId}`))).body.product;
    const bottle = (await t.api().get(url(`/product/${p.bottleId}`))).body.product;
    expect(preform.totalProductionCost).toBe(3.1);
    expect(bottle.totalProductionCost).toBe(3.46);
  });

  it('previews costs without saving and rejects self-reference', async () => {
    const preview = await t
      .api()
      .post(url('/product/cost-preview'))
      .send({ rawMaterials: [{ rawMaterialId: 'rm-pet', quantity: 1 }], profitMargin: 10 })
      .expect(200);
    expect(preview.body.costs).toEqual({
      rawMaterials: [{ rawMaterialId: 'RM-PET', quantity: 1 }],
      components: [],
      totalMaterialCost: 120,
      totalProductionCost: 120,
      finalSellingPrice: 132,
      cycleTime: 0,
    });
    const self = await t
      .api()
      .put(url(`/product/${p.bottleId}`))
      .send({ components: [{ productId: p.bottleId, quantity: 1 }] })
      .expect(400);
    expect(self.body.message).toBe('A product cannot be a component of itself');
  });

  it('blocks deletes that would orphan records', async () => {
    expect(
      (
        await t
          .api()
          .delete(url(`/rawmaterial/${p.resinId}`))
          .expect(400)
      ).body.message,
    ).toBe("PET resin is used in a product's bill of materials. Remove it there first.");
    expect(
      (
        await t
          .api()
          .delete(url(`/product/${p.preformId}`))
          .expect(400)
      ).body.message,
    ).toBe('Preform is a component of another product. Remove it there first.');
    expect(
      (
        await t
          .api()
          .delete(url(`/manualjob/${p.jobId}`))
          .expect(400)
      ).body.message,
    ).toBe('Inspection is used in a product routing. Remove it there first.');
  });

  it('low-stock lists materials at or below their reorder point', async () => {
    const count = (countedQuantity: number) =>
      t
        .api()
        .post(url('/inventory/adjustments'))
        .send({ itemType: 'raw', itemId: p.resinId, countedQuantity, reason: 'Stock count' })
        .expect(201);
    await count(250);
    const res = await t.api().get(url('/rawmaterial/low-stock')).expect(200);
    expect(res.body.lowStockMaterials.map((m: { rawMaterialCode: string }) => m.rawMaterialCode)).toEqual(['RM-PET']);
    await count(1000);
  });

  it('deletes unreferenced records', async () => {
    const m = await t
      .api()
      .post(url('/machine'))
      .send({
        machineId: 'TMP',
        machineName: 'Tmp',
        machineType: 'T',
        manufacturer: 'M',
        modelNumber: '1',
        machineLocation: 'A',
        voltagePhase: 'V',
        coolingSystemType: 'W',
        lastMaintenanceDate: day(-1),
        nextScheduledMaintenanceDate: day(1),
        maintenanceFrequency: 'F',
        supplierContact: 'S',
      })
      .expect(201);
    expect(
      (
        await t
          .api()
          .delete(url(`/machine/${m.body.machine._id}`))
          .expect(200)
      ).body,
    ).toEqual({ message: 'Machine deleted' });
    await t
      .api()
      .get(url(`/machine/${m.body.machine._id}`))
      .expect(404);
  });
});
