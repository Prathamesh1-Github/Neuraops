import { addDays, startOfDay } from '../../common/utils/dates';

/**
 * Maintenance jobs (owner decision D10, 2026-11-21).
 *
 * - Operators report machine problems and maintenance requests (`maintenance.create`).
 * - The Maintenance role records and manages jobs: plan, start, complete (`maintenance.manage`).
 * - Production Managers oversee and approve completed work, and release machines (`maintenance.approve`).
 * - On **approval** of a completed job: the machine's last-maintenance date becomes the completion date; the
 *   next-maintenance date is moved only for a preventive job on a machine with a configured interval.
 * - Approval never declares the machine operational: that needs a separate, recorded release (inspection).
 */

export const JOB_TYPES = ['breakdown', 'request', 'preventive', 'inspection'] as const;
export type JobType = (typeof JOB_TYPES)[number];
export const JOB_STATUSES = ['reported', 'planned', 'in_progress', 'completed', 'approved', 'cancelled'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export type MaintenanceAction = 'plan' | 'start' | 'complete' | 'approve' | 'reject' | 'cancel';

/** From which statuses each action is allowed, and the permission it needs. */
export const ACTIONS: Record<MaintenanceAction, { from: JobStatus[]; to: JobStatus; permission: string }> = {
  plan: { from: ['reported'], to: 'planned', permission: 'maintenance.manage' },
  start: { from: ['reported', 'planned'], to: 'in_progress', permission: 'maintenance.manage' },
  complete: { from: ['in_progress'], to: 'completed', permission: 'maintenance.manage' },
  approve: { from: ['completed'], to: 'approved', permission: 'maintenance.approve' },
  /** Send completed work back (not good enough): returns to in progress with the approver's note. */
  reject: { from: ['completed'], to: 'in_progress', permission: 'maintenance.approve' },
  cancel: { from: ['reported', 'planned', 'in_progress'], to: 'cancelled', permission: 'maintenance.manage' },
};

export function actionProblem(
  action: MaintenanceAction,
  status: JobStatus,
  facts: { workDone?: string | null; note?: string | null; plannedDate?: Date | null },
): string | null {
  const a = ACTIONS[action];
  if (!a.from.includes(status))
    return `A ${status.replace('_', ' ')} job cannot be ${action === 'approve' ? 'approved' : `${action}ed`}.`;
  if (action === 'plan' && !facts.plannedDate) return 'Give the planned date.';
  if (action === 'complete' && !facts.workDone?.trim()) return 'Describe the work done before completing the job.';
  if ((action === 'reject' || action === 'cancel') && !facts.note?.trim()) return 'Give a reason.';
  return null;
}

/**
 * Machine master updates caused by approving a completed job. The next date moves only for preventive work
 * on a machine with a configured interval; otherwise it is left as it is.
 */
export function machineDatesOnApproval(
  job: { type: JobType; completedAt: Date },
  machine: { maintenanceIntervalDays: number | null },
): { lastMaintenanceDate: Date; nextScheduledMaintenanceDate?: Date } {
  const done = startOfDay(job.completedAt);
  if (job.type === 'preventive' && machine.maintenanceIntervalDays && machine.maintenanceIntervalDays > 0)
    return { lastMaintenanceDate: done, nextScheduledMaintenanceDate: addDays(done, machine.maintenanceIntervalDays) };
  return { lastMaintenanceDate: done };
}

export interface JobFact {
  machine: string;
  type: JobType;
  status: JobStatus;
  reportedAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
}

/**
 * Measured breakdown statistics per machine from maintenance jobs (shown next to the declared MTBF/MTTR on
 * the machine master, never replacing them):
 *   MTTR = mean (completed − started) of breakdown jobs with both times;
 *   MTBF = mean time between consecutive breakdown reports.
 */
export function breakdownStats(jobs: readonly JobFact[], machine: string) {
  const b = jobs
    .filter((j) => j.machine === machine && j.type === 'breakdown' && j.status !== 'cancelled')
    .sort((x, y) => x.reportedAt.getTime() - y.reportedAt.getTime());
  const repairs = b
    .filter((j) => j.startedAt && j.completedAt)
    .map((j) => (j.completedAt!.getTime() - j.startedAt!.getTime()) / 3_600_000);
  const gaps = b.slice(1).map((j, i) => (j.reportedAt.getTime() - b[i].reportedAt.getTime()) / 3_600_000);
  const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10 : null);
  return {
    breakdowns: b.length,
    mttrHours: mean(repairs),
    mtbfHours: mean(gaps),
    repairsMeasured: repairs.length,
    note: 'Measured from maintenance jobs (breakdowns reported and repaired); needs at least two breakdowns for MTBF. The MTBF/MTTR typed on the machine master are declared values.',
  };
}
