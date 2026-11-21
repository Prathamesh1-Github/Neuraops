import { round } from '../intelligence/engine/stats';
import type { Direction } from '../intelligence/engine/types';

/**
 * Improvement project lifecycle (one record, whatever the methodology). PDCA, DMAIC and A3 are views
 * over the same stages, so nothing is entered twice.
 */

export const STAGES = [
  'identified',
  'baseline',
  'target',
  'investigation',
  'plan',
  'approved',
  'implementation',
  'measurement',
  'evaluation',
  'standardised',
  'monitoring',
  'closed',
  'cancelled',
] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABELS: Record<Stage, string> = {
  identified: 'Problem identified',
  baseline: 'Baseline established',
  target: 'Target defined',
  investigation: 'Investigation',
  plan: 'Improvement plan',
  approved: 'Approved',
  implementation: 'Implementation',
  measurement: 'Measurement',
  evaluation: 'Evaluation',
  standardised: 'Standardised',
  monitoring: 'Monitoring',
  closed: 'Closed',
  cancelled: 'Cancelled',
};

const ORDER: readonly Stage[] = STAGES.filter((s) => s !== 'cancelled');

export const PDCA_PHASE: Record<Stage, 'Plan' | 'Do' | 'Check' | 'Act' | '—'> = {
  identified: 'Plan',
  baseline: 'Plan',
  target: 'Plan',
  investigation: 'Plan',
  plan: 'Plan',
  approved: 'Plan',
  implementation: 'Do',
  measurement: 'Check',
  evaluation: 'Check',
  standardised: 'Act',
  monitoring: 'Act',
  closed: '—',
  cancelled: '—',
};

export const DMAIC_PHASE: Record<Stage, 'Define' | 'Measure' | 'Analyse' | 'Improve' | 'Control' | '—'> = {
  identified: 'Define',
  baseline: 'Measure',
  target: 'Measure',
  investigation: 'Analyse',
  plan: 'Improve',
  approved: 'Improve',
  implementation: 'Improve',
  measurement: 'Improve',
  evaluation: 'Improve',
  standardised: 'Control',
  monitoring: 'Control',
  closed: '—',
  cancelled: '—',
};

/** What a project has, for the stage gates. */
export interface GateFacts {
  problemStatement: string;
  kpiId: string | null;
  hasBaseline: boolean;
  targetValue: number | null;
  targetDate: Date | null;
  causes: number;
  hypothesis: string | null;
  actions: number;
  openActions: number;
  hasCheck: boolean;
  decision: 'adopt' | 'adapt' | 'abandon' | null;
  standardisation: string | null;
  lessonsLearned: string | null;
}

export interface TransitionCheck {
  allowed: boolean;
  /** Needs operations.approve rather than operations.manage. */
  needsApproval: boolean;
  problems: string[];
}

/** Stages entered only with operations.approve. */
const APPROVAL_STAGES = new Set<Stage>(['approved', 'standardised', 'closed', 'cancelled']);

export function checkTransition(from: Stage, to: Stage, f: GateFacts, note: string | null): TransitionCheck {
  const problems: string[] = [];
  if (from === to) return { allowed: false, needsApproval: false, problems: ['The project is already at this stage.'] };
  if (from === 'cancelled') problems.push('A cancelled project cannot change stage.');
  const fi = ORDER.indexOf(from);
  const ti = ORDER.indexOf(to);
  let needsApproval = APPROVAL_STAGES.has(to);

  if (to === 'cancelled') {
    if (!note) problems.push('Say why the project is cancelled.');
    return { allowed: !problems.length, needsApproval: true, problems };
  }
  if (from === 'closed') {
    // Reopen when performance deteriorates.
    needsApproval = true;
    if (!['monitoring', 'investigation', 'plan'].includes(to))
      problems.push('A closed project can be reopened to Investigation, Plan or Monitoring.');
    if (!note) problems.push('Say why the project is reopened.');
    return { allowed: !problems.length, needsApproval, problems };
  }
  if (ti < fi) {
    // Stepping back to revise: always allowed with a note.
    if (!note) problems.push('Say why the project goes back to an earlier stage.');
    return { allowed: !problems.length, needsApproval: false, problems };
  }
  const abandoning = f.decision === 'abandon' && from === 'evaluation' && to === 'closed';
  if (ti > fi + 1 && !abandoning) problems.push(`Move one stage at a time (next: ${STAGE_LABELS[ORDER[fi + 1]]}).`);

  const needs = (cond: boolean, msg: string) => {
    if (!cond) problems.push(msg);
  };
  switch (to) {
    case 'baseline':
      needs(f.problemStatement.trim().length > 0, 'Write the problem statement.');
      break;
    case 'target':
      needs(!f.kpiId || f.hasBaseline, 'Record the baseline measurement of the KPI.');
      break;
    case 'investigation':
      needs(!f.kpiId || f.targetValue !== null, 'Set the target value.');
      needs(f.targetDate !== null, 'Set the target date.');
      break;
    case 'plan':
      needs(
        f.causes > 0 || !!f.hypothesis?.trim(),
        'Record at least one suspected cause or the improvement hypothesis.',
      );
      break;
    case 'approved':
      needs(f.actions > 0, 'Add at least one action to the plan.');
      break;
    case 'evaluation':
      needs(!f.kpiId || f.hasCheck, 'Record a check measurement after the change.');
      break;
    case 'standardised':
      needs(f.decision === 'adopt' || f.decision === 'adapt', 'Record the decision (adopt or adapt).');
      needs(!!f.standardisation?.trim(), 'Describe the standard (procedure, setting or document) that keeps the gain.');
      break;
    case 'closed':
      if (abandoning) break;
      needs(!!f.lessonsLearned?.trim(), 'Record the lessons learned.');
      needs(f.openActions === 0, 'Finish or cancel the open actions.');
      break;
    default:
      break;
  }
  return { allowed: !problems.length, needsApproval, problems };
}

