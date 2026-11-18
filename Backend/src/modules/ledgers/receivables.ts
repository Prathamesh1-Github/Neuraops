import { round2 } from '../../common/utils/math';
import type { InvoiceStatus, OrderStatus } from '../../generated/prisma/client';

/**
 * Accounts receivable on an invoiced basis.
 *
 * A sales ledger is opened for the whole order value when the order is booked, so its balance
 * (order value − received − credit notes) still contains goods that have not been delivered or
 * invoiced yet. That part is the open order book, not money the customer owes. What the customer
 * owes is what has been invoiced and not yet settled:
 *
 *   unbilled    = remaining qty × price × (1 + GST%) + delivery charge   (open orders only — the
 *                 delivery charge is billed on the final invoice; closed orders have nothing unbilled)
 *   net         = ledger balance − unbilled
 *   outstanding = max(net, 0)      invoiced, not yet paid  → receivable
 *   advance     = max(−net, 0)     paid ahead of delivery  → customer advance (a liability)
 *
 * Ageing: payments settle the oldest invoices first (FIFO), so the outstanding amount is made up of
 * the newest invoices; each part is aged by its own invoice due date.
 */

/** Amounts within this tolerance are treated as settled (matches the ledger's own rule). */
const SETTLED = 0.5;

export interface ReceivableOrder {
  status: OrderStatus;
  remainingQuantity: number;
  sellingPrice: number;
  gstRate: number;
  deliveryCost: number;
}

export interface ReceivableInvoice {
  totalAmount: number;
  dueDate: Date;
  status: InvoiceStatus;
}

export interface ReceivablePart {
  amount: number;
  dueDate: Date;
}

export interface Receivable {
  /** Value of the order not yet invoiced (incl. GST and the delivery charge still to bill). */
  unbilled: number;
  /** Invoiced and unpaid. */
  outstanding: number;
  /** Received ahead of invoicing (the customer is in credit). */
  advance: number;
  /** `outstanding` split by invoice due date, newest invoice first. */
  parts: ReceivablePart[];
}

export function unbilledValue(o: ReceivableOrder): number {
  if (o.status !== 'IN_PROGRESS') return 0;
  return round2(o.remainingQuantity * o.sellingPrice * (1 + (o.gstRate || 0) / 100) + (o.deliveryCost || 0));
}

export function receivableOf(
  ledgerBalance: number,
  order: ReceivableOrder,
  invoices: readonly ReceivableInvoice[],
  fallbackDueDate: Date,
): Receivable {
  const unbilled = unbilledValue(order);
  const net = round2(ledgerBalance - unbilled);
  const outstanding = net > SETTLED ? net : 0;
  const advance = net < -SETTLED ? round2(-net) : 0;

  const parts: ReceivablePart[] = [];
  let left = outstanding;
  const live = invoices
    .filter((i) => i.status !== 'CANCELLED')
    .sort((a, b) => b.dueDate.getTime() - a.dueDate.getTime());
  for (const inv of live) {
    if (left <= SETTLED) break;
    const take = Math.min(left, inv.totalAmount);
    parts.push({ amount: round2(take), dueDate: inv.dueDate });
    left = round2(left - take);
  }
  // Rounding residue (or a balance with no live invoice behind it, e.g. migrated data).
  if (left > SETTLED) {
    const last = parts[parts.length - 1];
    if (last) last.amount = round2(last.amount + left);
    else parts.push({ amount: left, dueDate: fallbackDueDate });
  }
  return { unbilled, outstanding, advance, parts };
}

/** Amount of `r` that was due before `today`. */
export function overdueAmount(r: Receivable, today: Date): number {
  return round2(r.parts.filter((p) => p.dueDate < today).reduce((s, p) => s + p.amount, 0));
}

/** Earliest due date among the parts that are overdue, or null. */
export function oldestOverdue(r: Receivable, today: Date): Date | null {
  return r.parts
    .filter((p) => p.dueDate < today)
    .reduce<Date | null>((d, p) => (!d || p.dueDate < d ? p.dueDate : d), null);
}

/** Prisma include for a sales ledger with what `receivableOf` needs. */
export const RECEIVABLE_INCLUDE = {
  order: {
    select: { status: true, remainingQuantity: true, sellingPrice: true, gstRate: true, deliveryCost: true },
  },
  invoices: { select: { totalAmount: true, dueDate: true, status: true } },
} as const;
