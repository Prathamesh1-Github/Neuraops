import type { PrismaService, Tx } from '../../database/prisma.service';
import { ACTIVE } from '../production/active-records';
import type { RunQuantities } from './production-order.rules';

export type OrderTotals = RunQuantities & { runs: number };

const ZERO: OrderTotals = { total: 0, scrap: 0, rework: 0, good: 0, runs: 0 };
export const zeroTotals = (): OrderTotals => ({ ...ZERO });

/**
 * Totals of the active runs of each order, from their stock records (the units that moved stock). Superseded
 * records are left out (`ACTIVE`): a correction's replacement carries the same order, so a corrected run counts
 * once, with its corrected figures. The only place order quantities are read from the database.
 */
export async function orderRunTotals(
  db: Tx | PrismaService,
  orderIds: readonly string[],
): Promise<Map<string, OrderTotals>> {
  const ids = [...new Set(orderIds)];
  const out = new Map<string, OrderTotals>(ids.map((id) => [id, zeroTotals()]));
  if (!ids.length) return out;
  const rows = await db.productProduction.groupBy({
    by: ['productionOrderId'],
    where: { productionOrderId: { in: ids }, ...ACTIVE },
    _sum: { totalUnitsProduced: true, scrapUnits: true, reworkUnits: true, goodUnitsProduced: true },
    _count: { _all: true },
  });
  for (const r of rows) {
    if (!r.productionOrderId) continue;
    out.set(r.productionOrderId, {
      total: r._sum.totalUnitsProduced ?? 0,
      scrap: r._sum.scrapUnits ?? 0,
      rework: r._sum.reworkUnits ?? 0,
      good: r._sum.goodUnitsProduced ?? 0,
      runs: r._count._all,
    });
  }
  return out;
}
