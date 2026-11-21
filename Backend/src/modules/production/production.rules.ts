import { DefectDispositions, Shifts } from '../../common/enums';
import { BadRequestError } from '../../common/errors/app-errors';
import { compact, type JsonObject } from '../../common/serialization/json';
import { addDays, startOfDay } from '../../common/utils/dates';
import { RecordValidator, validateList } from '../../common/validation/record-validator';
import type { DefectDisposition, Prisma, Product, Production } from '../../generated/prisma/client';
import { productRef } from '../products/product.serializer';
import { calculateProduction } from './oee';
import type { ProductionDto } from './production.dto';

const NON_NEG: [number, string] = [0, 'Must be zero or more'];

/** JS comparison semantics of the legacy hooks: null counts as 0, a missing value never compares. */
const n = (v: number | null | undefined): number => (v === undefined ? NaN : Number(v));

/** Validate a merged entry, apply the cross-field rules and compute OEE. */
export function validateProduction(d: ProductionDto): Prisma.ProductionUncheckedCreateInput {
  const v = new RecordValidator(d);
  const input = {
    machineId: v.requiredString('machineId', 'Machine is required'),
    productId: v.optionalId('productId'),
    productionDate: d.productionDate === undefined ? new Date() : v.requiredDate('productionDate'),
    shift: v.enumOrDefault('shift', Shifts, 'GENERAL'),
    operatorName: v.optionalString('operatorName'),
    availableMachineTime: v.requiredNumber('availableMachineTime', 'Available machine time is required', {
      min: NON_NEG,
    }),
    plannedProductionTime: v.requiredNumber('plannedProductionTime', 'Planned production time is required', {
      min: NON_NEG,
    }),
    totalDowntime: v.requiredNumber('totalDowntime', 'Downtime is required', { min: NON_NEG }),
    changeoverTime: v.requiredNumber('changeoverTime', 'Changeover time is required', { min: NON_NEG }),
    idealCycleTime: v.requiredNumber('idealCycleTime', 'Ideal cycle time is required', {
      min: [0.01, 'Must be greater than 0'],
    }),
    totalUnitsProduced: v.requiredNumber('totalUnitsProduced', 'Total units produced is required', { min: NON_NEG }),
    scrapUnits: v.requiredNumber('scrapUnits', 'Scrap units is required', { min: NON_NEG }),
    reworkUnits: v.number('reworkUnits', 0, { min: 0 }),
  };

  if (n(d.availableMachineTime) > 1440) {
    v.invalidate('availableMachineTime', 'Available machine time cannot exceed 1,440 minutes (24 hours)');
  }
  if (n(d.plannedProductionTime) > n(d.availableMachineTime)) {
    v.invalidate('plannedProductionTime', 'Planned time cannot exceed available machine time');
  }
  if (n(d.totalDowntime) + n(d.changeoverTime) > n(d.plannedProductionTime)) {
    v.invalidate('totalDowntime', 'Downtime + changeover cannot exceed planned production time');
  }
  if (n(d.scrapUnits) > n(d.totalUnitsProduced)) v.invalidate('scrapUnits', 'Scrap cannot exceed total units produced');
  if (n(input.reworkUnits) > n(d.totalUnitsProduced) - n(d.scrapUnits))
    v.invalidate('reworkUnits', 'Rework cannot exceed good units');
  v.finish();
  return { ...input, ...calculateProduction(input) };
}

export interface DefectTypeRef {
  id: string;
  code: string;
  name: string;
  active: boolean;
}

export interface DefectLineData {
  defectTypeId: string;
  disposition: DefectDisposition;
  quantity: number;
  position: number;
}

/** A saved defect line with its type, as loaded with an entry. */
export type DefectLineRow = DefectLineData & { defectType: { code: string; name: string } };

const round4 = (x: number) => Math.round(x * 10_000) / 10_000;

/**
 * Validate the optional defect lines of a machine entry. Lines only classify units the entry already
 * counts: Σ scrap lines ≤ scrap units, Σ rework lines ≤ rework units. Units left over are "not
 * classified", never assigned to a defect. A type already on the entry may stay even if it was later
 * made inactive; new lines need an active type.
 */
