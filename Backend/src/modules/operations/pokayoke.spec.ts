import { addDays } from '../../common/utils/dates';
import { day } from '../intelligence/intelligence.fixture';
import { effectiveness, moveProblem, verifyProblem, type EntryFacts } from './pokayoke';

describe('Poka-Yoke status rules (owner decision OI-10)', () => {
  const item = { trialFrom: null, rejectionReason: null };

  it('never lets a manager mark a proposal verified', () => {
    expect(moveProblem('trial', 'verified', { ...item, trialFrom: day(-5) })).toMatch(/approver with evidence/);
  });

  it('needs a trial start for a trial and a reason for a rejection', () => {
    expect(moveProblem('proposed', 'trial', item)).toMatch(/trial start date/);
    expect(moveProblem('proposed', 'trial', { ...item, trialFrom: day(-1) })).toBeNull();
    expect(moveProblem('trial', 'rejected', item)).toMatch(/why/);
    expect(moveProblem('trial', 'rejected', { ...item, rejectionReason: 'Did not fit the mould' })).toBeNull();
    expect(moveProblem('rejected', 'proposed', item)).toBeNull();
    expect(moveProblem('rejected', 'trial', { ...item, trialFrom: day(-1) })).toMatch(/cannot move/);
    expect(moveProblem('verified', 'proposed', item)).toMatch(/kept as verified/);
  });

  it('verifies only a proposal on trial, and only with evidence', () => {
    expect(verifyProblem('proposed', 'x')).toMatch(/on trial/);
    expect(verifyProblem('trial', '   ')).toMatch(/needs evidence/);
    expect(verifyProblem('trial', undefined)).toMatch(/needs evidence/);
    expect(verifyProblem('trial', 'No black specks in 4 weeks; alarm tripped twice')).toBeNull();
  });
});

describe('effectiveness', () => {
  const e = (offset: number, scrap: number, lines: EntryFacts['lines'] = []): EntryFacts => ({
    date: day(offset),
    total: 10_000,
    scrap,
    rework: 0,
    lines,
  });

  it('compares equal windows before and during the trial', () => {
    const entries = [
      e(-20, 200, [{ typeId: 't1', qty: 150 }]),
      e(-15, 200, [{ typeId: 't1', qty: 100 }]),
      e(-8, 100, [{ typeId: 't1', qty: 20 }]),
      e(-3, 100),
    ];
    const r = effectiveness(entries, 't1', day(-10), addDays(day(0), 1));
    expect(r.days).toBe(11);
    expect(r.before).toMatchObject({
      entries: 2,
      units: 20_000,
      scrapRate: 2,
      defectUnits: 250,
      defectPpm: 12_500,
      classifiedShare: 62.5,
    });
    expect(r.during).toMatchObject({
      entries: 2,
      units: 20_000,
      scrapRate: 1,
      defectUnits: 20,
      defectPpm: 1000,
      classifiedShare: 10,
    });
    expect(r.change).toEqual({ scrapRatePp: -1, defectPpm: -11_500 });
    expect(r.notes.join(' ')).toMatch(/does not make one/);
  });

  it('caps each window at 90 days and says when there is nothing to compare', () => {
    const r = effectiveness([e(-3, 10)], null, day(-200), addDays(day(0), 1));
    expect(r.days).toBe(90);
    expect(r.before.entries).toBe(0);
    expect(r.during.defectPpm).toBeNull(); // no defect type linked
    expect(r.notes[0]).toMatch(/nothing to compare/);
  });
});