export interface Evaluation {
  baseline: number | null;
  actual: number | null;
  target: number | null;
  change: number | null;
  changePct: number | null;
  /** Share of the planned improvement achieved (baseline → target), %. */
  targetAchievement: number | null;
  outcome: 'target-met' | 'improved' | 'no-change' | 'worse' | 'insufficient-data';
  comparable: boolean;
  notes: string[];
  label: string;
}

/**
 * Calculated comparison of a check against the baseline and target. It never decides: an approver
 * records adopt / adapt / abandon. "No change" when the move is below `tolerance` (KPI units).
 */
export function evaluate(
  input: {
    baseline: { value: number | null; kpiVersion: number; records: number } | null;
    check: { value: number | null; kpiVersion: number; records: number } | null;
    target: number | null;
    direction: Direction;
  },
  tolerance = 0.1,
): Evaluation {
  const { baseline, check, target, direction } = input;
  const notes: string[] = [];
  const b = baseline?.value ?? null;
  const a = check?.value ?? null;
  if (b === null || a === null) {
    return {
      baseline: b,
      actual: a,
      target,
      change: null,
      changePct: null,
      targetAchievement: null,
      outcome: 'insufficient-data',
      comparable: false,
      notes: ['A baseline and a check measurement with data are both needed.'],
      label: 'Not enough data to compare',
    };
  }
  let comparable = true;
  if (baseline!.kpiVersion !== check!.kpiVersion) {
    comparable = false;
    notes.push(
      `The KPI definition changed between the baseline (v${baseline!.kpiVersion}) and the check (v${check!.kpiVersion}).`,
    );
  }
  const ratio = baseline!.records ? check!.records / baseline!.records : null;
  if (ratio !== null && (ratio < 0.5 || ratio > 2))
    notes.push(
      `The check is based on ${check!.records} records vs ${baseline!.records} for the baseline: volumes differ a lot, read the comparison with care.`,
    );
  const change = round(a - b, 2)!;
  const better = direction === 'lower-better' ? -change : change;
  const changePct = b !== 0 ? round(((a - b) / Math.abs(b)) * 100, 2) : null;
  let targetAchievement: number | null = null;
  if (target !== null && target !== b) targetAchievement = round(((a - b) / (target - b)) * 100, 1);
  const met =
    target !== null &&
    (direction === 'lower-better' ? a <= target : direction === 'higher-better' ? a >= target : false);
  const outcome: Evaluation['outcome'] = met
    ? 'target-met'
    : Math.abs(change) < tolerance
      ? 'no-change'
      : better > 0
        ? 'improved'
        : 'worse';
  const label = {
    'target-met': 'Target met',
    improved: 'Improved, target not yet met',
    'no-change': 'No meaningful change',
    worse: 'Worse than the baseline',
    'insufficient-data': 'Not enough data',
  }[outcome];
  notes.push('A calculated comparison. Whether the change worked, and whether to keep it, is decided by an approver.');
  return { baseline: b, actual: a, target, change, changePct, targetAchievement, outcome, comparable, notes, label };
}
