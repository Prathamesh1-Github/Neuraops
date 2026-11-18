import { oldestOverdue, overdueAmount, receivableOf, unbilledValue, type ReceivableOrder } from './receivables';

const d = (s: string) => new Date(`${s}T00:00:00`);
// 1,000 units × ₹10 + 18% GST, ₹500 delivery charge (billed on the final invoice) → order value 12,300.
const open: ReceivableOrder = {
  status: 'IN_PROGRESS',
  remainingQuantity: 1000,
  sellingPrice: 10,
  gstRate: 18,
  deliveryCost: 500,
};

describe('receivables (invoiced basis)', () => {
  it('nothing delivered: the whole order is unbilled, nothing is receivable', () => {
    const r = receivableOf(12300, open, [], d('2026-11-01'));
    expect(r).toEqual({ unbilled: 12300, outstanding: 0, advance: 0, parts: [] });
  });

  it('closed orders have nothing unbilled', () => {
    expect(unbilledValue({ ...open, status: 'COMPLETED', remainingQuantity: 0 })).toBe(0);
    expect(unbilledValue({ ...open, status: 'PARTIALLY_CANCELLED' })).toBe(0);
  });

  it('a delivered, unpaid invoice is receivable and aged by its own due date', () => {
    // 400 delivered → invoice 4,720; 600 remain → unbilled 7,080 + 500 delivery charge.
    const r = receivableOf(
      12300,
      { ...open, remainingQuantity: 600 },
      [{ totalAmount: 4720, dueDate: d('2026-11-10'), status: 'ISSUED' }],
      d('2026-12-01'),
    );
    expect(r).toMatchObject({ unbilled: 7580, outstanding: 4720, advance: 0 });
    expect(overdueAmount(r, d('2026-11-15'))).toBe(4720);
    expect(oldestOverdue(r, d('2026-11-15'))).toEqual(d('2026-11-10'));
    expect(overdueAmount(r, d('2026-11-05'))).toBe(0);
  });

  it('payments settle the oldest invoice first (what is left is the newest)', () => {
    const invoices = [
      { totalAmount: 1000, dueDate: d('2026-10-01'), status: 'ISSUED' as const },
      { totalAmount: 1000, dueDate: d('2026-11-01'), status: 'ISSUED' as const },
    ];
    // Both delivered and closed; 1,500 paid → 500 owed, all of it on the November invoice.
    const r = receivableOf(500, { ...open, status: 'COMPLETED', remainingQuantity: 0 }, invoices, d('2026-11-01'));
    expect(r.parts).toEqual([{ amount: 500, dueDate: d('2026-11-01') }]);
    expect(overdueAmount(r, d('2026-10-15'))).toBe(0);
  });

  it('money received ahead of delivery is an advance, not a negative receivable', () => {
    const r = receivableOf(2300, open, [], d('2026-11-01')); // 10,000 received, nothing delivered
    expect(r).toMatchObject({ outstanding: 0, advance: 10000 });
  });

  it('cancelled invoices are ignored when ageing', () => {
    const r = receivableOf(
      1000,
      { ...open, status: 'COMPLETED', remainingQuantity: 0 },
      [
        { totalAmount: 1000, dueDate: d('2026-12-01'), status: 'CANCELLED' },
        { totalAmount: 1000, dueDate: d('2026-10-01'), status: 'ISSUED' },
      ],
      d('2026-11-01'),
    );
    expect(r.parts).toEqual([{ amount: 1000, dueDate: d('2026-10-01') }]);
  });

  it('within ₹0.50 counts as settled', () => {
    expect(receivableOf(0.4, { ...open, status: 'COMPLETED' }, [], d('2026-11-01')).outstanding).toBe(0);
  });
});
