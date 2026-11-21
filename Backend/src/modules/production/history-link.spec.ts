import { matchHistory, type MachineRow, type ProductRow } from './history-link';

const m = (id: string, over: Partial<MachineRow> = {}): MachineRow => ({
  id,
  day: '2026-11-01',
  shift: 'DAY',
  machine: 'M1',
  productId: 'P1',
  total: 1000,
  scrap: 10,
  rework: 5,
  linked: false,
  ...over,
});
const p = (id: string, over: Partial<ProductRow> = {}): ProductRow => ({
  id,
  day: '2026-11-01',
  shift: 'DAY',
  machine: 'M1',
  productId: 'P1',
  total: 1000,
  scrap: 10,
  rework: 5,
  productionId: null,
  ...over,
});

describe('matchHistory (owner decision D8, condition 3)', () => {
  it('links an exact one-to-one match', () => {
    const r = matchHistory([m('m1')], [p('p1')]);
    expect(r.links).toEqual([{ productEntryId: 'p1', productionId: 'm1' }]);
    expect(r.unmatched).toEqual([]);
  });

  it('never links when any of total, scrap or rework differs, and shows both figures', () => {
    for (const diff of [{ total: 999 }, { scrap: 11 }, { rework: 4 }]) {
      const r = matchHistory([m('m1')], [p('p1', diff)]);
      expect(r.links).toEqual([]);
      expect(r.unmatched.map((u) => [u.side, u.reason])).toEqual([
        ['machine', 'units-differ'],
        ['product', 'units-differ'],
      ]);
    }
    const d = matchHistory([m('m1')], [p('p1', { scrap: 12 })]).unmatched.find((u) => u.side === 'product')!;
    expect(d.detail).toEqual({
      machine: { total: 1000, scrap: 10, rework: 5 },
      product: { total: 1000, scrap: 12, rework: 5 },
    });
  });

  it('does not guess between several candidates', () => {
    const twoProducts = matchHistory([m('m1')], [p('p1'), p('p2')]);
    expect(twoProducts.links).toEqual([]);
    expect(twoProducts.byReason['several-product-entries']).toBe(3);
    const twoMachines = matchHistory([m('m1'), m('m2')], [p('p1')]);
    expect(twoMachines.links).toEqual([]);
    expect(twoMachines.byReason['several-machine-entries']).toBe(3);
  });

  it('keys on day, shift, product and machine', () => {
    for (const other of [{ day: '2026-11-02' }, { shift: 'NIGHT' }, { productId: 'P2' }, { machine: 'M2' }]) {
      const r = matchHistory([m('m1')], [p('p1', other)]);
      expect(r.links).toEqual([]);
      expect(r.byReason['no-machine-entry']).toBe(1);
      expect(r.byReason['no-product-entry']).toBe(1);
    }
  });

  it('lists entries that cannot have a partner', () => {
    const r = matchHistory([m('m1', { productId: null })], [p('p1', { machine: null })]);
    expect(r.byReason).toMatchObject({ 'machine-entry-without-product': 1, 'product-entry-without-machine': 1 });
  });

  it('leaves existing links alone and never reuses a linked machine entry', () => {
    const r = matchHistory([m('m1', { linked: true })], [p('p1', { productionId: 'm1' }), p('p2')]);
    expect(r.alreadyLinked).toBe(1);
    expect(r.links).toEqual([]);
    expect(r.unmatched).toEqual([expect.objectContaining({ id: 'p2', reason: 'no-machine-entry' })]);
  });
});
