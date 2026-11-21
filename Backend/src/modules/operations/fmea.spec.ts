import { BadRequestError } from '../../common/errors/app-errors';
import {
  activeFmeaMethod,
  checkRatings,
  currentRating,
  DEFAULT_FMEA_METHOD,
  FMEA_METHODS,
  methodOf,
  occurrenceEvidence,
  rankOf,
  statusProblem,
  type StoredRating,
} from './fmea';

describe('FMEA methods (owner decision OI-9)', () => {
  it('defaults to the traditional RPN, labelled as such and not as Action Priority', () => {
    expect(DEFAULT_FMEA_METHOD).toBe('rpn');
    expect(Object.keys(FMEA_METHODS)).toEqual(['rpn']); // no Action Priority until the verified table is added
    const m = activeFmeaMethod();
    expect(m).toMatchObject({ key: 'rpn', version: 1 });
    expect(m.label).toBe('Traditional RPN (Severity × Occurrence × Detection)');
    expect(m.description).toMatch(/not the AIAG & VDA 2019 Action Priority method/);
    expect(m.compute({ severity: 8, occurrence: 5, detection: 6 })).toEqual({ rpn: 240 });
    expect(m.display({ rpn: 240 })).toBe('RPN 240');
  });

  it('ignores an unknown configured method instead of inventing one', () => {
    expect(activeFmeaMethod('ap').key).toBe('rpn');
    expect(methodOf('ap')).toBeNull();
  });

  it('accepts only whole ratings from 1 to 10', () => {
    // Only the three ratings come back, never other fields of the request (e.g. stage, rationale).
    expect(checkRatings({ severity: 2, occurrence: 3, detection: 4, stage: 'x' } as never)).toEqual({
      severity: 2,
      occurrence: 3,
      detection: 4,
    });
    expect(checkRatings({ severity: 1, occurrence: 10, detection: 5 })).toEqual({
      severity: 1,
      occurrence: 10,
      detection: 5,
    });
    try {
      checkRatings({ severity: 0, occurrence: 4.5, detection: 11 });
      throw new Error('expected a validation error');
    } catch (e) {
      expect(e).toBeInstanceOf(BadRequestError);
      expect((e as BadRequestError).getResponse()).toMatchObject({
        fields: { severity: expect.any(String), occurrence: expect.any(String), detection: expect.any(String) },
      });
    }
  });
});

describe('current assessment', () => {
  const r = (
    stage: StoredRating['stage'],
    day: number,
    result: object,
    method = 'rpn',
    methodVersion = 1,
  ): StoredRating => ({
    stage,
    method,
    methodVersion,
    result,
    createdAt: new Date(2026, 10, day),
  });

  it('is the latest revised rating, else the latest initial one', () => {
    const initial1 = r('INITIAL', 1, { rpn: 300 });
    const initial2 = r('INITIAL', 3, { rpn: 280 });
    expect(currentRating([initial1, initial2])).toBe(initial2);
    const revised = r('REVISED', 2, { rpn: 90 });
    expect(currentRating([initial1, revised, initial2])).toBe(revised);
    expect(currentRating([])).toBeNull();
  });

  it('ranks from the stored result, never recalculating it', () => {
    // A stored result stays as it was recorded even if the inputs would give something else today.
    expect(rankOf(r('INITIAL', 1, { rpn: 123 }))).toBe(123);
    // A method this version does not know cannot be ranked against RPN.
    expect(rankOf(r('INITIAL', 1, { priority: 'H' }, 'ap'))).toBeNull();
    expect(rankOf(null)).toBeNull();
  });
});

describe('statusProblem', () => {
  const item = { recommendedAction: null, actionTaken: null, ratings: 0 };
  it('needs the recorded facts before each status', () => {
    expect(statusProblem('action_planned', item)).toMatch(/recommended action/);
    expect(statusProblem('action_taken', { ...item, recommendedAction: 'x' })).toMatch(/action taken/);
    expect(statusProblem('closed', item)).toMatch(/Rate the item/);
    expect(statusProblem('closed', { ...item, ratings: 1 })).toBeNull();
    expect(statusProblem('open', item)).toBeNull();
  });
});

describe('occurrenceEvidence', () => {
  it('reports the recorded rate of one defect type as a lower bound', () => {
    const e = occurrenceEvidence(
      [
        {
          total: 100_000,
          scrap: 400,
          rework: 0,
          lines: [
            { typeId: 't1', qty: 250 },
            { typeId: 't2', qty: 50 },
          ],
        },
        { total: 100_000, scrap: 200, rework: 0, lines: [] },
      ],
      't1',
    );
    expect(e).toMatchObject({
      entries: 2,
      entriesWithLines: 1,
      units: 200_000,
      defectUnits: 250,
      ppm: 1250,
      classifiedShare: 50,
    });
    expect(e.note).toMatch(/lower bound/);
    expect(occurrenceEvidence([], 't1')).toMatchObject({ ppm: null, classifiedShare: null });
  });
});
