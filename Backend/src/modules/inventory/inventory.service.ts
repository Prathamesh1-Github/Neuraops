import { Injectable } from '@nestjs/common';
import { currentCompanyId } from '../../common/context/request-context';
import { Uoms } from '../../common/enums';
import { BadRequestError, NotFoundError, ValidationFailedError } from '../../common/errors/app-errors';
import type { JsonObject } from '../../common/serialization/json';
import { round4 } from '../../common/utils/math';
import { lockPackagingMaterials, lockProducts, lockRawMaterials } from '../../database/locks';
import { PrismaService, type Tx } from '../../database/prisma.service';
import type { Prisma, StockItemType, StockMovement } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { dateRange } from '../production/production.rules';
import type { ItemTypeParam, MovementQueryDto, StockAdjustmentDto } from './inventory.dto';
import { ITEM_TYPE_LABEL, MOVEMENT_LABEL, recordMovements } from './stock-ledger';

const TYPE_OF: Record<ItemTypeParam, StockItemType> = {
  raw: 'RAW_MATERIAL',
  packaging: 'PACKAGING',
  product: 'PRODUCT',
};

interface StockItem {
  type: StockItemType;
  id: string;
  code: string;
  name: string;
  uom: string;
  balance: number;
  unitValue: number;
}

