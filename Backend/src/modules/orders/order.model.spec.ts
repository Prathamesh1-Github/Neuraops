import { ValidationFailedError } from '../../common/errors/app-errors';
import {
  applyOrderRules,
  computeFinancialStatus,
  invoiceTotals,
  ledgerTotals,
  orderRef,
  orderVirtuals,
  serializeOrder,
  totalsOf,
  type OrderDoc,
} from './order.model';

const order = (o: Partial<OrderDoc> = {}): OrderDoc => ({
  id: 'aaaaaaaaaaaaaaaaaaaaaaaa',
  orderNumber: 'SO-2026-0001',
  customerId: 'bbbbbbbbbbbbbbbbbbbbbbbb',
  productId: 'cccccccccccccccccccccccc',
  quantityOrdered: 1000,
  quantityDelivered: 0,
  remainingQuantity: 1000,
  orderDate: new Date('2026-11-01T05:30:00Z'),
  deliveryDate: new Date('2099-01-01T05:30:00Z'),
  sellingPrice: 5,
  gstRate: 18,
  deliveryCost: 100,
  orderCompletionDate: null,
  status: 'IN_PROGRESS',
  financialStatus: 'PENDING',
  advance: { amount: 0, date: null, transactionId: null, mode: null },
  paymentTerms: { creditPeriod: 30, advanceRequired: false, advancePercentage: 0 },
  notes: null,
  salesLedgerId: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  deliveries: [],
  payments: [],
  creditNotes: [],
  ...o,
});

describe('order virtuals', () => {
  it('computes totals including GST and delivery', () => {
    const t = totalsOf(
      order({
        advance: { amount: 1000, date: null, transactionId: null, mode: 'UPI' },
        payments: [{ id: 'x', amount: 500, date: new Date(), transactionId: '', mode: 'UPI', notes: '' }],
      }),
    );
    expect(t).toMatchObject({
      subtotal: 5000,
      taxAmount: 900,
      totalOrderValue: 6000,
      totalPaidAmount: 1500,
      pendingAmount: 4500,
    });
  });

  it('excludes refunded credit notes', () => {
    const t = totalsOf(
      order({
        creditNotes: [
          {
            id: 'a',
            amount: 100,
            reason: 'RETURN',
            adjustmentOrderId: null,
            date: new Date(),
            status: 'ADJUSTED',
            notes: null,
          },
          {
            id: 'b',
            amount: 50,
            reason: 'RETURN',
            adjustmentOrderId: null,
            date: new Date(),
            status: 'REFUNDED',
            notes: null,
          },
        ],
      }),
    );
    expect(t.totalCredits).toBe(100);
  });

  it('dues payment creditPeriod days after completion (or the promised delivery date)', () => {
    const due = totalsOf(order({ orderCompletionDate: new Date('2026-11-10T00:00:00Z') })).paymentDueDate!;
    expect(due.getTime() - new Date('2026-11-10T00:00:00Z').getTime()).toBe(30 * 86_400_000);
  });

  it('behaves like the legacy getters on partially populated orders (missing fields → 0 / null)', () => {
    expect(orderVirtuals({ quantityOrdered: 10, status: 'Completed' })).toMatchObject({
      subtotal: 0,
      totalOrderValue: 0,
      totalPaidAmount: 0,
      paymentDueDate: null,
      isDeliveryOverdue: false,
    });
    expect(orderVirtuals({ status: 'In Progress' }).isDeliveryOverdue).toBeUndefined();
  });

  it('orderRef keeps only selected fields plus virtuals and id', () => {
    const ref = orderRef(order(), ['orderNumber', 'status']);
    expect(Object.keys(ref).sort()).toEqual(
      [
        '_id',
        'orderNumber',
        'status',
        'subtotal',
        'taxAmount',
        'totalOrderValue',
        'totalPaidAmount',
        'totalCredits',
        'pendingAmount',
        'deliveredValue',
        'paymentDueDate',
        'isDeliveryOverdue',
        'id',
      ].sort(),
    );
    expect(ref.subtotal).toBe(0);
  });

  it('serializes with legacy labels', () => {
    const json = serializeOrder(order());
    expect(json).toMatchObject({
      status: 'In Progress',
      financialStatus: 'Pending',
      advancePayment: { amount: 0 },
      id: 'aaaaaaaaaaaaaaaaaaaaaaaa',
    });
  });
});

