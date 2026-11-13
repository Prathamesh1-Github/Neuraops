import { createTestApp, resetDatabase, url, type TestApp } from './app';
import { buildPlant, day, type Plant } from './fixtures';

describe('Operations: stock, production, orders, ledgers, finance (e2e)', () => {
  let t: TestApp;
  let p: Plant;
  const stockOf = async (path: string, key: string, field = 'currentStockLevel') =>
    (await t.api().get(url(path))).body[key][field] as number;

  beforeAll(async () => {
    t = await createTestApp();
    await resetDatabase(t.prisma);
    p = await buildPlant(t);
  });
  afterAll(() => t.close());

  describe('stock intake (GRN)', () => {
    it('adds stock, sets the last price and opens a payable due after the supplier credit days', async () => {
      const res = await t
        .api()
        .post(url('/rawmaterialstock'))
        .send({
          rawMaterialId: 'rm-pet',
          batchNumber: 'B1',
          dateReceived: day(0, 9),
          quantityReceived: 500,
          pricePerUnit: 110,
          stockLocation: 'Silo',
          supplierName: 'Resin Co',
          supplierInvoiceNumber: 'INV-9',
        })
        .expect(201);
      const now = new Date();
      const prefix = `GRN-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}-`;
      expect(res.body.message).toBe(`${prefix}001 recorded — PET resin stock is now 1500 Kg`);
      expect(res.body.stockEntry).toMatchObject({
        grnNumber: `${prefix}001`,
        unitOfMeasurement: 'Kg',
        totalCost: 55000,
        taxAmount: 9900,
        grandTotal: 64900,
        purchaseLedger: res.body.purchaseLedger._id,
      });
      expect(res.body.purchaseLedger).toMatchObject({
        purchaseRef: `${prefix}001`,
        totalAmount: 64900,
        balance: 64900,
        paymentStatus: 'Pending',
        supplier: { name: 'Resin Co' },
      });
      const due = new Date(res.body.purchaseLedger.dueDate).getTime() - new Date(day(0, 9)).getTime();
      expect(due).toBe(30 * 86_400_000);
      expect((await t.api().get(url(`/rawmaterial/${p.resinId}`))).body.rawMaterial).toMatchObject({
        currentStockLevel: 1500,
        lastPurchasePrice: 110,
      });
    });

    it('rejects unknown suppliers and expiry before receipt', async () => {
      const base = {
        rawMaterialId: 'RM-PET',
        batchNumber: 'B2',
        dateReceived: day(0),
        quantityReceived: 1,
        pricePerUnit: 1,
        stockLocation: 'S',
      };
      expect(
        (
          await t
            .api()
            .post(url('/rawmaterialstock'))
            .send({ ...base, supplierName: 'Nobody' })
            .expect(400)
        ).body.message,
      ).toBe('Selected supplier does not exist');
      expect(
        (
          await t
            .api()
            .post(url('/rawmaterialstock'))
            .send({ ...base, supplierName: 'Resin Co', expiryDate: day(-3) })
            .expect(400)
        ).body.message,
      ).toBe('Expiry date must be after the date received');
    });
  });

  describe('machine production (OEE)', () => {
    const entry = {
      machineId: 'imm-1',
      productId: '',
      productionDate: day(0, 8),
      availableMachineTime: 720,
      plannedProductionTime: 600,
      totalDowntime: 60,
      changeoverTime: 0,
      idealCycleTime: 0.25,
      totalUnitsProduced: 120000,
      scrapUnits: 1200,
      reworkUnits: 0,
    };

    it('calculates OEE on save', async () => {
      const res = await t
        .api()
        .post(url('/production'))
        .send({ ...entry, productId: p.preformId })
        .expect(201);
      expect(res.body.productionData).toMatchObject({
        machineId: 'IMM-1',
        actualMachineRunTime: 540,
        goodUnitsProduced: 118800,
        availability: 90,
        performance: 92.59,
        quality: 99,
        oee: 82.5,
        shift: 'General',
      });
    });

    it('saves a batch all-or-nothing', async () => {
      const before = (await t.api().get(url('/production'))).body.productions.length;
      const res = await t
        .api()
        .post(url('/production/batch'))
        .send({
          entries: [
            { ...entry, productId: p.preformId },
            { ...entry, plannedProductionTime: 800 },
          ],
        })
        .expect(400);
      expect(res.body.message).toBe('Preform press: Planned time cannot exceed available machine time');
      expect((await t.api().get(url('/production'))).body.productions.length).toBe(before);
    });
  });

  describe('product production (stock movements)', () => {
    let entryId = '';

    it('consumes raw materials, adds good units and records the material cost', async () => {
      const res = await t
        .api()
        .post(url('/productproduction'))
        .send({ productId: p.preformId, totalUnitsProduced: 20000, scrapUnits: 200 })
        .expect(201);
      entryId = res.body.productionData._id;
      expect(res.body.productionData).toMatchObject({
        goodUnitsProduced: 19800,
        estimatedMaterialUsed: { 'RM-PET': 500 },
        actualMaterialUsed: { 'RM-PET': 500 },
        materialCost: 50000,
      }); // GRNs update lastPurchasePrice, not pricePerUnit
      expect(await stockOf(`/rawmaterial/${p.resinId}`, 'rawMaterial')).toBe(1000);
      expect(await stockOf(`/product/${p.preformId}`, 'product', 'currentStock')).toBe(19800);
    });

    it('consumes component products for assemblies', async () => {
      await t
        .api()
        .post(url('/productproduction/batch'))
        .send({
          entries: [
            { productId: p.bottleId, totalUnitsProduced: 5000, scrapUnits: 0 },
            { productId: p.capId, totalUnitsProduced: 0 },
          ],
        })
        .expect(201);
      expect(await stockOf(`/product/${p.preformId}`, 'product', 'currentStock')).toBe(14800);
      expect(await stockOf(`/product/${p.capId}`, 'product', 'currentStock')).toBe(5000);
      expect(await stockOf(`/product/${p.bottleId}`, 'product', 'currentStock')).toBe(5000);
    });

    it('refuses to drive stock negative and changes nothing', async () => {
      const res = await t
        .api()
        .post(url('/productproduction'))
        .send({ productId: p.bottleId, totalUnitsProduced: 1_000_000 })
        .expect(400);
      expect(res.body.message).toBe(
        'Bottle — not enough stock. Preform: need 1000000, have 14800; Cap: need 1000000, have 5000',
      );
      expect(await stockOf(`/product/${p.bottleId}`, 'product', 'currentStock')).toBe(5000);
    });

    it('cannot undo production whose output was already consumed', async () => {
      const res = await t
        .api()
        .delete(url(`/productproduction/${entryId}`))
        .expect(400);
      expect(res.body.message).toBe('Cannot undo: 19800 units of Preform were produced but only 14800 remain in stock');
    });

    it('deleting an entry reverses its stock movements', async () => {
      const hdpe = (await t.api().get(url('/rawmaterial'))).body.rawMaterials.find(
        (m: { rawMaterialCode: string }) => m.rawMaterialCode === 'RM-HDPE',
      );
      const made = await t
        .api()
        .post(url('/productproduction'))
        .send({ productId: p.capId, totalUnitsProduced: 1000, actualMaterialUsed: { 'RM-HDPE': 2.5 } })
        .expect(201);
      expect(await stockOf(`/rawmaterial/${hdpe._id}`, 'rawMaterial')).toBe(hdpe.currentStockLevel - 2.5);
      expect(await stockOf(`/product/${p.capId}`, 'product', 'currentStock')).toBe(6000);
      await t
        .api()
        .delete(url(`/productproduction/${made.body.productionData._id}`))
        .expect(200);
      expect(await stockOf(`/rawmaterial/${hdpe._id}`, 'rawMaterial')).toBe(hdpe.currentStockLevel);
      expect(await stockOf(`/product/${p.capId}`, 'product', 'currentStock')).toBe(5000);
    });
  });

  describe('orders, deliveries, invoices and ledgers', () => {
    let orderId = '';
    let ledgerId = '';

    it('creates an order with GST totals, a receivable and the customer credit period', async () => {
      const res = await t
        .api()
        .post(url('/orders'))
        .send({
          customerId: p.customerId,
          productId: p.bottleId,
          quantityOrdered: 3000,
          sellingPrice: 6,
          deliveryCost: 500,
          deliveryDate: day(5, 17),
        })
        .expect(201);
      orderId = res.body.order._id;
      ledgerId = res.body.ledger._id;
      expect(res.body.order).toMatchObject({
        orderNumber: `SO-${new Date().getFullYear()}-0001`,
        subtotal: 18000,
        taxAmount: 3240,
        totalOrderValue: 21740,
        pendingAmount: 21740,
        paymentTerms: { creditPeriod: 15 },
        status: 'In Progress',
        salesLedger: ledgerId,
      });
      expect(res.body.ledger).toMatchObject({ totalAmount: 21740, balance: 21740, status: 'Pending' });
    });

    it('needs whole packages for a delivery', async () => {
      const res = await t
        .api()
        .put(url(`/orders/deliver/${orderId}`))
        .send({ quantityDelivered: 2000 })
        .expect(400);
      expect(res.body.message).toMatch(
        /not enough Carton \(10 available, 20 needed\)\. Record a stock intake first\.$/,
      );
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

    it('delivers, raises a partial invoice and moves stock', async () => {
      const res = await t
        .api()
        .put(url(`/orders/deliver/${orderId}`))
        .send({ quantityDelivered: 2000 })
        .expect(200);
      expect(res.body.invoice).toMatchObject({
        type: 'Partial',
        subtotal: 12000,
        tax: 2160,
        deliveryCost: 0,
        totalAmount: 14160,
        status: 'Issued',
      });
      expect(res.body.order).toMatchObject({ quantityDelivered: 2000, remainingQuantity: 1000, deliveredValue: 14160 });
      expect(await stockOf(`/product/${p.bottleId}`, 'product', 'currentStock')).toBe(3000);
      expect(await stockOf(`/packaging-materials/${p.cartonId}`, 'material')).toBe(90);
    });

    it('records payments and credit notes on the order and its ledger together', async () => {
      const pay = await t
        .api()
        .post(url(`/orders/${orderId}/payments`))
        .send({ amount: 10000, mode: 'UPI', transactionId: 'U1' })
        .expect(201);
      expect(pay.body.order).toMatchObject({
        totalPaidAmount: 10000,
        pendingAmount: 11740,
        financialStatus: 'Partially Paid',
      });
      expect(
        (
          await t
            .api()
            .post(url(`/orders/${orderId}/payments`))
            .send({ amount: 999999, mode: 'UPI' })
            .expect(400)
        ).body.message,
      ).toMatch(/is more than the pending amount ₹11740/);
      await t
        .api()
        .post(url(`/orders/${orderId}/credit-notes`))
        .send({ amount: 240, reason: 'Rate Difference' })
        .expect(201);
      const ledger = (
        await t
          .api()
          .get(url(`/financial/sales-ledger/${ledgerId}`))
          .expect(200)
      ).body.ledger;
      expect(ledger).toMatchObject({
        totalReceived: 10000,
        totalAdjusted: 240,
        balance: 11500,
        status: 'Partially Paid',
        customerName: 'Bottler',
      });
      expect(ledger.orderInfo).toMatchObject({
        orderNumber: `SO-${new Date().getFullYear()}-0001`,
        totalIngoOutgo: 3920,
      });
    });

    it('completes the order with a final invoice carrying the delivery charge; settled invoices are marked paid', async () => {
      const done = await t
        .api()
        .put(url(`/orders/complete/${orderId}`))
        .expect(200);
      expect(done.body.order).toMatchObject({ status: 'Completed', remainingQuantity: 0 });
      const invoices = (await t.api().get(url(`/financial/invoice/order/${orderId}`))).body.invoices;
      expect(invoices.map((i: { type: string; deliveryCost: number }) => [i.type, i.deliveryCost])).toEqual([
        ['Partial', 0],
        ['Final', 500],
      ]);
      await t
        .api()
        .put(url(`/financial/sales-ledger/${ledgerId}`))
        .send({ payment: { amount: 11500, mode: 'NEFT' } })
        .expect(200);
      const after = (await t.api().get(url(`/financial/invoice/order/${orderId}`))).body.invoices;
      expect(after.every((i: { status: string }) => i.status === 'Paid')).toBe(true);
      expect(
        (
          await t
            .api()
            .put(url(`/orders/deliver/${orderId}`))
            .send({ quantity: 1 })
            .expect(400)
        ).body.message,
      ).toMatch(/is completed and cannot be delivered$/);
    });

    it('records an advance and cancels the undelivered part with a credit note', async () => {
      const res = await t
        .api()
        .post(url('/orders'))
        .send({
          customerId: p.advanceCustomerId,
          productId: p.capId,
          quantityOrdered: 1000,
          sellingPrice: 1,
          gstRate: 0,
          deliveryDate: day(3),
          advancePayment: { amount: 400, mode: 'Cash' },
        })
        .expect(201);
      expect(res.body.order).toMatchObject({ financialStatus: 'Advance Received', paymentTerms: { creditPeriod: 0 } });
      expect(res.body.ledger.receivedPayments[0]).toMatchObject({
        amount: 400,
        mode: 'Cash',
        notes: 'Advance payment',
      });
      const cancelled = await t
        .api()
        .put(url(`/orders/cancel/${res.body.order._id}`))
        .send({})
        .expect(200);
      expect(cancelled.body.message).toMatch(/fully cancelled$/);
      expect(cancelled.body.order.creditNotes[0]).toMatchObject({
        amount: 1000,
        reason: 'Cancellation',
        notes: 'Cancelled 1000 undelivered units',
      });
    });

    it('applies bulk updates in one transaction (all or nothing)', async () => {
      const o = await t
        .api()
        .post(url('/orders'))
        .send({
          customerId: p.customerId,
          productId: p.bottleId,
          quantityOrdered: 500,
          sellingPrice: 6,
          deliveryDate: day(4),
        })
        .expect(201);
      const id = o.body.order._id;
      await t
        .api()
        .put(url('/orders/bulk-deliver'))
        .send({
          updates: [
            { id, quantityDelivered: 100 },
            { id, payment: { amount: 1e9, mode: 'Cash' } },
          ],
        })
        .expect(400);
      expect((await t.api().get(url(`/orders/${id}`))).body.order).toMatchObject({ quantityDelivered: 0 });
      const ok = await t
        .api()
        .put(url('/orders/bulk-deliver'))
        .send({ updates: [{ id, quantityDelivered: 100, payment: { amount: 100, mode: 'Cash' } }] })
        .expect(200);
      expect(ok.body.message).toMatch(/^Saved 1 delivery \(INV-\d{4}-\d{4}\), 1 payment$/);
    });
  });

  describe('concurrency', () => {
    it('never oversells: simultaneous deliveries of the same last units — exactly one succeeds', async () => {
      const stock = await stockOf(`/product/${p.bottleId}`, 'product', 'currentStock');
      const mk = async () =>
        (
          await t
            .api()
            .post(url('/orders'))
            .send({
              customerId: p.customerId,
              productId: p.bottleId,
              quantityOrdered: stock,
              sellingPrice: 6,
              deliveryDate: day(4),
            })
            .expect(201)
        ).body.order._id as string;
      const [a, b] = [await mk(), await mk()];
      const results = await Promise.all(
        [a, b].map((id) =>
          t
            .api()
            .put(url(`/orders/deliver/${id}`))
            .send({ quantityDelivered: stock }),
        ),
      );
      expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
      expect(await stockOf(`/product/${p.bottleId}`, 'product', 'currentStock')).toBe(0);
    });

    it('hands out unique sequential order numbers under concurrent creation', async () => {
      const results = await Promise.all(
        Array.from({ length: 6 }, () =>
          t
            .api()
            .post(url('/orders'))
            .send({
              customerId: p.customerId,
              productId: p.capId,
              quantityOrdered: 1,
              sellingPrice: 1,
              deliveryDate: day(2),
            }),
        ),
      );
      expect(results.every((r) => r.status === 201)).toBe(true);
      const numbers = results.map((r) => r.body.order.orderNumber as string);
      expect(new Set(numbers).size).toBe(6);
    });
  });

  describe('payables, invoices, finance and dashboards', () => {
    it('pays a supplier and creates a manual payable', async () => {
      const ledgers = (await t.api().get(url('/financial/purchase-ledger')).expect(200)).body.ledgers;
      const res = await t
        .api()
        .put(url(`/financial/purchase-ledger/${ledgers[0]._id}`))
        .send({ amount: 1000, mode: 'NEFT' })
        .expect(200);
      expect(res.body.ledger.paymentStatus).toBe('Partially Paid');
      const manual = await t
        .api()
        .post(url('/financial/purchase-ledger'))
        .send({ purchaseRef: 'SRV-1', supplier: { name: 'Electrician' }, totalAmount: 500, dueDate: day(10) })
        .expect(201);
      expect(manual.body).toMatchObject({ success: true, ledger: { status: 'Pending', balance: 500 } });
      expect((await t.api().post(url('/financial/invoice')).send({}).expect(400)).body.message).toBe(
        'Invoices are raised automatically when a delivery is recorded',
      );
      expect((await t.api().post(url('/financial/sales-ledger')).send({}).expect(400)).body.message).toBe(
        'Sales ledgers are created automatically with each order',
      );
    });

    it('saves a month (201), updates it by period (200) and calculates the P&L', async () => {
      const body = {
        period: '2026-01',
        rawMaterialCost: 1000,
        totalRevenue: 5000,
        totalProductionVolume: 100,
        unitsSold: 100,
      };
      const created = await t.api().post(url('/finance')).send(body).expect(201);
      expect(created.body.record).toMatchObject({ grossProfit: 4000, costPerUnit: 10 });
      const updated = await t.api().post(url('/finance')).send({ period: '2026-01', laborCost: 500 }).expect(200);
      expect(updated.body.message).toBe('Finance for 2026-01 updated');
      expect(updated.body.record).toMatchObject({ rawMaterialCost: 1000, laborCost: 500, grossProfit: 3500 });
      expect((await t.api().post(url('/finance')).send({ period: '2026-1' }).expect(400)).body.message).toBe(
        'Use YYYY-MM',
      );
      const suggestion = (await t.api().get(url('/finance/suggest')).expect(200)).body;
      expect(suggestion.suggestion).toEqual(
        expect.objectContaining({ totalRevenue: expect.any(Number), upcomingPayments: expect.any(Array) }),
      );
    });

    it('dashboard and overview reflect the activity', async () => {
      const dash = (await t.api().get(url('/dashboard/summary')).expect(200)).body;
      expect(dash.sales.openOrders).toBeGreaterThan(0);
      expect(dash.alerts.some((a: { type: string }) => a.type === 'maintenance')).toBe(true); // IMM-1 due in 3 days
      const overview = (await t.api().get(url('/financial/overview')).expect(200)).body;
      expect(overview.invoiceCount).toBeGreaterThanOrEqual(3);
      const inventory = (await t.api().get(url('/dashboard/inventory?holdingRate=25')).expect(200)).body;
      expect(inventory.assumptions).toEqual({ orderingCost: 2000, setupCost: 5000, holdingRate: 25, windowDays: 30 });
    });
  });
});
