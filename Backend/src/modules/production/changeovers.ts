import { RecordValidator, validateList } from '../../common/validation/record-validator';
import type { ProductionDto } from './production.dto';

/**
 * Changeover detail on the machine entry (owner decision D11, 2026-11-21): from-product, to-product, total
 * minutes, internal minutes (machine stopped) and external minutes (machine running), with optional
 * activities. Consistency rules:
 *   - total = internal + external, total > 0, from ≠ to;
 *   - Σ internal minutes of the entry's changeovers ≤ the entry's changeover minutes (internal time is the
 *     stopped time OEE counts as changeover);
 *   - activities, when given, add up exactly to the internal and external minutes.
 */

export const ACTIVITY_KINDS = ['internal', 'external'] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export interface ChangeoverActivity {
  description: string;
  minutes: number;
  kind: ActivityKind;
}

export interface ChangeoverLineData {
  fromProductId: string;
  toProductId: string;
  totalMinutes: number;
  internalMinutes: number;
  externalMinutes: number;
  activities: ChangeoverActivity[];
  position: number;
}

const r4 = (x: number) => Math.round(x * 10_000) / 10_000;

export function validateChangeovers(
  d: ProductionDto,
  entry: { changeoverTime: number },
  productExists: (id: string) => boolean,
): ChangeoverLineData[] {
  const v = new RecordValidator(d);
  const lines = validateList(v, 'changeovers', d.changeovers, (lv, item, i) => {
    const fromProductId = lv.requiredId('fromProductId', 'Choose the product before the change');
    const toProductId = lv.requiredId('toProductId', 'Choose the product after the change');
    const internalMinutes = lv.number('internalMinutes', 0, { min: [0, 'Must be zero or more'] });
    const externalMinutes = lv.number('externalMinutes', 0, { min: [0, 'Must be zero or more'] });
    const totalMinutes = lv.requiredNumber('totalMinutes', 'Total minutes are required');
    if (fromProductId && !productExists(fromProductId)) lv.invalidate('fromProductId', 'Product does not exist');
    if (toProductId && !productExists(toProductId)) lv.invalidate('toProductId', 'Product does not exist');
    if (fromProductId && fromProductId === toProductId)
      lv.invalidate('toProductId', 'A changeover goes to a different product');
    if (typeof item.totalMinutes === 'number' && totalMinutes <= 0)
      lv.invalidate('totalMinutes', 'Must be more than 0');
    else if (r4(internalMinutes + externalMinutes) !== r4(totalMinutes))
      lv.invalidate(
        'totalMinutes',
        `Total (${totalMinutes}) must equal internal (${internalMinutes}) + external (${externalMinutes}) minutes`,
      );
    const activities = validateList(lv, `changeovers.${i}.activities`, item.activities, (av) => {
      const description = av.requiredString('description', 'Describe the activity');
      const minutes = av.requiredNumber('minutes', 'Minutes are required', { min: [0.01, 'Must be more than 0'] });
      const kind = av.stringOrDefault('kind', 'internal');
      if (!(ACTIVITY_KINDS as readonly string[]).includes(kind)) av.invalidate('kind', 'Choose internal or external');
      return { description, minutes, kind: kind as ActivityKind };
    });
    // Totals are only compared once every activity is itself valid.
    const activityErrors = lv.entries().some((e) => e.path.startsWith(`changeovers.${i}.activities.`));
    if (activities.length && !activityErrors) {
      const sum = (k: ActivityKind) => r4(activities.filter((a) => a.kind === k).reduce((s, a) => s + a.minutes, 0));
      if (sum('internal') !== r4(internalMinutes))
        lv.invalidate('activities', `Internal activities add up to ${sum('internal')}, not ${internalMinutes} minutes`);
      else if (sum('external') !== r4(externalMinutes))
        lv.invalidate('activities', `External activities add up to ${sum('external')}, not ${externalMinutes} minutes`);
    }
    return { fromProductId, toProductId, totalMinutes, internalMinutes, externalMinutes, activities, position: i };
  });
  const internal = r4(lines.reduce((s, l) => s + l.internalMinutes, 0));
  if (internal > r4(entry.changeoverTime))
    v.invalidate(
      'changeovers',
      `Internal changeover minutes add up to ${internal}, more than the ${entry.changeoverTime} minutes of changeover on the entry`,
    );
  v.finish();
  return lines;
}

/** SMED view of recorded changeovers: per machine and product transition. */
export interface ChangeoverFact {
  machine: string;
  date: Date;
  fromProductId: string;
  toProductId: string;
  internal: number;
  external: number;
}

export function smedSummary(facts: readonly ChangeoverFact[]) {
  const groups = new Map<string, ChangeoverFact[]>();
  for (const f of facts) {
    const k = `${f.machine}|${f.fromProductId}|${f.toProductId}`;
    groups.set(k, [...(groups.get(k) ?? []), f]);
  }
  const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : 0);
  const rows = [...groups.values()].map((list) => {
    const internal = list.map((f) => f.internal);
    const external = list.map((f) => f.external);
    const avgInternal = avg(internal);
    const avgExternal = avg(external);
    const best = Math.min(...internal);
    return {
      machine: list[0].machine,
      fromProductId: list[0].fromProductId,
      toProductId: list[0].toProductId,
      count: list.length,
      avgInternal,
      avgExternal,
      internalShare:
        avgInternal + avgExternal > 0 ? Math.round((avgInternal / (avgInternal + avgExternal)) * 1000) / 10 : null,
      bestInternal: best,
      /** Internal minutes above the best this transition has already achieved (a demonstrated, not a theoretical, gap). */
      gapToBest: Math.round(internal.reduce((s, x) => s + (x - best), 0) * 10) / 10,
      last: list.reduce((a, f) => (f.date > a ? f.date : a), list[0].date),
    };
  });
  rows.sort((a, b) => b.gapToBest - a.gapToBest || b.avgInternal * b.count - a.avgInternal * a.count);
  const totalInternal = facts.reduce((s, f) => s + f.internal, 0);
  const totalExternal = facts.reduce((s, f) => s + f.external, 0);
  return {
    changeovers: facts.length,
    internalMinutes: Math.round(totalInternal * 10) / 10,
    externalMinutes: Math.round(totalExternal * 10) / 10,
    internalShare:
      totalInternal + totalExternal > 0
        ? Math.round((totalInternal / (totalInternal + totalExternal)) * 1000) / 10
        : null,
    transitions: rows,
    method: [
      'Internal = machine stopped; external = done while the machine runs. SMED aims to move work from internal to external and shorten what remains internal.',
      'Per machine and product transition: count, average internal and external minutes, internal share, best recorded internal time.',
      'Gap to best = Σ (internal − best internal) over the transition’s changeovers: time above what this transition has already achieved.',
    ],
    limits: [
      'Only changeovers recorded with detail on machine entries are included; entries with changeover minutes but no detail are not.',
      'The best recorded time is a demonstrated benchmark, not a target.',
    ],
  };
}
