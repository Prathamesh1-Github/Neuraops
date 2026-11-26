import { createCompany, createTestApp, createUser, resetDatabase, signIn, url, type TestApp } from './app';
import { buildPlant, day, type Plant } from './fixtures';

/**
 * A8 (docs/POST_D8_BUSINESS_DECISIONS.md, option A): master-data updates never change stock. Stock is
 * corrected with the stock card's counted adjustment (`POST /inventory/adjustments`, `inventory.edit`,
 * reason required, audited); receipts, production and deliveries move it as before. Opening stock on
 * create is unchanged.
 */
describe('Stock changes only through controlled stock transactions (A8, e2e)', () => {
  let t: TestApp;
  let p: Plant;
  let companyId: string;

  type Kind = 'raw' | 'packaging' | 'product';
  const ROUTE: Record<Kind, string> = { raw: '/rawmaterial', packaging: '/packaging-materials', product: '/product' };
  const KEY: Record<Kind, string> = { raw: 'rawMaterial', packaging: 'material', product: 'product' };
  const FIELD: Record<Kind, string> = {
    raw: 'currentStockLevel',
    packaging: 'currentStockLevel',
    product: 'currentStock',
  };
  const idOf = (k: Kind) => (k === 'raw' ? p.resinId : k === 'packaging' ? p.cartonId : p.capId);

  const stockOf = async (k: Kind, token?: string) => {
    const res = await t
      .api(token)
      .get(url(`${ROUTE[k]}/${idOf(k)}`))
      .expect(200);
    return res.body[KEY[k]][FIELD[k]] as number;
  };
  const card = async (k: Kind) =>
    (
      await t
        .api()
        .get(url(`/inventory/movements?itemType=${k}&itemId=${idOf(k)}`))
        .expect(200)
    ).body as {
      item: { currentStock: number; ledgerBalance: number; reconciled: boolean };
      movements: Array<{ movementType: string; quantity: number; balanceAfter: number; reason: string | null }>;
    };
  const audits = async (action: string) =>
    (await t.owner.auditLog.findMany({ where: { companyId, action }, orderBy: { createdAt: 'asc' } })).map(
      (a) => a.metadata as Record<string, unknown>,
    );
  const counts = async () => ({
    movements: await t.owner.stockMovement.count({ where: { companyId } }),
    adjustments: (await audits('inventory.stock_adjusted')).length,
  });

  beforeAll(async () => {
    t = await createTestApp();
    companyId = (await resetDatabase(t)).companyId;
    p = await buildPlant(t);
  });
  afterAll(() => t.close());

  describe.each(['put', 'patch'] as const)('%s on the master record', (method) => {
    it.each(['raw', 'packaging', 'product'] as const)(
      '%s: a changed stock level is refused, nothing is saved',
      async (k) => {
        const before = await stockOf(k);
        const recorded = await counts();
        const res = await t
          .api()
          [method](url(`${ROUTE[k]}/${idOf(k)}`))
          .send({ [FIELD[k]]: before + 7, reorderPoint: 4321 })
          .expect(400);
        expect(res.body).toEqual({
          message: 'Stock cannot be changed on the master record. Record a counted adjustment on the stock card.',
          code: 'STOCK_EDIT_REFUSED',
          fields: { [FIELD[k]]: 'Change stock with a counted adjustment on the stock card' },
        });
        // The whole update is refused: neither the stock nor the other field changed, no movement, no audit.
        const after = (
          await t
            .api()
            .get(url(`${ROUTE[k]}/${idOf(k)}`))
            .expect(200)
        ).body[KEY[k]];
        expect(after[FIELD[k]]).toBe(before);
        expect(after.reorderPoint).not.toBe(4321);
        expect(await counts()).toEqual(recorded);
        expect((await card(k)).item.reconciled).toBe(true);
      },
    );

    it.each(['raw', 'packaging', 'product'] as const)(
      '%s: the unchanged stock level is accepted with other changes',
      async (k) => {
        const before = await stockOf(k);
        const recorded = await counts();
        const reorderPoint = method === 'put' ? 111 : 222;
        const res = await t
          .api()
          [method](url(`${ROUTE[k]}/${idOf(k)}`))
          .send({ [FIELD[k]]: before, reorderPoint })
          .expect(200);
        expect(res.body[KEY[k]]).toMatchObject({ [FIELD[k]]: before, reorderPoint });
        expect((await counts()).movements).toBe(recorded.movements);
        expect((await counts()).adjustments).toBe(recorded.adjustments);
      },
    );
  });

  it('null is not a way to zero the stock', async () => {
    expect(await stockOf('raw')).toBeGreaterThan(0);
    await t
      .api()
      .put(url(`/rawmaterial/${p.resinId}`))
      .send({ currentStockLevel: null })
      .expect(400);
    expect(await stockOf('raw')).toBeGreaterThan(0);
  });

  it('a stale stock level echoed from an earlier read cannot undo a receipt', async () => {
    const stale = await stockOf('raw');
    await t
      .api()
      .post(url('/rawmaterialstock'))
      .send({
        rawMaterialId: 'RM-PET',
        batchNumber: 'A8-1',
        dateReceived: day(0),
        quantityReceived: 25,
        pricePerUnit: 100,
        stockLocation: 'Silo',
        supplierName: 'Resin Co',
      })
      .expect(201);
    await t
      .api()
      .put(url(`/rawmaterial/${p.resinId}`))
      .send({ currentStockLevel: stale, storageConditions: 'Dry' })
      .expect(400);
    expect(await stockOf('raw')).toBe(stale + 25);
    expect((await card('raw')).movements[0]).toMatchObject({ movementType: 'receipt', quantity: 25 });
  });

  it('concurrent receipts and stale master edits: every receipt counts, the ledger reconciles', async () => {
    const before = await stockOf('raw');
    const receipt = (i: number) =>
      t
        .api()
        .post(url('/rawmaterialstock'))
        .send({
          rawMaterialId: 'RM-PET',
          batchNumber: `A8-RACE-${i}`,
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
        .send({ currentStockLevel: before, storageConditions: `Dry ${i}` });
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => [receipt(i), edit(i)]).flat());
    // Receipts always succeed; an edit succeeds only if it ran before any receipt (its value was current).
    results.filter((_, i) => i % 2 === 0).forEach((r) => expect(r.status).toBe(201));
    results.filter((_, i) => i % 2 === 1).forEach((r) => expect([200, 400]).toContain(r.status));
    expect(await stockOf('raw')).toBe(before + 80);
    const reconciliation = (await t.api().get(url('/inventory/reconciliation')).expect(200)).body;
    expect(reconciliation.mismatches).toEqual([]);
  });

  it.each(['raw', 'packaging', 'product'] as const)(
    '%s: the stock card count is the controlled way to correct stock',
    async (k) => {
      const before = await stockOf(k);
      const counted = before - 3;
      const res = await t
        .api()
        .post(url('/inventory/adjustments'))
        .send({ itemType: k, itemId: idOf(k), countedQuantity: counted, reason: 'Monthly count, A8' })
        .expect(201);
      expect(res.body).toMatchObject({ change: -3, currentStock: counted });
      expect(await stockOf(k)).toBe(counted);
      const c = await card(k);
      expect(c.movements[0]).toMatchObject({
        movementType: 'adjustment',
        quantity: -3,
        balanceAfter: counted,
        reason: 'Monthly count, A8',
      });
      expect(c.item.reconciled).toBe(true);
      expect((await audits('inventory.stock_adjusted')).at(-1)).toMatchObject({
        from: before,
        to: counted,
        change: -3,
        reason: 'Monthly count, A8',
      });
    },
  );

  it('opening stock on create is unchanged: an opening movement', async () => {
    const res = await t
      .api()
      .post(url('/packaging-materials'))
      .send({
        rawMaterialName: 'Liner',
        rawMaterialCode: 'PK-LNR',
        category: 'Liner',
        purchaseUOM: 'Pieces',
        leadTime: 2,
        minimumOrderQuantity: 10,
        pricePerUnit: 2,
        currentStockLevel: 40,
      })
      .expect(201);
    const id = res.body.material._id as string;
    const c = (
      await t
        .api()
        .get(url(`/inventory/movements?itemType=packaging&itemId=${id}`))
        .expect(200)
    ).body;
    expect(c.movements).toEqual([expect.objectContaining({ movementType: 'opening', quantity: 40, balanceAfter: 40 })]);
  });

  it('products.edit alone no longer changes finished-goods stock', async () => {
    const role = await t.owner.role.create({ data: { companyId, name: 'Product engineer' } });
    await t.owner.rolePermission.createMany({
      data: ['products.view', 'products.edit'].map((permissionKey) => ({ roleId: role.id, permissionKey })),
    });
    await createUser(t, { email: 'engineer@plant.test', name: 'Engineer', companyId, roleId: role.id });
    const engineer = await signIn(t, 'engineer@plant.test');
    const before = await stockOf('product');
    const recorded = await counts();

    // Product edits still work for the role…
    await t
      .api(engineer)
      .put(url(`/product/${p.capId}`))
      .send({ reorderPoint: 333 })
      .expect(200);
    // …but not stock, neither on the master record nor on the stock card (needs inventory.edit).
    await t
      .api(engineer)
      .put(url(`/product/${p.capId}`))
      .send({ currentStock: before + 500 })
      .expect(400);
    await t
      .api(engineer)
      .post(url('/inventory/adjustments'))
      .send({ itemType: 'product', itemId: p.capId, countedQuantity: before + 500, reason: 'Not allowed' })
      .expect(403);
    expect(await stockOf('product')).toBe(before);
    expect(await counts()).toEqual(recorded);
  });

  it('tenant isolation: another company can neither edit nor count this stock', async () => {
    const other = await createCompany(t, { name: 'Other Plant' });
    const before = await stockOf('raw');
    await t
      .api(other.adminToken)
      .put(url(`/rawmaterial/${p.resinId}`))
      .send({ currentStockLevel: before })
      .expect(404);
    await t
      .api(other.adminToken)
      .post(url('/inventory/adjustments'))
      .send({ itemType: 'raw', itemId: p.resinId, countedQuantity: 1, reason: 'Cross-tenant' })
      .expect(404);
    expect(await stockOf('raw')).toBe(before);
  });
});
