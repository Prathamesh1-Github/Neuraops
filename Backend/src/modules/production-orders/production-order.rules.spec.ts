import {
  actionProblem,
  editableFields,
  isOverdue,
  ORDER_ACTIONS,
  ORDER_STATUSES,
  orderProgress,
  overrunOf,
  runsAgainstOrders,
  type OrderFacts,
} from './production-order.rules';

const facts = (o: Partial<OrderFacts> = {}): OrderFacts => ({
  status: 'draft',
  quantity: 1000,
  plannedStartDate: new Date(2026, 10, 20),
  plannedEndDate: new Date(2026, 10, 25),
  runs: 0,
  good: 0,
  ...o,
});

describe('production order lifecycle (D8 slice 5)', () => {
  it('allows each action only from its listed statuses', () => {
    const allowed: string[] = [];
    for (const action of Object.keys(ORDER_ACTIONS) as Array<keyof typeof ORDER_ACTIONS>)
      for (const status of ORDER_STATUSES) {
        const p = actionProblem(action, facts({ status, good: action === 'complete' ? 1000 : 0 }), 'r');
        if (!p) allowed.push(`${action}:${status}`);
      }
    expect(allowed.sort()).toEqual(
      [
        'plan:draft',
        'release:planned',
        'unrelease:released',
        'complete:in_progress',
        'close:in_progress',
        'cancel:draft',
        'cancel:planned',
        'cancel:released',
      ].sort(),
    );
    // close needs good < ordered: checked separately.
    expect(actionProblem('close', facts({ status: 'in_progress', good: 400 }), 'short')).toBeNull();
  });

  it('never allows a step out of a closed order', () => {
    for (const status of ['completed', 'partially_completed', 'cancelled'] as const)
      for (const action of Object.keys(ORDER_ACTIONS) as Array<keyof typeof ORDER_ACTIONS>)
        expect(actionProblem(action, facts({ status, good: 2000 }), 'r')).not.toBeNull();
  });

  it('needs dates to plan, a reason to close or cancel, and no runs to unrelease or cancel', () => {
    expect(actionProblem('plan', facts({ plannedEndDate: null }), null)?.field).toBe('plannedEndDate');
    expect(actionProblem('cancel', facts({ status: 'planned' }), '  ')?.field).toBe('reason');
    expect(actionProblem('close', facts({ status: 'in_progress', good: 10 }), '')?.field).toBe('reason');
    expect(actionProblem('cancel', facts({ status: 'released', runs: 1 }), 'r')?.message).toMatch(/Runs are already/);
    expect(actionProblem('unrelease', facts({ status: 'released', runs: 2 }), null)?.message).toMatch(
      /Runs are already/,
    );
  });

  it('completes only when the ordered good units are made, and closes short only when they are not', () => {
    expect(actionProblem('complete', facts({ status: 'in_progress', good: 999 }), null)?.message).toMatch(
      /Only 999 of 1000/,
    );
    expect(actionProblem('complete', facts({ status: 'in_progress', good: 1000 }), null)).toBeNull();
    expect(actionProblem('close', facts({ status: 'in_progress', good: 1000 }), 'r')?.message).toMatch(
      /complete the order/,
    );
  });

  it('fixes the product, customer and sales order once released; nothing changes once closed', () => {
    expect(editableFields('planned')).toContain('productId');
    expect(editableFields('released')).not.toContain('productId');
    expect(editableFields('in_progress')).toEqual(expect.arrayContaining(['quantity', 'plannedEndDate', 'notes']));
    expect(editableFields('completed')).toEqual([]);
    expect(editableFields('cancelled')).toEqual([]);
  });

  it('is overdue only while open after its planned end', () => {
    const today = new Date(2026, 10, 25);
    expect(isOverdue('in_progress', new Date(2026, 10, 24), today)).toBe(true);
    expect(isOverdue('in_progress', new Date(2026, 10, 25), today)).toBe(false);
    expect(isOverdue('completed', new Date(2026, 10, 1), today)).toBe(false);
    expect(isOverdue('draft', new Date(2026, 10, 1), today)).toBe(false);
  });
});

describe('production order quantities (D8 slice 5)', () => {
  it('derives remaining, over-production and completion from good units', () => {
    expect(
      orderProgress(
        { quantity: 1000, plannedQuantity: 1100 },
        { total: 700, scrap: 50, rework: 10, good: 650, runs: 2 },
      ),
    ).toEqual({
      ordered: 1000,
      planned: 1100,
      runs: 2,
      produced: 700,
      good: 650,
      scrap: 50,
      rework: 10,
      remaining: 350,
      overproduction: 0,
      completion: 65,
      plannedRemaining: 400,
    });
    const over = orderProgress(
      { quantity: 1000, plannedQuantity: 1000 },
      { total: 1300, scrap: 0, rework: 0, good: 1250 },
    );
    expect(over).toMatchObject({ remaining: 0, overproduction: 250, completion: 125, plannedRemaining: 0 });
  });

  it('flags an overrun only when a run raises good units above the ordered quantity', () => {
    expect(overrunOf(1000, 900, 1000)).toBeNull(); // exactly the order
    expect(overrunOf(1000, 900, 1001)).toEqual({ ordered: 1000, goodBefore: 900, goodAfter: 1001, excess: 1 });
    expect(overrunOf(1000, 1200, 1100)).toBeNull(); // a correction lowering an over-produced order
    expect(overrunOf(1000, 1200, 1200)).toBeNull(); // nothing added
  });

  it('walks a batch in submitted order: the crossing run and later runs of the order need authorisation', () => {
    const orders = new Map([
      ['A', { quantity: 1000, goodBefore: 600 }],
      ['B', { quantity: 500, goodBefore: 0 }],
    ]);
    const r = runsAgainstOrders(
      [
        { run: 2, orderId: 'A', good: 100 },
        { run: 0, orderId: 'A', good: 300 },
        { run: 1, orderId: 'B', good: 200 },
        { run: 3, orderId: null, good: 9999 },
        { run: 4, orderId: 'A', good: 50 },
      ],
      orders,
    );
    expect(r.map((x) => [x.run, x.before, x.after, x.overrun?.excess ?? 0])).toEqual([
      [0, 600, 900, 0],
      [1, 0, 200, 0],
      [2, 900, 1000, 0],
      [4, 1000, 1050, 50],
    ]);
  });
});
