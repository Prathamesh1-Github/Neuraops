import { BadRequestError } from '../../common/errors/app-errors';

/**
 * FMEA risk-prioritisation methods (owner decision OI-9, 2026-11-21).
 *
 * The default and only method today is the **traditional RPN** (Severity × Occurrence × Detection). It is
 * not the AIAG & VDA 2019 Action Priority method and must not be presented as compliance with it. Action
 * Priority can be added later as another entry in METHODS, built from the verified official table, never
 * from memory.
 *
 * Every assessment stores its inputs, the method key and version and the result the method gave at that
 * time (oi_fmea_ratings). Results are never recalculated, so changing or adding a method leaves earlier
 * assessments exactly as they were.
 */

export interface FmeaRatingInput {
  severity: number;
  occurrence: number;
  detection: number;
}

export interface FmeaMethod {
  key: string;
  version: number;
  label: string;
  description: string;
  /** What is stored as the assessment's result. */
  compute: (r: FmeaRatingInput) => Record<string, number | string>;
  /** Number used to rank assessments made with this method (higher = act sooner). */
  rank: (result: Record<string, unknown>) => number;
  /** Short display of a stored result. */
  display: (result: Record<string, unknown>) => string;
  notes: string[];
}

const RPN: FmeaMethod = {
  key: 'rpn',
  version: 1,
  label: 'Traditional RPN (Severity × Occurrence × Detection)',
  description:
    'Risk Priority Number = S × O × D, each rated 1–10 by the team (1–1,000). This is the traditional method, not the AIAG & VDA 2019 Action Priority method.',
  compute: ({ severity, occurrence, detection }) => ({ rpn: severity * occurrence * detection }),
  rank: (result) => Number(result.rpn ?? 0),
  display: (result) => `RPN ${Number(result.rpn ?? 0)}`,
  notes: [
    'Ratings are the team’s judgement on 1–10 scales; NeuraOps never rates automatically.',
    'Items are ranked by RPN; no RPN threshold is applied. Equal RPNs can hide very different risks, so a high severity deserves attention whatever the RPN.',
    'Not AIAG & VDA 2019 Action Priority. That method can be added later from the verified official table.',
  ],
};

export const FMEA_METHODS: Readonly<Record<string, FmeaMethod>> = { [RPN.key]: RPN };
export const DEFAULT_FMEA_METHOD = RPN.key;

/** The method new assessments use: a known company setting, else the default. */
export function activeFmeaMethod(setting?: unknown): FmeaMethod {
  return (typeof setting === 'string' && FMEA_METHODS[setting]) || FMEA_METHODS[DEFAULT_FMEA_METHOD];
}

/** Method of a stored assessment (also for keys a later version may no longer offer). */
export function methodOf(key: string): FmeaMethod | null {
  return FMEA_METHODS[key] ?? null;
}

export function describeMethod(m: FmeaMethod) {
  return { key: m.key, version: m.version, label: m.label, description: m.description, notes: m.notes };
}

/** Validate a person's ratings: whole numbers 1–10. */
export function checkRatings(r: Partial<FmeaRatingInput>): FmeaRatingInput {
  const fields: Record<string, string> = {};
  for (const k of ['severity', 'occurrence', 'detection'] as const) {
    const v = r[k];
    if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 10) fields[k] = 'A whole number from 1 to 10';
  }
  if (Object.keys(fields).length)
    throw new BadRequestError('Rate severity, occurrence and detection from 1 to 10', fields);
  return { severity: r.severity!, occurrence: r.occurrence!, detection: r.detection! };
}

export interface StoredRating {
  stage: 'INITIAL' | 'REVISED';
  method: string;
  methodVersion: number;
  result: unknown;
  createdAt: Date;
}

/**
 * The assessment that stands for an item: the latest revised one if any, else the latest initial one.
 * Its rank is only comparable with items assessed by the same method and version.
 */
export function currentRating<T extends StoredRating>(ratings: readonly T[]): T | null {
  const latest = (stage: StoredRating['stage']) =>
    ratings
      .filter((r) => r.stage === stage)
      .reduce<T | null>((a, r) => (!a || r.createdAt > a.createdAt ? r : a), null);
  return latest('REVISED') ?? latest('INITIAL');
}

export function rankOf(r: StoredRating | null): number | null {
  if (!r) return null;
  const m = methodOf(r.method);
  return m ? m.rank(r.result as Record<string, unknown>) : null;
}

export const FMEA_STATUSES = ['open', 'action_planned', 'action_taken', 'closed'] as const;
export type FmeaStatus = (typeof FMEA_STATUSES)[number];

/** What an item must have before it can take a status. */
export function statusProblem(
  to: FmeaStatus,
  item: { recommendedAction: string | null; actionTaken: string | null; ratings: number },
): string | null {
  if (to === 'action_planned' && !item.recommendedAction) return 'Record the recommended action first.';
  if (to === 'action_taken' && !item.actionTaken) return 'Describe the action taken first.';
  if (to === 'closed' && !item.ratings) return 'Rate the item at least once before closing it.';
  return null;
}

export const EVIDENCE_DAYS = 90;

/**
 * Recorded occurrence of a defect type on machine entries (shown beside the occurrence rating, never used
 * to set it). Defect lines are optional, so the rate is a lower bound: unclassified scrap may hide more.
 */
export function occurrenceEvidence(
  entries: ReadonlyArray<{
    total: number;
    scrap: number;
    rework: number;
    lines: Array<{ typeId: string; qty: number }>;
  }>,
  typeId: string,
) {
  const units = entries.reduce((s, e) => s + e.total, 0);
  const withLines = entries.filter((e) => e.lines.length > 0);
  const defectUnits = entries.reduce(
    (s, e) => s + e.lines.filter((l) => l.typeId === typeId).reduce((a, l) => a + l.qty, 0),
    0,
  );
  const recorded = entries.reduce((s, e) => s + e.scrap + e.rework, 0);
  const classified = entries.reduce((s, e) => s + e.lines.reduce((a, l) => a + l.qty, 0), 0);
  return {
    days: EVIDENCE_DAYS,
    entries: entries.length,
    entriesWithLines: withLines.length,
    units,
    defectUnits,
    ppm: units > 0 ? Math.round((defectUnits / units) * 1e6) : null,
    classifiedShare: recorded > 0 ? Math.round((classified / recorded) * 1000) / 10 : null,
    note: 'From the optional defect lines on machine entries: a lower bound, because unclassified scrap and rework may include this defect. Shown for reference; the occurrence rating stays the team’s judgement.',
  };
}
