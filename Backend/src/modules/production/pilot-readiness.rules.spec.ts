import type { MachineRow, ProductRow } from './history-link';
import {
  beforeSignoff,
  CHECKS,
  correctionAuditCheck,
  criticalDefectsCheck,
  pilotDaysCheck,
  productionStockCheck,
  reportsCheck,
  signoffCheck,
  stockLedgerCheck,
  unlinkedCheck,
} from './pilot-readiness.rules';

const m = (id: string, x: Partial<MachineRow> = {}): MachineRow => ({
  id,
  day: '2026-11-20',
  shift: 'DAY',
  machine: 'IMM-1',
  productId: 'P1',
  total: 100,
  scrap: 1,
  rework: 0,
  linked: false,
  ...x,
});
const p = (id: string, x: Partial<ProductRow> = {}): ProductRow => ({
  id,
  day: '2026-11-20',
  shift: 'DAY',
  machine: 'IMM-1',
  productId: 'P1',
  total: 100,
  scrap: 1,
  rework: 0,
  productionId: null,
  ...x,
});

describe('pilot exit checks (D8 slice 7)', () => {
  it('lists the owner-approved conditions in order, the sign-off last', () => {
    expect(CHECKS.map((c) => c.id)).toEqual([
      'pilot_days',
      'unlinked_entries',
      'stock_ledger',
      'production_stock',
      'correction_audit',
      'reports_reconcile',
      'critical_defects',
      'signoff',
    ]);
  });

  it('needs 10 distinct production days with unified runs', () => {
    const nine = Array.from({ length: 9 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);
    expect(pilotDaysCheck([...nine, ...nine]).passed).toBe(false); // several runs a day count once
    expect(pilotDaysCheck([...nine, '2026-11-10']).passed).toBe(true);
  });

  it('counts unmatched and not-yet-linked entries, but not machine-less work on products never made on a machine', () => {
    const linked = [m('m1', { linked: true })];
    const linkedP = [p('p1', { productionId: 'm1' })];
    expect(unlinkedCheck(linked, linkedP, new Set(['P1'])).passed).toBe(true);
    // An exact match waiting for the link tool is unresolved.
    expect(unlinkedCheck([m('m2')], [p('p2')], new Set(['P1'])).passed).toBe(false);
    // A machine entry with no product entry is unresolved.
    expect(unlinkedCheck([m('m3')], [], new Set(['P1'])).detail).toMatch(/1 unmatched entry/);
    // Assembly of a product that is not machine-made: legitimately unlinked.
    const assembly = p('p4', { machine: null, productId: 'KIT' });
    expect(unlinkedCheck([], [assembly], new Set(['P1'])).passed).toBe(true);
    // The same entry for a machine-made product is unresolved.
    expect(unlinkedCheck([], [p('p5', { machine: null })], new Set(['P1'])).passed).toBe(false);
  });

  it('fails the stock ledger check on any mismatch', () => {
    expect(stockLedgerCheck(12, 0).passed).toBe(true);
    expect(stockLedgerCheck(12, 1).passed).toBe(false);
  });

  it('matches each stock record to its own finished-goods movements; a superseded record nets to zero', () => {
    const entries = [
      { id: 'a', productId: 'P1', good: 99, active: true, machineGood: 99 },
      { id: 'b', productId: 'P1', good: 50, active: false, machineGood: 50 },
    ];
    const ok = new Map([
      ['a:P1', 99],
      ['b:P1', 0],
    ]);
    expect(productionStockCheck(entries, ok).passed).toBe(true);
    expect(
      productionStockCheck(
        entries,
        new Map([
          ['a:P1', 99],
          ['b:P1', 50],
        ]),
      ).passed,
    ).toBe(false); // not reversed
    expect(productionStockCheck([{ ...entries[0], machineGood: 98 }], ok).detail).toMatch(
      /machine and stock records differ/,
    );
  });

  it('needs the audit row, both superseded originals and the stock reversal of every correction', () => {
    const full = {
      id: 'c',
      audited: true,
      originalSupersededByReplacement: true,
      originalEntrySupersededByReplacement: true,
      reversed: true,
    };
    expect(correctionAuditCheck([]).passed).toBe(true);
    expect(correctionAuditCheck([full]).passed).toBe(true);
    for (const k of ['audited', 'originalSupersededByReplacement', 'originalEntrySupersededByReplacement', 'reversed'])
      expect(correctionAuditCheck([{ ...full, [k]: false }]).passed).toBe(false);
  });

  it('reconciles machine, stock and ledger good units and the recomputed OEE', () => {
    const base = { machineGood: 1000, stockGood: 1000, ledgerGood: 1000, oeeMismatches: 0, runs: 3 };
    expect(reportsCheck(base).passed).toBe(true);
    expect(reportsCheck({ ...base, ledgerGood: 990 }).passed).toBe(false);
    expect(reportsCheck({ ...base, stockGood: 1001 }).passed).toBe(false);
    expect(reportsCheck({ ...base, oeeMismatches: 1 }).passed).toBe(false);
  });

  it('fails on any open high-severity production finding', () => {
    expect(criticalDefectsCheck([{ title: 'Impossible production values', count: 0 }]).passed).toBe(true);
    expect(criticalDefectsCheck([{ title: 'Impossible production values', count: 2 }]).detail).toMatch(/: 2/);
  });

  it('needs a sign-off, which itself needs every other check', () => {
    expect(signoffCheck(null).passed).toBe(false);
    expect(signoffCheck({ at: new Date(), by: 'pm@x' }).passed).toBe(true);
    const all = [pilotDaysCheck([]), signoffCheck(null)];
    expect(beforeSignoff(all).map((c) => c.id)).toEqual(['pilot_days']);
  });
});
