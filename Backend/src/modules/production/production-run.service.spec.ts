import { componentLevels } from './production-run.service';

describe('componentLevels (unified run ordering)', () => {
  it('ranks components before the products that use them, whatever order siblings are visited in', () => {
    // A uses B and C; B uses C; C uses D. Visiting C before B must not hide B's real depth.
    const levels = componentLevels([
      { id: 'C', components: ['D'] },
      { id: 'B', components: ['C'] },
      { id: 'A', components: ['B', 'C'] },
      { id: 'D', components: [] },
    ]);
    expect(Object.fromEntries(levels)).toEqual({ D: 0, C: 1, B: 2, A: 3 });
  });

  it('ignores components outside the batch and does not loop on a cycle', () => {
    expect(Object.fromEntries(componentLevels([{ id: 'X', components: ['not-in-batch'] }]))).toEqual({ X: 0 });
    const cyc = componentLevels([
      { id: 'P', components: ['Q'] },
      { id: 'Q', components: ['P'] },
    ]);
    expect(cyc.size).toBe(2);
  });
});
