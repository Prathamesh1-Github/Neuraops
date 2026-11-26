import { createCompany, createTestApp, resetDatabase, url, type TestApp } from './app';
import { buildPlant, day, type Plant } from './fixtures';

/**
 * A5 (capability audit 2026-11-26): price, BOM, master-data, payment, receipt, finance and machine-entry
 * changes are audited in the same transaction, with the actor, the company, the record and the old and
 * new values; a refused change leaves no audit row; the audit log cannot be changed or deleted.
 */
describe('Audit trail of financial and master-data changes (A5)', () => {
  let t: TestApp;
  let p: Plant;
  let companyId: string;
  let adminEmail: string;

  type Row = {
    action: string;
    companyId: string | null;
    actorEmail: string | null;
    entityId: string | null;
    metadata: Record<string, unknown>;
  };
  const audits = async (action: string, entityId?: string): Promise<Row[]> =>
    (await t.owner.auditLog.findMany({
      where: { action, ...(entityId ? { entityId } : {}) },
      orderBy: { createdAt: 'asc' },
    })) as unknown as Row[];
  const one = async (action: string, entityId?: string): Promise<Row> => {
    const rows = await audits(action, entityId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ companyId, actorEmail: adminEmail });
    return rows[0];
  };

  beforeAll(async () => {
    t = await createTestApp();
    const tenant = await resetDatabase(t);
    companyId = tenant.companyId;
    adminEmail = tenant.adminEmail;
    p = await buildPlant(t);
  });
  afterAll(() => t.close());

  it('audits master records: creation, a price change with old and new values, and deletion', async () => {
    // buildPlant created the masters through the API.
    expect((await one('raw_material.created', p.resinId)).metadata).toMatchObject({
      code: 'RM-PET',
      name: 'PET resin',
      record: expect.objectContaining({ pricePerUnit: 100 }),
    });
    await t
      .api()
      .put(url(`/rawmaterial/${p.resinId}`))
      .send({ pricePerUnit: 112.5 })
      .expect(200);
    const price = await one('raw_material.updated', p.resinId);
    expect(price.metadata).toMatchObject({
      code: 'RM-PET',
      changes: { pricePerUnit: { from: 100, to: 112.5 } },
    });
    // Stock is not part of the master edit's audit (a stock change is a stock adjustment, audited as such).
    expect(Object.keys(price.metadata.changes as object)).not.toContain('currentStockLevel');

    // A save that changes nothing records nothing.
    await t
      .api()
      .put(url(`/rawmaterial/${p.resinId}`))
      .send({ pricePerUnit: 112.5 })
      .expect(200);
    expect(await audits('raw_material.updated', p.resinId)).toHaveLength(1);

    const supplier = (
      await t
        .api()
        .post(url('/suppliers'))
        .send({
          supplierName: 'Short-lived',
          contactPerson: 'S',
          phoneNumber: '7',
          email: 's@short.example',
          address: 'Z',
          gstNumber: 'G9',
          paymentTerms: 'Net 30',
        })
        .expect(201)
    ).body.supplier._id as string;
    await t
      .api()
      .delete(url(`/suppliers/${supplier}`))
      .expect(200);
    expect((await one('supplier.deleted', supplier)).metadata).toMatchObject({
      name: 'Short-lived',
      record: expect.objectContaining({ supplierName: 'Short-lived', gstNumber: 'G9' }),
    });
  });

  it('audits a BOM change and a selling-price change on a product', async () => {
    await t
      .api()
      .put(url(`/product/${p.capId}`))
      .send({ rawMaterials: [{ rawMaterialId: 'RM-HDPE', quantity: 0.0025 }], sellingPrice: 0.55 })
      .expect(200);
    const row = await one('product.updated', p.capId);
    const changes = row.metadata.changes as Record<string, { from: unknown; to: unknown }>;
    expect(changes.sellingPrice).toEqual({ from: 0.5, to: 0.55 });
    expect(JSON.stringify(changes.rawMaterials.from)).toContain('0.002');
    expect(JSON.stringify(changes.rawMaterials.to)).toContain('0.0025');
    expect(row.metadata).toMatchObject({ code: 'CAP', name: 'Cap' });
  });

  it('audits a goods receipt with the stock and last purchase price before and after', async () => {
    const res = await t
      .api()
      .post(url('/rawmaterialstock'))
      .send({
        materialType: 'raw',
        rawMaterialId: 'RM-PET',
        batchNumber: 'B-1',
        dateReceived: day(-1),
        quantityReceived: 400,
        pricePerUnit: 118,
        stockLocation: 'Store',
        supplierName: 'Resin Co',
      })
      .expect(201);
    expect((await one('grn.created', res.body.stockEntry._id)).metadata).toMatchObject({
      grnNumber: res.body.stockEntry.grnNumber,
      materialCode: 'RM-PET',
      supplierName: 'Resin Co',
      quantity: 400,
      pricePerUnit: 118,
      totalCost: 47200,
      stockBefore: 1000,
      stockAfter: 1400,
      lastPurchasePriceAfter: 118,
    });
  });

  it('audits an order, its delivery and invoice, and payments from the order and from the ledger', async () => {
    const created = await t
      .api()
      .post(url('/orders'))
      .send({
        customerId: p.customerId,
        productId: p.capId, // 10,000 caps in stock
        quantityOrdered: 5000,
        sellingPrice: 0.8,
        orderDate: day(0),
        deliveryDate: day(3),
      })
      .expect(201);
    const orderId = created.body.order._id as string;
    const orderNumber = created.body.order.orderNumber as string;
    expect((await one('order.created', orderId)).metadata).toMatchObject({
      orderNumber,
      quantityOrdered: 5000,
      sellingPrice: 0.8,
      totalOrderValue: 4720, // 5,000 × 0.80 + 18% GST
    });
    const delivered = await t
      .api()
      .put(url(`/orders/deliver/${orderId}`))
      .send({ quantityDelivered: 2000 })
      .expect(200);
    expect((await one('order.delivered', orderId)).metadata).toMatchObject({
      quantity: 2000,
      final: false,
      invoiceNumber: delivered.body.invoice.invoiceNumber,
      subtotal: 1600,
      tax: 288,
      invoiceTotal: 1888,
    });

    // A payment above what is pending is refused and leaves no audit row.
    await t
      .api()
      .post(url(`/orders/${orderId}/payments`))
      .send({ amount: 99999, mode: 'UPI' })
      .expect(400);
    expect(await audits('order.payment_recorded', orderId)).toHaveLength(0);

    await t
      .api()
      .post(url(`/orders/${orderId}/payments`))
      .send({ amount: 1000, mode: 'UPI', transactionId: 'UTR-1' })
      .expect(201);
    const ledgerId = created.body.order.salesLedger as string;
    await t
      .api()
      .put(url(`/financial/sales-ledger/${ledgerId}`))
      .send({ amount: 500, mode: 'NEFT' })
      .expect(200);
    const payments = await audits('order.payment_recorded', orderId);
    expect(payments.map((r) => r.metadata)).toEqual([
      expect.objectContaining({ orderNumber, amount: 1000, mode: 'UPI', pendingBefore: 4720, pendingAfter: 3720 }),
      expect.objectContaining({ orderNumber, amount: 500, mode: 'NEFT', pendingBefore: 3720, pendingAfter: 3220 }),
    ]);
    expect(payments.every((r) => r.actorEmail === adminEmail && r.companyId === companyId)).toBe(true);
  });

  it('audits supplier payments and manual payables', async () => {
    const ledgers = (await t.api().get(url('/financial/purchase-ledger')).expect(200)).body.ledgers as Array<{
      _id: string;
      balance: number;
    }>;
    const ledger = ledgers[0];
    await t
      .api()
      .put(url(`/financial/purchase-ledger/${ledger._id}`))
      .send({ amount: 1000, mode: 'NEFT' })
      .expect(200);
    expect((await one('purchase_ledger.payment_recorded', ledger._id)).metadata).toMatchObject({
      amount: 1000,
      balanceBefore: ledger.balance,
      balanceAfter: ledger.balance - 1000,
    });
    const manual = await t
      .api()
      .post(url('/financial/purchase-ledger'))
      .send({ purchaseRef: 'SRV-9', supplier: { name: 'Electrician' }, totalAmount: 750, dueDate: day(10) })
      .expect(201);
    expect((await one('purchase_ledger.created', manual.body.ledger._id)).metadata).toMatchObject({
      purchaseRef: 'SRV-9',
      supplierName: 'Electrician',
      totalAmount: 750,
      paid: 0,
    });
  });

  it('audits monthly finance: created, changed lines with old and new values, deleted', async () => {
    const created = await t
      .api()
      .post(url('/finance'))
      .send({
        period: '2026-02',
        rawMaterialCost: 1000,
        totalRevenue: 5000,
        totalProductionVolume: 100,
        unitsSold: 100,
      })
      .expect(201);
    const id = created.body.record._id as string;
    expect((await one('finance.created', id)).metadata).toMatchObject({
      period: '2026-02',
      record: expect.objectContaining({ rawMaterialCost: 1000, totalRevenue: 5000 }),
    });
    await t.api().post(url('/finance')).send({ period: '2026-02', laborCost: 650 }).expect(200);
    expect((await one('finance.updated', id)).metadata).toMatchObject({
      period: '2026-02',
      changes: { laborCost: { from: 0, to: 650 } },
    });
    await t
      .api()
      .delete(url(`/finance/${id}`))
      .expect(200);
    expect((await one('finance.deleted', id)).metadata).toMatchObject({
      period: '2026-02',
      record: expect.objectContaining({ laborCost: 650 }),
    });
  });

  it('audits an edit of a daily machine entry with the changed fields and the OEE before and after', async () => {
    const entry = await t
      .api()
      .post(url('/production'))
      .send({
        machineId: 'IMM-1',
        productId: p.preformId,
        productionDate: day(-2, 9),
        shift: 'Day',
        availableMachineTime: 720,
        plannedProductionTime: 600,
        totalDowntime: 60,
        changeoverTime: 0,
        idealCycleTime: 0.25,
        totalUnitsProduced: 100000,
        scrapUnits: 1000,
      })
      .expect(201);
    const id = entry.body.productionData._id as string;
    await t
      .api()
      .put(url(`/production/${id}`))
      .send({ totalDowntime: 120, scrapUnits: 5000 })
      .expect(200);
    const row = await one('production.machine_entry_updated', id);
    expect(row.metadata).toMatchObject({
      machineId: 'IMM-1',
      shift: 'Day',
      changes: { totalDowntime: { from: 60, to: 120 }, scrapUnits: { from: 1000, to: 5000 } },
    });
    // Availability × performance = ideal time ÷ planned time = 25,000 s ÷ 36,000 s whatever the downtime
    // (performance is not capped here), so OEE moves with quality only: 0.6944 × 0.99 → 0.6944 × 0.95.
    expect(row.metadata.oee).toEqual({ before: 68.75, after: 65.97 });
  });

  it('keeps the audit log append-only, even for the database owner, and separate per company', async () => {
    const [anyRow] = await t.owner.auditLog.findMany({ take: 1 });
    await expect(
      t.owner.$executeRaw`UPDATE audit_logs SET action = 'tampered' WHERE id = ${anyRow.id}`,
    ).rejects.toThrow(/append-only/);
    await expect(t.owner.$executeRaw`DELETE FROM audit_logs WHERE id = ${anyRow.id}`).rejects.toThrow(/append-only/);
    // The API's role cannot empty the table either (no TRUNCATE privilege).
    await expect(
      t.prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('SET LOCAL ROLE neuraops_app');
        await tx.$executeRawUnsafe('TRUNCATE audit_logs');
      }),
    ).rejects.toThrow(/permission denied/i);
    expect(await t.owner.auditLog.count({ where: { action: 'tampered' } })).toBe(0);

    // Another company sees none of these events in its own audit log.
    const other = await createCompany(t, { name: 'Other Plant' });
    const res = await t.api(other.adminToken).get(url('/company/audit-logs?pageSize=100')).expect(200);
    const actions = (res.body.items as Array<{ action: string; companyId: string }>).map((e) => e.action);
    for (const a of ['raw_material.updated', 'grn.created', 'order.payment_recorded', 'finance.updated'])
      expect(actions).not.toContain(a);
    expect((res.body.items as Array<{ companyId: string }>).every((e) => e.companyId === other.companyId)).toBe(true);
  });
});
