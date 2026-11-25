/** D8 slice 5: production orders (see Backend production-order.rules.ts). */
export type OrderStatus = 'draft' | 'planned' | 'released' | 'in_progress' | 'completed' | 'partially_completed' | 'cancelled';
export type OrderPriority = 'low' | 'normal' | 'high' | 'urgent';
export type OrderAction = 'plan' | 'release' | 'unrelease' | 'complete' | 'close' | 'cancel';

export interface OrderProgress {
  ordered: number;
  planned: number;
  runs: number;
  produced: number;
  good: number;
  scrap: number;
  rework: number;
  remaining: number;
  overproduction: number;
  completion: number;
  plannedRemaining: number;
}

export interface ProductionOrder {
  id: string;
  number: string;
  productId: string;
  productCode: string;
  productName: string;
  customerId: string | null;
  customerName: string | null;
  salesOrderId: string | null;
  salesOrderNumber: string | null;
  customerReference: string | null;
  priority: OrderPriority;
  status: OrderStatus;
  plannedStartDate: string | null;
  plannedEndDate: string | null;
  notes: string | null;
  overdue: boolean;
  progress: OrderProgress;
  createdBy: string | null;
  createdAt: string;
  releasedAt: string | null;
  releasedBy: string | null;
  startedAt: string | null;
  closedAt: string | null;
  closedBy: string | null;
  closeReason: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancelReason: string | null;
}

export interface OrderDetail extends ProductionOrder {
  oee: { entries: number; availability: number; performance: number; quality: number; oee: number; runMinutes: number; downtimeMinutes: number; changeoverMinutes: number; unitsPerHour: number };
  materialCost: number;
  materials: Array<{ code: string; name: string; uom: string | null; bomForPlanned: number; bomForProduced: number; used: number; variance: number }>;
  correctedRuns: number;
  runs: Array<{ productionId: string; productEntryId: string | null; productionDate: string; shift: string; machineId: string; operatorName: string | null; totalUnitsProduced: number; scrapUnits: number; reworkUnits: number; goodUnitsProduced: number; oee: number; materialCost: number | null; overrun: boolean }>;
  overruns: Array<{ id: string; productionId: string; ordered: number; goodBefore: number; goodAfter: number; excess: number; reason: string; source: 'run_save' | 'correction'; authorisedBy: string | null; authorisedAt: string }>;
  history: Array<{ id: string; action: string; from: OrderStatus | null; to: OrderStatus | null; note: string | null; changes: Record<string, unknown> | null; by: string | null; at: string }>;
  actions: OrderAction[];
  editable: string[];
}

export const STATUS: Record<OrderStatus, { label: string; tone: 'good' | 'warn' | 'bad' | 'info' | 'muted' }> = {
  draft: { label: 'Draft', tone: 'muted' },
  planned: { label: 'Planned', tone: 'info' },
  released: { label: 'Released', tone: 'info' },
  in_progress: { label: 'In progress', tone: 'warn' },
  completed: { label: 'Completed', tone: 'good' },
  partially_completed: { label: 'Partially completed', tone: 'muted' },
  cancelled: { label: 'Cancelled', tone: 'bad' },
};
export const PRIORITY: Record<OrderPriority, string> = { urgent: 'Urgent', high: 'High', normal: 'Normal', low: 'Low' };

export const ACTION: Record<OrderAction, { label: string; needsReason: boolean; describe: string }> = {
  plan: { label: 'Plan', needsReason: false, describe: 'The order is scheduled with its planned dates.' },
  release: { label: 'Release', needsReason: false, describe: 'The order can be chosen on the production run entry.' },
  unrelease: { label: 'Back to planned', needsReason: false, describe: 'No runs are recorded yet; the order is taken off the run entry.' },
  complete: { label: 'Complete', needsReason: false, describe: 'The ordered good units are made. The order is closed.' },
  close: { label: 'Close short', needsReason: true, describe: 'The order is closed before the ordered quantity was made (partially completed).' },
  cancel: { label: 'Cancel', needsReason: true, describe: 'The order is cancelled. Possible only while no run is recorded.' },
};

export const HISTORY_LABEL: Record<string, string> = {
  created: 'Created',
  edited: 'Edited',
  plan: 'Planned',
  release: 'Released',
  unrelease: 'Taken back to planned',
  started: 'Started (first run saved)',
  complete: 'Completed',
  close: 'Closed short',
  cancel: 'Cancelled',
  note: 'Note',
  overrun: 'Over-production authorised',
  run_corrected: 'Run corrected',
};
