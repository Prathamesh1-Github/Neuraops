import { createTestApp, resetDatabase, url, type TestApp } from './app';
import { buildPlant, day, type Plant } from './fixtures';

/** Stock movement ledger (docs/BUSINESS_RULE_DECISIONS.md D6): every stock change leaves a movement. */
describe('Stock movement ledger (e2e)', () => {
  let t: TestApp;
  let p: Plant;
  type Movement = {
    movementType: string;
    quantity: number;
    balanceAfter: number;
    referenceNumber: string | null;
    reason: string | null;
  };
  const card = async (itemType: string, itemId: string) =>
    (
      await t
        .api()
        .get(url(`/inventory/movements?itemType=${itemType}&itemId=${itemId}`))
        .expect(200)
    ).body as {
      item: { currentStock: number; ledgerBalance: number; reconciled: boolean };
      movements: Movement[];
    };
  const latest = async (itemType: string, itemId: string) => (await card(itemType, itemId)).movements[0];
  const reconcile = async () => (await t.api().get(url('/inventory/reconciliation')).expect(200)).body;

  beforeAll(async () => {
    t = await createTestApp();
    await resetDatabase(t);
    p = await buildPlant(t);
  });
  afterAll(() => t.close());

  it('items created with stock start with an opening movement and reconcile', async () => {
    const resin = await card('raw', p.resinId);
    expect(resin.movements).toEqual([
      expect.objectContaining({ movementType: 'opening', quantity: 1000, balanceAfter: 1000 }),
    ]);
    expect(resin.item).toMatchObject({ currentStock: 1000, ledgerBalance: 1000, reconciled: true });
    // The bottle was created with no stock: no movement.
    expect((await card('product', p.bottleId)).movements).toEqual([]);
    expect((await reconcile()).mismatches).toEqual([]);
  });

  it('a GRN is a receipt with its number, supplier and batch', async () => {
    const grn = await t
      .api()
      .post(url('/rawmaterialstock'))
      .send({
        rawMaterialId: 'RM-PET',
        batchNumber: 'B-77',
        dateReceived: day(-1),
        quantityReceived: 500,
        pricePerUnit: 110,
        stockLocation: 'Silo',
        supplierName: 'Resin Co',
      })
      .expect(201);
    expect(await latest('raw', p.resinId)).toMatchObject({
      movementType: 'receipt',
      quantity: 500,
      balanceAfter: 1500,
      referenceNumber: grn.body.stockEntry.grnNumber,
      reason: 'Resin Co, batch B-77',
    });
  });

  it('a product entry issues materials and components and receives the good units', async () => {
    await t
      .api()
      .post(url('/productproduction'))
      .send({ productId: p.preformId, totalUnitsProduced: 2000, scrapUnits: 20 })
      .expect(201);
    expect(await latest('raw', p.resinId)).toMatchObject({
      movementType: 'production_issue',
      quantity: -50,
      balanceAfter: 1450,
    });
    expect(await latest('product', p.preformId)).toMatchObject({
      movementType: 'production_output',
      quantity: 1980,
      balanceAfter: 1980,
    });

    const bottle = await t
      .api()
      .post(url('/productproduction'))
      .send({ productId: p.bottleId, totalUnitsProduced: 1000 })
      .expect(201);
    expect(await latest('product', p.preformId)).toMatchObject({
      movementType: 'production_issue',
      quantity: -1000,
      balanceAfter: 980,
    });
    expect(await latest('product', p.capId)).toMatchObject({
      movementType: 'production_issue',
      quantity: -1000,
      balanceAfter: 9000,
    });
    expect(await latest('product', p.bottleId)).toMatchObject({ movementType: 'production_output', quantity: 1000 });

    // Deleting the bottle entry reverses all three.
    await t
      .api()
      .delete(url(`/productproduction/${bottle.body.productionData._id}`))
      .expect(200);
    expect(await latest('product', p.bottleId)).toMatchObject({
      movementType: 'production_reversal',
      quantity: -1000,
      balanceAfter: 0,
    });
    expect(await latest('product', p.preformId)).toMatchObject({
      movementType: 'production_reversal',
      quantity: 1000,
      balanceAfter: 1980,
    });
    expect(await latest('product', p.capId)).toMatchObject({
      movementType: 'production_reversal',
      quantity: 1000,
      balanceAfter: 10000,
    });
  });

  it('a delivery takes finished goods and whole packages out against the invoice', async () => {
    await t.api().post(url('/productproduction')).send({ productId: p.bottleId, totalUnitsProduced: 500 }).expect(201);
    const order = await t
      .api()
      .post(url('/orders'))
      .send({
        customerId: p.customerId,
        productId: p.bottleId,
        quantityOrdered: 250,
        sellingPrice: 6,
        deliveryDate: day(3),
      })
      .expect(201);
    const res = await t
      .api()
      .put(url(`/orders/deliver/${order.body.order._id}`))
      .send({ quantityDelivered: 250 })
      .expect(200);
    const invoiceNumber = res.body.invoice.invoiceNumber;
    expect(await latest('product', p.bottleId)).toMatchObject({
      movementType: 'delivery',
      quantity: -250,
      balanceAfter: 250,
      referenceNumber: invoiceNumber,
    });
    // 250 bottles at 100 per carton = 3 cartons.
    expect(await latest('packaging', p.cartonId)).toMatchObject({
      movementType: 'delivery',
      quantity: -3,
      balanceAfter: 7,
      referenceNumber: invoiceNumber,
    });
  });

  it('a stock count needs a reason, refuses impossible quantities, and is recorded and audited', async () => {
    const adjust = (body: object) => t.api().post(url('/inventory/adjustments')).send(body);
    const missing = await adjust({ itemType: 'raw', itemId: p.resinId, countedQuantity: 1400 }).expect(400);
    expect(missing.body.fields.reason).toBeDefined();
    await adjust({ itemType: 'raw', itemId: p.resinId, countedQuantity: -1, reason: 'Count' }).expect(400);
    await adjust({ itemType: 'product', itemId: p.bottleId, countedQuantity: 10.5, reason: 'Count' }).expect(400);

    const ok = await adjust({
      itemType: 'raw',
      itemId: p.resinId,
      countedQuantity: 1440.5,
      reason: 'Monthly count, silo 2',
    }).expect(201);
    expect(ok.body).toMatchObject({ change: -9.5, currentStock: 1440.5 });
    expect(await latest('raw', p.resinId)).toMatchObject({
      movementType: 'adjustment',
      quantity: -9.5,
      balanceAfter: 1440.5,
      reason: 'Monthly count, silo 2',
    });
    const same = await adjust({
      itemType: 'raw',
      itemId: p.resinId,
      countedQuantity: 1440.5,
      reason: 'Recount',
    }).expect(201);
    expect(same.body.change).toBe(0);
    expect((await latest('raw', p.resinId)).reason).toBe('Monthly count, silo 2');

    const audit = (await t.api().get(url('/company/audit-logs?action=inventory.stock_adjusted')).expect(200)).body
      .items;
    expect(audit[0].metadata).toMatchObject({
      code: 'RM-PET',
      from: 1450,
      to: 1440.5,
      reason: 'Monthly count, silo 2',
    });
  });

  it('a stock change on the master record is refused; a second count is an adjustment (A8)', async () => {
    await t
      .api()
      .put(url(`/rawmaterial/${p.resinId}`))
      .send({ currentStockLevel: 1400 })
      .expect(400);
    expect(await latest('raw', p.resinId)).toMatchObject({ movementType: 'adjustment', balanceAfter: 1440.5 });
    await t
      .api()
      .post(url('/inventory/adjustments'))
      .send({ itemType: 'raw', itemId: p.resinId, countedQuantity: 1400, reason: 'Recount, silo 2' })
      .expect(201);
    expect(await latest('raw', p.resinId)).toMatchObject({
      movementType: 'adjustment',
      quantity: -40.5,
      balanceAfter: 1400,
      reason: 'Recount, silo 2',
    });
  });

  it('after all of that, every balance equals the sum of its movements', async () => {
    const r = await reconcile();
    expect(r.mismatches).toEqual([]);
    expect(r.reconciled).toBe(r.items);
  });

  it('movements cannot be changed or deleted, even by the database owner', async () => {
    await expect(t.owner.$executeRaw`UPDATE stock_movements SET quantity = 0`).rejects.toThrow(/append-only/);
    await expect(t.owner.$executeRaw`DELETE FROM stock_movements`).rejects.toThrow(/append-only/);
  });

  it('validates the stock-card query', async () => {
    await t.api().get(url(`/inventory/movements?itemType=raw`)).expect(400);
    await t
      .api()
      .get(url(`/inventory/movements?itemType=raw&itemId=${'0'.repeat(24)}`))
      .expect(404);
    await t
      .api()
      .get(url(`/inventory/movements?itemType=widget&itemId=${p.resinId}`))
      .expect(400);
  });
});
