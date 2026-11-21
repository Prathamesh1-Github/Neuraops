/**
 * 5S audits (owner decision D13, 2026-11-21): a standard checklist and scoring method by default; companies
 * may add their own items and switch standard ones off, while the scoring structure stays the same.
 *
 * Scoring method v1:
 *   - each item 0–4 (see SCORE_SCALE) or N/A;
 *   - pillar score = mean of its scored items ÷ 4 × 100 (N/A items left out);
 *   - overall score = mean of the pillar scores, each pillar weighted equally, so a company with more items
 *     in one pillar is still scored on the same five-pillar structure;
 *   - a pillar with no scored item has no score and is left out of the overall (and says so).
 */

export const SCORING_VERSION = 1;

export const PILLARS = ['sort', 'set_in_order', 'shine', 'standardise', 'sustain'] as const;
export type Pillar = (typeof PILLARS)[number];

export const PILLAR_LABELS: Record<Pillar, string> = {
  sort: 'Sort (Seiri)',
  set_in_order: 'Set in order (Seiton)',
  shine: 'Shine (Seiso)',
  standardise: 'Standardise (Seiketsu)',
  sustain: 'Sustain (Shitsuke)',
};

export const SCORE_SCALE: ReadonlyArray<{ score: number; label: string }> = [
  { score: 0, label: 'Not in place' },
  { score: 1, label: 'Started' },
  { score: 2, label: 'Partly in place' },
  { score: 3, label: 'Mostly in place' },
  { score: 4, label: 'Fully in place and sustained' },
];

/** The standard checklist every company starts with (codes are stable; texts are the default wording). */
export const STANDARD_ITEMS: ReadonlyArray<{ code: string; pillar: Pillar; text: string }> = [
  { code: 'S1-1', pillar: 'sort', text: 'Only what is needed for current work is at the workplace' },
  { code: 'S1-2', pillar: 'sort', text: 'Unneeded tools, moulds and parts are red-tagged or removed' },
  { code: 'S1-3', pillar: 'sort', text: 'No obsolete documents, notices or instructions are posted' },
  { code: 'S1-4', pillar: 'sort', text: 'Scrap and rejected parts are segregated in marked bins' },
  { code: 'S2-1', pillar: 'set_in_order', text: 'Every tool, gauge and mould has a marked home' },
  { code: 'S2-2', pillar: 'set_in_order', text: 'Locations are labelled and items are returned after use' },
  { code: 'S2-3', pillar: 'set_in_order', text: 'Walkways, exits and fire equipment are marked and unobstructed' },
  {
    code: 'S2-4',
    pillar: 'set_in_order',
    text: 'Material and work in progress are stored in marked, identified areas',
  },
  { code: 'S3-1', pillar: 'shine', text: 'Machines, moulds and floors are clean; no spilled granules, oil or water' },
  { code: 'S3-2', pillar: 'shine', text: 'A cleaning schedule is posted and followed' },
  { code: 'S3-3', pillar: 'shine', text: 'Sources of dirt and leaks are identified and tagged' },
  { code: 'S3-4', pillar: 'shine', text: 'Cleaning includes inspection, and abnormalities are reported' },
  { code: 'S4-1', pillar: 'standardise', text: 'Standard work and 5S standards are displayed at the workplace' },
  {
    code: 'S4-2',
    pillar: 'standardise',
    text: 'Visual controls (labels, colour codes, shadow boards) are used consistently',
  },
  { code: 'S4-3', pillar: 'standardise', text: 'Findings of the previous audit have been acted on' },
  { code: 'S4-4', pillar: 'standardise', text: 'Responsibilities for each area are assigned and visible' },
  { code: 'S5-1', pillar: 'sustain', text: '5S audits are done on schedule' },
  { code: 'S5-2', pillar: 'sustain', text: 'People know the 5S standards for their area' },
  { code: 'S5-3', pillar: 'sustain', text: 'Improvements are recognised and shared' },
  { code: 'S5-4', pillar: 'sustain', text: '5S checks are part of the start and end of every shift' },
];

export interface ScoredItem {
  pillar: Pillar;
  /** 0–4, or null for N/A. */
  score: number | null;
}

const r1 = (x: number) => Math.round(x * 10) / 10;

export function scoreAudit(items: readonly ScoredItem[]) {
  const pillars = PILLARS.map((p) => {
    const scored = items.filter((i) => i.pillar === p && i.score !== null) as Array<{ pillar: Pillar; score: number }>;
    const na = items.filter((i) => i.pillar === p && i.score === null).length;
    const score = scored.length ? r1((scored.reduce((s, i) => s + i.score, 0) / scored.length / 4) * 100) : null;
    return { pillar: p, label: PILLAR_LABELS[p], score, items: scored.length, notApplicable: na };
  });
  const withScore = pillars.filter((p) => p.score !== null);
  return {
    scoringVersion: SCORING_VERSION,
    overall: withScore.length ? r1(withScore.reduce((s, p) => s + p.score!, 0) / withScore.length) : null,
    pillars,
    notes: pillars
      .filter((p) => p.score === null)
      .map((p) => `${p.label} has no scored item, so it is left out of the overall score.`),
  };
}