const serializeMovement = (m: StockMovement): JsonObject => ({
  _id: m.id,
  itemType: ITEM_TYPE_LABEL[m.itemType],
  itemId: m.itemId,
  itemCode: m.itemCode,
  itemName: m.itemName,
  movementType: m.movementType.toLowerCase(),
  label: MOVEMENT_LABEL[m.movementType],
  quantity: m.quantity,
  balanceAfter: m.balanceAfter,
  unitValue: m.unitValue,
  referenceType: m.referenceType,
  referenceId: m.referenceId,
  referenceNumber: m.referenceNumber,
  reason: m.reason,
  occurredAt: m.occurredAt,
  createdAt: m.createdAt,
  createdByEmail: m.createdByEmail,
});

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async item(db: Tx | PrismaService, type: StockItemType, id: string): Promise<StockItem | null> {
    if (type === 'PRODUCT') {
      const p = await db.product.findUnique({ where: { id } });
      return p
        ? {
            type,
            id: p.id,
            code: p.productId,
            name: p.productName,
            uom: 'Pieces',
            balance: p.currentStock,
            unitValue: p.totalProductionCost,
          }
        : null;
    }
    const m =
      type === 'RAW_MATERIAL'
        ? await db.rawMaterial.findUnique({ where: { id } })
        : await db.packagingMaterial.findUnique({ where: { id } });
    return m
      ? {
          type,
          id: m.id,
          code: m.rawMaterialCode,
          name: m.rawMaterialName,
          uom: Uoms.toApi(m.purchaseUOM),
          balance: m.currentStockLevel,
          unitValue: m.pricePerUnit,
        }
      : null;
  }

  /** GET /inventory/movements — one item's stock card (itemType + itemId), or the latest movements. */
  async movements(q: MovementQueryDto): Promise<JsonObject> {
    if (!!q.itemType !== !!q.itemId) throw new BadRequestError('Give both itemType and itemId, or neither');
    const limit = Math.min(Math.max(parseInt(q.limit ?? '', 10) || 300, 1), 1000);
    const where: Prisma.StockMovementWhereInput = {
      ...(q.itemType && q.itemId ? { itemType: TYPE_OF[q.itemType], itemId: q.itemId.toLowerCase() } : {}),
      occurredAt: dateRange(q.from, q.to, 'occurredAt'),
    };
    const rows = await this.prisma.stockMovement.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
    });
    const body: JsonObject = { movements: rows.map(serializeMovement) };
    if (q.itemType && q.itemId) {
      const item = await this.item(this.prisma, TYPE_OF[q.itemType], q.itemId.toLowerCase());
      if (!item) throw new NotFoundError('Item not found');
      const sum = await this.prisma.stockMovement.aggregate({
        where: { itemType: item.type, itemId: item.id },
        _sum: { quantity: true },
      });
      const ledgerBalance = round4(sum._sum.quantity ?? 0);
      body.item = {
        type: ITEM_TYPE_LABEL[item.type],
        _id: item.id,
        code: item.code,
        name: item.name,
        uom: item.uom,
        currentStock: item.balance,
        ledgerBalance,
        reconciled: Math.abs(ledgerBalance - item.balance) < 1e-6,
        stockValue: Math.round(item.balance * item.unitValue * 100) / 100,
      };
    }
    return body;
  }

  /** GET /inventory/reconciliation — every item's balance against the sum of its movements. */
  async reconciliation(): Promise<JsonObject> {
    const [raws, packaging, products, sums] = await Promise.all([
      this.prisma.rawMaterial.findMany({ orderBy: { rawMaterialCode: 'asc' } }),
      this.prisma.packagingMaterial.findMany({ orderBy: { rawMaterialCode: 'asc' } }),
      this.prisma.product.findMany({ orderBy: { productId: 'asc' } }),
      this.prisma.stockMovement.groupBy({ by: ['itemType', 'itemId'], _sum: { quantity: true } }),
    ]);
    const ledger = new Map(sums.map((s) => [`${s.itemType}:${s.itemId}`, s._sum.quantity ?? 0]));
    const items = [
      ...raws.map((m) => ({
        type: 'RAW_MATERIAL' as const,
        id: m.id,
        code: m.rawMaterialCode,
        name: m.rawMaterialName,
        balance: m.currentStockLevel,
      })),
      ...packaging.map((m) => ({
        type: 'PACKAGING' as const,
        id: m.id,
        code: m.rawMaterialCode,
        name: m.rawMaterialName,
        balance: m.currentStockLevel,
      })),
      ...products.map((p) => ({
        type: 'PRODUCT' as const,
        id: p.id,
        code: p.productId,
        name: p.productName,
        balance: p.currentStock,
      })),
    ].map((i) => {
      const ledgerBalance = round4(ledger.get(`${i.type}:${i.id}`) ?? 0);
      return {
        type: ITEM_TYPE_LABEL[i.type],
        _id: i.id,
        code: i.code,
        name: i.name,
        balance: i.balance,
        ledgerBalance,
        difference: round4(i.balance - ledgerBalance),
      };
    });
    const mismatches = items.filter((i) => Math.abs(i.difference) >= 1e-6);
    return { items: items.length, reconciled: items.length - mismatches.length, mismatches };
  }

  /**
   * POST /inventory/adjustments — record a physical count. The counted quantity becomes the balance,
   * the difference is an ADJUSTMENT movement with the reason, and the change is audited.
   */
  async adjust(dto: StockAdjustmentDto): Promise<JsonObject> {
    const fields: Record<string, string> = {};
    if (!dto.itemType) fields.itemType = 'Choose raw, packaging or product';
    if (!dto.itemId) fields.itemId = 'Item is required';
    const counted = dto.countedQuantity;
    if (counted === null || counted === undefined) fields.countedQuantity = 'Counted quantity is required';
    else if (counted < 0) fields.countedQuantity = 'Cannot be negative';
    else if (dto.itemType === 'product' && !Number.isInteger(counted))
      fields.countedQuantity = 'Products are counted in whole units';
    const reason = (dto.reason ?? '').trim();
    if (reason.length < 3) fields.reason = 'Say why the stock differs (at least 3 characters)';
    if (Object.keys(fields).length) throw new ValidationFailedError(fields);
    const type = TYPE_OF[dto.itemType!];
    const id = dto.itemId!.toLowerCase();

    const result = await this.prisma.transaction(async (tx) => {
      if (type === 'PRODUCT') await lockProducts(tx, [id]);
      else if (type === 'RAW_MATERIAL') await lockRawMaterials(tx, [id]);
      else await lockPackagingMaterials(tx, [id]);
      const item = await this.item(tx, type, id);
      if (!item) throw new NotFoundError('Item not found');
      const change = round4(counted! - item.balance);
      if (Math.abs(change) < 1e-9) return { item, change: 0 };
      if (type === 'PRODUCT') await tx.product.update({ where: { id }, data: { currentStock: counted! } });
      else if (type === 'RAW_MATERIAL')
        await tx.rawMaterial.update({ where: { id }, data: { currentStockLevel: counted! } });
      else await tx.packagingMaterial.update({ where: { id }, data: { currentStockLevel: counted! } });
      await recordMovements(tx, [
        {
          itemType: type,
          itemId: id,
          itemCode: item.code,
          itemName: item.name,
          movementType: 'ADJUSTMENT',
          quantity: change,
          balanceAfter: counted!,
          unitValue: item.unitValue,
          referenceType: 'StockCount',
          reason,
        },
      ]);
      await this.audit.record(
        {
          action: 'inventory.stock_adjusted',
          entityType: type === 'PRODUCT' ? 'Product' : type === 'RAW_MATERIAL' ? 'RawMaterial' : 'PackagingMaterial',
          entityId: id,
          companyId: currentCompanyId() ?? null,
          metadata: { code: item.code, name: item.name, from: item.balance, to: counted, change, reason },
        },
        tx,
      );
      return { item, change };
    });
    const { item, change } = result;
    return {
      message: change
        ? `${item.name}: stock set to ${counted} ${item.uom} (${change > 0 ? '+' : ''}${change})`
        : `${item.name}: the count matches the stock — nothing to adjust`,
      change,
      currentStock: counted,
    };
  }
}
