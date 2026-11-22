import { requestContext } from '../../common/context/request-context';
import { round4 } from '../../common/utils/math';
import type { Tx } from '../../database/prisma.service';
import type { StockItemType, StockMovementType } from '../../generated/prisma/client';

/**
 * Stock movement ledger (docs/BUSINESS_RULE_DECISIONS.md D6).
 *
 * Every operation that changes a stock balance records one movement per item, in the same transaction
 * as the balance change, with the balance after it. For every item: current balance = Σ quantity.
 * The table is append-only; a mistake is corrected with another movement, never by editing one.
 */
export interface MovementInput {
  itemType: StockItemType;
  itemId: string;
  itemCode: string;
  itemName: string;
  movementType: StockMovementType;
  /** Signed: + in, − out. */
  quantity: number;
  balanceAfter: number;
  unitValue?: number | null;
  referenceType?: string | null;
  referenceId?: string | null;
  referenceNumber?: string | null;
  reason?: string | null;
  /** Business date (receipt / production / delivery date). Defaults to now. */
  occurredAt?: Date | null;
}

/** Record movements inside the caller's transaction (zero quantities are skipped). */
export async function recordMovements(tx: Tx, rows: readonly MovementInput[]): Promise<void> {
  const real = rows.filter((r) => Math.abs(r.quantity) > 1e-9);
  if (!real.length) return;
  const ctx = requestContext();
  await tx.stockMovement.createMany({
    data: real.map((r) => ({
      itemType: r.itemType,
      itemId: r.itemId,
      itemCode: r.itemCode,
      itemName: r.itemName,
      movementType: r.movementType,
      quantity: round4(r.quantity),
      balanceAfter: round4(r.balanceAfter),
      unitValue: r.unitValue ?? null,
      referenceType: r.referenceType ?? null,
      referenceId: r.referenceId ?? null,
      referenceNumber: r.referenceNumber ?? null,
      reason: r.reason ?? null,
      occurredAt: r.occurredAt ?? new Date(),
      createdById: ctx?.userId ?? null,
      createdByEmail: ctx?.email ?? null,
    })),
  });
}

/** API labels for item and movement types. */
export const ITEM_TYPE_LABEL: Record<StockItemType, 'raw' | 'packaging' | 'product'> = {
  RAW_MATERIAL: 'raw',
  PACKAGING: 'packaging',
  PRODUCT: 'product',
};

export const MOVEMENT_LABEL: Record<StockMovementType, string> = {
  OPENING: 'Opening balance',
  RECEIPT: 'Goods received',
  PRODUCTION_ISSUE: 'Issued to production',
  PRODUCTION_OUTPUT: 'Produced',
  PRODUCTION_REVERSAL: 'Production reversed (entry deleted or corrected)',
  DELIVERY: 'Delivered',
  ADJUSTMENT: 'Adjustment',
};
