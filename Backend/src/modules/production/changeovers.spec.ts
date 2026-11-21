import { ValidationFailedError } from '../../common/errors/app-errors';
import { day } from '../intelligence/intelligence.fixture';
import { smedSummary, validateChangeovers, type ChangeoverFact } from './changeovers';

const A = 'a'.repeat(24);
const B = 'b'.repeat(24);
const C = 'c'.repeat(24);
const exists = (id: string) => [A, B, C].includes(id);

function fields(fn: () => unknown): Record<string, string> {
  try {
    fn();
  } catch (e) {
    if (e instanceof ValidationFailedError) return (e.getResponse() as { fields: Record<string, string> }).fields;
    throw e;
  }
  throw new Error('expected a validation error');
}

describe('validateChangeovers (owner decision D11)', () => {
  const entry = { changeoverTime: 60 };
  const line = { fromProductId: A, toProductId: B, totalMinutes: 75, internalMinutes: 45, externalMinutes: 30 };

  it('accepts consistent lines with or without activities', () => {
    expect(validateChangeovers({}, entry, exists)).toEqual([]);
    expect(validateChangeovers({ changeovers: [line] }, entry, exists)).toEqual([
      { ...line, activities: [], position: 0 },
    ]);
    const withActivities = validateChangeovers(
      {
        changeovers: [
          {
            ...line,
            activities: [
              { description: 'Unclamp and swap mould', minutes: 30, kind: 'internal' },
              { description: 'Purge and first-off check', minutes: 15 },
              { description: 'Pre-heat next mould', minutes: 30, kind: 'external' },
            ],
          },
        ],
      },
      entry,
      exists,
    );
    expect(withActivities[0].activities.map((a) => a.kind)).toEqual(['internal', 'internal', 'external']);
  });

  it('requires total = internal + external and a real change of product', () => {
    expect(fields(() => validateChangeovers({ changeovers: [{ ...line, totalMinutes: 70 }] }, entry, exists))).toEqual({
      'changeovers.0.totalMinutes': 'Total (70) must equal internal (45) + external (30) minutes',
    });
    expect(
      fields(() => validateChangeovers({ changeovers: [{ ...line, toProductId: A }] }, entry, exists))[
        'changeovers.0.toProductId'
      ],
    ).toBe('A changeover goes to a different product');
    expect(
      fields(() =>
        validateChangeovers(
          { changeovers: [{ ...line, totalMinutes: 0, internalMinutes: 0, externalMinutes: 0 }] },
          entry,
          exists,
        ),
      )['changeovers.0.totalMinutes'],
    ).toBe('Must be more than 0');
    expect(
      fields(() => validateChangeovers({ changeovers: [{ ...line, fromProductId: 'd'.repeat(24) }] }, entry, exists))[
        'changeovers.0.fromProductId'
      ],
    ).toBe('Product does not exist');
  });

  it('keeps internal minutes within the entry’s changeover time', () => {
    const f = fields(() =>
      validateChangeovers(
        {
          changeovers: [
            line,
            { fromProductId: B, toProductId: C, totalMinutes: 20, internalMinutes: 20, externalMinutes: 0 },
          ],
        },
        entry,
        exists,
      ),
    );
    expect(f.changeovers).toBe(
      'Internal changeover minutes add up to 65, more than the 60 minutes of changeover on the entry',
    );
  });

  it('refuses activities that do not add up', () => {
    const f = fields(() =>
      validateChangeovers(
        {
          changeovers: [
            {
              ...line,
              activities: [
                { description: 'Swap mould', minutes: 40, kind: 'internal' },
                { description: 'Pre-heat', minutes: 30, kind: 'external' },
              ],
            },
          ],
        },
        entry,
        exists,
      ),
    );
    expect(f['changeovers.0.activities']).toBe('Internal activities add up to 40, not 45 minutes');
    expect(
      fields(() =>
        validateChangeovers(
          { changeovers: [{ ...line, activities: [{ description: '', minutes: 0, kind: 'during' }] }] },
          entry,
          exists,
        ),
      ),
    ).toMatchObject({
      'changeovers.0.activities.0.description': 'Describe the activity',
      'changeovers.0.activities.0.minutes': 'Must be more than 0',
      'changeovers.0.activities.0.kind': 'Choose internal or external',
    });
  });
});

describe('smedSummary', () => {
  const f = (k: number, from: string, to: string, internal: number, external: number): ChangeoverFact => ({
    machine: 'M1',
    date: day(-k),
    fromProductId: from,
    toProductId: to,
    internal,
    external,
  });

  it('summarises transitions with the gap to their own best internal time', () => {
    const s = smedSummary([f(1, A, B, 50, 10), f(5, A, B, 40, 20), f(9, A, B, 60, 0), f(3, B, A, 30, 30)]);
    expect(s).toMatchObject({ changeovers: 4, internalMinutes: 180, externalMinutes: 60, internalShare: 75 });
    expect(s.transitions[0]).toMatchObject({
      fromProductId: A,
      toProductId: B,
      count: 3,
      avgInternal: 50,
      avgExternal: 10,
      internalShare: 83.3,
      bestInternal: 40,
      gapToBest: 30, // (50 − 40) + (40 − 40) + (60 − 40)
    });
    expect(s.transitions[1]).toMatchObject({ fromProductId: B, count: 1, gapToBest: 0 });
  });
});
