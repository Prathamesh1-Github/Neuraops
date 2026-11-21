import { MachineStatuses } from '../../common/enums';
import { compact, type JsonObject } from '../../common/serialization/json';
import { RecordValidator } from '../../common/validation/record-validator';
import type { Machine, Prisma } from '../../generated/prisma/client';
import type { MachineDto } from './machine.dto';

const NON_NEG: [number, string] = [0, 'Must be zero or more'];
const num = { min: NON_NEG };

/** Theoretical capacity per day = available seconds ÷ ideal seconds per unit. */
export function machineCapacity(
  availableHours: number | null | undefined,
  idealCycleSeconds: number | null | undefined,
): number | null {
  if (idealCycleSeconds && idealCycleSeconds > 0 && availableHours && availableHours > 0) {
    return Math.floor((availableHours * 3600) / idealCycleSeconds);
  }
  return null;
}

/** Validate a merged machine record and return the values to store. */
export function validateMachine(d: MachineDto): Prisma.MachineUncheckedCreateInput {
  const v = new RecordValidator(d);
  const data = {
    machineId: v.requiredString('machineId', 'Machine ID is required'),
    machineName: v.requiredString('machineName', 'Machine name is required'),
    machineType: v.requiredString('machineType', 'Machine type is required'),
    manufacturer: v.requiredString('manufacturer', 'Manufacturer is required'),
    modelNumber: v.requiredString('modelNumber', 'Model number is required'),
    yearOfManufacture: v.optionalNumber('yearOfManufacture', { min: 1950, max: 2100 }),
    machineLocation: v.requiredString('machineLocation', 'Location is required'),
    status: v.enumOrDefault('status', MachineStatuses, 'RUNNING'),
    powerRequirement: v.optionalNumber('powerRequirement', num),
    voltagePhase: v.requiredString('voltagePhase', 'Voltage / phase is required'),
    operatingPressure: v.optionalNumber('operatingPressure', num),
    numberOfCavities: v.number('numberOfCavities', 1, { min: 1 }),
    idealCycleTime: v.optionalNumber('idealCycleTime', num),
    maxProductionCapacity: v.optionalNumber('maxProductionCapacity', num),
    availableMachineTime: v.optionalNumber('availableMachineTime', num),
    chillerRequirement: v.optionalNumber('chillerRequirement', num),
    compressedAirRequirement: v.optionalNumber('compressedAirRequirement', num),
    coolingSystemType: v.requiredString('coolingSystemType', 'Cooling system type is required'),
    lastMaintenanceDate: v.requiredDate('lastMaintenanceDate', 'Last maintenance date is required'),
    nextScheduledMaintenanceDate: v.requiredDate('nextScheduledMaintenanceDate', 'Next maintenance date is required'),
    maintenanceFrequency: v.requiredString('maintenanceFrequency', 'Maintenance frequency is required'),
    maintenanceIntervalDays: v.optionalNumber('maintenanceIntervalDays', {
      min: [1, 'Must be at least 1 day'],
      max: [3650, 'At most 3,650 days'],
    }),
    mtbf: v.optionalNumber('mtbf', num),
    mttr: v.optionalNumber('mttr', num),
    supplierContact: v.requiredString('supplierContact', 'Service contact is required'),
    oee: v.optionalNumber('oee', { min: 0, max: 100 }),
    machineDowntime: v.optionalNumber('machineDowntime', num),
    unplannedDowntime: v.optionalNumber('unplannedDowntime', num),
    predictiveMaintenanceSystem: v.boolean('predictiveMaintenanceSystem', false),
    initialMachineCost: v.optionalNumber('initialMachineCost', num),
    annualMaintenanceCost: v.optionalNumber('annualMaintenanceCost', num),
    energyConsumptionPerUnit: v.optionalNumber('energyConsumptionPerUnit', num),
    totalEnergyCostPerMonth: v.optionalNumber('totalEnergyCostPerMonth', num),
    materialCostPerUnit: v.optionalNumber('materialCostPerUnit', num),
    additionalNotes: v.optionalString('additionalNotes'),
  };

  if (data.maintenanceIntervalDays !== null && !Number.isInteger(data.maintenanceIntervalDays))
    v.invalidate('maintenanceIntervalDays', 'Use whole days');
  const capacity = machineCapacity(data.availableMachineTime, data.idealCycleTime);
  if (capacity !== null) data.maxProductionCapacity = capacity;
  if (
    d.nextScheduledMaintenanceDate &&
    d.lastMaintenanceDate &&
    d.nextScheduledMaintenanceDate < d.lastMaintenanceDate
  ) {
    v.invalidate('nextScheduledMaintenanceDate', 'Next maintenance must be after the last maintenance date');
  }
  v.finish();
  return data;
}

export function machineToDraft(m: Machine): MachineDto {
  const { id: _id, createdAt: _c, updatedAt: _u, status, ...rest } = m;
  return { ...rest, status: MachineStatuses.toApi(status) };
}

export function serializeMachine(m: Machine): JsonObject {
  return compact({ _id: m.id, ...machineToDraft(m), createdAt: m.createdAt, updatedAt: m.updatedAt });
}
