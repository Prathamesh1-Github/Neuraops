import { PILLARS, scoreAudit, STANDARD_ITEMS, type ScoredItem } from './fives';

describe('5S scoring method v1 (owner decision D13)', () => {
  it('has a standard checklist of four items for each of the five pillars', () => {
    for (const p of PILLARS) expect(STANDARD_ITEMS.filter((i) => i.pillar === p)).toHaveLength(4);
    expect(new Set(STANDARD_ITEMS.map((i) => i.code)).size).toBe(20);
  });

  it('scores pillars as mean ÷ 4 × 100 and the overall as the mean of pillars', () => {
    const items: ScoredItem[] = [
      ...STANDARD_ITEMS.map((i) => ({
        pillar: i.pillar,
        score: i.pillar === 'sort' ? 4 : i.pillar === 'shine' ? 2 : 3,
      })),
    ];
    const r = scoreAudit(items);
    expect(r.pillars.map((p) => p.score)).toEqual([100, 75, 50, 75, 75]);
    expect(r.overall).toBe(75);
    expect(r.scoringVersion).toBe(1);
  });

  it('keeps pillars equally weighted when a company adds items to one pillar', () => {
    const base: ScoredItem[] = PILLARS.map((p) => ({ pillar: p, score: 4 }));
    // Five extra company items in Shine, all scored 0: Shine drops, but counts as one pillar of five.
    const r = scoreAudit([...base, ...Array.from({ length: 5 }, () => ({ pillar: 'shine' as const, score: 0 }))]);
    expect(r.pillars.find((p) => p.pillar === 'shine')!.score).toBe(16.7);
    expect(r.overall).toBe(83.3); // (100 × 4 + 16.7) ÷ 5
  });

  it('leaves N/A items and empty pillars out, and says so', () => {
    const r = scoreAudit([
      { pillar: 'sort', score: 2 },
      { pillar: 'sort', score: null },
      { pillar: 'shine', score: 4 },
    ]);
    expect(r.pillars[0]).toMatchObject({ score: 50, items: 1, notApplicable: 1 });
    expect(r.overall).toBe(75);
    expect(r.notes).toHaveLength(3);
    expect(scoreAudit([]).overall).toBeNull();
  });
});
