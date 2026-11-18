import { Shifts } from '../../common/enums';
import { BadRequestError } from '../../common/errors/app-errors';
import { compact, type JsonObject } from '../../common/serialization/json';
import { addDays, startOfDay } from '../../common/utils/dates';
import { RecordValidator } from '../../common/validation/record-validator';
import type { Prisma, Product, Production } from '../../generated/prisma/client';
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

export function productionToDraft(p: Production): ProductionDto {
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
  };
}

/** Entry JSON. With `product` given, productId is rendered populated ({ productName, productId }). */
export function serializeProduction(p: Production & { product?: unknown }, product?: Product | null): JsonObject {
  const { id, productId, shift, createdAt, updatedAt, product: _joined, ...rest } = p;
  return compact({
    _id: id,
    ...rest,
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
