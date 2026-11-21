import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Cog, Gauge, Wrench, IndianRupee, Activity } from 'lucide-react';
import { api } from '@/lib/api';
import { inr, num, toInputDate, relativeDays } from '@/lib/format';
import { useDraftForm } from '@/hooks/useDraftForm';
import { useFetch } from '@/hooks/useFetch';
import { FormShell, FormSection } from '@/components/form/FormShell';
import { FieldGrid, TextField, TextAreaField, SelectField, NumberField, DateField, SwitchField, Computed } from '@/components/form/fields';
import { useSubmit, sectionState, rules, collect } from '@/components/form/useSubmit';
import { MACHINE_STATUS, type Machine } from '@/types';

type Values = {
  machineId: string;
  machineName: string;
  machineType: string;
  manufacturer: string;
  modelNumber: string;
  yearOfManufacture: number | null;
  machineLocation: string;
  status: string;
  powerRequirement: number | null;
  voltagePhase: string;
  operatingPressure: number | null;
  numberOfCavities: number | null;
  shotCycleTime: number | null; // form-only: seconds per shot / cycle
  availableMachineTime: number | null;
  chillerRequirement: number | null;
  compressedAirRequirement: number | null;
  coolingSystemType: string;
  lastMaintenanceDate: string;
  nextScheduledMaintenanceDate: string;
  maintenanceFrequency: string;
  maintenanceIntervalDays: number | null;
  mtbf: number | null;
  mttr: number | null;
  supplierContact: string;
  oee: number | null;
  machineDowntime: number | null;
  unplannedDowntime: number | null;
  predictiveMaintenanceSystem: boolean;
  initialMachineCost: number | null;
  annualMaintenanceCost: number | null;
  energyConsumptionPerUnit: number | null;
  totalEnergyCostPerMonth: number | null;
  materialCostPerUnit: number | null;
  additionalNotes: string;
};

const EMPTY: Values = {
  machineId: '', machineName: '', machineType: '', manufacturer: '', modelNumber: '', yearOfManufacture: null, machineLocation: '', status: 'Running',
  powerRequirement: null, voltagePhase: '415 V / 3-phase', operatingPressure: null, numberOfCavities: 1, shotCycleTime: null, availableMachineTime: 22,
  chillerRequirement: null, compressedAirRequirement: null, coolingSystemType: '', lastMaintenanceDate: '', nextScheduledMaintenanceDate: '',
  maintenanceFrequency: '', maintenanceIntervalDays: null, mtbf: null, mttr: null, supplierContact: '', oee: null, machineDowntime: null, unplannedDowntime: null,
  predictiveMaintenanceSystem: false, initialMachineCost: null, annualMaintenanceCost: null, energyConsumptionPerUnit: null,
  totalEnergyCostPerMonth: null, materialCostPerUnit: null, additionalNotes: '',
};

const validate = (v: Values) =>
  collect({
    machineId: rules.required(v.machineId, 'Machine ID'),
    machineName: rules.required(v.machineName, 'Machine name'),
    machineType: rules.required(v.machineType, 'Machine type'),
    manufacturer: rules.required(v.manufacturer, 'Manufacturer'),
    modelNumber: rules.required(v.modelNumber, 'Model number'),
    machineLocation: rules.required(v.machineLocation, 'Location'),
    yearOfManufacture: v.yearOfManufacture && (v.yearOfManufacture < 1950 || v.yearOfManufacture > new Date().getFullYear()) ? 'Enter a valid year' : undefined,
    voltagePhase: rules.required(v.voltagePhase, 'Voltage / phase'),
    numberOfCavities: rules.positive(v.numberOfCavities, 'Cavities'),
    shotCycleTime: rules.positive(v.shotCycleTime, 'Cycle time'),
    availableMachineTime: rules.positive(v.availableMachineTime, 'Available time') ?? (Number(v.availableMachineTime) > 24 ? 'A day has 24 hours' : undefined),
    coolingSystemType: rules.required(v.coolingSystemType, 'Cooling system'),
    lastMaintenanceDate: rules.required(v.lastMaintenanceDate, 'Last maintenance date'),
    nextScheduledMaintenanceDate: rules.required(v.nextScheduledMaintenanceDate, 'Next maintenance date') ??
      (v.lastMaintenanceDate && v.nextScheduledMaintenanceDate < v.lastMaintenanceDate ? 'Must be after the last maintenance date' : undefined),
    maintenanceFrequency: rules.required(v.maintenanceFrequency, 'Maintenance frequency'),
    supplierContact: rules.required(v.supplierContact, 'Service contact'),
    oee: v.oee !== null && (v.oee < 0 || v.oee > 100) ? 'OEE is a percentage between 0 and 100' : undefined,
    unplannedDowntime: v.unplannedDowntime !== null && v.machineDowntime !== null && v.unplannedDowntime > v.machineDowntime ? 'Cannot exceed total downtime' : undefined,
  });

