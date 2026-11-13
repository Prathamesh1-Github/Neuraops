import { type ValidationFailedError } from '../../common/errors/app-errors';
import { machineCapacity, validateMachine } from './machine.rules';

const valid = {
  machineId: 'IMM-09',
  machineName: 'Press',
  machineType: 'Injection',
  manufacturer: 'Acme',
  modelNumber: 'X1',
  machineLocation: 'Hall',
  voltagePhase: '415 V',
  coolingSystemType: 'Water',
  lastMaintenanceDate: new Date('2026-10-01'),
  nextScheduledMaintenanceDate: new Date('2026-12-01'),
  maintenanceFrequency: 'Monthly',
  supplierContact: 'Acme service',
};

describe('machine rules', () => {
  it('calculates daily capacity from available hours and ideal cycle time', () => {
    expect(machineCapacity(22, 0.275)).toBe(288000);
    expect(machineCapacity(0, 0.5)).toBeNull();
    expect(validateMachine({ ...valid, availableMachineTime: 20, idealCycleTime: 0.5 }).maxProductionCapacity).toBe(
      144000,
    );
  });

  it('applies defaults', () => {
    expect(validateMachine(valid)).toMatchObject({
      status: 'RUNNING',
      numberOfCavities: 1,
      predictiveMaintenanceSystem: false,
    });
  });

  it('rejects maintenance dates in the wrong order and reports all missing fields', () => {
    expect(() => validateMachine({ ...valid, nextScheduledMaintenanceDate: new Date('2026-01-01') })).toThrow(
      'Next maintenance must be after the last maintenance date',
    );
    try {
      validateMachine({});
    } catch (e) {
      const body = (e as ValidationFailedError).getResponse() as { message: string; fields: Record<string, string> };
      expect(body.message).toBe('Service contact is required'); // legacy: last required field first
      expect(Object.keys(body.fields)).toHaveLength(12);
    }
  });
});
