import { MachineStatuses } from '../../common/enums';
import { BooleanField, DateField, EnumField, NumberField, StringField } from '../../common/validation/fields';

const TRIM = { trim: true };
const TRIM_UPPER = { trim: true, upper: true };

/**
 * Machine fields accepted by POST /machine and PUT|PATCH /machine/:id. Every field is optional here;
 * required fields are enforced on the merged record (see machine.rules.ts), as before.
 */
export class MachineDto {
  @StringField(TRIM_UPPER, { description: 'Machine code (unique, stored uppercase)', example: 'IMM-01' })
  machineId?: string | null;
  @StringField(TRIM) machineName?: string | null;
  @StringField(TRIM) machineType?: string | null;
  @StringField(TRIM) manufacturer?: string | null;
  @StringField(TRIM) modelNumber?: string | null;
  @NumberField() yearOfManufacture?: number | null;
  @StringField(TRIM) machineLocation?: string | null;
  @EnumField(MachineStatuses) status?: string | null;

  @NumberField({ description: 'kW' }) powerRequirement?: number | null;
  @StringField(TRIM) voltagePhase?: string | null;
  @NumberField({ description: 'bar' }) operatingPressure?: number | null;
  @NumberField() numberOfCavities?: number | null;
  @NumberField({ description: 'Seconds per unit (shot cycle ÷ cavities)' }) idealCycleTime?: number | null;
  @NumberField({ description: 'Units per day — recalculated from available time and ideal cycle time' })
  maxProductionCapacity?: number | null;
  @NumberField({ description: 'Hours per day' }) availableMachineTime?: number | null;
  @NumberField({ description: 'TR' }) chillerRequirement?: number | null;
  @NumberField({ description: 'CFM' }) compressedAirRequirement?: number | null;
  @StringField(TRIM) coolingSystemType?: string | null;

  @DateField() lastMaintenanceDate?: Date | null;
  @DateField() nextScheduledMaintenanceDate?: Date | null;
  @StringField({}) maintenanceFrequency?: string | null;
  @NumberField({ description: 'Days between preventive maintenance (optional; moves the next date on approval)' })
  maintenanceIntervalDays?: number | null;
  @NumberField({ description: 'Hours' }) mtbf?: number | null;
  @NumberField({ description: 'Hours' }) mttr?: number | null;
  @StringField(TRIM) supplierContact?: string | null;

  @NumberField({ description: '%' }) oee?: number | null;
  @NumberField({ description: 'Hours / month' }) machineDowntime?: number | null;
  @NumberField({ description: 'Hours / month' }) unplannedDowntime?: number | null;
  @BooleanField() predictiveMaintenanceSystem?: boolean | null;

  @NumberField() initialMachineCost?: number | null;
  @NumberField() annualMaintenanceCost?: number | null;
  @NumberField({ description: 'kWh / unit' }) energyConsumptionPerUnit?: number | null;
  @NumberField() totalEnergyCostPerMonth?: number | null;
  @NumberField() materialCostPerUnit?: number | null;

  @StringField(TRIM) additionalNotes?: string | null;
}
