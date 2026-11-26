import { dayKey } from '../../common/utils/dates';
import { round4 } from '../../common/utils/math';

/**
 * Stock balance ↔ stock movement ledger reconciliation (A11). Pure functions over facts loaded once per
 * request (tenant-scoped by PrismaService), so the rules are unit-tested without a database.
 *
 * The ledger's invariant (docs/BUSINESS_RULE_DECISIONS.md D6): for every item, the stored balance equals
 * the sum of its movements. Two kinds of discrepancy are reported, never repaired:
 * - **balance**: the stored balance differs from the sum of the movements (stock changed without a
 *   movement, a movement missing or recorded with a wrong quantity). Same tolerance as
 *   `GET /inventory/reconciliation`.
 * - **duplicate effect**: the same document moved the same item the same way more than once, or an item
 *   has several opening balances. This is reported even when the balance agrees with the ledger, because
 *   both may then count the document twice.
 *
 * Output order is fixed (item type, code, id; then movement type and reference), so the same data always
 * gives the same report.
 */

export type LedgerItemType = 'raw' | 'packaging' | 'product';

export const LEDGER_TOLERANCE = 1e-6;
const TYPE_ORDER: Record<LedgerItemType, number> = { raw: 0, packaging: 1, product: 2 };
const TYPE_LABEL: Record<LedgerItemType, string> = {
  raw: 'raw material',
  packaging: 'packaging',
  product: 'product',
};

export interface LedgerItem {
  type: LedgerItemType;
  id: string;
  code: string;
  uom: string;
  /** Stored balance (`current_stock_level` / `current_stock`). */
  balance: number;
}

/** Per item: number of movements, their signed sum and how many are opening balances. */
export interface LedgerTotals {
  type: LedgerItemType;
  id: string;
  movements: number;
  sum: number;
  openings: number;
}

/** The item's latest movement (created last; ties by id), loaded for items whose balance differs. */
export interface LedgerLast {
  type: LedgerItemType;
  id: string;
  at: Date;
  /** Movement type as stored, e.g. `RECEIPT`. */
  movementType: string;
  reference: string | null;
  balanceAfter: number;
}

/** Movements of one item with the same type and the same document reference, recorded more than once. */
export interface LedgerDuplicate {
  type: LedgerItemType;
  id: string;
  movementType: string;
  referenceType: string | null;
  referenceId: string | null;
  referenceNumber: string | null;
  times: number;
  /** Signed sum of the group's quantities. */
  quantity: number;
}

export interface StockLedgerFacts {
  totals: LedgerTotals[];
  last: LedgerLast[];
  duplicates: LedgerDuplicate[];
}

export type BalanceCause =
  /** A balance with no movement at all: stock entered outside the ledger. */
  | 'no_movements'
  /** The last movement's recorded balance equals the ledger sum: the balance changed afterwards without a movement. */
  | 'changed_after_last_movement'
  /** The last movement's recorded balance equals the stored balance, but the quantities do not add up to it. */
  | 'movements_do_not_add_up'
  /** None of the above (or the last movement was not loaded). */
  | 'unexplained';

export interface BalanceDiscrepancy {
  item: LedgerItem;
  ledger: number;
  movements: number;
  /** Stored balance − ledger sum. */
  difference: number;
  cause: BalanceCause;
  last: LedgerLast | null;
}

export interface DuplicateEffect {
  item: LedgerItem;
  kind: 'same_reference' | 'several_openings';
  movementType: string;
  reference: string | null;
  times: number;
  quantity: number;
}

const key = (type: LedgerItemType, id: string) => `${type}:${id}`;
const close = (a: number, b: number) => Math.abs(a - b) < LEDGER_TOLERANCE;
const byItem = (a: LedgerItem, z: LedgerItem) =>
  TYPE_ORDER[a.type] - TYPE_ORDER[z.type] || cmp(a.code, z.code) || cmp(a.id, z.id);
const cmp = (a: string, z: string) => (a < z ? -1 : a > z ? 1 : 0);

/** Ledger sum per item, rounded as the balances are (4 decimals). */
export function ledgerSums(totals: readonly LedgerTotals[]): Map<string, LedgerTotals> {
  return new Map(totals.map((t) => [key(t.type, t.id), { ...t, sum: round4(t.sum) }]));
}

