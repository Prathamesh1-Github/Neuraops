import { createTestApp, resetDatabase, url, type TestApp } from './app';
import { buildPlant, day, type Plant } from './fixtures';

/**
 * Data-integrity rules from the production-readiness audit (AUDIT_REPORT.md). Each block pins one
 * defect that was found and fixed, so a regression points straight at the rule it breaks.
 */
describe('Integrity rules from the production-readiness audit (e2e)', () => {
  let t: TestApp;
  let p: Plant;
  let companyId = '';
  const get = async (path: string) => (await t.api().get(url(path)).expect(200)).body;
  const auditActions = async (action: string) =>
    ((await get(`/company/audit-logs?action=${action}&pageSize=100`)).items as Array<{ metadata: unknown }>).map(
      (i) => i.metadata as Record<string, unknown>,
    );

  beforeAll(async () => {
    t = await createTestApp();
    companyId = (await resetDatabase(t)).companyId;
    p = await buildPlant(t);
    // Finished stock to deliver: 2,000 preforms → 2,000 bottles (+ 2,000 of the 10,000 caps).
    await t
      .api()
      .post(url('/productproduction'))
      .send({ productId: p.preformId, totalUnitsProduced: 2000 })
      .expect(201);
    await t.api().post(url('/productproduction')).send({ productId: p.bottleId, totalUnitsProduced: 2000 }).expect(201);
    await t
      .api()
      .post(url('/rawmaterialstock'))
      .send({
        materialType: 'packaging',
        rawMaterialId: 'PK-CTN',
        batchNumber: 'C1',
        dateReceived: day(0),
        quantityReceived: 100,
        pricePerUnit: 50,
        stockLocation: 'Store',
        supplierName: 'Box Co',
      })
      .expect(201);
  });
  afterAll(() => t.close());

  describe('receivables are what has been invoiced and not paid', () => {
    let orderId = '';

    it('an order that has not shipped is unbilled order value, not a receivable', async () => {
      const res = await t
        .api()
        .post(url('/orders'))
        .send({
          customerId: p.customerId,
          productId: p.bottleId,
          quantityOrdered: 1000,
          sellingPrice: 10,
          deliveryCost: 0,
          deliveryDate: day(5),
        })
        .expect(201);
      orderId = res.body.order._id;
      const overview = await get('/financial/overview');
      expect(overview).toMatchObject({ receivable: 0, overdueReceivable: 0, unbilledOrderValue: 11800 });
      expect((await get('/dashboard/summary')).sales.receivable).toBe(0);
    });

    it('a delivery makes its invoice receivable; payments reduce it', async () => {
      await t
        .api()
        .put(url(`/orders/deliver/${orderId}`))
        .send({ quantityDelivered: 400 })
        .expect(200);
      expect(await get('/financial/overview')).toMatchObject({ receivable: 4720, unbilledOrderValue: 7080 });
      await t
        .api()
        .post(url(`/orders/${orderId}/payments`))
        .send({ amount: 1720, mode: 'UPI' })
        .expect(201);
      const overview = await get('/financial/overview');
      expect(overview).toMatchObject({ receivable: 3000, customerAdvances: 0 });
      expect(overview.receivableAging).toMatchObject({ current: 3000 });
      expect(overview.topDebtors[0]).toMatchObject({ balance: 3000 });
    });

    it('money received ahead of delivery is a customer advance', async () => {
      await t
        .api()
        .post(url(`/orders/${orderId}/payments`))
        .send({ amount: 5000, mode: 'NEFT' })
        .expect(201);
      expect(await get('/financial/overview')).toMatchObject({ receivable: 0, customerAdvances: 2000 });
    });

    it('a late delivery raises a delivery alert, not a payment-overdue alert', async () => {
      await t
        .api()
        .post(url('/orders'))
        .send({
          customerId: p.customerId,
          productId: p.bottleId,
          quantityOrdered: 50,
          sellingPrice: 10,
          orderDate: day(-10),
          deliveryDate: day(-5),
          paymentTerms: { creditPeriod: 0 },
        })
        .expect(201);
      const alerts = (await get('/dashboard/summary')).alerts as Array<{ type: string }>;
      expect(alerts.some((a) => a.type === 'delivery')).toBe(true);
      expect(alerts.some((a) => a.type === 'payment')).toBe(false);
    });
  });

  describe('orders and invoices', () => {
    let orderId = '';
    let invoiceId = '';

    beforeAll(async () => {
      const res = await t
        .api()
        .post(url('/orders'))
        .send({
          customerId: p.customerId,
          productId: p.bottleId,
          quantityOrdered: 100,
          sellingPrice: 10,
          deliveryDate: day(2),
        })
        .expect(201);
      orderId = res.body.order._id;
      invoiceId = (
        await t
          .api()
          .put(url(`/orders/deliver/${orderId}`))
          .send({ quantityDelivered: 100 })
          .expect(200)
      ).body.invoice._id;
    });

    it('refuses a fractional delivery instead of rounding it down', async () => {
      const res = await t
        .api()
        .post(url('/orders'))
        .send({
          customerId: p.customerId,
          productId: p.bottleId,
          quantityOrdered: 10,
          sellingPrice: 10,
          deliveryDate: day(2),
        })
        .expect(201);
      const err = await t
        .api()
        .put(url(`/orders/deliver/${res.body.order._id}`))
        .send({ quantityDelivered: 2.7 })
        .expect(400);
      expect(err.body.message).toBe('Delivery quantity must be a whole number of units');
    });

    it('refuses a delivery date before the order date', async () => {
      await t
        .api()
        .post(url('/orders'))
        .send({
          customerId: p.customerId,
          productId: p.bottleId,
          quantityOrdered: 10,
          sellingPrice: 10,
          orderDate: day(0),
          deliveryDate: day(-3),
        })
        .expect(400);
    });

    it('an invoice cannot be marked Paid while money is pending, nor Cancelled', async () => {
      const paid = await t
        .api()
        .put(url(`/financial/invoice/${invoiceId}/status`))
        .send({ status: 'Paid' })
        .expect(400);
      expect(paid.body.message).toMatch(/is still pending on SO-/);
      const cancelled = await t
        .api()
        .put(url(`/financial/invoice/${invoiceId}/status`))
        .send({ status: 'Cancelled' })
        .expect(400);
      expect(cancelled.body.message).toMatch(/Add a credit note to the order/);
    });

    it('a refunded credit note keeps the order and its ledger in agreement', async () => {
      await t
        .api()
        .post(url(`/orders/${orderId}/payments`))
        .send({ amount: 1180, mode: 'UPI' })
        .expect(201);
      // Fully paid: invoices were marked paid automatically and cannot be reopened.
      expect((await get(`/financial/invoice/${invoiceId}`)).invoice.status).toBe('Paid');
      await t
        .api()
        .put(url(`/financial/invoice/${invoiceId}/status`))
        .send({ status: 'Issued' })
        .expect(400);

      // A refund after full payment used to be refused (capped by the pending amount, which is 0).
      await t
        .api()
        .post(url(`/orders/${orderId}/credit-notes`))
        .send({ amount: 2000, reason: 'Quality Issue', status: 'Refunded' })
        .expect(400);
      const res = await t
        .api()
        .post(url(`/orders/${orderId}/credit-notes`))
        .send({ amount: 118, reason: 'Quality Issue', status: 'Refunded' })
        .expect(201);
      const order = (await get(`/orders/${orderId}`)).order;
      expect(res.body.order.pendingAmount).toBe(0);
      expect(order.salesLedger.balance).toBe(order.pendingAmount);
      expect(await auditActions('order.credit_note_added')).toEqual(
        expect.arrayContaining([expect.objectContaining({ amount: 118, status: 'Refunded' })]),
      );
    });

    it('cancelling an order is audited', async () => {
      const res = await t
        .api()
        .post(url('/orders'))
        .send({
          customerId: p.customerId,
          productId: p.bottleId,
          quantityOrdered: 5,
          sellingPrice: 10,
          deliveryDate: day(2),
        })
        .expect(201);
      await t
        .api()
        .put(url(`/orders/cancel/${res.body.order._id}`))
        .send({ notes: 'Customer withdrew' })
        .expect(200);
      expect(await auditActions('order.cancelled')).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ orderNumber: res.body.order.orderNumber, undeliveredUnits: 5 }),
        ]),
      );
    });
  });

  describe('stock', () => {
    it('a GRN in another unit than the material is stocked in is refused', async () => {
      const before = (await get(`/rawmaterial/${p.resinId}`)).rawMaterial.currentStockLevel;
      const res = await t
        .api()
        .post(url('/rawmaterialstock'))
        .send({
          rawMaterialId: 'RM-PET',
          batchNumber: 'B-BOX',
          dateReceived: day(0),
          quantityReceived: 50,
          unitOfMeasurement: 'Boxes',
          pricePerUnit: 100,
          stockLocation: 'Silo',
          supplierName: 'Resin Co',
        })
        .expect(400);
      expect(res.body.message).toMatch(/is stocked in Kg/);
      expect((await get(`/rawmaterial/${p.resinId}`)).rawMaterial.currentStockLevel).toBe(before);
    });

    it('a material edit running alongside receipts never undoes them', async () => {
      const before = (await get(`/rawmaterial/${p.resinId}`)).rawMaterial.currentStockLevel;
      const receipt = (i: number) =>
        t
          .api()
          .post(url('/rawmaterialstock'))
          .send({
            rawMaterialId: 'RM-PET',
            batchNumber: `RACE-${i}`,
            dateReceived: day(0),
            quantityReceived: 10,
            pricePerUnit: 100,
            stockLocation: 'Silo',
            supplierName: 'Resin Co',
          });
      const edit = (i: number) =>
        t
          .api()
          .put(url(`/rawmaterial/${p.resinId}`))
          .send({ storageConditions: `Dry ${i}` });
      const results = await Promise.all(Array.from({ length: 8 }, (_, i) => [receipt(i), edit(i)]).flat());
      expect(results.every((r) => r.status === 200 || r.status === 201)).toBe(true);
      expect((await get(`/rawmaterial/${p.resinId}`)).rawMaterial.currentStockLevel).toBe(before + 80);
    });

    it('a stock correction (counted adjustment on the stock card) is audited', async () => {
      const id = p.resinId;
      const before = (await get(`/rawmaterial/${id}`)).rawMaterial.currentStockLevel;
      await t
        .api()
        .post(url('/inventory/adjustments'))
        .send({ itemType: 'raw', itemId: id, countedQuantity: before - 5, reason: 'Recount after spill' })
        .expect(201);
      expect(await auditActions('inventory.stock_adjusted')).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            code: 'RM-PET',
            from: before,
            to: before - 5,
            change: -5,
            reason: 'Recount after spill',
          }),
        ]),
      );
    });
  });

  describe('production', () => {
    const entry = {
      machineId: 'IMM-1',
      productionDate: day(-2, 8),
      shift: 'Day',
      availableMachineTime: 720,
      plannedProductionTime: 600,
      totalDowntime: 60,
      changeoverTime: 0,
      idealCycleTime: 0.25,
      totalUnitsProduced: 1000,
      scrapUnits: 10,
    };

    it('the same machine, day, shift and product cannot be entered twice', async () => {
      await t
        .api()
        .post(url('/production'))
        .send({ ...entry, productId: p.preformId })
        .expect(201);
      const dup = await t
        .api()
        .post(url('/production'))
        .send({ ...entry, productId: p.preformId, productionDate: day(-2, 15) })
        .expect(400);
      expect(dup.body.message).toMatch(/already has a Day shift entry for this product/);
      // A second product in the same shift (mould change) is fine while the day has time left.
      await t
        .api()
        .post(url('/production'))
        .send({ ...entry, productId: p.capId, plannedProductionTime: 300, availableMachineTime: 300 })
        .expect(201);
    });

    it('a machine cannot be planned for more than 24 hours in a day', async () => {
      const res = await t
        .api()
        .post(url('/production'))
        .send({ ...entry, shift: 'Night', availableMachineTime: 700, plannedProductionTime: 700 })
        .expect(400);
      expect(res.body.message).toMatch(/minutes of planned production .*; a day has 1440/);
      await t
        .api()
        .post(url('/production'))
        .send({ ...entry, productionDate: day(-3), availableMachineTime: 1500, plannedProductionTime: 600 })
        .expect(400);
    });

    it('a product entry must name a real machine', async () => {
      const res = await t
        .api()
        .post(url('/productproduction'))
        .send({ productId: p.capId, totalUnitsProduced: 10, machineId: 'NOPE-9' })
        .expect(400);
      expect(res.body.message).toBe('Machine NOPE-9 does not exist');
    });

    it('deleting a production entry is audited', async () => {
      const made = await t
        .api()
        .post(url('/productproduction'))
        .send({ productId: p.capId, totalUnitsProduced: 100, machineId: 'imm-1' })
        .expect(201);
      expect(made.body.productionData.machineId).toBe('IMM-1');
      await t
        .api()
        .delete(url(`/productproduction/${made.body.productionData._id}`))
        .expect(200);
      expect(await auditActions('production.product_entry_deleted')).toHaveLength(1);
    });
  });

  describe('bill of materials', () => {
    let packId = '';

    it('refuses an indirect loop (a preform made from the bottle built from it)', async () => {
      const res = await t
        .api()
        .put(url(`/product/${p.preformId}`))
        .send({ components: [{ productId: p.bottleId, quantity: 1 }] })
        .expect(400);
      expect(res.body.message).toMatch(/Bottle is already made from this product/);
    });

    it('a price change reaches every level (resin → preform → bottle → 12-pack)', async () => {
      packId = (
        await t
          .api()
          .post(url('/product'))
          .send({
            productId: 'PK12',
            productName: 'Bottle 12-pack',
            productCategory: 'Pack',
            productSKU: 'SKU-PK12',
            sellingPrice: 100,
            batchSize: 100,
            productWeight: 1,
            minimumStockLevel: 0,
            reorderPoint: 0,
            leadTime: 1,
            profitMargin: 10,
            components: [{ productId: p.bottleId, quantity: 12 }],
          })
          .expect(201)
      ).body.product._id;
      const costOf = async (id: string) => (await get(`/product/${id}`)).product.totalProductionCost as number;
      const [preform0, bottle0, pack0] = [await costOf(p.preformId), await costOf(p.bottleId), await costOf(packId)];
      expect(pack0).toBeCloseTo(12 * bottle0, 4);

      // Resin +₹20/kg → preform +₹0.50 (0.025 kg) → bottle +₹0.50 → 12-pack +₹6.
      await t
        .api()
        .put(url(`/rawmaterial/${p.resinId}`))
        .send({ pricePerUnit: 120 })
        .expect(200);
      expect(await costOf(p.preformId)).toBeCloseTo(preform0 + 0.5, 4);
      expect(await costOf(p.bottleId)).toBeCloseTo(bottle0 + 0.5, 4);
      expect(await costOf(packId)).toBeCloseTo(pack0 + 6, 4);
    });
  });

  describe('document numbering', () => {
    it('keeps counting past the padding (GRN-…-999 → 1000 → 1001) instead of reissuing a used number', async () => {
      const now = new Date();
      const prefix = `GRN-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}-`;
      await t.owner.stockIntake.create({
        data: {
          companyId,
          grnNumber: `${prefix}999`,
          rawMaterialId: 'RM-PET',
          batchNumber: 'OLD',
          dateReceived: now,
          quantityReceived: 1,
          unitOfMeasurement: 'KG',
          pricePerUnit: 1,
          stockLocation: 'Silo',
          supplierName: 'Resin Co',
        },
      });
      const grn = async (batch: string) =>
        (
          await t
            .api()
            .post(url('/rawmaterialstock'))
            .send({
              rawMaterialId: 'RM-PET',
              batchNumber: batch,
              dateReceived: now.toISOString(),
              quantityReceived: 1,
              pricePerUnit: 100,
              stockLocation: 'Silo',
              supplierName: 'Resin Co',
            })
            .expect(201)
        ).body.stockEntry.grnNumber as string;
      expect(await grn('N1')).toBe(`${prefix}1000`);
      expect(await grn('N2')).toBe(`${prefix}1001`);
    });
  });

  describe('master data', () => {
    it('a supplier with payables cannot be deleted, even after a rename', async () => {
      const suppliers = (await get('/suppliers')).suppliers as Array<{ _id: string; supplierName: string }>;
      const resinCo = suppliers.find((s) => s.supplierName === 'Resin Co')!;
      await t
        .api()
        .put(url(`/suppliers/${resinCo._id}`))
        .send({ supplierName: 'Resin Company Pvt Ltd' })
        .expect(200);
      const res = await t
        .api()
        .delete(url(`/suppliers/${resinCo._id}`))
        .expect(400);
      expect(res.body.message).toMatch(/has purchase ledger entries/);
    });

    it('a packaging material with receipts cannot be deleted', async () => {
      await t
        .api()
        .delete(url(`/packaging-materials/${p.cartonId}`))
        .expect(400);
    });
  });
});
