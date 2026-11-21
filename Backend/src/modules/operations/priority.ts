import { round } from '../intelligence/engine/stats';
import type { ProblemCategory, Signal } from './detection';

/**
 * Transparent, configurable problem prioritisation. The score is a weighted mean of factors scaled
 * 0–1; factors without data (e.g. no money impact) are left out and the other weights rescaled, and
 * the breakdown is stored with the score. It is a calculated suggestion: management can override the
 * level with a written rationale.
 */

export const PRIORITY_FACTORS = [
  {
    key: 'financial',
    label: 'Financial impact',
    default: 25,
    description: '₹ impact on a log scale up to the reference amount',
  },
  {
    key: 'magnitude',
    label: 'Size of the deviation',
    default: 20,
    description: 'Deviation relative to the rule threshold (3× threshold = full)',
  },
  {
    key: 'quality',
    label: 'Quality impact',
    default: 15,
    description: 'Quality and customer-quality problems score fully, material problems half',
  },
  { key: 'customer', label: 'Customer impact', default: 15, description: 'Delivery and customer-claim problems' },
  {
    key: 'recurrence',
    label: 'Recurrence',
    default: 10,
    description: 'Times re-detected, and recurrence of a resolved problem',
  },
  {
    key: 'urgency',
    label: 'Urgency',
    default: 10,
    description: 'Time left (stock cover vs lead time, overdue orders) or a worsening trend',
  },
  {
    key: 'confidence',
    label: 'Confidence',
    default: 5,
    description: 'Statistical or arithmetic confidence of the detection',
  },
] as const;

export type FactorKey = (typeof PRIORITY_FACTORS)[number]['key'];
export type Weights = Record<FactorKey, number>;

export const DEFAULT_WEIGHTS: Weights = Object.fromEntries(PRIORITY_FACTORS.map((f) => [f.key, f.default])) as Weights;

/** ₹ amount that scores 1 on the financial factor. */
export const DEFAULT_FINANCIAL_REFERENCE = 500_000;

export const PRIORITY_LEVELS = [
  { level: 1, label: 'Critical', min: 70 },
  { level: 2, label: 'High', min: 50 },
  { level: 3, label: 'Medium', min: 30 },
  { level: 4, label: 'Low', min: 0 },
] as const;

export function levelOf(score: number): 1 | 2 | 3 | 4 {
  return PRIORITY_LEVELS.find((l) => score >= l.min)?.level ?? 4;
}

export const levelLabel = (level: number) => PRIORITY_LEVELS.find((l) => l.level === level)?.label ?? 'Low';

const QUALITY: Partial<Record<ProblemCategory, number>> = { quality: 1, 'customer-quality': 1, material: 0.5 };
const CUSTOMER: Partial<Record<ProblemCategory, number>> = { dispatch: 1, 'customer-quality': 1 };

export interface PriorityInput {
  signal: Pick<Signal, 'category' | 'impact' | 'deviation' | 'threshold' | 'confidence' | 'urgency' | 'trend'>;
  occurrences: number;
  isRecurrence: boolean;
}

export interface PriorityBreakdown {
  score: number;
  level: 1 | 2 | 3 | 4;
  factors: Array<{ key: FactorKey; label: string; weight: number; value: number | null; points: number; note: string }>;
  method: string;
}

export function scorePriority(
  input: PriorityInput,
  weights: Weights = DEFAULT_WEIGHTS,
  financialReference = DEFAULT_FINANCIAL_REFERENCE,
): PriorityBreakdown {
  const s = input.signal;
  const money = s.impact?.unit === 'INR' ? Math.max(s.impact.value, 0) : null;
  const values: Record<FactorKey, { value: number | null; note: string }> = {
    financial: {
      value: money === null ? null : Math.min(Math.log10(1 + money) / Math.log10(1 + financialReference), 1),
      note:
        money === null
          ? 'No money impact calculated'
          : `₹${Math.round(money).toLocaleString('en-IN')} (${s.impact!.basis})`,
    },
    magnitude: {
      value:
        s.deviation === null || !s.threshold ? null : Math.min(Math.abs(s.deviation) / (3 * Math.abs(s.threshold)), 1),
      note: s.deviation === null ? 'No numeric deviation' : `Deviation ${s.deviation} vs threshold ${s.threshold}`,
    },
    quality: { value: QUALITY[s.category] ?? 0, note: s.category },
    customer: { value: CUSTOMER[s.category] ?? 0, note: s.category },
    recurrence: {
      value: Math.min((input.occurrences - 1) / 5 + (input.isRecurrence ? 0.5 : 0), 1),
      note: `${input.occurrences} detection(s)${input.isRecurrence ? ', recurrence of a resolved problem' : ''}`,
    },
    urgency: {
      value: Math.max(s.urgency, s.trend === 'worsening' ? 0.7 : 0),
      note: s.trend === 'worsening' ? 'Trend worsening' : 'From the rule',
    },
    confidence: { value: { high: 1, medium: 0.6, low: 0.3 }[s.confidence], note: s.confidence },
  };
  let wsum = 0;
  let acc = 0;
  const factors = PRIORITY_FACTORS.map((f) => {
    const w = Math.max(weights[f.key] ?? 0, 0);
    const v = values[f.key].value;
    if (v !== null) {
      wsum += w;
      acc += w * v;
    }
    return {
      key: f.key,
      label: f.label,
      weight: w,
      value: v === null ? null : round(v, 3),
      points: 0,
      note: values[f.key].note,
    };
  });
  const score = wsum ? round((acc / wsum) * 100, 1)! : 0;
  for (const f of factors) f.points = f.value === null || !wsum ? 0 : round(((f.weight * f.value) / wsum) * 100, 1)!;
  return {
    score,
    level: levelOf(score),
    factors,
    method:
      'Weighted mean of the factors (each 0–1) × 100. Factors without data are left out and the remaining weights rescaled. Levels: ≥ 70 critical, ≥ 50 high, ≥ 30 medium, otherwise low. A calculated suggestion, not a decision.',
  };
}
