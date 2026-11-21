/** Shapes and labels of the maintenance API (owner decision D10). */

export type JobStatus = 'reported' | 'planned' | 'in_progress' | 'completed' | 'approved' | 'cancelled';
export type JobType = 'breakdown' | 'request' | 'preventive' | 'inspection';

export interface MaintenanceJob {
  id: string;
  number: string;
  machineId: string;
  machineName: string | null;
  type: JobType;
  status: JobStatus;
  title: string;
  description: string | null;
  reportedBy: string | null;
  reportedAt: string;
  assignedToUserId: string | null;
  plannedDate: string | null;
  startedAt: string | null;
  completedAt: string | null;
  completedBy: string | null;
  workDone: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  approvalNote: string | null;
  setLastMaintenance: string | null;
  setNextMaintenance: string | null;
  releasedBy: string | null;
  releasedAt: string | null;
  releaseNote: string | null;
  cancelReason: string | null;
  awaitingRelease: boolean;
  machineStatus?: string;
}

export interface MachineSummary {
  machineId: string;
  machineName: string;
  status: string;
  lastMaintenanceDate: string | null;
  nextScheduledMaintenanceDate: string | null;
  maintenanceIntervalDays: number | null;
  overdue: boolean;
  openJobs: number;
  measured: { breakdowns: number; mttrHours: number | null; mtbfHours: number | null; repairsMeasured: number; note: string };
  declared: { mtbfHours: number | null; mttrHours: number | null };
}

export const JOB_STATUS: Record<JobStatus, { label: string; tone: 'warn' | 'info' | 'good' | 'muted' | 'bad' }> = {
  reported: { label: 'Reported', tone: 'warn' },
  planned: { label: 'Planned', tone: 'info' },
  in_progress: { label: 'In progress', tone: 'info' },
  completed: { label: 'Awaiting approval', tone: 'warn' },
  approved: { label: 'Approved', tone: 'good' },
  cancelled: { label: 'Cancelled', tone: 'muted' },
};

export const JOB_TYPE: Record<JobType, string> = {
  breakdown: 'Breakdown',
  request: 'Request',
  preventive: 'Preventive',
  inspection: 'Inspection',
};

export const MACHINE_STATUS: Record<string, string> = {
  RUNNING: 'Running',
  IDLE: 'Idle',
  UNDER_MAINTENANCE: 'Under maintenance',
  BREAKDOWN: 'Breakdown',
};
