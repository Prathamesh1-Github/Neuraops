import { AccessService } from '../../src/modules/access/access.service';
import {
  createCompany,
  createTestApp,
  createUser,
  resetDatabase,
  signIn,
  url,
  type TenantFixture,
  type TestApp,
} from './app';
import { buildPlant, day, type Plant } from './fixtures';

/**
 * Release availability (src/modules/access/release.ts, docs/RELEASE_SCOPE.md) on PostgreSQL, as the release ships:
 * no module released with limitations is approved. Invoicing and Goods receipt are then refused by the API for
 * every company and role, whatever the entitlement; release-ready modules, including those that write invoices
 * as part of their own workflow (deliveries), are unaffected; the owner's approval re-enables a module.
 */
describe('Release availability (e2e)', () => {
  let t: TestApp;
  let tenant: TenantFixture;
  let p: Plant;
  const saved = process.env.RELEASE_APPROVED_MODULES;
  const approve = (modules: string) => {
    process.env.RELEASE_APPROVED_MODULES = modules;
    t.app.get(AccessService).invalidateCatalog();
  };

  beforeAll(async () => {
    process.env.RELEASE_APPROVED_MODULES = ''; // the release default
    t = await createTestApp();
    tenant = await resetDatabase(t); // every module APPROVED for the company, Company Admin signed in
    p = await buildPlant(t);
  }, 60_000);
  afterAll(async () => {
    process.env.RELEASE_APPROVED_MODULES = saved;
    await t.close();
  });

  describe('nothing approved (the release default)', () => {
    it('the session marks Invoicing and Goods receipt unavailable without changing the company’s entitlement', async () => {
      const me = (await t.api().get(url('/auth/me')).expect(200)).body;
      const mod = (key: string) => me.modules.find((m: { key: string }) => m.key === key);
      for (const key of ['invoicing', 'grn']) {
        expect(mod(key)).toMatchObject({
          status: 'APPROVED',
          effective: false,
          blockedBy: [],
          release: { status: 'RELEASE_READY_WITH_LIMITATIONS', available: false, approved: false },
        });
        expect(mod(key).release.planned.length).toBeGreaterThan(20);
      }
      expect(mod('sales')).toMatchObject({ effective: true, release: { status: 'RELEASE_READY', available: true } });
      const perms = me.permissions as string[];
      expect(perms.some((x) => x.startsWith('invoicing.') || x.startsWith('grn.'))).toBe(false);
      expect(perms).toEqual(expect.arrayContaining(['sales.view', 'ledgers.view', 'inventory.edit']));
    });

    it('the API refuses every Invoicing and Goods receipt route with MODULE_NOT_RELEASED, even for the Company Admin', async () => {
      const refused = [
        await t.api().get(url('/financial/invoice')),
        await t.api().get(url('/financial/invoice/0123456789abcdef01234567')),
        await t.api().put(url('/financial/invoice/0123456789abcdef01234567/status')).send({ status: 'Paid' }),
        await t.api().get(url('/rawmaterialstock')),
        await t
          .api()
          .post(url('/rawmaterialstock'))
          .send({
            materialType: 'raw',
            rawMaterialId: 'RM-PET',
            batchNumber: 'B1',
            dateReceived: day(0),
            quantityReceived: 10,
            pricePerUnit: 100,
            stockLocation: 'Store',
            supplierName: 'Resin Co',
          }),
      ];
      for (const r of refused) {
        expect(r.status).toBe(403);
        expect(r.body).toMatchObject({ code: 'MODULE_NOT_RELEASED' });
        expect(r.body.message).toMatch(/is not available in this release of NeuraOps\.$/);
      }
      // Nothing was received.
      expect(await t.owner.stockIntake.count({ where: { companyId: tenant.companyId } })).toBe(0);
    });

    it('the release check comes before the role: a role without the permission gets the same answer', async () => {
      await createUser(t, {
        companyId: tenant.companyId,
        roleId: tenant.roles.PRODUCTION_OPERATOR,
        email: 'operator@release.test',
        name: 'Operator',
      });
      const op = await signIn(t, 'operator@release.test');
      const r = await t.api(op).get(url('/financial/invoice')).expect(403);
      expect(r.body.code).toBe('MODULE_NOT_RELEASED');
      // …and a module the release offers still answers with the role's own refusal.
      expect((await t.api(op).get(url('/financial/overview')).expect(403)).body.code).toBe('PERMISSION_DENIED');
    });

    it('release-ready workflows are unaffected: stock counted in, production, an order delivered and paid', async () => {
      // Without goods receipts, material comes in through a counted adjustment on the stock card.
      await t
        .api()
        .post(url('/inventory/adjustments'))
        .send({ itemType: 'packaging', itemId: p.cartonId, countedQuantity: 100, reason: 'Opening count' })
        .expect(201);
      await t
        .api()
        .post(url('/productproduction'))
        .send({ productId: p.preformId, totalUnitsProduced: 500 })
        .expect(201);
      await t
        .api()
        .post(url('/productproduction'))
        .send({ productId: p.bottleId, totalUnitsProduced: 500 })
        .expect(201);
      const order = (
        await t
          .api()
          .post(url('/orders'))
          .send({
            customerId: p.customerId,
            productId: p.bottleId,
            quantityOrdered: 100,
            sellingPrice: 10,
            deliveryDate: day(2),
          })
          .expect(201)
      ).body.order;
      // The delivery still raises its invoice record (the receivable is invoiced-and-unpaid), it just cannot be
      // listed or printed through the Invoicing screens in this release.
      const delivered = (
        await t
          .api()
          .put(url(`/orders/deliver/${order._id}`))
          .send({ quantityDelivered: 100 })
          .expect(200)
      ).body;
      expect(delivered.invoice._id).toBeTruthy();
      const overview = (await t.api().get(url('/financial/overview')).expect(200)).body;
      expect(overview).toBeTruthy();
      expect((await t.api().get(url('/financial/sales-ledger')).expect(200)).body.ledgers.length).toBeGreaterThan(0);
      expect((await t.api().get(url('/machine')).expect(200)).body).toBeTruthy();
    });

    it('entitlement stays separate: a request is recorded, and the module still cannot be used', async () => {
      const other = await createCompany(t, {
        name: 'Other Plant',
        modules: ['customers', 'products', 'inventory', 'sales'],
      });
      await t
        .api(other.adminToken)
        .post(url('/company/module-requests'))
        .send({ moduleKeys: ['invoicing'], reason: 'We need invoices' })
        .expect(201);
      const listed = (await t.api(other.adminToken).get(url('/company/modules')).expect(200)).body as Array<{
        key: string;
        status: string;
        effective: boolean;
        release: { available: boolean };
      }>;
      expect(listed.find((m) => m.key === 'invoicing')).toMatchObject({
        status: 'PENDING',
        effective: false,
        release: { available: false },
      });
      expect(listed.find((m) => m.key === 'finance')?.release.available).toBe(true);
      // Approved for the company (as the Super Admin would), it is still refused: release comes first.
      await t.owner.companyModule.updateMany({
        where: { companyId: other.companyId, moduleKey: 'invoicing' },
        data: { status: 'APPROVED', approvedAt: new Date() },
      });
      const r = await t.api(other.adminToken).get(url('/financial/invoice')).expect(403);
      expect(r.body.code).toBe('MODULE_NOT_RELEASED');
    });

    it('the Super Admin sees each module’s release status, and still cannot use ERP routes', async () => {
      await createUser(t, { email: 'root@release.test', name: 'Root', superAdmin: true });
      const sa = await signIn(t, 'root@release.test', 'platform');
      const catalog = (await t.api(sa).get(url('/platform/modules')).expect(200)).body as Array<{
        key: string;
        release: { status: string; available: boolean };
      }>;
      expect(catalog.find((m) => m.key === 'invoicing')?.release).toMatchObject({
        status: 'RELEASE_READY_WITH_LIMITATIONS',
        available: false,
      });
      expect(catalog.find((m) => m.key === 'production')?.release.available).toBe(true);
      const company = (
        await t
          .api(sa)
          .get(url(`/platform/companies/${tenant.companyId}/modules`))
          .expect(200)
      ).body;
      expect(company.find((m: { key: string }) => m.key === 'grn')).toMatchObject({
        status: 'APPROVED',
        effective: false,
      });
      expect((await t.api(sa).get(url('/financial/invoice')).expect(403)).body.code).toBe('COMPANY_ONLY');
    });

    it('unbuilt reports are refused by the API, built ones open', async () => {
      const catalog = (await t.api().get(url('/intelligence/catalog')).expect(200)).body as {
        sections: Array<{ reports: Array<{ key: string; implemented: boolean }> }>;
      };
      const reports = catalog.sections.flatMap((s) => s.reports);
      const planned = reports.find((r) => !r.implemented)!;
      expect(planned).toBeTruthy();
      await t
        .api()
        .get(url(`/intelligence/reports/${planned.key}`))
        .expect(404);
      await t.api().get(url('/intelligence/reports/machine-performance')).expect(200);
    });

    it('D8 (awaiting Stage A approval) stays closed to a legacy company: run entry, production orders, sign-off', async () => {
      const runs = await t.api().post(url('/production/runs')).send({ idempotencyKey: 'release-check', entries: [] });
      expect(runs.status).toBeGreaterThanOrEqual(400);
      expect((await t.api().get(url('/production-orders')).expect(409)).body.message).toMatch(/not enabled/);
      await t
        .api()
        .post(url('/production-readiness/signoff'))
        .send({ note: 'x', operationalReadiness: true, noCriticalDefects: true })
        .expect((r) => expect(r.status).toBeGreaterThanOrEqual(400));
      const mode = (await t.api().get(url('/production/recording-mode')).expect(200)).body;
      expect(mode.mode).toBe('legacy');
    });
  });

  describe('after the owner approves a module', () => {
    afterAll(() => approve(''));

    it('approving Invoicing re-enables it; Goods receipt stays refused until approved too', async () => {
      approve('invoicing');
      const { invoices } = (await t.api().get(url('/financial/invoice')).expect(200)).body;
      expect(invoices).toHaveLength(1); // the one raised by the delivery while Invoicing was not released
      expect((await t.api().get(url('/rawmaterialstock')).expect(403)).body.code).toBe('MODULE_NOT_RELEASED');
      const me = (await t.api().get(url('/auth/me')).expect(200)).body;
      expect(me.modules.find((m: { key: string }) => m.key === 'invoicing').release).toMatchObject({
        available: true,
        approved: true,
      });

      approve('invoicing,grn');
      await t.api().get(url('/rawmaterialstock')).expect(200);
    });
  });
});
