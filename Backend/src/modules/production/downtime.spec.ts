import { ValidationFailedError } from '../../common/errors/app-errors';
import type { Dataset } from '../intelligence/engine/dataset';
import { day, fixture, machineEntry } from '../intelligence/intelligence.fixture';
import { stopBreakdown } from '../operations/detection';
import { runPareto, UNCLASSIFIED } from '../operations/pareto';
import { STANDARD_DOWNTIME_REASONS, validateDowntimeReason } from './downtime-reasons';
import { productionToDraft, validateDowntimes, type DowntimeReasonRef } from './production.rules';

const R = (id: string, name: string, active = true): DowntimeReasonRef => ({
  id,
  code: name.toUpperCase(),
  name,
  active,
});
const BRK = 'a'.repeat(24);
const MOULD = 'b'.repeat(24);
const OLD = 'c'.repeat(24);
const reasons = new Map([
  [BRK, R(BRK, 'Breakdown')],
  [MOULD, R(MOULD, 'Mould change')],
  [OLD, R(OLD, 'Old', false)],
]);

function fields(fn: () => unknown): Record<string, string> {
  try {
    fn();
  } catch (e) {
    if (e instanceof ValidationFailedError) return (e.getResponse() as { fields: Record<string, string> }).fields;
    throw e;
  }
  throw new Error('expected a validation error');
}

describe('standard downtime reasons (owner decision D9)', () => {
  it('are the seven agreed reasons', () => {
    expect(STANDARD_DOWNTIME_REASONS.map((r) => r.name)).toEqual([
      'Breakdown',
      'Mould change',
      'Material shortage',
      'No operator',
      'Power cut',
      'Quality hold',
      'Planned maintenance',
    ]);
  });

  it('keep their code and name; a company reason can be renamed', () => {
    const std = { code: 'BREAKDOWN', name: 'Breakdown', standard: true };
    expect(fields(() => validateDowntimeReason({ code: 'BREAKDOWN', name: 'Stoppage' }, std))).toEqual({
      name: 'A standard reason keeps its name',
    });
    expect(validateDowntimeReason({ code: 'BREAKDOWN', name: 'Breakdown', active: false }, std)).toMatchObject({
      active: false,
    });
    const own = { code: 'DRYER', name: 'Dryer alarm', standard: false };
    expect(validateDowntimeReason({ code: 'DRYER', name: 'Dryer fault' }, own)).toMatchObject({ name: 'Dryer fault' });
  });
});

describe('validateDowntimes', () => {
  const entry = { totalDowntime: 60, changeoverTime: 40 };

  it('accepts no lines and lines that cover part of the stop time', () => {
    expect(validateDowntimes({}, entry, reasons)).toEqual([]);
    expect(validateDowntimes({ downtimes: [{ reasonId: BRK, minutes: 30 }] }, entry, reasons)).toEqual([
      { reasonId: BRK, minutes: 30, note: null, position: 0 },
    ]);
  });

  it('allows reasons up to downtime + changeover, never more', () => {
    expect(
      validateDowntimes(
        {
          downtimes: [
            { reasonId: BRK, minutes: 60 },
            { reasonId: MOULD, minutes: 40 },
          ],
        },
        entry,
        reasons,
      ),
    ).toHaveLength(2);
    expect(
      fields(() =>
        validateDowntimes(
          {
            downtimes: [
              { reasonId: BRK, minutes: 61 },
              { reasonId: MOULD, minutes: 40 },
            ],
          },
          entry,
          reasons,
        ),
      ).downtimes,
    ).toBe('Reasons add up to 101 minutes, more than the 100 minutes of downtime and changeover');
  });

  it('refuses unknown, duplicate, zero, missing and newly chosen inactive reasons', () => {
    const f = fields(() =>
      validateDowntimes(
        {
          downtimes: [
            { reasonId: 'd'.repeat(24), minutes: 1 },
            { reasonId: BRK, minutes: 1 },
            { reasonId: BRK, minutes: 1 },
            { reasonId: MOULD, minutes: 0 },
            { minutes: 1 },
            { reasonId: OLD, minutes: 1 },
          ],
        },
        entry,
        reasons,
      ),
    );
    expect(f).toEqual({
      'downtimes.0.reasonId': 'Reason does not exist',
      'downtimes.2.reasonId': 'Breakdown is listed twice',
      'downtimes.3.minutes': 'Must be more than 0',
      'downtimes.4.reasonId': 'Choose a reason',
      'downtimes.5.reasonId': 'Old is inactive; choose an active reason',
    });
    expect(
      validateDowntimes({ downtimes: [{ reasonId: OLD, minutes: 5 }] }, entry, reasons, new Set([OLD])),
    ).toHaveLength(1);
  });

  it('round-trips saved lines through the edit draft', () => {
    const draft = productionToDraft({
      shift: 'DAY',
      totalDowntime: 60,
      changeoverTime: 40,
      downtimes: [
        { reasonId: MOULD, minutes: 40, note: null, position: 1 },
        { reasonId: BRK, minutes: 20, note: 'Heater band', position: 0 },
      ],
    } as unknown as Parameters<typeof productionToDraft>[0]);
    expect(draft.downtimes).toEqual([
      { reasonId: BRK, minutes: 20, note: 'Heater band' },
      { reasonId: MOULD, minutes: 40, note: null },
    ]);
  });
});

describe('stop time by reason', () => {
  const ds = (): Dataset => ({
    ...fixture(),
    productEntries: [],
    downtimeReasons: [
      { id: 'r1', code: 'BREAKDOWN', name: 'Breakdown', planned: false, active: true },
      { id: 'r2', code: 'MOULD_CHANGE', name: 'Mould change', planned: true, active: true },
    ],
    machineEntries: [
      machineEntry({
        date: day(-1),
        machine: 'M1',
        downtime: 90,
        changeover: 30,
        stops: [
          { reasonId: 'r1', minutes: 60 },
          { reasonId: 'r2', minutes: 30 },
        ],
      }),
      machineEntry({ date: day(-2), machine: 'M1', downtime: 60 }),
    ],
  });
  const q = { from: day(-3), toExcl: day(0), prevFrom: null, prevToExcl: null, compareLabel: null };

  it('ranks hours by reason with unclassified minutes as their own bar', () => {
    const r = runPareto(ds(), { measure: 'stops-by-reason', by: 'reason', ...q });
    expect(r.items.map((i) => [i.key, i.value])).toEqual([
      [UNCLASSIFIED, 1.5], // 30 min of entry 1 + 60 min of entry 2
      ['r1', 1],
      ['r2', 0.5],
    ]);
    expect(r.total).toBe(3); // = (90 + 30 + 60) minutes ÷ 60
    expect(runPareto(ds(), { measure: 'stops-by-reason', by: 'planned', ...q }).items.map((i) => i.label)).toEqual([
      'Not classified',
      'Unplanned stops',
      'Planned stops',
    ]);
  });

  it('gives detection evidence without naming a cause', () => {
    const b = stopBreakdown(ds(), 'M1', day(-3), day(0));
    expect(b.evidence[0]).toBe(
      'Recorded stop reasons: Breakdown 60 min (33%), Mould change 30 min (17%); not classified 90 min (50%).',
    );
    expect(b.limitation).toMatch(/not necessarily the cause/);
    expect(stopBreakdown(ds(), 'M2', day(-3), day(0)).limitation).toMatch(/No downtime reasons/);
  });
});
