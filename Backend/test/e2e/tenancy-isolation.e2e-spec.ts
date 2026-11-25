import { createCompany, createTestApp, resetDatabase, url, type TenantFixture, type TestApp } from './app';
import { buildPlant, day, type Plant } from './fixtures';

/**
 * Two companies run the same plant (same codes, SKUs, GST numbers). Company A then tries to reach
 * Company B's records every way the API allows: ids in URLs, ids nested in bodies, lists, numbering —
 * and the database is checked directly for composite keys, triggers and row-level security.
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

  describe('the database enforces isolation on its own', () => {
    it('a composite foreign key rejects an order pointing at another company’s customer', async () => {
      await expect(
        t.owner.$executeRawUnsafe(
          `INSERT INTO orders (company_id, customer_id, product_id, quantity_ordered, delivery_date, selling_price, updated_at)
           VALUES ($1, $2, $3, 1, now(), 1, now())`,
          A.companyId,
          plant.B.customerId,
          plant.A.bottleId,
        ),
      ).rejects.toThrow(/foreign key/i);
    });

    it('the same-company trigger rejects an optional reference to another company', async () => {
      await expect(
        t.owner.$executeRawUnsafe(
          `UPDATE productions SET product_id = $1 WHERE id = $2`,
          plant.B.preformId,
          ids.A.production,
        ),
      ).rejects.toThrow(/another company/);
    });

    it('row-level security as the application role: nothing without a company, only its own rows with one', async () => {
      const counts = await t.owner.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('SET LOCAL ROLE neuraops_app');
        const none = await tx.$queryRawUnsafe<Array<{ n: bigint }>>('SELECT COUNT(*) AS n FROM orders');
        await tx.$executeRawUnsafe(`SELECT set_config('app.company_id', $1, true)`, A.companyId);
        const own = await tx.$queryRawUnsafe<Array<{ n: bigint; companies: bigint }>>(
          'SELECT COUNT(*) AS n, COUNT(DISTINCT company_id) AS companies FROM orders',
        );
        const hidden = await tx.$queryRawUnsafe<Array<{ n: bigint }>>(
          `SELECT COUNT(*) AS n FROM orders WHERE id = $1`,
          ids.B.order,
        );
        return {
          none: Number(none[0].n),
          own: Number(own[0].n),
          companies: Number(own[0].companies),
          hidden: Number(hidden[0].n),
        };
      });
      expect(counts).toEqual({ none: 0, own: 1, companies: 1, hidden: 0 });
    });

    it('row-level security rejects writing a row for another company', async () => {
      await expect(
        t.owner.$transaction(async (tx) => {
          await tx.$executeRawUnsafe('SET LOCAL ROLE neuraops_app');
          await tx.$executeRawUnsafe(`SELECT set_config('app.company_id', $1, true)`, A.companyId);
          await tx.$executeRawUnsafe(`UPDATE finances SET labor_cost = 0 WHERE id = $1`, ids.B.finance);
          const moved = await tx.$executeRawUnsafe(
            `UPDATE finances SET company_id = $1 WHERE id = $2`,
            B.companyId,
            ids.A.finance,
          );
          return moved;
        }),
      ).rejects.toThrow(/row-level security/i);
      const b = await t.owner.finance.findUniqueOrThrow({ where: { id: ids.B.finance } });
      expect(b.laborCost).toBe(222);
    });

    it('every company table except the platform tables has forced row-level security and a tenant policy', async () => {
      // Platform tables: company-related, but read and written by platform code (no company context).
      const platform = [
        'audit_logs',
        'company_memberships',
        'company_modules',
        'email_messages',
        'invitations',
        'module_entitlement_events',
        'module_requests',
        'roles',
      ];
      const rows = await t.owner.$queryRaw<Array<{ name: string; rls: boolean; forced: boolean; policies: bigint }>>`
        SELECT c.relname AS name, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced,
               (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policies
          FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE n.nspname = 'public' AND c.relkind = 'r'
           AND EXISTS (SELECT 1 FROM information_schema.columns k
                        WHERE k.table_schema = 'public' AND k.table_name = c.relname AND k.column_name = 'company_id')`;
      const unprotected = rows
        .filter((r) => !platform.includes(r.name) && !(r.rls && r.forced && Number(r.policies) > 0))
        .map((r) => r.name);
      expect(rows.length).toBeGreaterThan(40);
      expect(unprotected).toEqual([]);
    });

    it('the API role cannot bypass row-level security', async () => {
      const [role] = await t.prisma.$queryRaw<Array<{ name: string; bypass: boolean }>>`
        SELECT current_user::text AS name, (rolsuper OR rolbypassrls) AS bypass FROM pg_roles WHERE rolname = current_user`;
      expect(role).toEqual({ name: 'neuraops_app', bypass: false });
    });

    it('ERP queries outside a company context are refused by the application', async () => {
      await expect(t.prisma.order.count()).rejects.toThrow(/No company in the request context/);
    });

    it('the tenant setting never leaks between pooled connections (200 interleaved requests)', async () => {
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
      // A connection used by the API outside a request sees no tenant at all.
      const leaked = await t.prisma.$queryRaw<Array<{ c: string | null }>>`SELECT current_company_id() AS c`;
      expect(leaked[0].c).toBeNull();
    });
  });
});