export function validateDefects(
  d: ProductionDto,
  entry: { scrapUnits: number; reworkUnits?: number },
  types: ReadonlyMap<string, DefectTypeRef>,
  alreadyOnEntry: ReadonlySet<string> = new Set(),
): DefectLineData[] {
  const v = new RecordValidator(d);
  const seen = new Set<string>();
  const lines = validateList(v, 'defects', d.defects, (lv, item, i) => {
    const defectTypeId = lv.requiredId('defectTypeId', 'Choose a defect type');
    const disposition = lv.enumOrDefault('disposition', DefectDispositions, 'SCRAP');
    const quantity = lv.requiredNumber('quantity', 'Quantity is required');
    if (quantity <= 0 && typeof item.quantity === 'number') lv.invalidate('quantity', 'Must be more than 0');
    const t = defectTypeId ? types.get(defectTypeId) : undefined;
    if (defectTypeId && !t) lv.invalidate('defectTypeId', 'Defect type does not exist');
    else if (t && !t.active && !alreadyOnEntry.has(t.id))
      lv.invalidate('defectTypeId', `${t.code} is inactive; choose an active defect type`);
    const key = `${defectTypeId}:${disposition}`;
    if (defectTypeId && seen.has(key))
      lv.invalidate(
        'defectTypeId',
        `${t?.code ?? 'This type'} is listed twice as ${DefectDispositions.toApi(disposition)}`,
      );
    seen.add(key);
    return { defectTypeId, disposition, quantity, position: i };
  });
  const total = (disp: DefectDisposition) =>
    round4(lines.filter((l) => l.disposition === disp).reduce((s, l) => s + l.quantity, 0));
  const scrap = total('SCRAP');
  const rework = total('REWORK');
  if (scrap > entry.scrapUnits)
    v.invalidate('defects', `Scrap defect lines add up to ${scrap}, more than the ${entry.scrapUnits} scrap units`);
  const reworkUnits = entry.reworkUnits ?? 0;
  if (rework > reworkUnits)
    v.invalidate('defects', `Rework defect lines add up to ${rework}, more than the ${reworkUnits} reworked units`);
  v.finish();
  return lines;
}

export function productionToDraft(p: Production & { defects?: DefectLineData[] }): ProductionDto {
  return {
    machineId: p.machineId,
    productId: p.productId,
    productionDate: p.productionDate,
    shift: Shifts.toApi(p.shift),
    operatorName: p.operatorName,
    availableMachineTime: p.availableMachineTime,
    plannedProductionTime: p.plannedProductionTime,
    totalDowntime: p.totalDowntime,
    changeoverTime: p.changeoverTime,
    idealCycleTime: p.idealCycleTime,
    totalUnitsProduced: p.totalUnitsProduced,
    scrapUnits: p.scrapUnits,
    reworkUnits: p.reworkUnits,
    defects: p.defects
      ?.slice()
      .sort((a, b) => a.position - b.position)
      .map((l) => ({
        defectTypeId: l.defectTypeId,
        disposition: DefectDispositions.toApi(l.disposition),
        quantity: l.quantity,
      })),
  };
}

/** Defect lines as the API returns them (type code and name included). */
export function serializeDefects(lines: readonly DefectLineRow[]): JsonObject[] {
  return lines
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((l) => ({
      defectTypeId: l.defectTypeId,
      code: l.defectType.code,
      name: l.defectType.name,
      disposition: DefectDispositions.toApi(l.disposition),
      quantity: l.quantity,
    }));
}

/** Entry JSON. With `product` given, productId is rendered populated ({ productName, productId }). */
export function serializeProduction(
  p: Production & { product?: unknown; defects?: DefectLineRow[] },
  product?: Product | null,
): JsonObject {
  const { id, productId, shift, createdAt, updatedAt, product: _joined, defects, ...rest } = p;
  return compact({
    _id: id,
    ...rest,
    defects: defects ? serializeDefects(defects) : undefined,
    productId: product === undefined ? productId : productRef(product, ['productName', 'productId']),
    shift: Shifts.toApi(shift),
    createdAt,
    updatedAt,
  });
}

/** Legacy from/to filter: local calendar days, `to` inclusive. Unparseable dates answer 400. */
export function dateRange(from?: string, to?: string, field = 'productionDate'): { gte?: Date; lt?: Date } | undefined {
  if (!from && !to) return undefined;
  const range: { gte?: Date; lt?: Date } = {};
  if (from) range.gte = startOfDay(from);
  if (to) range.lt = addDays(startOfDay(to), 1);
  if ((range.gte && Number.isNaN(range.gte.getTime())) || (range.lt && Number.isNaN(range.lt.getTime()))) {
    throw new BadRequestError(`Invalid value for ${field}`);
  }
  return range;
}

/** `?days=` window, clamped to 1–365 with a default. */
export const windowDays = (raw: string | undefined, fallback: number): number =>
  Math.min(Math.max(parseInt(raw ?? '', 10) || fallback, 1), 365);
