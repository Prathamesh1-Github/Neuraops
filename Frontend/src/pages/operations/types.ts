/** Shapes returned by /api/v1/operations (Backend/src/modules/operations). */

export type Readiness = 'ready' | 'partial' | 'not-ready';
export type ProblemStatus = 'detected' | 'validated' | 'in_project' | 'resolved' | 'dismissed';

export interface FrameworkRef {
  key: string;
  name: string;
  why: string;
  readiness: Readiness;
  availableIn: string[];
}

export interface PriorityFactor {
  key: string;
  label: string;
  weight: number;
  value: number | null;
  points: number;
  note: string;
}

export interface Problem {
  id: string;
  number: string;
  ruleKey: string;
  rule: string;
  category: string;
  kind: 'anomaly' | 'deviation';
  title: string;
  status: ProblemStatus;
  scopeLabel: string;
  scope: Record<string, string | null>;
  kpiId: string | null;
  kpiName: string | null;
  unit: string | null;
  window: { from: string; to: string };
  baseline: { value: number | null; from: string | null; to: string | null } | null;
  actual: number | null;
  target: number | null;
  deviation: number | null;
  trend: 'worsening' | 'improving' | 'stable' | 'n/a';
  impact: { value: number; unit: string; basis: string; note: string } | { hidden: true; unit: string } | null;
  confidence: 'high' | 'medium' | 'low';
  confidenceReason: string;
  reason: string;
  evidence: string[];
  limitations: string[];
  drill: { report: string; filters: Record<string, string>; from: string; to: string } | null;
  detectedSnapshot: { reason: string; at: string };
  priority: {
    score: number;
    calculatedLevel: number;
    level: number;
    label: string;
    overridden: boolean;
    rationale: string | null;
    overriddenBy: string | null;
    overriddenAt: string | null;
    breakdown: { factors: PriorityFactor[]; method: string };
  };
  occurrences: number;
  firstDetectedAt: string;
  lastDetectedAt: string;
  recurrenceOfId: string | null;
  validated: { at: string; by: string; note: string | null } | null;
  dismissed: { at: string; by: string; reason: string; suppressedUntil: string | null } | null;
  resolvedAt: string | null;
  project: { id: string; number: string; title: string; stage: string } | null;
  frameworks: FrameworkRef[];
  history?: Array<{ id: string; number: string; status: string; firstDetectedAt: string; resolvedAt: string | null; dismissedReason: string | null }>;
}

export interface Person {
  userId: string;
  name: string;
  email: string;
  role?: string;
}

export interface Measurement {
  id: string;
  kind: 'baseline' | 'check' | 'monitor';
  kpiId: string;
  kpiVersion: number;
  from: string;
  to: string;
  value: number | null;
  unit: string;
  basis: string;
  recordsUsed: Record<string, number> | null;
  notes: string[];
  completeness: string;
  reason: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface Evaluation {
  baseline: number | null;
  actual: number | null;
  target: number | null;
  change: number | null;
  changePct: number | null;
  targetAchievement: number | null;
  outcome: 'target-met' | 'improved' | 'no-change' | 'worse' | 'insufficient-data';
  comparable: boolean;
  notes: string[];
  label: string;
}

export interface WhyChain {
  id: string;
  effect: string;
  steps: Array<{ answer: string; evidence: string | null }>;
  causeId: string | null;
  concludedAt: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface Project {
  id: string;
  number: string;
  title: string;
  problemStatement: string;
  source: string;
  methodology: 'pdca' | 'dmaic' | 'a3' | 'quick_fix';
  frameworks: Array<{ key: string; name: string; readiness: Readiness }>;
  suggestedFrameworks: FrameworkRef[];
  stage: string;
  stageLabel: string;
  pdca: string;
  dmaic: string;
  category: string | null;
  scope: Record<string, string | null>;
  process: string | null;
  department: string | null;
  kpi: { id: string; name: string; unit: string | null; direction: string | null; basis: string | null; version: number | null; dims: string[] } | null;
  kpiHidden: boolean;
  targetValue: number | null;
  targetDate: string | null;
  hypothesis: string | null;
  intervention: string | null;
  dataQualityNote: string | null;
  estimatedBenefit: { value: number | null; note: string | null; basis: string } | null;
  verifiedBenefit: { value: number | null; note: string | null; by: string | null; at: string | null } | null;
  decision: { decision: string; note: string | null; by: string | null; at: string | null } | null;
  standardisation: string | null;
  lessonsLearned: string | null;
  owner: Person | null;
  startDate: string | null;
  closedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  measurements: Measurement[];
  baseline: Measurement | null;
  baselineHistory: number;
  evaluation: Evaluation | null;
  actions: Array<{ id: string; title: string; description: string | null; phase: string | null; owner: Person | null; dueDate: string | null; status: string; completedAt: string | null; overdue: boolean }>;
  causes: Array<{ id: string; description: string; category: string | null; status: string; evidence: string | null; verifiedBy: string | null; verifiedAt: string | null }>;
  whys: WhyChain[];
  members: Array<{ id: string; role: string; person: Person | null }>;
  events: Array<{ from: string | null; to: string; note: string | null; by: string | null; at: string }>;
  problems: Array<{ id: string; number: string; title: string; status: string }>;
  next: Array<{ stage: string; label: string; allowed: boolean; needsApproval: boolean; problems: string[] }>;
}

export interface ProjectRow {
  id: string;
  number: string;
  title: string;
  methodology: string;
  stage: string;
  stageLabel: string;
  pdca: string;
  dmaic: string;
  category: string | null;
  kpiId: string | null;
  kpiName: string | null;
  unit: string | null;
  baseline: number | null;
  latest: number | null;
  target: number | null;
  targetDate: string | null;
  owner: Person | null;
  openActions: number;
  decision: string | null;
  estimatedBenefit: number | null;
  verifiedBenefit: number | null;
  updatedAt: string;
}

export interface MeasureDef {
  kpiId: string;
  name: string;
  unit: string;
  direction: string;
  basis: string;
  version: number;
  dims: string[];
  minRecords: number;
  canMeasure: boolean;
}
