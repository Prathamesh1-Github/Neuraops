/** Shapes and labels of the Poka-Yoke API (owner decision OI-10). */

export type PokaStatus = 'proposed' | 'trial' | 'verified' | 'rejected';

interface Window {
  from: string;
  to: string;
  entries: number;
  entriesWithLines: number;
  units: number;
  scrapRate: number | null;
  defectUnits: number | null;
  defectPpm: number | null;
  classifiedShare: number | null;
}

export interface PokaYoke {
  id: string;
  number: string;
  title: string;
  description: string;
  kind: 'prevention' | 'detection';
  method: 'contact' | 'fixed_value' | 'motion_step';
  status: PokaStatus;
  defectType: { id: string; code: string; name: string } | null;
  fmeaItem: { id: string; number: string; failureMode: string } | null;
  project: { id: string; number: string; title: string } | null;
  problem: { id: string; number: string; title: string } | null;
  machineCode: string | null;
  product: { id: string; code: string; name: string } | null;
  trialFrom: string | null;
  trialTo: string | null;
  testResult: string | null;
  verificationEvidence: string | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  rejectionReason: string | null;
  createdBy: string | null;
  createdAt: string;
  effectiveness?: {
    days: number;
    before: Window;
    during: Window;
    change: { scrapRatePp: number | null; defectPpm: number | null };
    notes: string[];
  } | null;
}

export const POKA_STATUS: Record<PokaStatus, { label: string; tone: 'muted' | 'info' | 'good' | 'bad' }> = {
  proposed: { label: 'Proposed', tone: 'muted' },
  trial: { label: 'On trial', tone: 'info' },
  verified: { label: 'Verified', tone: 'good' },
  rejected: { label: 'Rejected', tone: 'bad' },
};

export const POKA_KIND: Record<PokaYoke['kind'], string> = {
  prevention: 'Prevention (makes the error impossible)',
  detection: 'Detection (signals it at once)',
};

export const POKA_METHOD: Record<PokaYoke['method'], string> = {
  contact: 'Contact (shape, size, position)',
  fixed_value: 'Fixed value (count, quantity)',
  motion_step: 'Motion step (sequence)',
};
