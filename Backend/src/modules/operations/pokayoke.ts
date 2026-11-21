import { addDays, dayKey } from '../../common/utils/dates';

/**
 * Poka-Yoke (mistake-proofing) proposals (owner decision OI-10): proposed → trial → verified or rejected.
 * Only an approver verifies, with evidence. The recorded defect rates before and during the trial are shown
 * as evidence for that decision; they never verify a proposal on their own.
 */

export const POKA_KINDS = ['prevention', 'detection'] as const;
export const POKA_METHODS = ['contact', 'fixed_value', 'motion_step'] as const;
export const POKA_STATUSES = ['proposed', 'trial', 'verified', 'rejected'] as const;
export type PokaStatus = (typeof POKA_STATUSES)[number];

/** Status changes a manager may make (verification is a separate, approver-only act). */
const MANAGER_MOVES: Record<PokaStatus, PokaStatus[]> = {
  proposed: ['trial', 'rejected'],
  trial: ['proposed', 'rejected'],
  rejected: ['proposed'],
  verified: [],
};

export function moveProblem(
  from: PokaStatus,
  to: PokaStatus,
  item: { trialFrom: Date | null; rejectionReason: string | null },
): string | null {
  if (to === 'verified') return 'Verification is recorded by an approver with evidence (POST …/verify).';
  if (from === 'verified') return 'A verified proposal is kept as verified.';
  if (!MANAGER_MOVES[from].includes(to)) return `A ${from} proposal cannot move to ${to}.`;
  if (to === 'trial' && !item.trialFrom) return 'Set the trial start date first.';
  if (to === 'rejected' && !item.rejectionReason) return 'Say why the proposal is rejected.';
  return null;
}

export function verifyProblem(status: PokaStatus, evidence: string | null | undefined): string | null {
  if (status !== 'trial') return 'Only a proposal on trial can be verified.';
  if (!evidence?.trim()) return 'Verification needs evidence: what showed the device works.';
  return null;
}

export interface EntryFacts {
  date: Date;
  total: number;
  scrap: number;
  rework: number;
  lines: Array<{ typeId: string; qty: number }>;
}

/** Longest comparison window, in days. */
export const MAX_WINDOW_DAYS = 90;

function windowFacts(entries: readonly EntryFacts[], typeId: string | null, from: Date, toExcl: Date) {
  const list = entries.filter((e) => e.date >= from && e.date < toExcl);
  const units = list.reduce((s, e) => s + e.total, 0);
  const scrap = list.reduce((s, e) => s + e.scrap, 0);
  const recorded = list.reduce((s, e) => s + e.scrap + e.rework, 0);
  const classified = list.reduce((s, e) => s + e.lines.reduce((a, l) => a + l.qty, 0), 0);
  const defectUnits = typeId
    ? list.reduce((s, e) => s + e.lines.filter((l) => l.typeId === typeId).reduce((a, l) => a + l.qty, 0), 0)
    : null;
  return {
    from: dayKey(from),
    to: dayKey(addDays(toExcl, -1)),
    entries: list.length,
    entriesWithLines: list.filter((e) => e.lines.length > 0).length,
    units,
    scrapRate: units > 0 ? Math.round((scrap / units) * 1e6) / 1e4 : null,
    defectUnits,
    defectPpm: defectUnits !== null && units > 0 ? Math.round((defectUnits / units) * 1e6) : null,
    classifiedShare: recorded > 0 ? Math.round((classified / recorded) * 1000) / 10 : null,
  };
}

/**
 * Recorded scrap rate and (with a defect type) the defect's rate in the trial period and in a window of the
 * same length just before it (at most 90 days each). Evidence for the approver; never a verdict.
 */
export function effectiveness(
  entries: readonly EntryFacts[],
  typeId: string | null,
  trialFrom: Date,
  trialToExcl: Date,
) {
  const days = Math.min(
    Math.max(Math.round((trialToExcl.getTime() - trialFrom.getTime()) / 86_400_000), 1),
    MAX_WINDOW_DAYS,
  );
  const duringFrom = addDays(trialToExcl, -days);
  const before = windowFacts(entries, typeId, addDays(duringFrom, -days), duringFrom);
  const during = windowFacts(entries, typeId, duringFrom, trialToExcl);
  const diff = (a: number | null, b: number | null) =>
    a === null || b === null ? null : Math.round((b - a) * 1e4) / 1e4;
  const notes = [
    'Both windows use the same machine/product scope and the same length.',
    'Defect rates come from the optional defect lines, so they are lower bounds; compare the classified shares before relying on them.',
    'Other changes in the same period can also move these rates: the comparison supports a verification, it does not make one.',
  ];
  if (before.entries === 0 || during.entries === 0)
    notes.unshift('One of the windows has no production entries, so there is nothing to compare.');
  return {
    days,
    before,
    during,
    change: {
      scrapRatePp: diff(before.scrapRate, during.scrapRate),
      defectPpm: diff(before.defectPpm, during.defectPpm),
    },
    notes,
  };
}
