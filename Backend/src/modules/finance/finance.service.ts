import { Injectable, Optional } from '@nestjs/common';
import { currentCompanyId } from '../../common/context/request-context';
import { BadRequestError, NotFoundError } from '../../common/errors/app-errors';
import { withUniqueGuard } from '../../common/errors/prisma-errors';
import { mergeDefined, type JsonObject } from '../../common/serialization/json';
import { addDays, DAY_MS, PERIOD_PATTERN, periodOf, periodRange, startOfDay } from '../../common/utils/dates';
import { round2, sumBy } from '../../common/utils/math';
import { PrismaService, type Tx } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { changedFields } from '../audit/changes';
import type { FinanceDto } from './finance.dto';
import { FINANCE_INCLUDE, financeToDraft, serializeFinance, validateFinance, type FinanceRow } from './finance.rules';
import { ACTIVE } from '../production/active-records';

const NATURAL = [{ createdAt: 'asc' as const }, { id: 'asc' as const }];

@Injectable()
export class FinanceService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly audit?: AuditService,
  ) {}

  /**
   * Audit a monthly finance change in the same transaction (A5): `created` and `deleted` keep the whole
   * record, `updated` the changed lines with their old and new values.
   */
  private async log(
    tx: Tx,
    what: 'created' | 'updated' | 'deleted',
    before: FinanceRow | null,
    after: FinanceRow | null,
  ): Promise<void> {
    const row = (after ?? before)!;
    const draft = (r: FinanceRow) => financeToDraft(r) as unknown as Record<string, unknown>;
    const detail =
      what === 'updated' ? { changes: changedFields(draft(before!), draft(after!)) } : { record: draft(row) };
    if (what === 'updated' && !Object.keys(detail.changes ?? {}).length) return;
    await this.audit?.record(
      {
        action: `finance.${what}`,
        entityType: 'Finance',
        entityId: row.id,
        companyId: currentCompanyId() ?? null,
        metadata: { period: row.period, ...detail },
      },
      tx,
    );
  }

  private async withPrevious(record: FinanceRow | null): Promise<JsonObject | null> {
    if (!record) return null;
    const previous = await this.prisma.finance.findFirst({
      where: { period: { lt: record.period } },
      include: FINANCE_INCLUDE,
      orderBy: { period: 'desc' },
    });
    return { ...serializeFinance(record), previous: previous ? serializeFinance(previous) : null };
  }

  private async write(tx: Tx, id: string | null, draft: FinanceDto): Promise<FinanceRow> {
    const { data, upcoming, reductions } = validateFinance(draft);
    return withUniqueGuard(data, async () => {
      const saved = id ? await tx.finance.update({ where: { id }, data }) : await tx.finance.create({ data });
      await tx.financeUpcomingPayment.deleteMany({ where: { financeId: saved.id } });
      await tx.financeCostReduction.deleteMany({ where: { financeId: saved.id } });
      if (upcoming.length)
        await tx.financeUpcomingPayment.createMany({ data: upcoming.map((x) => ({ ...x, financeId: saved.id })) });
      if (reductions.length)
        await tx.financeCostReduction.createMany({ data: reductions.map((x) => ({ ...x, financeId: saved.id })) });
      return tx.finance.findUniqueOrThrow({ where: { id: saved.id }, include: FINANCE_INCLUDE });
    });
  }

  /** GET /finance — newest period first (returned under both legacy keys). */
  async list(): Promise<JsonObject> {
    const records = (await this.prisma.finance.findMany({ include: FINANCE_INCLUDE, orderBy: { period: 'desc' } })).map(
      serializeFinance,
    );
    return { Finances: records, records };
  }

  /** GET /finance/latest — latest record with the previous period for comparisons. */
  async latest(): Promise<JsonObject> {
    const latest = await this.prisma.finance.findFirst({ include: FINANCE_INCLUDE, orderBy: { period: 'desc' } });
    return { record: await this.withPrevious(latest) };
  }

  async get(id: string): Promise<JsonObject> {
    const record = await this.prisma.finance.findUnique({ where: { id }, include: FINANCE_INCLUDE });
    if (!record) throw new NotFoundError('Finance record not found');
    return { Finance: serializeFinance(record), record: await this.withPrevious(record) };
  }

  /** POST /finance — creates, or updates the record of that period (one record per month). */
  async upsert(body: FinanceDto): Promise<{ created: boolean; body: JsonObject }> {
    if (!body?.period) throw new BadRequestError('Period is required');
    const { created, record } = await this.prisma.transaction(async (tx) => {
      const existing = await tx.finance.findFirst({ where: { period: body.period! }, include: FINANCE_INCLUDE });
      const draft = existing ? mergeDefined(financeToDraft(existing), body) : mergeDefined({}, body);
      const saved = await this.write(tx, existing?.id ?? null, draft);
      await this.log(tx, existing ? 'updated' : 'created', existing, saved);
      return { created: !existing, record: saved };
    });
    const json = serializeFinance(record);
    return {
      created,
      body: { message: `Finance for ${record.period} ${created ? 'saved' : 'updated'}`, Finance: json, record: json },
    };
  }

  async update(id: string, body: FinanceDto): Promise<JsonObject> {
    const record = await this.prisma.transaction(async (tx) => {
      const existing = await tx.finance.findUnique({ where: { id }, include: FINANCE_INCLUDE });
      if (!existing) throw new NotFoundError('Finance record not found');
      const saved = await this.write(tx, id, mergeDefined(financeToDraft(existing), body));
      await this.log(tx, 'updated', existing, saved);
      return saved;
    });
    const json = serializeFinance(record);
    return { message: 'Finance record updated', Finance: json, record: json };
  }

  async remove(id: string): Promise<JsonObject> {
    await this.prisma.transaction(async (tx) => {
      const existing = await tx.finance.findUnique({ where: { id }, include: FINANCE_INCLUDE });
      if (!existing) throw new NotFoundError('Finance record not found');
      await tx.finance.delete({ where: { id } });
      await this.log(tx, 'deleted', existing, null);
    });
    return { message: 'Finance record deleted' };
  }

  /**
   * Finished-goods inventory value (₹) as it stood at `date`, rebuilt from today's stock by undoing
   * every movement after that date (produced after, consumed as component after, delivered after),
   * valued at each product's current production cost.
   */
  async inventoryValueAt(date: Date): Promise<number> {
    const [products, laterProduction, laterInvoices] = await Promise.all([
      this.prisma.product.findMany({ orderBy: NATURAL }),
      this.prisma.productProduction.findMany({
        where: { productionDate: { gte: date }, ...ACTIVE },
        include: { components: { orderBy: { position: 'asc' } } },
        orderBy: NATURAL,
      }),
      this.prisma.invoice.findMany({
        where: { issueDate: { gte: date }, status: { not: 'CANCELLED' } },
        include: { items: { orderBy: { position: 'asc' } } },
        orderBy: NATURAL,
      }),
    ]);
    const stock = new Map(products.map((p) => [p.id, p.currentStock || 0]));
    for (const pp of laterProduction) {
      stock.set(pp.productId, (stock.get(pp.productId) ?? NaN) - (pp.goodUnitsProduced || 0));
      for (const c of pp.components)
        stock.set(c.componentProductId, (stock.get(c.componentProductId) || 0) + c.quantity);
    }
    for (const inv of laterInvoices)
      for (const it of inv.items) stock.set(it.productId, (stock.get(it.productId) || 0) + it.quantity);
    return round2(
      products.reduce((s, p) => s + Math.max(stock.get(p.id) as number, 0) * (p.totalProductionCost || 0), 0),
    );
  }

  /** GET /finance/suggest?period=YYYY-MM — values computed from orders, invoices, production and ledgers. */
  async suggest(periodParam?: string): Promise<JsonObject> {
    const period = periodParam || periodOf();
    if (!PERIOD_PATTERN.test(period)) throw new BadRequestError('Period must be YYYY-MM');
    const { start, end } = periodRange(period);
    const inPeriod = { gte: start, lt: end };

    const [invoices, productions, raws, packaging, sales, purchases, grns, previous] = await Promise.all([
      this.prisma.invoice.findMany({
        where: { issueDate: inPeriod, status: { not: 'CANCELLED' } },
        include: { items: { orderBy: { position: 'asc' } } },
        orderBy: NATURAL,
      }),
      this.prisma.productProduction.findMany({
        where: { productionDate: inPeriod, ...ACTIVE },
        include: { materials: { orderBy: { position: 'asc' } }, components: { orderBy: { position: 'asc' } } },
        orderBy: NATURAL,
      }),
      this.prisma.rawMaterial.findMany({ orderBy: NATURAL }),
      this.prisma.packagingMaterial.findMany({
        include: { productsUsedFor: { orderBy: { position: 'asc' } } },
        orderBy: NATURAL,
      }),
      this.prisma.salesLedger.findMany({
        include: { receivedPayments: { orderBy: { position: 'asc' } } },
        orderBy: NATURAL,
      }),
      this.prisma.purchaseLedger.findMany({
        include: { paidPayments: { orderBy: { position: 'asc' } } },
        orderBy: NATURAL,
      }),
      this.prisma.stockIntake.findMany({ where: { dateReceived: inPeriod }, orderBy: NATURAL }),
      this.prisma.finance.findFirst({ where: { period: { lt: period } }, orderBy: { period: 'desc' } }),
    ]);

    const priceOf = new Map(raws.map((r) => [r.rawMaterialCode, r.pricePerUnit]));
    const rawMaterialCost = sumBy(productions, (p) =>
      p.materials.reduce(
        (t, m) => (m.actualQuantity === null ? t : t + m.actualQuantity * (priceOf.get(m.materialCode) || 0)),
        0,
      ),
    );

    // Packaging consumed by deliveries invoiced this period (whole packages).
    let packagingCost = 0;
    for (const inv of invoices) {
      for (const item of inv.items) {
        for (const mat of packaging) {
          const map = mat.productsUsedFor.find((u) => u.productId === item.productId);
          if (map) packagingCost += Math.ceil(item.quantity / map.unitsPerPackage) * mat.pricePerUnit;
        }
      }
    }

    const inP = (d: Date | null | undefined) => !!d && d >= start && d < end;
    const today = startOfDay();
    // Net saleable output: good units produced minus units consumed as components (preforms blown into bottles).
    const produced = sumBy(productions, (p) => p.goodUnitsProduced || 0);
    const consumedAsComponents = sumBy(productions, (p) => sumBy(p.components, (c) => c.quantity));
    const now = new Date();
    const [openingInventoryValue, closingInventoryValue] = await Promise.all([
      this.inventoryValueAt(start),
      this.inventoryValueAt(end < now ? end : now),
    ]);

    return {
      period,
      suggestion: {
        totalRevenue: round2(sumBy(invoices, (i) => i.subtotal)),
        unitsSold: sumBy(invoices, (i) => sumBy(i.items, (x) => x.quantity)),
        totalProductionVolume: Math.max(produced - consumedAsComponents, 0),
        rawMaterialCost: round2(rawMaterialCost),
        packagingCost: round2(packagingCost),
        monthlyInflow: round2(
          sumBy(
            sales.flatMap((l) => l.receivedPayments).filter((p) => inP(p.date)),
            (p) => p.amount,
          ),
        ),
        monthlyOutflow: round2(
          sumBy(
            purchases.flatMap((l) => l.paidPayments).filter((p) => inP(p.date)),
            (p) => p.amount,
          ),
        ),
        openingInventoryValue,
        closingInventoryValue,
        leadTimeForMaterialProcurement: raws.length ? Math.round(sumBy(raws, (r) => r.leadTime || 0) / raws.length) : 0,
        upcomingPayments: purchases
          .filter(
            (l) => l.totalAmount - sumBy(l.paidPayments, (p) => p.amount) > 0.5 && l.dueDate <= addDays(today, 30),
          )
          .map((l) => ({
            name: `${l.supplierName} (${l.purchaseRef})`,
            amount: round2(l.totalAmount - sumBy(l.paidPayments, (p) => p.amount)),
            dueInDays: Math.max(Math.ceil((l.dueDate.getTime() - today.getTime()) / DAY_MS), 0),
          }))
          .sort((a, b) => a.dueInDays - b.dueInDays),
      },
      sources: {
        invoices: invoices.length,
        productionEntries: productions.length,
        stockIntakes: grns.length,
        purchasesValue: round2(sumBy(grns, (g) => g.grandTotal)),
        previousPeriod: previous?.period || null,
        grossUnitsProduced: produced,
        unitsConsumedAsComponents: consumedAsComponents,
      },
    };
  }
}