describe('applyOrderRules', () => {
  it('derives remaining quantity, status and completion date from deliveries', () => {
    const o = order({ quantityDelivered: 1000 });
    applyOrderRules(o);
    expect(o).toMatchObject({ remainingQuantity: 0, status: 'COMPLETED' });
    expect(o.orderCompletionDate).toBeInstanceOf(Date);
  });

  it('keeps cancelled status', () => {
    const o = order({ status: 'FULLY_CANCELLED', remainingQuantity: 0 });
    applyOrderRules(o);
    expect(o.status).toBe('FULLY_CANCELLED');
  });

  it('rejects over-delivery and advances above the order value', () => {
    const o = order({
      quantityDelivered: 2000,
      advance: { amount: 1e9, date: null, transactionId: null, mode: 'CASH' },
    });
    expect(() => applyOrderRules(o)).toThrow(ValidationFailedError);
    try {
      applyOrderRules(o);
    } catch (e) {
      const body = (e as ValidationFailedError).getResponse() as { message: string; fields: Record<string, string> };
      expect(body.fields).toMatchObject({
        quantityDelivered: 'Delivered quantity cannot exceed ordered quantity',
        'advancePayment.amount': 'Advance cannot exceed the order value',
      });
      expect(body.message).toBe('Delivered quantity cannot exceed ordered quantity');
    }
  });

  it('reports a missing required value before invalid values (legacy order)', () => {
    const o = order({ quantityOrdered: 0, sellingPrice: 0, deliveryDate: new Date(NaN) });
    try {
      applyOrderRules(o);
      fail('expected validation error');
    } catch (e) {
      expect((e as ValidationFailedError).getResponse()).toMatchObject({ message: 'Delivery date is required' });
    }
  });
});

describe('computeFinancialStatus', () => {
  const now = new Date('2026-11-13T00:00:00Z');
  it('is Fully Paid when settled within ₹0.50', () => {
    expect(
      computeFinancialStatus(
        order({
          quantityOrdered: 1,
          sellingPrice: 1,
          gstRate: 0,
          deliveryCost: 0,
          advance: { amount: 0.6, date: null, transactionId: null, mode: 'CASH' },
        }),
        now,
      ),
    ).toBe('FULLY_PAID');
  });
  it('is Overdue after delivery once the due date has passed', () => {
    expect(
      computeFinancialStatus(
        order({
          quantityDelivered: 1,
          deliveryDate: new Date('2026-01-01'),
          paymentTerms: { creditPeriod: 0, advanceRequired: false, advancePercentage: 0 },
        }),
        now,
      ),
    ).toBe('OVERDUE');
  });
  it('is Advance Received with only an advance', () => {
    expect(
      computeFinancialStatus(order({ advance: { amount: 10, date: null, transactionId: null, mode: 'CASH' } }), now),
    ).toBe('ADVANCE_RECEIVED');
  });
});

describe('ledger and invoice totals', () => {
  it('ledger balance and status', () => {
    expect(
      ledgerTotals({ totalAmount: 1000, receivedPayments: [{ amount: 600 }], adjustments: [{ amount: 399.6 }] }),
    ).toEqual({
      totalReceived: 600,
      totalAdjusted: 399.6,
      balance: 0.4,
      paymentStatus: 'PAID',
    });
    expect(ledgerTotals({ totalAmount: 1000, receivedPayments: [], adjustments: [] }).paymentStatus).toBe('PENDING');
  });

  it('invoice totals add delivery after tax', () => {
    expect(invoiceTotals([{ quantity: 150000, unitPrice: 0.56 }], 18, 2500)).toEqual({
      lines: [84000],
      subtotal: 84000,
      tax: 15120,
      totalAmount: 101620,
    });
  });
});
