import { Injectable } from '@nestjs/common';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../common/errors/app-errors';
import { currentCompanyId } from '../../common/context/request-context';
import { addDays, startOfDay } from '../../common/utils/dates';
import { lockMachine } from '../../database/locks';
import { PrismaService, type Tx } from '../../database/prisma.service';
import { nextNumber } from '../../database/numbering';
import type { MaintenanceJob, MaintenanceJobStatus, MaintenanceJobType } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import type { MaintenanceActionDto, MaintenanceJobDto, MaintenanceQueryDto, ReleaseDto } from './maintenance.dto';
import {
  ACTIONS,
  actionProblem,
  breakdownStats,
  JOB_STATUSES,
  machineDatesOnApproval,
  type JobStatus,
  type JobType,
  type MaintenanceAction,
} from './maintenance.rules';

export interface Caller {
  can: (permission: string) => boolean;
  userId: string;
  email: string;
}

const lower = <T extends string>(s: string) => s.toLowerCase() as T;
const dateOf = (k: string | null | undefined) => (k ? new Date(`${k}T00:00:00`) : null);
const text = (v: string | null | undefined) => (v === undefined ? undefined : v?.trim() || null);
/** Look-back for measured MTBF/MTTR. */
const STATS_DAYS = 365;

/** Maintenance jobs (owner decision D10): see maintenance.rules.ts for the workflow and its rules. */
@Injectable()
export class MaintenanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private companyId() {
    const id = currentCompanyId();
    if (!id) throw new Error('No company in the request context');
    return id;
  }

  private record(
    tx: Tx,
    action: string,
    job: Pick<MaintenanceJob, 'id' | 'number'>,
    metadata: Record<string, unknown>,
  ) {
    return this.audit.record(
      {
        action,
        entityType: 'maintenance_job',
        entityId: job.id,
        companyId: this.companyId(),
        metadata: { number: job.number, ...metadata },
      },
      tx,
    );
  }

  private view(j: MaintenanceJob & { machine?: { machineName: string } | null }) {
    return {
      id: j.id,
      number: j.number,
      machineId: j.machineId,
      machineName: j.machine?.machineName ?? null,
      type: lower<JobType>(j.type),
      status: lower<JobStatus>(j.status),
      title: j.title,
      description: j.description,
      reportedBy: j.reportedByEmail,
      reportedAt: j.reportedAt,
      assignedToUserId: j.assignedToUserId,
      plannedDate: j.plannedDate,
      startedAt: j.startedAt,
      completedAt: j.completedAt,
      completedBy: j.completedByEmail,
      workDone: j.workDone,
      approvedBy: j.approvedByEmail,
      approvedAt: j.approvedAt,
      approvalNote: j.approvalNote,
      setLastMaintenance: j.setLastMaintenance,
      setNextMaintenance: j.setNextMaintenance,
      releasedBy: j.releasedByEmail,
      releasedAt: j.releasedAt,
      releaseNote: j.releaseNote,
      cancelReason: j.cancelReason,
      /** Approved work on a machine that is not running and has not been released after inspection. */
      awaitingRelease: false as boolean,
    };
  }

  private async load(id: string, db: Tx | PrismaService = this.prisma) {
    const j = await db.maintenanceJob.findFirst({
      where: { id },
      include: { machine: { select: { machineName: true, status: true } } },
    });
    if (!j) throw new NotFoundError('Maintenance job not found');
    return j;
  }

  async list(q: MaintenanceQueryDto) {
    const statuses = q.status
      ? q.status
          .split(',')
          .map((x) => x.trim())
          .filter((x): x is JobStatus => (JOB_STATUSES as readonly string[]).includes(x))
      : undefined;
    const rows = await this.prisma.maintenanceJob.findMany({
      where: {
        status: statuses?.length ? { in: statuses.map((x) => x.toUpperCase() as MaintenanceJobStatus) } : undefined,
        machineId: q.machine ? q.machine.trim().toUpperCase() : undefined,
      },
      include: { machine: { select: { machineName: true, status: true } } },
      orderBy: { reportedAt: 'desc' },
    });
    return {
      items: rows.map((r) => ({
        ...this.view(r),
        awaitingRelease: r.status === 'APPROVED' && !r.releasedAt && r.machine.status !== 'RUNNING',
      })),
    };
  }

  async get(id: string) {
    const j = await this.load(id);
    return {
      ...this.view(j),
      awaitingRelease: j.status === 'APPROVED' && !j.releasedAt && j.machine.status !== 'RUNNING',
      machineStatus: j.machine.status,
    };
  }

  /** Per machine: maintenance dates and interval, open jobs, measured MTBF/MTTR next to the declared values. */
  async summary() {
    const since = addDays(startOfDay(new Date()), -STATS_DAYS);
    const [machines, jobs] = await Promise.all([
      this.prisma.machine.findMany({ orderBy: { machineId: 'asc' } }),
      this.prisma.maintenanceJob.findMany({ where: { reportedAt: { gte: since } } }),
    ]);
    const facts = jobs.map((j) => ({
      machine: j.machineId,
      type: lower<JobType>(j.type),
      status: lower<JobStatus>(j.status),
      reportedAt: j.reportedAt,
      startedAt: j.startedAt,
      completedAt: j.completedAt,
    }));
    const today = startOfDay(new Date());
    return {
      windowDays: STATS_DAYS,
      machines: machines.map((m) => ({
        machineId: m.machineId,
        machineName: m.machineName,
        status: m.status,
        lastMaintenanceDate: m.lastMaintenanceDate,
        nextScheduledMaintenanceDate: m.nextScheduledMaintenanceDate,
        maintenanceIntervalDays: m.maintenanceIntervalDays,
        overdue: !!m.nextScheduledMaintenanceDate && m.nextScheduledMaintenanceDate < today,
        openJobs: jobs.filter((j) => j.machineId === m.machineId && !['APPROVED', 'CANCELLED'].includes(j.status))
          .length,
        measured: breakdownStats(facts, m.machineId),
        declared: { mtbfHours: m.mtbf, mttrHours: m.mttr },
      })),
    };
  }

  async create(dto: MaintenanceJobDto, caller: Caller) {
    const type = dto.type ?? 'request';
    const reportable = type === 'breakdown' || type === 'request';
    if (!caller.can(reportable ? 'maintenance.create' : 'maintenance.manage'))
      throw new ForbiddenError(
        reportable
          ? 'Reporting needs the Maintenance: Report permission.'
          : 'Planned maintenance needs the Maintenance: Manage jobs permission.',
        'PERMISSION_DENIED',
      );
    const title = dto.title?.trim();
    const machineId = dto.machineId?.trim().toUpperCase();
    const missing: Record<string, string> = {};
    if (!machineId) missing.machineId = 'Required';
    if (!title) missing.title = 'Required';
    if (Object.keys(missing).length) throw new BadRequestError('Choose the machine and describe the problem', missing);
    if ((dto.assignedToUserId || dto.plannedDate) && !caller.can('maintenance.manage'))
      throw new ForbiddenError(
        'Assigning and planning need the Maintenance: Manage jobs permission.',
        'PERMISSION_DENIED',
      );
    await this.assertMember(dto.assignedToUserId);
    const id = await this.prisma.transaction(async (tx) => {
      if (!(await tx.machine.count({ where: { machineId } })))
        throw new BadRequestError(`Machine ${machineId} does not exist`, { machineId: 'Not found' });
      const number = await nextNumber(tx, 'maintenance', 'MJ-');
      const job = await tx.maintenanceJob.create({
        data: {
          number,
          machineId: machineId!,
          type: type.toUpperCase() as MaintenanceJobType,
          status: 'REPORTED',
          title: title!,
          description: text(dto.description) ?? null,
          assignedToUserId: dto.assignedToUserId ?? null,
          plannedDate: dateOf(dto.plannedDate),
          reportedById: caller.userId,
          reportedByEmail: caller.email,
        },
      });
      await this.record(tx, 'maintenance.reported', job, { machine: machineId, type });
      return job.id;
    });
    return this.get(id);
  }

  private async assertMember(userId: string | null | undefined) {
    if (!userId) return;
    const m = await this.prisma.companyMembership.findFirst({
      where: { companyId: this.companyId(), userId, status: 'ACTIVE' },
    });
    if (!m) throw new BadRequestError('Choose an active member of the company', { assignedToUserId: 'Not a member' });
  }

  async update(id: string, dto: MaintenanceJobDto, caller: Caller) {
    if (!caller.can('maintenance.manage'))
      throw new ForbiddenError('Editing jobs needs the Maintenance: Manage jobs permission.', 'PERMISSION_DENIED');
    if (dto.title !== undefined && !dto.title.trim())
      throw new BadRequestError('Title is required', { title: 'Required' });
    if (dto.machineId !== undefined || dto.type !== undefined)
      throw new BadRequestError('The machine and type of a job cannot change; cancel it and report a new one.', {
        machineId: 'Not editable',
      });
    await this.assertMember(dto.assignedToUserId);
    await this.prisma.transaction(async (tx) => {
      const j = await this.load(id, tx);
      if (j.status === 'APPROVED' || j.status === 'CANCELLED')
        throw new ConflictError(`A ${lower(j.status)} job cannot be edited.`);
      await tx.maintenanceJob.update({
        where: { id },
        data: {
          title: dto.title?.trim(),
          description: text(dto.description),
          assignedToUserId: dto.assignedToUserId,
          plannedDate: dto.plannedDate === undefined ? undefined : dateOf(dto.plannedDate),
        },
      });
    });
    return this.get(id);
  }

  async act(id: string, action: MaintenanceAction, dto: MaintenanceActionDto, caller: Caller) {
    const rule = ACTIONS[action];
    if (!caller.can(rule.permission))
      throw new ForbiddenError(
        rule.permission === 'maintenance.approve'
          ? 'This needs the Maintenance: Approve & release permission.'
          : 'This needs the Maintenance: Manage jobs permission.',
        'PERMISSION_DENIED',
      );
    await this.prisma.transaction(async (tx) => {
      const j = await this.load(id, tx);
      const plannedDate = dto.plannedDate ? dateOf(dto.plannedDate) : j.plannedDate;
      const problem = actionProblem(action, lower<JobStatus>(j.status), {
        workDone: dto.workDone,
        note: dto.note,
        plannedDate,
      });
      if (problem) throw new BadRequestError(problem, { action: problem });
      const now = new Date();
      const to = rule.to.toUpperCase() as MaintenanceJobStatus;
      if (action === 'approve') {
        // Lock the machine row: its maintenance dates change with the approval.
        await lockMachine(tx, { code: j.machineId });
        const m = await tx.machine.findFirstOrThrow({ where: { machineId: j.machineId } });
        const dates = machineDatesOnApproval(
          { type: lower<JobType>(j.type), completedAt: j.completedAt! },
          { maintenanceIntervalDays: m.maintenanceIntervalDays },
        );
        await tx.machine.update({ where: { id: m.id }, data: dates });
        await tx.maintenanceJob.update({
          where: { id },
          data: {
            status: to,
            approvedByEmail: caller.email,
            approvedAt: now,
            approvalNote: dto.note?.trim() || null,
            setLastMaintenance: dates.lastMaintenanceDate,
            setNextMaintenance: dates.nextScheduledMaintenanceDate ?? null,
          },
        });
        await this.record(tx, 'maintenance.approved', j, {
          machine: j.machineId,
          lastMaintenanceDate: { from: m.lastMaintenanceDate, to: dates.lastMaintenanceDate },
          nextScheduledMaintenanceDate: dates.nextScheduledMaintenanceDate
            ? { from: m.nextScheduledMaintenanceDate, to: dates.nextScheduledMaintenanceDate }
            : 'unchanged (no preventive interval)',
          note: dto.note ?? null,
        });
        return;
      }
      await tx.maintenanceJob.update({
        where: { id },
        data: {
          status: to,
          ...(action === 'plan' ? { plannedDate } : {}),
          ...(action === 'start' ? { startedAt: now } : {}),
          ...(action === 'complete'
            ? { completedAt: now, completedByEmail: caller.email, workDone: dto.workDone!.trim() }
            : {}),
          ...(action === 'reject' ? { completedAt: null, completedByEmail: null } : {}),
          ...(action === 'cancel' ? { cancelReason: dto.note!.trim() } : {}),
        },
      });
      if (action === 'reject' || action === 'cancel')
        await this.record(tx, `maintenance.${action === 'reject' ? 'sent_back' : 'cancelled'}`, j, {
          reason: dto.note,
        });
    });
    return this.get(id);
  }

  /** Declare the machine running after an inspection, only for approved work (owner decision D10). */
  async release(id: string, dto: ReleaseDto, caller: Caller) {
    if (!caller.can('maintenance.approve'))
      throw new ForbiddenError(
        'Releasing a machine needs the Maintenance: Approve & release permission.',
        'PERMISSION_DENIED',
      );
    const inspection = dto.inspection?.trim();
    if (!inspection) throw new BadRequestError('Record the inspection done before release', { inspection: 'Required' });
    await this.prisma.transaction(async (tx) => {
      const j = await this.load(id, tx);
      if (j.status !== 'APPROVED')
        throw new BadRequestError('Only approved work can be released.', { status: 'Not approved' });
      if (j.releasedAt) throw new ConflictError('This job has already released the machine.');
      await lockMachine(tx, { code: j.machineId });
      const m = await tx.machine.findFirstOrThrow({ where: { machineId: j.machineId } });
      await tx.machine.update({ where: { id: m.id }, data: { status: 'RUNNING' } });
      await tx.maintenanceJob.update({
        where: { id },
        data: { releasedByEmail: caller.email, releasedAt: new Date(), releaseNote: inspection },
      });
      await this.record(tx, 'maintenance.machine_released', j, {
        machine: j.machineId,
        from: m.status,
        to: 'RUNNING',
        inspection,
      });
    });
    return this.get(id);
  }
}
