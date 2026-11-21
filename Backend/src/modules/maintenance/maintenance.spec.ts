import { SYSTEM_ROLES } from '../access/catalog';
import { day } from '../intelligence/intelligence.fixture';
import { actionProblem, breakdownStats, machineDatesOnApproval, type JobFact } from './maintenance.rules';

describe('maintenance roles (owner decision D10)', () => {
  const perms = (k: string) => new Set<string>(SYSTEM_ROLES.find((r) => r.key === k)!.permissions);

  it('lets operators report, maintenance manage, production managers approve', () => {
    expect([...perms('PRODUCTION_OPERATOR')].filter((p) => p.startsWith('maintenance.')).sort()).toEqual([
      'maintenance.create',
      'maintenance.view',
    ]);
    expect([...perms('MAINTENANCE')].filter((p) => p.startsWith('maintenance.')).sort()).toEqual([
      'maintenance.create',
      'maintenance.manage',
      'maintenance.view',
    ]);
    expect(perms('PRODUCTION_MANAGER').has('maintenance.approve')).toBe(true);
    expect(perms('MAINTENANCE').has('maintenance.approve')).toBe(false);
  });
});

describe('job steps', () => {
  it('follows reported → planned → in progress → completed → approved', () => {
    expect(actionProblem('plan', 'reported', { plannedDate: day(2) })).toBeNull();
    expect(actionProblem('plan', 'reported', {})).toMatch(/planned date/);
    expect(actionProblem('start', 'reported', {})).toBeNull();
    expect(actionProblem('complete', 'in_progress', { workDone: '  ' })).toMatch(/work done/);
    expect(actionProblem('complete', 'in_progress', { workDone: 'Replaced heater band' })).toBeNull();
    expect(actionProblem('approve', 'in_progress', {})).toMatch(/cannot be approved/);
    expect(actionProblem('approve', 'completed', {})).toBeNull();
    expect(actionProblem('reject', 'completed', {})).toMatch(/reason/);
    expect(actionProblem('cancel', 'approved', { note: 'x' })).toMatch(/cannot be cancel/);
  });
});

describe('machine dates on approval', () => {
  const done = new Date(2026, 10, 10, 15, 30);

  it('always sets the last date; moves the next date only for preventive work with an interval', () => {
    expect(machineDatesOnApproval({ type: 'breakdown', completedAt: done }, { maintenanceIntervalDays: 90 })).toEqual({
      lastMaintenanceDate: new Date(2026, 10, 10),
    });
    expect(
      machineDatesOnApproval({ type: 'preventive', completedAt: done }, { maintenanceIntervalDays: null }),
    ).toEqual({
      lastMaintenanceDate: new Date(2026, 10, 10),
    });
    expect(machineDatesOnApproval({ type: 'preventive', completedAt: done }, { maintenanceIntervalDays: 90 })).toEqual({
      lastMaintenanceDate: new Date(2026, 10, 10),
      nextScheduledMaintenanceDate: new Date(2027, 1, 8),
    });
  });
});

describe('measured MTBF / MTTR', () => {
  const job = (
    reported: number,
    startH: number | null,
    hours: number | null,
    type: JobFact['type'] = 'breakdown',
  ): JobFact => {
    const r = day(reported);
    const s = startH === null ? null : new Date(r.getTime() + startH * 3_600_000);
    return {
      machine: 'M1',
      type,
      status: 'approved',
      reportedAt: r,
      startedAt: s,
      completedAt: s && hours !== null ? new Date(s.getTime() + hours * 3_600_000) : null,
    };
  };

  it('uses breakdown jobs only', () => {
    const s = breakdownStats([job(-20, 1, 4), job(-10, 1, 2), job(-5, null, null), job(-3, 0, 9, 'preventive')], 'M1');
    expect(s).toMatchObject({ breakdowns: 3, mttrHours: 3, mtbfHours: 180, repairsMeasured: 2 });
    expect(breakdownStats([job(-2, 0, 1)], 'M1')).toMatchObject({ breakdowns: 1, mtbfHours: null, mttrHours: 1 });
  });
});
