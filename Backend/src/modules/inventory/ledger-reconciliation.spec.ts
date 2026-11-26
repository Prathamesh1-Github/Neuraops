import {
  balanceDiscrepancies,
  describeBalance,
  describeDuplicate,
  duplicateEffects,
  type LedgerItem,
  type LedgerLast,
  type LedgerTotals,
} from './ledger-reconciliation';

/** A11: stored balance ↔ stock movement ledger. */
describe('stock ledger reconciliation', () => {
  const item = (type: LedgerItem['type'], code: string, balance: number, id = code.toLowerCase()): LedgerItem => ({
    type,
    id,
    code,
    uom: type === 'product' ? 'units' : 'Kg',
    balance,
  });
  const totals = (i: LedgerItem, sum: number, movements = 1, openings = 0): LedgerTotals => ({
    type: i.type,
    id: i.id,
    movements,
    sum,
    openings,
  });
  const last = (i: LedgerItem, balanceAfter: number, movementType = 'RECEIPT', reference = 'GRN-1'): LedgerLast => ({
    type: i.type,
    id: i.id,
    at: new Date('2026-11-20T10:00:00Z'),
    movementType,
    reference,
    balanceAfter,
  });

  describe('balances', () => {
    it('an item whose balance equals the sum of its movements is in order', () => {
      const resin = item('raw', 'RM-PET', 1440.5);
      expect(balanceDiscrepancies([resin], { totals: [totals(resin, 1440.5, 4)], last: [] })).toEqual([]);
    });

    it('zero balances: no stock and no movement, or movements that net to zero, are in order', () => {
      const unused = item('packaging', 'PK-NEW', 0);
      const sold = item('product', 'FG-1', 0);
      expect(balanceDiscrepancies([unused, sold], { totals: [totals(sold, 0, 2)], last: [] })).toEqual([]);
    });

    it('a zero balance with stock left in the ledger is reported', () => {
      const cap = item('product', 'FG-CAP', 0);
      const [d] = balanceDiscrepancies([cap], {
        totals: [totals(cap, 500, 3)],
        last: [last(cap, 500, 'PRODUCTION_OUTPUT', 'FG-CAP 2026-11-20')],
      });
      expect(d).toMatchObject({ ledger: 500, difference: -500, cause: 'changed_after_last_movement' });
      expect(describeBalance(d)).toBe(
        'FG-CAP (product): stock 0 units, ledger 500 units (3 movements), difference -500 units — changed without a movement after the last movement (production output FG-CAP 2026-11-20 on 2026-11-20)',
      );
    });

    it('missing entries: stock with no movement at all', () => {
      const liner = item('packaging', 'PK-LNR', 40);
      const [d] = balanceDiscrepancies([liner], { totals: [], last: [] });
      expect(d).toMatchObject({ ledger: 0, movements: 0, difference: 40, cause: 'no_movements', last: null });
      expect(describeBalance(d)).toBe(
        'PK-LNR (packaging): stock 40 Kg but no stock movement — entered outside the ledger',
      );
    });

    it('missing entries: the balance changed after the last movement without a movement', () => {
      const resin = item('raw', 'RM-PET', 1050);
      const [d] = balanceDiscrepancies([resin], { totals: [totals(resin, 1000, 3)], last: [last(resin, 1000)] });
      expect(d).toMatchObject({ difference: 50, cause: 'changed_after_last_movement' });
    });

    it('incorrect balances: the movements do not add up to their recorded balance', () => {
      const resin = item('raw', 'RM-PET', 1000);
      // A receipt of 50 recorded twice: the ledger says 1,050, the last movement's balance says 1,000.
      const [d] = balanceDiscrepancies([resin], { totals: [totals(resin, 1050, 4)], last: [last(resin, 1000)] });
      expect(d).toMatchObject({ ledger: 1050, difference: -50, cause: 'movements_do_not_add_up' });
      expect(describeBalance(d)).toMatch(/do not add up .* last: receipt GRN-1 on 2026-11-20\)$/);
    });

    it('without the last movement the cause is not guessed', () => {
      const resin = item('raw', 'RM-PET', 7);
      const [d] = balanceDiscrepancies([resin], { totals: [totals(resin, 5)], last: [] });
      expect(d.cause).toBe('unexplained');
      expect(describeBalance(d)).toBe('RM-PET (raw material): stock 7 Kg, ledger 5 Kg (1 movements), difference +2 Kg');
    });

    it('ignores floating-point noise below the tolerance, like /inventory/reconciliation', () => {
      const resin = item('raw', 'RM-PET', 0.1 + 0.2);
      expect(balanceDiscrepancies([resin], { totals: [totals(resin, 0.3, 2)], last: [] })).toEqual([]);
      expect(balanceDiscrepancies([resin], { totals: [totals(resin, 0.3001, 2)], last: [] })).toHaveLength(1);
    });

    it('is deterministic: the same discrepancies in the same order whatever the input order', () => {
      const items = [
        item('product', 'FG-A', 1),
        item('raw', 'RM-B', 1),
        item('packaging', 'PK-A', 1),
        item('raw', 'RM-A', 1),
      ];
      const order = (xs: LedgerItem[]) => balanceDiscrepancies(xs, { totals: [], last: [] }).map((d) => d.item.code);
      expect(order(items)).toEqual(['RM-A', 'RM-B', 'PK-A', 'FG-A']);
      expect(order([...items].reverse())).toEqual(['RM-A', 'RM-B', 'PK-A', 'FG-A']);
    });

    it('matches items by type and id, not by code', () => {
      const raw = item('raw', 'X-1', 10, 'a'.repeat(24));
      const pack = item('packaging', 'X-1', 0, 'b'.repeat(24));
      expect(
        balanceDiscrepancies([raw, pack], {
          totals: [{ type: 'raw', id: raw.id, movements: 1, sum: 10, openings: 1 }],
          last: [],
        }),
      ).toEqual([]);
    });
  });

  describe('duplicate effects', () => {
    const resin = item('raw', 'RM-PET', 1100);
    const dup = (times: number, quantity: number, referenceNumber: string | null = 'GRN-2026-0001') => ({
      type: 'raw' as const,
      id: resin.id,
      movementType: 'RECEIPT',
      referenceType: 'GRN',
      referenceId: 'c'.repeat(24),
      referenceNumber,
      times,
      quantity,
    });

    it('reports a document that moved the same item twice, even when the balance agrees', () => {
      const facts = { totals: [totals(resin, 1100, 3, 1)], duplicates: [dup(2, 100)] };
      expect(balanceDiscrepancies([resin], { ...facts, last: [] })).toEqual([]);
      const [d] = duplicateEffects([resin], facts);
      expect(d).toMatchObject({ kind: 'same_reference', times: 2, quantity: 100 });
      expect(describeDuplicate(d)).toBe(
        'RM-PET (raw material): receipt GRN-2026-0001 recorded 2 times (total +100 Kg)',
      );
    });

    it('reports several opening balances for one item', () => {
      const [d] = duplicateEffects([resin], { totals: [totals(resin, 1100, 2, 2)], duplicates: [] });
      expect(describeDuplicate(d)).toBe('RM-PET (raw material): 2 opening balances');
    });

    it('names the reference when the document number is missing, and ignores deleted items', () => {
      const [d] = duplicateEffects([resin], {
        totals: [],
        duplicates: [dup(3, -30, null), { ...dup(2, 5), id: 'gone' }],
      });
      expect(d.reference).toBe(`GRN ${'c'.repeat(24)}`);
      expect(duplicateEffects([resin], { totals: [], duplicates: [dup(1, 5)] })).toEqual([]);
    });
  });
});