/** Items whose stored balance differs from the sum of their movements (zero balance + no movement is fine). */
export function balanceDiscrepancies(
  items: readonly LedgerItem[],
  facts: Pick<StockLedgerFacts, 'totals' | 'last'>,
): BalanceDiscrepancy[] {
  const totals = ledgerSums(facts.totals);
  const last = new Map(facts.last.map((l) => [key(l.type, l.id), l]));
  const out: BalanceDiscrepancy[] = [];
  for (const item of [...items].sort(byItem)) {
    const t = totals.get(key(item.type, item.id));
    const ledger = t?.sum ?? 0;
    const difference = round4(item.balance - ledger);
    if (Math.abs(difference) < LEDGER_TOLERANCE) continue;
    const movements = t?.movements ?? 0;
    const l = last.get(key(item.type, item.id)) ?? null;
    const cause: BalanceCause = !movements
      ? 'no_movements'
      : l && close(l.balanceAfter, ledger)
        ? 'changed_after_last_movement'
        : l && close(l.balanceAfter, item.balance)
          ? 'movements_do_not_add_up'
          : 'unexplained';
    out.push({ item, ledger, movements, difference, cause, last: l });
  }
  return out;
}

/** Documents that moved the same item the same way more than once, and items with several opening balances. */
export function duplicateEffects(
  items: readonly LedgerItem[],
  facts: Pick<StockLedgerFacts, 'totals' | 'duplicates'>,
): DuplicateEffect[] {
  const known = new Map(items.map((i) => [key(i.type, i.id), i]));
  const out: DuplicateEffect[] = [];
  for (const d of facts.duplicates) {
    const item = known.get(key(d.type, d.id));
    if (!item || d.times < 2) continue;
    out.push({
      item,
      kind: 'same_reference',
      movementType: d.movementType,
      reference: d.referenceNumber ?? (d.referenceType ? `${d.referenceType} ${d.referenceId ?? ''}`.trim() : null),
      times: d.times,
      quantity: round4(d.quantity),
    });
  }
  for (const t of facts.totals) {
    const item = known.get(key(t.type, t.id));
    if (item && t.openings > 1)
      out.push({
        item,
        kind: 'several_openings',
        movementType: 'OPENING',
        reference: null,
        times: t.openings,
        quantity: 0,
      });
  }
  return out.sort(
    (a, z) =>
      byItem(a.item, z.item) ||
      cmp(a.movementType, z.movementType) ||
      cmp(a.reference ?? '', z.reference ?? '') ||
      a.times - z.times,
  );
}

const num = (n: number) => String(round4(n));
const signed = (n: number) => (n > 0 ? `+${num(n)}` : num(n));
const movementLabel = (t: string) => t.toLowerCase().replace(/_/g, ' ');
const itemLabel = (i: LedgerItem) => `${i.code} (${TYPE_LABEL[i.type]})`;

/** One line per discrepancy, for data-quality samples. */
export function describeBalance(d: BalanceDiscrepancy): string {
  const u = d.item.uom;
  if (d.cause === 'no_movements')
    return `${itemLabel(d.item)}: stock ${num(d.item.balance)} ${u} but no stock movement — entered outside the ledger`;
  const head = `${itemLabel(d.item)}: stock ${num(d.item.balance)} ${u}, ledger ${num(d.ledger)} ${u} (${d.movements} movements), difference ${signed(d.difference)} ${u}`;
  const last = d.last
    ? `${movementLabel(d.last.movementType)}${d.last.reference ? ` ${d.last.reference}` : ''} on ${dayKey(d.last.at)}`
    : '';
  if (d.cause === 'changed_after_last_movement')
    return `${head} — changed without a movement after the last movement (${last})`;
  if (d.cause === 'movements_do_not_add_up')
    return `${head} — the movements do not add up to their recorded balance (one is missing, duplicated or has a wrong quantity; last: ${last})`;
  return last ? `${head} — last movement: ${last}` : head;
}

export function describeDuplicate(d: DuplicateEffect): string {
  if (d.kind === 'several_openings') return `${itemLabel(d.item)}: ${d.times} opening balances`;
  return `${itemLabel(d.item)}: ${movementLabel(d.movementType)} ${d.reference ?? '(no reference)'} recorded ${d.times} times (total ${signed(d.quantity)} ${d.item.uom})`;
}
