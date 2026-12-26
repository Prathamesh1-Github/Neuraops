import { runAsCompany } from '../../src/common/context/request-context';
import { isTenantModel } from '../../src/database/tenant-models';
import { MODELS } from '../../src/generated/prisma-metadata';
import { createCompany, createTestApp, resetDatabase, url, type TenantFixture, type TestApp } from './app';
import { buildPlant, day, type Plant } from './fixtures';

/**
 * Two companies run the same plant (same codes, SKUs, GST numbers). Company A then tries to reach
 * Company B's records every way the API allows: ids in URLs, ids nested in bodies, lists, numbering —
 * and the database is checked directly for references, validators and company scoping.
 */
describe('Tenant isolation (e2e)', () => {
  let t: TestApp;
  let A: TenantFixture;
  let B: TenantFixture;
  const plant: Record<'A' | 'B', Plant> = {} as never;
  const ids: Record<'A' | 'B', Record<string, string>> = { A: {}, B: {} };

  const as = (who: 'A' | 'B') => t.api(who === 'A' ? A.adminToken : B.adminToken);

  async function operate(who: 'A' | 'B') {
    const p = plant[who];
    const api = () => as(who);
    const list = async (path: string, key: string) =>
      (await api().get(url(path)).expect(200)).body[key] as Array<{ _id: string }>;
    ids[who].machine = (await list('/machine', 'machines'))[0]._id;
    ids[who].supplier = (await list('/suppliers', 'suppliers'))[0]._id;
    const grn = await api()
      .post(url('/rawmaterialstock'))
      .send({
        rawMaterialId: 'RM-PET',
        batchNumber: `B-${who}`,
        dateReceived: day(0, 9),
        quantityReceived: 100,
        pricePerUnit: 100,
        stockLocation: 'Silo',
        supplierName: 'Resin Co',
      })
      .expect(201);
    ids[who].grn = grn.body.stockEntry._id;
    ids[who].purchaseLedger = grn.body.purchaseLedger._id;
    const prod = await api()
      .post(url('/production'))
      .send({
        machineId: 'IMM-1',
        productId: p.preformId,
        productionDate: day(0, 8),
        availableMachineTime: 720,
        plannedProductionTime: 600,
        totalDowntime: 60,
        changeoverTime: 0,
        idealCycleTime: 0.25,
        totalUnitsProduced: 1000,
        scrapUnits: 0,
        reworkUnits: 0,
      })
      .expect(201);
    ids[who].production = prod.body.productionData._id;
    await api().post(url('/productproduction')).send({ productId: p.preformId, totalUnitsProduced: 1000 }).expect(201);
    const bottles = await api()
      .post(url('/productproduction'))
      .send({ productId: p.bottleId, totalUnitsProduced: 500 })
      .expect(201);
    ids[who].productProduction = bottles.body.productionData._id;
    const order = await api()
      .post(url('/orders'))
      .send({
        customerId: p.customerId,
        productId: p.bottleId,
        quantityOrdered: 300,
        sellingPrice: 6,
        deliveryDate: day(5, 17),
      })
      .expect(201);
    ids[who].order = order.body.order._id;
    ids[who].salesLedger = order.body.ledger._id;
    ids[who].orderNumber = order.body.order.orderNumber;
    const delivered = await api()
      .put(url(`/orders/deliver/${ids[who].order}`))
      .send({ quantityDelivered: 100 })
      .expect(200);
    ids[who].invoice = delivered.body.invoice._id;
    ids[who].invoiceNumber = delivered.body.invoice.invoiceNumber;
    const fin = await api()
      .post(url('/finance'))
      .send({ period: '2026-01', laborCost: who === 'A' ? 111 : 222 })
      .expect(201);
    ids[who].finance = fin.body.record._id;
  }

  beforeAll(async () => {
    t = await createTestApp();
    A = await resetDatabase(t);
    B = await createCompany(t, { name: 'Plant B' });
    for (const who of ['A', 'B'] as const) {
      t.token = who === 'A' ? A.adminToken : B.adminToken;
      plant[who] = await buildPlant(t);
      await operate(who);
    }
    t.token = A.adminToken;
  }, 120_000);
  afterAll(() => t.close());

  describe('business keys are unique per company, not globally', () => {
    it('both companies use the same codes, SKUs and GST numbers', () => {
      expect(plant.A.preformId).not.toBe(plant.B.preformId);
    });

    it('document numbers restart per company', () => {
      expect(ids.A.orderNumber).toBe(ids.B.orderNumber);
      expect(ids.A.invoiceNumber).toBe(ids.B.invoiceNumber);
    });

    it('duplicates inside one company are still refused', async () => {
      const res = await as('A')
        .post(url('/suppliers'))
        .send({
          supplierName: 'Resin Co',
          contactPerson: 'R',
          phoneNumber: '1',
          email: 'other@resin.example',
          address: 'A',
          gstNumber: 'GX',
          paymentTerms: 'Net 30',
        })
        .expect(409);
      expect(res.body.fields).toEqual({ supplierName: expect.any(String) });
    });
  });

  describe('Company A cannot read, change or delete Company B records by id', () => {
    const cases: Array<[string, (b: Record<string, string>, p: Plant) => string]> = [
      ['/machine/:id', (b) => `/machine/${b.machine}`],
      ['/rawmaterial/:id', (_b, p) => `/rawmaterial/${p.resinId}`],
      ['/packaging-materials/:id', (_b, p) => `/packaging-materials/${p.cartonId}`],
      ['/suppliers/:id', (b) => `/suppliers/${b.supplier}`],
      ['/businessCustomer/:id', (_b, p) => `/businessCustomer/${p.customerId}`],
      ['/manualjob/:id', (_b, p) => `/manualjob/${p.jobId}`],
      ['/product/:id', (_b, p) => `/product/${p.bottleId}`],
      ['/finance/:id', (b) => `/finance/${b.finance}`],
    ];

    it.each(cases)('GET, PUT, PATCH and DELETE %s answer 404', async (_name, path) => {
      const target = url(path(ids.B, plant.B));
      await as('A').get(target).expect(404);
      await as('A').put(target).send({ notes: 'x' }).expect(404);
      if (!target.includes('/finance/')) await as('A').patch(target).send({}).expect(404);
      await as('A').delete(target).expect(404);
      await as('B').get(target).expect(200); // still there, unchanged
    });

    it('orders: read, deliver, pay, credit, complete, cancel', async () => {
      const o = ids.B.order;
      await as('A')
        .get(url(`/orders/${o}`))
        .expect(404);
      await as('A')
        .put(url(`/orders/deliver/${o}`))
        .send({ quantityDelivered: 1 })
        .expect(404);
      await as('A')
        .post(url(`/orders/${o}/payments`))
        .send({ amount: 1, mode: 'UPI' })
        .expect(404);
      await as('A')
        .post(url(`/orders/${o}/credit-notes`))
        .send({ amount: 1, reason: 'Return' })
        .expect(404);
      await as('A')
        .put(url(`/orders/complete/${o}`))
        .send({})
        .expect(404);
      await as('A')
        .put(url(`/orders/cancel/${o}`))
        .send({ cancelQuantity: 1, reason: 'x' })
        .expect(404);
      const b = (
        await as('B')
          .get(url(`/orders/${o}`))
          .expect(200)
      ).body;
      expect(b.order ?? b).toMatchObject({ quantityDelivered: 100 });
    });

    it('invoices, ledgers and production entries', async () => {
      await as('A')
        .get(url(`/financial/invoice/${ids.B.invoice}`))
        .expect(404);
      await as('A')
        .put(url(`/financial/invoice/${ids.B.invoice}/status`))
        .send({ status: 'Paid' })
        .expect(404);
      await as('A')
        .get(url(`/financial/sales-ledger/${ids.B.salesLedger}`))
        .expect(404);
      await as('A')
        .put(url(`/financial/sales-ledger/${ids.B.salesLedger}`))
        .send({ amount: 1, mode: 'UPI' })
        .expect(404);
      await as('A')
        .get(url(`/financial/purchase-ledger/${ids.B.purchaseLedger}`))
        .expect(404);
      await as('A')
        .put(url(`/financial/purchase-ledger/${ids.B.purchaseLedger}`))
        .send({ amount: 1, mode: 'UPI' })
        .expect(404);
      await as('A')
        .put(url(`/production/${ids.B.production}`))
        .send({ scrapUnits: 1 })
        .expect(404);
      await as('A')
        .delete(url(`/production/${ids.B.production}`))
        .expect(404);
      await as('A')
        .delete(url(`/productproduction/${ids.B.productProduction}`))
        .expect(404);
    });

    it('lookups keyed by another company’s id return nothing of it', async () => {
      const inv = await as('A').get(url(`/financial/invoice/order/${ids.B.order}`));
      expect(inv.status === 404 || (inv.body.invoices ?? []).length === 0).toBe(true);
      const byCustomer = await as('A').get(url(`/orders/customer/${plant.B.customerId}`));
      expect(byCustomer.status === 404 || JSON.stringify(byCustomer.body).includes(ids.B.order) === false).toBe(true);
      const insight = await as('A').get(url(`/customers/${plant.B.customerId}`));
      expect(insight.status === 404 || JSON.stringify(insight.body).includes(ids.B.order) === false).toBe(true);
    });
  });

  describe('Company A cannot reference Company B records inside request bodies', () => {
    const notCreated = (status: number) => expect([400, 404]).toContain(status);

    it('orders with another company’s customer or product', async () => {
      const before = await t.owner.order.count();
      notCreated(
        (
          await as('A')
            .post(url('/orders'))
            .send({
              customerId: plant.B.customerId,
              productId: plant.A.bottleId,
              quantityOrdered: 1,
              sellingPrice: 6,
              deliveryDate: day(5),
            })
        ).status,
      );
      notCreated(
        (
          await as('A')
            .post(url('/orders'))
            .send({
              customerId: plant.A.customerId,
              productId: plant.B.bottleId,
              quantityOrdered: 1,
              sellingPrice: 6,
              deliveryDate: day(5),
            })
        ).status,
      );
      expect(await t.owner.order.count()).toBe(before);
    });

    it('production with another company’s product, BOM with another company’s components', async () => {
      notCreated(
        (await as('A').post(url('/productproduction')).send({ productId: plant.B.preformId, totalUnitsProduced: 1 }))
          .status,
      );
      const prod = await as('A')
        .post(url('/production'))
        .send({
          machineId: 'IMM-1',
          productId: plant.B.preformId,
          productionDate: day(0, 8),
          availableMachineTime: 720,
          plannedProductionTime: 600,
          totalDowntime: 0,
          changeoverTime: 0,
          idealCycleTime: 0.25,
          totalUnitsProduced: 1,
          scrapUnits: 0,
        });
      notCreated(prod.status);
      const product = await as('A')
        .post(url('/product'))
        .send({
          productId: 'X',
          productName: 'X',
          productSKU: 'SKU-X',
          productCategory: 'Part',
          sellingPrice: 1,
          components: [{ productId: plant.B.capId, quantity: 1 }],
        });
      notCreated(product.status);
      const pack = await as('A')
        .put(url(`/packaging-materials/${plant.A.cartonId}`))
        .send({ productsUsedFor: [{ productId: plant.B.bottleId, unitsPerPackage: 10 }] });
      notCreated(pack.status);
      const job = await as('A')
        .put(url(`/product/${plant.A.preformId}`))
        .send({ manualJobs: [{ jobId: plant.B.jobId }] });
      notCreated(job.status);
    });

    it('ledgers and invoices against another company’s order', async () => {
      notCreated((await as('A').post(url('/financial/sales-ledger')).send({ orderId: ids.B.order })).status);
      notCreated((await as('A').post(url('/financial/invoice')).send({ orderId: ids.B.order, quantity: 1 })).status);
    });

    it('credit notes never link to another company’s order (the API ignores a client-sent adjustment order)', async () => {
      await as('A')
        .post(url(`/orders/${ids.A.order}/credit-notes`))
        .send({ amount: 1, reason: 'Rate Difference', adjustmentOrderId: ids.B.order })
        .expect(201);
      const linked = await t.owner.orderCreditNote.count({ where: { adjustmentOrderId: ids.B.order } });
      expect(linked).toBe(0);
    });
  });

  describe('lists, dashboards and reports only contain the caller’s company', () => {
    it.each([
      ['/machine', 'machines'],
      ['/suppliers', 'suppliers'],
      ['/product', 'products'],
      ['/orders', 'orders'],
      ['/financial/invoice', 'invoices'],
      ['/rawmaterialstock', 'stockEntries'],
      ['/finance', 'records'],
    ])('%s', async (path, key) => {
      const a = (await as('A').get(url(path)).expect(200)).body[key] as Array<{ _id: string }>;
      const b = (await as('B').get(url(path)).expect(200)).body[key] as Array<{ _id: string }>;
      expect(a.length).toBeGreaterThan(0);
      const aIds = new Set(a.map((x) => x._id));
      expect(b.some((x) => aIds.has(x._id))).toBe(false);
    });

    it('finance records keep their own values for the same period', async () => {
      const a = (await as('A').get(url('/finance')).expect(200)).body.records;
      const b = (await as('B').get(url('/finance')).expect(200)).body.records;
      expect(a.map((r: { laborCost: number }) => r.laborCost)).toEqual([111]);
      expect(b.map((r: { laborCost: number }) => r.laborCost)).toEqual([222]);
    });

    it('dashboard and ledger overview totals are per company', async () => {
      const a = (await as('A').get(url('/dashboard/summary')).expect(200)).body;
      const b = (await as('B').get(url('/dashboard/summary')).expect(200)).body;
      expect(a.sales.openOrders).toBe(1);
      expect(b.sales.openOrders).toBe(1);
      const overview = (await as('A').get(url('/financial/overview')).expect(200)).body;
      expect(JSON.stringify(overview)).not.toContain(ids.B.order);
    });
  });

  describe('the database layer enforces isolation on its own', () => {
    it('a reference check rejects an order pointing at another company’s customer', async () => {
      await expect(
        t.owner.order.create({
          data: {
            companyId: A.companyId,
            customerId: plant.B.customerId,
            productId: plant.A.bottleId,
            quantityOrdered: 1,
            deliveryDate: new Date(),
            sellingPrice: 1,
          },
        }),
      ).rejects.toThrow(/foreign key/i);
    });

    it('the same check rejects an optional reference to another company', async () => {
      await expect(
        t.owner.production.update({ where: { id: ids.A.production }, data: { productId: plant.B.preformId } }),
      ).rejects.toThrow(/another company/);
    });

    it('shows nothing without a company, and only its own rows with one', async () => {
      await expect(t.prisma.transaction((tx) => tx.order.count())).rejects.toThrow(/No company in the request context/);
      await runAsCompany(A.companyId, async () => {
        const own = await t.prisma.order.findMany();
        expect(own.map((o) => o.companyId)).toEqual([A.companyId]);
        expect(await t.prisma.order.findUnique({ where: { id: ids.B.order } })).toBeNull();
        expect(await t.prisma.order.count({ where: { companyId: B.companyId } })).toBe(1); // the filter is replaced
        expect(await t.prisma.transaction((tx) => tx.order.findFirst({ where: { id: ids.B.order } }))).toBeNull();
      });
    });

    it('rejects changing, deleting or adding a row of another company, and moving one there', async () => {
      const where = { id: ids.B.finance };
      await runAsCompany(A.companyId, async () => {
        await expect(t.prisma.finance.update({ where, data: { laborCost: 0 } })).rejects.toMatchObject({
          code: 'P2025',
        });
        expect(await t.prisma.finance.updateMany({ where, data: { laborCost: 0 } })).toEqual({ count: 0 });
        expect(await t.prisma.finance.deleteMany({ where })).toEqual({ count: 0 });
        await expect(
          t.prisma.finance.update({ where: { id: ids.A.finance }, data: { companyId: B.companyId } }),
        ).rejects.toThrow(/another company/);
        await expect(t.prisma.finance.create({ data: { companyId: B.companyId, period: '2020-01' } })).rejects.toThrow(
          /another company/,
        );
      });
      const b = await t.owner.finance.findUniqueOrThrow({ where });
      expect(b.laborCost).toBe(222);
    });

    it('every model with a company is a tenant model or a known platform model', () => {
      // Platform models: company-related, but read and written by platform code (no company context).
      const platform = [
        'AuditLog',
        'CompanyMembership',
        'CompanyModule',
        'EmailMessage',
        'Invitation',
        'ModuleEntitlementEvent',
        'ModuleRequest',
        'Role',
      ];
      const models = Object.entries(MODELS).filter(([, m]) => m.fields.companyId);
      expect(models.length).toBeGreaterThan(40);
      const unprotected = models.map(([name]) => name).filter((n) => !platform.includes(n) && !isTenantModel(n));
      expect(unprotected).toEqual([]);
    });

    it('MongoDB itself refuses an ERP document without a company, whatever writes it', async () => {
      const insert = (doc: object) =>
        t.owner.$runCommandRaw({ insert: 'suppliers', documents: [doc] as never }) as Promise<{ n: number }>;
      for (const doc of [{ supplier_name: 'x' }, { supplier_name: 'x', company_id: { $oid: '0'.repeat(24) } }]) {
        const outcome = await insert(doc).then(
          (r) => r.n,
          () => 0,
        );
        expect(outcome).toBe(0);
      }
      expect(await t.owner.supplier.count({ where: { supplierName: 'x' } })).toBe(0);
    });

    it('ERP queries outside a company context are refused by the application', async () => {
      await expect(t.prisma.order.count()).rejects.toThrow(/No company in the request context/);
    });

    it('the company never leaks between requests (200 interleaved requests)', async () => {
      // 8 waves of 25 concurrent requests, alternating companies, over the API's shared connection pool.
      for (let wave = 0; wave < 8; wave++) {
        const jobs: Array<'A' | 'B'> = Array.from({ length: 25 }, (_, i) => ((i + wave) % 2 ? 'A' : 'B'));
        const results = await Promise.all(
          jobs.map(async (who) => {
            const res = await as(who).get(url('/orders')).expect(200);
            return { who, orderIds: (res.body.orders as Array<{ _id: string }>).map((o) => o._id) };
          }),
        );
        for (const r of results) expect(r.orderIds).toEqual([ids[r.who].order]);
      }
      // Outside a request there is no company at all.
      await expect(t.prisma.order.findMany()).rejects.toThrow(/No company in the request context/);
    });
  });
});
