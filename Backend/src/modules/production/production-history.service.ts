import { Injectable } from '@nestjs/common';
import { currentCompanyId } from '../../common/context/request-context';
import { Shifts } from '../../common/enums';
import { dayKey } from '../../common/utils/dates';
import { advisoryLock } from '../../database/locks';
import { PrismaService, type Db, type Tx } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { ACTIVE } from './active-records';
import { matchHistory, REASON_LABELS, type MachineRow, type ProductRow } from './history-link';

/** Most unmatched rows returned for review in one response (counts always cover everything). */
const REVIEW_LIMIT = 500;

/**
 * D8 slice 1: review and link historical production. Linking is done only by the command-line tool after
 * a backup and a dry run (owner instruction); the API only reviews.
 */
@Injectable()
export class ProductionHistoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit?: AuditService,
  ) {}

  /** Every record in force, as the linker sees them (also the pilot readiness check, D8 slice 7). */
  async rows(db: Db): Promise<{ machines: MachineRow[]; products: ProductRow[] }> {
    const [ms, ps] = await Promise.all([
      // Only records in force are linked; a corrected original is already linked and kept as history.
      db.production.findMany({
        where: ACTIVE,
        select: {
          id: true,
          productionDate: true,
          shift: true,
          machineId: true,
          productId: true,
          totalUnitsProduced: true,
          scrapUnits: true,
          reworkUnits: true,
          productEntry: { select: { id: true } },
        },
      }),
      db.productProduction.findMany({
        where: ACTIVE,
        select: {
          id: true,
          productionDate: true,
          shift: true,
          machineId: true,
          productId: true,
          totalUnitsProduced: true,
          scrapUnits: true,
          reworkUnits: true,
          productionId: true,
        },
      }),
    ]);
    return {
      machines: ms.map((m) => ({
        id: m.id,
        day: dayKey(m.productionDate),
        shift: m.shift,
        machine: m.machineId,
        productId: m.productId,
        total: m.totalUnitsProduced,
        scrap: m.scrapUnits,
        rework: m.reworkUnits,
        linked: !!m.productEntry,
      })),
      products: ps.map((p) => ({
        id: p.id,
        day: dayKey(p.productionDate),
        shift: p.shift,
        machine: p.machineId,
        productId: p.productId,
        total: p.totalUnitsProduced,
        scrap: p.scrapUnits,
        rework: p.reworkUnits,
        productionId: p.productionId,
      })),
    };
  }

  /** GET /production/history-links — what is linked, what would be linked, what needs review. */
  async review() {
    const { machines, products } = await this.rows(this.prisma);
    const r = matchHistory(machines, products);
    const productNames = new Map(
      (await this.prisma.product.findMany({ select: { id: true, productId: true, productName: true } })).map((p) => [
        p.id,
        `${p.productId} · ${p.productName}`,
      ]),
    );
    return {
      machineEntries: r.machineEntries,
      productEntries: r.productEntries,
      linked: r.alreadyLinked,
      linkable: r.links.length,
      unmatched: r.unmatched.length,
      byReason: Object.entries(r.byReason)
        .filter(([, n]) => n > 0)
        .map(([reason, count]) => ({ reason, label: REASON_LABELS[reason as keyof typeof REASON_LABELS], count })),
      items: r.unmatched.slice(0, REVIEW_LIMIT).map((u) => ({
        ...u,
        shift: Shifts.toApi(u.shift as never) ?? u.shift,
        product: u.productId ? (productNames.get(u.productId) ?? 'Deleted product') : null,
        reasonLabel: REASON_LABELS[u.reason],
      })),
      truncated: r.unmatched.length > REVIEW_LIMIT,
      rule: 'A product entry is linked to a machine entry only when exactly one of each exists for the same day, shift, product and machine and their total, scrap and rework units are equal. Nothing is merged, recalculated or changed; everything else is listed here for review.',
    };
  }

  /**
   * Link every exact match of the current company (tool only; run after a backup and a dry run).
   * Serialised per company; the database trigger re-checks each link.
   */
  async applyLinks(tx: Tx): Promise<{ linked: number; unmatched: number }> {
    await advisoryLock(tx, `production-history-link:${currentCompanyId()}`);
    const { machines, products } = await this.rows(tx);
    const r = matchHistory(machines, products);
    for (const l of r.links)
      await tx.productProduction.update({ where: { id: l.productEntryId }, data: { productionId: l.productionId } });
    if (r.links.length)
      await this.audit?.record(
        {
          action: 'production.history_linked',
          entityType: 'ProductProduction',
          entityId: null,
          companyId: currentCompanyId() ?? null,
          metadata: { linked: r.links.length, unmatched: r.unmatched.length, rule: 'exact one-to-one (D8)' },
        },
        tx,
      );
    return { linked: r.links.length, unmatched: r.unmatched.length };
  }
}