export function MachineInputForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const form = useDraftForm<Values>({ key: `machine:${id ?? 'new'}`, initial: EMPTY, validate });
  const existing = useFetch<Machine>(id ? `/machine/${id}` : null, (r) => r.machine);

  useEffect(() => {
    const m = existing.data;
    if (!m) return;
    const cav = m.numberOfCavities || 1;
    form.hydrate({
      ...EMPTY,
      ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, (m as unknown as Record<string, unknown>)[k] ?? (EMPTY as Record<string, unknown>)[k]])),
      shotCycleTime: m.idealCycleTime ? Math.round(m.idealCycleTime * cav * 1000) / 1000 : null,
      lastMaintenanceDate: toInputDate(m.lastMaintenanceDate),
      nextScheduledMaintenanceDate: toInputDate(m.nextScheduledMaintenanceDate),
      additionalNotes: m.additionalNotes ?? '',
    } as Values);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing.data]);

  const v = form.values;
  const ideal = v.shotCycleTime && v.numberOfCavities ? v.shotCycleTime / v.numberOfCavities : 0;
  const capacityDay = ideal > 0 && v.availableMachineTime ? Math.floor((v.availableMachineTime * 3600) / ideal) : 0;
  const unitsHour = ideal > 0 ? Math.floor(3600 / ideal) : 0;
  const annualOwnership = (v.initialMachineCost ? v.initialMachineCost / 10 : 0) + (v.annualMaintenanceCost ?? 0) + (v.totalEnergyCostPerMonth ?? 0) * 12;

  const submit = useSubmit(form, {
    save: async (vals) => {
      const { shotCycleTime, ...rest } = vals;
      const body = { ...rest, idealCycleTime: shotCycleTime && vals.numberOfCavities ? Math.round((shotCycleTime / vals.numberOfCavities) * 10000) / 10000 : null };
      return (id ? api.put(`/machine/${id}`, body) : api.post('/machine', body)).then((r) => r.data);
    },
    success: () => ({ title: id ? 'Machine updated' : 'Machine added', description: `${v.machineName} (${v.machineId})` }),
    onDone: () => navigate('/machines'),
  });

  return (
    <FormShell
      title={id ? 'Edit machine' : 'Add machine'}
      description="Moulding and blowing machines. The ideal cycle time you set here is used to calculate performance and OEE in daily entries."
      icon={Cog}
      loading={!!id && existing.loading}
      draft={form}
      onSubmit={submit}
      submitLabel={id ? 'Save changes' : 'Add machine'}
      cancelTo="/machines"
      sections={[
        { id: 'general', title: 'General', ...sectionState(form, ['machineId', 'machineName', 'machineType', 'manufacturer', 'modelNumber', 'machineLocation']) },
        { id: 'specs', title: 'Specifications', ...sectionState(form, ['numberOfCavities', 'shotCycleTime', 'availableMachineTime', 'voltagePhase', 'coolingSystemType']) },
        { id: 'maintenance', title: 'Maintenance', ...sectionState(form, ['lastMaintenanceDate', 'nextScheduledMaintenanceDate', 'maintenanceFrequency', 'supplierContact']) },
        { id: 'performance', title: 'Performance', ...sectionState(form, [], ['oee', 'machineDowntime', 'unplannedDowntime']) },
        { id: 'costing', title: 'Costing', ...sectionState(form, []) },
      ]}
      aside={
        <div className="space-y-3 rounded-lg border bg-card p-3">
          <div>
            <div className="text-xs text-muted-foreground">Rated output</div>
            <div className="figure text-2xl">{unitsHour ? num(unitsHour) : '—'} <span className="text-sm font-normal text-muted-foreground">units / hr</span></div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Capacity per day</div>
            <div className="figure text-xl">{capacityDay ? num(capacityDay) : '—'}</div>
          </div>
        </div>
      }
    >
      <FormSection id="general" title="General" icon={Cog}>
        <FieldGrid cols={3}>
          <TextField form={form} name="machineId" label="Machine ID" required uppercase autoFocus placeholder="IMM-04" disabled={!!id} hint={id ? 'Used in production records' : 'Short code used in daily entries'} />
          <TextField form={form} name="machineName" label="Machine name" required placeholder="Preform Injection Line 3" />
          <TextField form={form} name="machineType" label="Machine type" required placeholder="Injection moulding — preform" />
          <TextField form={form} name="manufacturer" label="Manufacturer" required />
          <TextField form={form} name="modelNumber" label="Model number" required />
          <NumberField form={form} name="yearOfManufacture" label="Year of manufacture" integer placeholder="2021" />
          <TextField form={form} name="machineLocation" label="Location" required placeholder="Hall A, Bay 3" />
          <SelectField form={form} name="status" label="Current status" required options={[...MACHINE_STATUS]} />
        </FieldGrid>
      </FormSection>

      <FormSection id="specs" title="Specifications" description="Cycle time and cavities set the machine's ideal speed." icon={Gauge}>
        <FieldGrid cols={3}>
          <NumberField form={form} name="numberOfCavities" label="Mould cavities" required integer hint="Parts made per shot" />
          <NumberField form={form} name="shotCycleTime" label="Cycle time per shot" required suffix="sec" hint="Best sustainable shot cycle" />
          <Computed label="Ideal time per unit" value={ideal ? `${ideal.toFixed(4)} sec` : '—'} formula="cycle time ÷ cavities" />
          <NumberField form={form} name="availableMachineTime" label="Available time" required suffix="hrs/day" hint="Hours the machine can run per day" />
          <Computed label="Max capacity" value={capacityDay ? `${num(capacityDay)} / day` : '—'} formula="available hours × 3,600 ÷ ideal sec per unit" />
          <NumberField form={form} name="powerRequirement" label="Connected load" suffix="kW" />
          <TextField form={form} name="voltagePhase" label="Voltage & phase" required />
          <NumberField form={form} name="operatingPressure" label="Operating pressure" suffix="bar" />
          <NumberField form={form} name="chillerRequirement" label="Chiller" suffix="TR" />
          <NumberField form={form} name="compressedAirRequirement" label="Compressed air" suffix="CFM" />
          <TextField form={form} name="coolingSystemType" label="Cooling system" required placeholder="Chilled water (8 °C)" className="sm:col-span-2" />
        </FieldGrid>
      </FormSection>

      <FormSection id="maintenance" title="Maintenance" icon={Wrench}>
        <FieldGrid cols={3}>
          <DateField form={form} name="lastMaintenanceDate" label="Last maintenance" required />
          <DateField form={form} name="nextScheduledMaintenanceDate" label="Next maintenance" required min={v.lastMaintenanceDate || undefined} hint={v.nextScheduledMaintenanceDate ? `Due ${relativeDays(v.nextScheduledMaintenanceDate)}` : undefined} />
          <SelectField form={form} name="maintenanceFrequency" label="Frequency" required options={['Every 30 days', 'Every 60 days', 'Every 90 days', 'Every 180 days', 'Yearly']} />
          <NumberField form={form} name="maintenanceIntervalDays" label="Preventive interval" suffix="days" integer hint="Optional. When set, approving a preventive maintenance job moves the next date by this many days" />
          <NumberField form={form} name="mtbf" label="MTBF" suffix="hrs" hint="Mean time between failures" />
          <NumberField form={form} name="mttr" label="MTTR" suffix="hrs" hint="Mean time to repair" />
          <Computed label="Inherent availability" value={v.mtbf && v.mttr ? `${((v.mtbf / (v.mtbf + v.mttr)) * 100).toFixed(1)}%` : '—'} formula="MTBF ÷ (MTBF + MTTR)" />
          <TextField form={form} name="supplierContact" label="Service contact" required className="sm:col-span-2" placeholder="Name, phone" />
          <SwitchField form={form} name="predictiveMaintenanceSystem" label="Predictive maintenance" hint="Sensors / condition monitoring fitted" />
        </FieldGrid>
      </FormSection>

      <FormSection id="performance" title="Performance baseline" description="Optional — your daily entries calculate live OEE." icon={Activity}>
        <FieldGrid cols={3}>
          <NumberField form={form} name="oee" label="Target / historical OEE" suffix="%" />
          <NumberField form={form} name="machineDowntime" label="Downtime" suffix="hrs/month" />
          <NumberField form={form} name="unplannedDowntime" label="Unplanned downtime" suffix="hrs/month" />
        </FieldGrid>
      </FormSection>

      <FormSection id="costing" title="Costing" icon={IndianRupee}>
        <FieldGrid cols={3}>
          <NumberField form={form} name="initialMachineCost" label="Purchase cost" prefix="₹" />
          <NumberField form={form} name="annualMaintenanceCost" label="Annual maintenance" prefix="₹" />
          <NumberField form={form} name="totalEnergyCostPerMonth" label="Energy cost" prefix="₹" suffix="/ month" />
          <NumberField form={form} name="energyConsumptionPerUnit" label="Energy per unit" suffix="kWh" />
          <NumberField form={form} name="materialCostPerUnit" label="Material cost per unit" prefix="₹" />
          <Computed label="Annual cost of ownership" value={annualOwnership ? inr(annualOwnership) : '—'} formula="purchase ÷ 10 yrs + maintenance + energy × 12" />
          <TextAreaField form={form} name="additionalNotes" label="Notes" className="sm:col-span-3" rows={2} placeholder="Mould details, known issues, spares…" />
        </FieldGrid>
      </FormSection>
    </FormShell>
  );
}

export default MachineInputForm;
