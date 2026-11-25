import { round4 } from '../../common/utils/math';

/**
 * Production orders (owner decision D8, slice 5; plan decisions Q4 and Q5; approach A condition 6).
 *
 * An order says what to make (product, good units, by when, for whom). Runs saved with the unified run entry are
 * linked to it; its progress is always derived from its active runs (a correction's replacement inherits the
 * order and the original is superseded, so nothing is counted twice). Producing more good units than ordered
 * needs `production.override` and a reason, and is recorded.
 */

export const ORDER_STATUSES = [
  'draft',
  'planned',
  'released',
  'in_progress',
  'completed',
  'partially_completed',
  'cancelled',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type OrderPriority = (typeof ORDER_PRIORITIES)[number];

/** Statuses that accept new runs on the run entry screen. */
export const OPEN_FOR_RUNS: readonly OrderStatus[] = ['released', 'in_progress'];
/** Statuses where the order is finished one way or another. */
export const CLOSED: readonly OrderStatus[] = ['completed', 'partially_completed', 'cancelled'];

export type OrderAction = 'plan' | 'release' | 'unrelease' | 'complete' | 'close' | 'cancel';

/**
 * From which statuses each action is allowed. Every action needs `production.plan`. The move from released to
 * in progress is not an action: it happens when the first run is saved, and is recorded as an event.
 */
export const ORDER_ACTIONS: Record<OrderAction, { from: readonly OrderStatus[]; to: OrderStatus; label: string }> = {
  plan: { from: ['draft'], to: 'planned', label: 'planned' },
  release: { from: ['planned'], to: 'released', label: 'released' },
  unrelease: { from: ['released'], to: 'planned', label: 'taken back to planned' },
  complete: { from: ['in_progress'], to: 'completed', label: 'completed' },
  close: { from: ['in_progress'], to: 'partially_completed', label: 'closed short' },
  cancel: { from: ['draft', 'planned', 'released'], to: 'cancelled', label: 'cancelled' },
};

export interface OrderFacts {
  status: OrderStatus;
  quantity: number;
  plannedStartDate: Date | null;
  plannedEndDate: Date | null;
  /** Active runs linked to the order. */
  runs: number;
  good: number;
}

const STATUS_LABEL: Record<OrderStatus, string> = {
  draft: 'draft',
  planned: 'planned',
  released: 'released',
  in_progress: 'in-progress',
  completed: 'completed',
  partially_completed: 'closed',
  cancelled: 'cancelled',
};
export const statusLabel = (s: OrderStatus) => STATUS_LABEL[s];

/** Why the action is refused, or null. Field name first when a field is missing. */
export function actionProblem(
  action: OrderAction,
  o: OrderFacts,
  reason: string | null | undefined,
): { message: string; field?: string } | null {
  const a = ORDER_ACTIONS[action];
  if (!a.from.includes(o.status))
    return { message: `A ${STATUS_LABEL[o.status]} order cannot be ${a.label}.`, field: 'status' };
  if (action === 'plan' && (!o.plannedStartDate || !o.plannedEndDate))
    return {
      message: 'Give the planned start and end dates before planning the order.',
      field: o.plannedStartDate ? 'plannedEndDate' : 'plannedStartDate',
    };
  if ((action === 'unrelease' || action === 'cancel') && o.runs > 0)
    return {
      message:
        'Runs are already recorded against this order. Close it short (partially completed) or complete it instead.',
      field: 'status',
    };
  if (action === 'complete' && o.good + 1e-9 < o.quantity)
    return {
      message: `Only ${round4(o.good)} of ${round4(o.quantity)} good units are made. Record the rest, or close the order short with a reason.`,
      field: 'status',
    };
  if (action === 'close' && o.good + 1e-9 >= o.quantity)
    return { message: 'The ordered quantity is made: complete the order instead.', field: 'status' };
  if ((action === 'close' || action === 'cancel') && !reason?.trim())
    return { message: 'Give the reason.', field: 'reason' };
  return null;
}

export interface RunQuantities {
  total: number;
  scrap: number;
  rework: number;
  good: number;
}

export interface OrderProgress {
  ordered: number;
  planned: number;
  runs: number;
  produced: number;
  good: number;
  scrap: number;
  rework: number;
  remaining: number;
  overproduction: number;
  /** Good ÷ ordered, % (above 100 when over-produced). */
  completion: number;
  /** Total units still to run against the planned quantity. */
  plannedRemaining: number;
}

/** The one place an order's quantities are derived (every view and every check uses it). */
export function orderProgress(
  o: { quantity: number; plannedQuantity: number },
  runs: RunQuantities & { runs?: number },
): OrderProgress {
  const good = round4(runs.good);
  return {
    ordered: o.quantity,
    planned: o.plannedQuantity,
    runs: runs.runs ?? 0,
    produced: round4(runs.total),
    good,
    scrap: round4(runs.scrap),
    rework: round4(runs.rework),
    remaining: round4(Math.max(o.quantity - good, 0)),
    overproduction: round4(Math.max(good - o.quantity, 0)),
    completion: o.quantity > 0 ? Math.round((good / o.quantity) * 10000) / 100 : 0,
    plannedRemaining: round4(Math.max(o.plannedQuantity - runs.total, 0)),
  };
}

export interface Overrun {
  ordered: number;
  goodBefore: number;
  goodAfter: number;
  excess: number;
}

/**
 * Whether adding `added` good units to an order that has `goodBefore` takes it above the ordered quantity
 * (approach A condition 6). Only an increase can need authorisation: a run that adds nothing, or a correction
 * that lowers the order's good units, never does.
 */
export function overrunOf(ordered: number, goodBefore: number, goodAfter: number): Overrun | null {
  const after = round4(goodAfter);
  const before = round4(goodBefore);
  if (after <= ordered + 1e-9 || after <= before + 1e-9) return null;
  return { ordered, goodBefore: before, goodAfter: after, excess: round4(after - ordered) };
}

/** Fields that can change in each status (everything else is fixed once the order is released). */
export function editableFields(status: OrderStatus): readonly string[] {
  if (status === 'draft' || status === 'planned')
    return [
      'productId',
      'customerId',
      'salesOrderId',
      'customerReference',
      'quantity',
      'plannedQuantity',
      'priority',
      'plannedStartDate',
      'plannedEndDate',
      'notes',
    ];
  if (status === 'released' || status === 'in_progress')
    return [
      'customerReference',
      'quantity',
      'plannedQuantity',
      'priority',
      'plannedStartDate',
      'plannedEndDate',
      'notes',
    ];
  return [];
}

/** Overdue: still open after its planned end date. */
export const isOverdue = (status: OrderStatus, plannedEnd: Date | null, today: Date) =>
  !!plannedEnd && !CLOSED.includes(status) && status !== 'draft' && plannedEnd < today;

export interface RunAgainstOrder {
  run: number;
  orderId: string;
  before: number;
  after: number;
  overrun: Overrun | null;
}

/**
 * The runs of one submission against their orders' limits, in submitted order: each run starts from the order's
 * good units before the submission plus the earlier runs of the same order. The run that crosses the ordered
 * quantity, and every later run of that order, is an overrun and needs authorisation. Shared by the preview and
 * the save, so both say the same.
 */
export function runsAgainstOrders(
  runs: ReadonlyArray<{ run: number; orderId: string | null | undefined; good: number }>,
  orders: ReadonlyMap<string, { quantity: number; goodBefore: number }>,
): RunAgainstOrder[] {
  const running = new Map([...orders].map(([id, o]) => [id, o.goodBefore]));
  const out: RunAgainstOrder[] = [];
  for (const r of [...runs].sort((a, b) => a.run - b.run)) {
    if (!r.orderId || !orders.has(r.orderId)) continue;
    const before = running.get(r.orderId) ?? 0;
    const after = round4(before + r.good);
    running.set(r.orderId, after);
    out.push({
      run: r.run,
      orderId: r.orderId,
      before,
      after,
      overrun: overrunOf(orders.get(r.orderId)!.quantity, before, after),
    });
  }
  return out;
}
