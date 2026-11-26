import { createCompany, createTestApp, createUser, resetDatabase, signIn, url, type TestApp } from './app';
import { dayKey } from '../../src/common/utils/dates';
import { buildPlant, day, type Plant } from './fixtures';

/**
 * A11: the data-quality checks "Stock balance does not match the stock ledger" and "Stock movement recorded
 * more than once" read the stock movement ledger. The API cannot create these discrepancies (that is the
 * point of the ledger), so each one is made directly in the database with the owner connection, as a
 * defect or a manual database edit would.
 */
describe('Stock ledger data-quality checks (A11, e2e)', () => {
  let t: TestApp;
  let p: Plant;
  let companyId: string;
  type Issue = { id: string; count: number; checked: number; samples: string[] };

  const dataQuality = async (token?: string) =>
    (await t.api(token).get(url('/intelligence/data-quality?days=30')).expect(200)).body.issues as Issue[];
  const issue = async (id: string, token?: string) => (await dataQuality(token)).find((i) => i.id === id)!;
  const mismatchCodes = async (token?: string) =>
    ((await t.api(token).get(url('/inventory/reconciliation')).expect(200)).body.mismatches as Array<{ code: string }>)
      .map((m) => m.code)
      .sort();
  const post = async (path: string, body: object, key: string, token?: string) => {
    const res = await t.api(token).post(url(path)).send(body);
    if (res.status !== 201) throw new Error(`${path} → ${res.status} ${JSON.stringify(res.body)}`);
    return res.body[key]._id as string;
  };
  const material = (code: string, stock = 0, token?: string) =>
    post(
      '/rawmaterial',
      {
        rawMaterialName: `Material ${code}`,
        rawMaterialCode: code,
        category: 'Resin',
        purchaseUOM: 'Kg',
        leadTime: 3,
        minimumOrderQuantity: 10,
        pricePerUnit: 100,
        currentStockLevel: stock,
      },
      'rawMaterial',
      token,
    );
  const receive = (code: string, quantityReceived: number, batchNumber: string, token?: string) =>
    t
      .api(token)
      .post(url('/rawmaterialstock'))
      .send({
        rawMaterialId: code,
        batchNumber,
        dateReceived: day(0),
        quantityReceived,
        pricePerUnit: 100,
        stockLocation: 'Silo',
        supplierName: 'Resin Co',
      })
      .expect(201);

  beforeAll(async () => {
    t = await createTestApp();
    companyId = (await resetDatabase(t)).companyId;
    p = await buildPlant(t);
  });
  afterAll(() => t.close());

  it('a counted adjustment that lowers stock after a receipt is in order (the A11 false positive)', async () => {
    const id = await material('RM-A11');
    await receive('RM-A11', 50, 'A11-1');
    await t
      .api()
      .post(url('/inventory/adjustments'))
      .send({ itemType: 'raw', itemId: id, countedQuantity: 10, reason: 'Count: 40 Kg spilt' })
      .expect(201);
    const unreconciled = await issue('stock-unreconciled');
    expect(unreconciled).toMatchObject({ count: 0, samples: [] });
    expect(unreconciled.checked).toBeGreaterThan(0);
    expect(await issue('stock-ledger-duplicate')).toMatchObject({ count: 0, samples: [] });
    expect(await mismatchCodes()).toEqual([]);
  });

  it('checks every material, packaging item and product; zero stock without movements is in order', async () => {
    const counts = await t.owner.$queryRaw<Array<{ n: bigint }>>`
      SELECT (SELECT count(*) FROM raw_materials WHERE company_id = ${companyId})
           + (SELECT count(*) FROM packaging_materials WHERE company_id = ${companyId})
           + (SELECT count(*) FROM products WHERE company_id = ${companyId}) AS n`;
    expect((await issue('stock-unreconciled')).checked).toBe(Number(counts[0].n));
    // The bottle has no stock and no movement.
    const bottle = await t.owner.product.findUniqueOrThrow({ where: { id: p.bottleId } });
    expect(bottle.currentStock).toBe(0);
    expect(await t.owner.stockMovement.count({ where: { itemId: p.bottleId } })).toBe(0);
  });

  describe('with discrepancies made in the database', () => {
    let linerId: string;
    let dupId: string;
    let movementsBefore: number;

    beforeAll(async () => {
      // Missing entry: the resin balance raised by 50 without a movement.
      await t.owner
        .$executeRaw`UPDATE raw_materials SET current_stock_level = current_stock_level + 50 WHERE id = ${p.resinId}`;
      // Missing entry: stock on an item that has no movement at all.
      linerId = await material('RM-LNR');
      await t.owner.$executeRaw`UPDATE raw_materials SET current_stock_level = 40 WHERE id = ${linerId}`;
      // Duplicate effect: a GRN's receipt movement recorded twice (the balance moved once).
      dupId = await material('RM-DUP');
      await receive('RM-DUP', 30, 'DUP-1');
      await t.owner.$executeRaw`
        INSERT INTO stock_movements (company_id, item_type, item_id, item_code, item_name, movement_type, quantity,
                                     balance_after, unit_value, reference_type, reference_id, reference_number, reason,
                                     occurred_at, created_at)
        SELECT company_id, item_type, item_id, item_code, item_name, movement_type, quantity, balance_after, unit_value,
               reference_type, reference_id, reference_number, reason, occurred_at, created_at + interval '1 second'
          FROM stock_movements WHERE item_id = ${dupId} AND movement_type = 'receipt'`;
      // Zero balance while the ledger holds stock.
      await t.owner.$executeRaw`UPDATE products SET current_stock = 0 WHERE id = ${p.capId}`;
      movementsBefore = await t.owner.stockMovement.count({ where: { companyId } });
    });

    it('reports each item with the cause and the figures to look into', async () => {
      const resin = await t.owner.rawMaterial.findUniqueOrThrow({ where: { id: p.resinId } });
      const cap = await t.owner.stockMovement.aggregate({ where: { itemId: p.capId }, _sum: { quantity: true } });
      const grn = await t.owner.stockIntake.findFirstOrThrow({ where: { batchNumber: 'DUP-1' } });
      const r = await issue('stock-unreconciled');
      expect(r.count).toBe(4);
      // Fixed order: raw materials by code, then packaging, then products.
      expect(r.samples).toHaveLength(4);
      expect(r.samples[0]).toBe(
        `RM-DUP (raw material): stock 30 Kg, ledger 60 Kg (2 movements), difference -30 Kg — the movements do not add up to their recorded balance (one is missing, duplicated or has a wrong quantity; last: receipt ${grn.grnNumber} on ` +
          `${dayKey((await t.owner.stockMovement.findFirstOrThrow({ where: { itemId: dupId }, orderBy: { createdAt: 'desc' } })).createdAt)})`,
      );
      expect(r.samples[1]).toBe(
        'RM-LNR (raw material): stock 40 Kg but no stock movement — entered outside the ledger',
      );
      expect(r.samples[2]).toMatch(
        new RegExp(
          `^RM-PET \\(raw material\\): stock ${resin.currentStockLevel} Kg, ledger ${resin.currentStockLevel - 50} Kg \\(\\d+ movements\\), difference \\+50 Kg — changed without a movement after the last movement \\(`,
        ),
      );
      expect(r.samples[3]).toMatch(
        new RegExp(
          `^CAP \\(product\\): stock 0 units, ledger ${cap._sum.quantity} units .* difference -${cap._sum.quantity} units`,
        ),
      );
      // The same items as the inventory reconciliation.
      expect(await mismatchCodes()).toEqual(['CAP', 'RM-DUP', 'RM-LNR', 'RM-PET'].sort());
    });

    it('reports the duplicate effect with its document', async () => {
      const grn = await t.owner.stockIntake.findFirstOrThrow({ where: { batchNumber: 'DUP-1' } });
      expect(await issue('stock-ledger-duplicate')).toMatchObject({
        count: 1,
        samples: [`RM-DUP (raw material): receipt ${grn.grnNumber} recorded 2 times (total +60 Kg)`],
      });
    });

    it('a duplicate counted in both the balance and the ledger is still reported', async () => {
      await t.owner.$executeRaw`UPDATE raw_materials SET current_stock_level = 60 WHERE id = ${dupId}`;
      const r = await issue('stock-unreconciled');
      expect(r.samples.some((s) => s.startsWith('RM-DUP'))).toBe(false);
      expect((await issue('stock-ledger-duplicate')).count).toBe(1);
      await t.owner.$executeRaw`UPDATE raw_materials SET current_stock_level = 30 WHERE id = ${dupId}`;
    });

    it('reports several opening balances for one item', async () => {
      await t.owner.$executeRaw`
        INSERT INTO stock_movements (company_id, item_type, item_id, item_code, item_name, movement_type, quantity,
                                     balance_after, reason, occurred_at)
        VALUES (${companyId}, 'raw', ${linerId}, 'RM-LNR', 'Material RM-LNR', 'opening', 20, 20, 'test', now()),
               (${companyId}, 'raw', ${linerId}, 'RM-LNR', 'Material RM-LNR', 'opening', 20, 40, 'test', now())`;
      expect((await issue('stock-ledger-duplicate')).samples).toContain('RM-LNR (raw material): 2 opening balances');
      // The two openings make the liner's balance agree with its ledger (40 = 20 + 20).
      expect((await issue('stock-unreconciled')).samples.some((s) => s.startsWith('RM-LNR'))).toBe(false);
      movementsBefore += 2;
    });

    it('is deterministic and repairs nothing', async () => {
      const stock = () =>
        t.owner.$queryRaw<Array<{ id: string; s: number }>>`
          SELECT id, current_stock_level AS s FROM raw_materials WHERE company_id = ${companyId}
          UNION ALL SELECT id, current_stock FROM products WHERE company_id = ${companyId} ORDER BY id`;
      const before = await stock();
      const first = await dataQuality();
      const second = await dataQuality();
      expect(second).toEqual(first);
      expect(await stock()).toEqual(before);
      expect(await t.owner.stockMovement.count({ where: { companyId } })).toBe(movementsBefore);
    });

    it('tenant isolation: another company sees only its own items, and its discrepancies stay its own', async () => {
      const oursBefore = (await issue('stock-unreconciled')).count;
      const other = await createCompany(t, { name: 'Other Plant' });
      const otherId = await material('RM-OTHER', 5, other.adminToken);
      await t.owner.$executeRaw`UPDATE raw_materials SET current_stock_level = 9 WHERE id = ${otherId}`;

      const theirs = await issue('stock-unreconciled', other.adminToken);
      expect(theirs.checked).toBe(1);
      expect(theirs.samples).toEqual([
        expect.stringMatching(/^RM-OTHER \(raw material\): stock 9 Kg, ledger 5 Kg \(1 movements\), difference \+4 Kg/),
      ]);
      expect((await issue('stock-ledger-duplicate', other.adminToken)).count).toBe(0);
      expect(await mismatchCodes(other.adminToken)).toEqual(['RM-OTHER']);

      const ours = await issue('stock-unreconciled');
      expect(ours.count).toBe(oursBefore);
      expect(ours.samples.join('\n')).not.toMatch(/RM-OTHER/);
    });
  });

  it('is shown only to roles that can view inventory', async () => {
    const role = await t.owner.role.create({ data: { companyId, name: 'Production only' } });
    await t.owner.rolePermission.createMany({
      data: ['reports.view', 'production.view'].map((permissionKey) => ({ roleId: role.id, permissionKey })),
    });
    await createUser(t, { email: 'planner@plant.test', name: 'Planner', companyId, roleId: role.id });
    const ids = (await dataQuality(await signIn(t, 'planner@plant.test'))).map((i) => i.id);
    expect(ids).not.toContain('stock-unreconciled');
    expect(ids).not.toContain('stock-ledger-duplicate');
  });
});
