/**
 * D8 slice 4: pure rules of an authorised correction (owner decisions Q1/Q2 and slice 4 decisions 1–7).
 * The transaction itself is in `production-correction.service.ts`.
 */
import { periodOf } from '../../common/utils/dates';
import { round4 } from '../../common/utils/math';

/** What a correction may change (decision 3). Defect, stop and changeover lines are re-validated with them. */
export const CORRECTABLE = [
  'productId',
  'machineId',
  'productionDate',
  'shift',
  'totalUnitsProduced',
  'scrapUnits',
  'reworkUnits',
  'idealCycleTime',
] as const;
export type Correctable = (typeof CORRECTABLE)[number];

/** A run (machine entry + stock record) in the shape stored in the correction record and the audit trail. */
export interface RunSnapshot {
  productionId: string;
  productEntryId: string;
  productId: string;
  productCode: string | null;
  productName: string | null;
  machineId: string;
  productionDate: string;
  shift: string;
  totalUnitsProduced: number;
  scrapUnits: number;
  reworkUnits: number;
  goodUnitsProduced: number;
  idealCycleTime: number;
  availability: number;
  performance: number;
  quality: number;
  oee: number;
  materialCost: number;
  /** Raw material actually issued, by code. */
  materials: Record<string, number>;
  /** Components consumed, by product id. */
  components: Record<string, number>;
}

/**
 * Fields that differ between the original and the corrected run. 'materials' only when actual material usage was
 * sent and differs: otherwise the material simply follows the corrected product or quantity (BOM estimate).
 */
export function changedFields(before: RunSnapshot, after: RunSnapshot, materialsSent = true): string[] {
  const changed: string[] = CORRECTABLE.filter((k) => String(before[k]) !== String(after[k]));
  if (!materialsSent) return changed;
  const same = (a: Record<string, number>, b: Record<string, number>) =>
    Object.keys({ ...a, ...b }).every((k) => round4(a[k] ?? 0) === round4(b[k] ?? 0));
  if (!same(before.materials, after.materials)) changed.push('materials');
  return changed;
}

export interface CorrectionPeriods {
  original: string;
  replacement: string;
  current: string;
  /** The original and/or replacement period when earlier than the current period (decision 5). */
  previous: string[];
  confirmationRequired: boolean;
}

/** Reporting periods (months) a correction touches; a previous period needs an explicit confirmation. */
export function correctionPeriods(originalDate: Date, replacementDate: Date, now = new Date()): CorrectionPeriods {
  const original = periodOf(originalDate);
  const replacement = periodOf(replacementDate);
  const current = periodOf(now);
  const previous = [...new Set([original, replacement])].filter((p) => p < current).sort();
  return { original, replacement, current, previous, confirmationRequired: previous.length > 0 };
}

/** The message that asks for the confirmation, naming both periods when the date moves. */
export function previousPeriodMessage(p: CorrectionPeriods): string {
  const where =
    p.original === p.replacement
      ? `the ${p.original} reporting period`
      : `the ${p.original} reporting period (original run) and the ${p.replacement} reporting period (corrected run)`;
  return `This correction changes ${where}, which is before the current period (${p.current}). Confirm the correction of a previous period to continue.`;
}

/**
 * Saved month-end finance records whose figures depend on production and may need review after the correction
 * (decision 5). Nothing is changed: the records are manual and stay as saved.
 * - raw-material cost and production volume: the original and the replacement periods;
 * - inventory value: a run dated D changes the finished-goods value from D on, so the closing value of the
 *   earliest touched period and the opening and closing values of every later period up to the current one.
 */
export function financeFiguresToReview(
  p: CorrectionPeriods,
  savedPeriods: readonly string[],
): Array<{ period: string; figures: string[] }> {
  const first = [p.original, p.replacement].sort()[0];
  return [...savedPeriods]
    .filter((period) => period >= first && period <= p.current)
    .sort()
    .map((period) => {
      const figures: string[] = [];
      if (period === p.original || period === p.replacement) figures.push('rawMaterialCost', 'totalProductionVolume');
      if (period > first) figures.push('openingInventoryValue');
      figures.push('closingInventoryValue');
      return { period, figures };
    });
}

export interface StockLevel {
  itemType: 'PRODUCT' | 'RAW_MATERIAL';
  id: string;
  code: string;
  name: string;
  uom?: string | null;
  level: number;
}

/** Net stock effect per item: before, after and change (only items the correction moved). */
export function stockEffect(
  before: readonly StockLevel[],
  after: readonly StockLevel[],
): Array<{
  itemType: string;
  id: string;
  code: string;
  name: string;
  uom?: string;
  before: number;
  after: number;
  change: number;
}> {
  const afterById = new Map(after.map((a) => [`${a.itemType}:${a.id}`, a.level]));
  return before
    .map((b) => {
      const end = afterById.get(`${b.itemType}:${b.id}`) ?? b.level;
      return {
        itemType: b.itemType === 'PRODUCT' ? 'product' : 'raw',
        id: b.id,
        code: b.code,
        name: b.name,
        ...(b.uom ? { uom: b.uom } : {}),
        before: round4(b.level),
        after: round4(end),
        change: round4(end - b.level),
      };
    })
    .filter((e) => Math.abs(e.change) > 1e-9);
}
