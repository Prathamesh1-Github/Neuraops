/** Shapes of the FMEA API (Operations Intelligence phase 3, owner decision OI-9). */

export interface FmeaMethodInfo {
  key: string;
  version: number;
  label: string;
  description: string;
  notes: string[];
}

export interface FmeaRating {
  id: string;
  stage: 'initial' | 'revised';
  severity: number;
  occurrence: number;
  detection: number;
  method: { key: string; version: number; label: string };
  result: Record<string, unknown>;
  display: string;
  rank: number | null;
  rationale: string;
  ratedBy: string | null;
  ratedAt: string;
}

export interface FmeaItem {
  id: string;
  number: string;
  processStep: string;
  function: string | null;
  failureMode: string;
  effect: string;
  cause: string;
  preventionControls: string | null;
  detectionControls: string | null;
  recommendedAction: string | null;
  actionOwnerUserId: string | null;
  actionDueDate: string | null;
  actionTaken: string | null;
  status: 'open' | 'action_planned' | 'action_taken' | 'closed';
  problem: { id: string; number: string; title: string } | null;
  project: { id: string; number: string; title: string } | null;
  defectType: { id: string; code: string; name: string } | null;
  machineCode: string | null;
  product: { id: string; code: string; name: string } | null;
  current: FmeaRating | null;
  initial: FmeaRating | null;
  ratings: number;
  createdBy: string | null;
  createdAt: string;
}

export interface FmeaDetail extends FmeaItem {
  history: FmeaRating[];
  evidence: {
    days: number;
    entries: number;
    entriesWithLines: number;
    units: number;
    defectUnits: number;
    ppm: number | null;
    classifiedShare: number | null;
    note: string;
  } | null;
  method: FmeaMethodInfo;
}

export const FMEA_STATUS: Record<FmeaItem['status'], { label: string; tone: 'warn' | 'info' | 'good' | 'muted' }> = {
  open: { label: 'Open', tone: 'warn' },
  action_planned: { label: 'Action planned', tone: 'info' },
  action_taken: { label: 'Action taken', tone: 'good' },
  closed: { label: 'Closed', tone: 'muted' },
};

export type RatingDraft = { severity: number | null; occurrence: number | null; detection: number | null; rationale: string };
export const emptyRating: RatingDraft = { severity: null, occurrence: null, detection: null, rationale: '' };
export const ratingReady = (r: RatingDraft) => !!r.severity && !!r.occurrence && !!r.detection && !!r.rationale.trim();
