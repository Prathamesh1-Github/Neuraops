import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Hand, Wrench, Plus, X } from 'lucide-react';
import { api } from '@/lib/api';
import { inrUnit, num } from '@/lib/format';
import { useDraftForm } from '@/hooks/useDraftForm';
import { useFetch } from '@/hooks/useFetch';
import { FormShell, FormSection } from '@/components/form/FormShell';
import { FieldGrid, TextField, TextAreaField, SelectField, NumberField, TagField, Computed, Combobox, Field } from '@/components/form/fields';
import { useSubmit, sectionState, rules, collect } from '@/components/form/useSubmit';
import type { ManualJob, Material } from '@/types';

type Values = {
  jobName: string;
  department: string;
  jobType: string;
  jobDescription: string;
  expectedTimePerUnit: number | null;
  costType: string;
  costRate: number | null;
  rawMaterials: { rawMaterialId: string; rawMaterialName: string }[];
  toolRequirement: string[];
};

const EMPTY: Values = { jobName: '', department: '', jobType: '', jobDescription: '', expectedTimePerUnit: null, costType: '', costRate: null, rawMaterials: [], toolRequirement: [] };

const validate = (v: Values) =>
  collect({
    jobName: rules.required(v.jobName, 'Job name'),
    department: rules.required(v.department, 'Department'),
    jobType: rules.required(v.jobType, 'Job type'),
    expectedTimePerUnit: rules.positive(v.expectedTimePerUnit, 'Time per unit'),
    costType: rules.required(v.costType, 'Cost type'),
    costRate: rules.optionalNonNegative(v.costRate, 'Rate'),
  });

export function ManualJobInputForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const form = useDraftForm<Values>({ key: `manualjob:${id ?? 'new'}`, initial: EMPTY, validate });
  const existing = useFetch<ManualJob>(id ? `/manualjob/${id}` : null, (r) => r.job);
  const raws = useFetch<Material[]>('/rawmaterial', (r) => r.rawMaterials);

  useEffect(() => {
    const j = existing.data;
    if (!j) return;
    form.hydrate({
      jobName: j.jobName, department: j.department, jobType: j.jobType, jobDescription: j.jobDescription ?? '', expectedTimePerUnit: j.expectedTimePerUnit,
      costType: j.costType, costRate: j.costRate ?? null, rawMaterials: j.rawMaterials ?? [], toolRequirement: j.toolRequirement ?? [],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing.data]);

  const v = form.values;
  const perUnit = !v.costRate ? null : v.costType === 'Hourly' && v.expectedTimePerUnit ? (v.costRate * v.expectedTimePerUnit) / 60 : v.costType === 'Per Unit' ? v.costRate : null;
  const available = (raws.data ?? []).filter((r) => !v.rawMaterials.some((x) => x.rawMaterialId === r._id));

  const submit = useSubmit(form, {
    save: async (vals) => (id ? api.put(`/manualjob/${id}`, vals) : api.post('/manualjob', vals)).then((r) => r.data),
    success: () => ({ title: id ? 'Manual job updated' : 'Manual job added', description: v.jobName }),
    onDone: () => navigate('/manualjobs'),
  });

  return (
    <FormShell
      title={id ? 'Edit manual job' : 'Add manual job'}
      description="Manual steps such as inspection, trimming or packing. Add them to a product's workflow to include their time in the cycle."
      icon={Hand}
      loading={!!id && existing.loading}
      draft={form}
      onSubmit={submit}
      submitLabel={id ? 'Save changes' : 'Add manual job'}
      cancelTo="/manualjobs"
      sections={[
        { id: 'job', title: 'Job', ...sectionState(form, ['jobName', 'department', 'jobType', 'expectedTimePerUnit', 'costType']) },
        { id: 'materials', title: 'Materials & tools', complete: v.toolRequirement.length > 0 || v.rawMaterials.length > 0 },
      ]}
    >
      <FormSection id="job" title="Job" icon={Hand}>
        <FieldGrid cols={3}>
          <TextField form={form} name="jobName" label="Job name" required autoFocus className="sm:col-span-2" placeholder="Bottle leak test & visual QC" />
          <TextField form={form} name="department" label="Department" required placeholder="Quality" />
          <SelectField form={form} name="jobType" label="Job type" required options={['Process', 'Quality Check', 'Packaging', 'Other']} />
          <NumberField form={form} name="expectedTimePerUnit" label="Time per unit" required suffix="min" hint="Average minutes of labour per unit" />
          <Computed label="Units per person-hour" value={v.expectedTimePerUnit ? num(60 / v.expectedTimePerUnit) : '—'} formula="60 ÷ minutes per unit" />
          <SelectField form={form} name="costType" label="Cost type" required options={['Hourly', 'Per Unit', 'Fixed']} />
          <NumberField form={form} name="costRate" label={v.costType === 'Hourly' ? 'Rate per hour' : v.costType === 'Per Unit' ? 'Rate per unit' : 'Fixed cost per job'} prefix="₹" />
          <Computed label="Labour cost per unit" value={perUnit !== null ? inrUnit(perUnit) : '—'} formula={v.costType === 'Hourly' ? 'hourly rate × minutes per unit ÷ 60' : v.costType === 'Per Unit' ? 'the per-unit rate' : 'fixed per job — not per unit'} />
          <TextAreaField form={form} name="jobDescription" label="Instructions" className="sm:col-span-3" rows={3} placeholder="What the operator does and checks" />
        </FieldGrid>
      </FormSection>

      <FormSection id="materials" title="Materials & tools" icon={Wrench}>
        <div className="space-y-4">
          <Field label="Materials handled" hint="Optional — materials this job uses or inspects">
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {v.rawMaterials.map((m) => (
                  <span key={m.rawMaterialId} className="inline-flex items-center gap-1 rounded bg-accent px-2 py-1 text-xs font-medium text-accent-foreground">
                    {m.rawMaterialName}
                    <button type="button" aria-label={`Remove ${m.rawMaterialName}`} onClick={() => form.set('rawMaterials', v.rawMaterials.filter((x) => x.rawMaterialId !== m.rawMaterialId))}>
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="max-w-sm">
                <Combobox
                  value=""
                  placeholder={available.length ? 'Add a material…' : 'All materials added'}
                  disabled={!available.length}
                  options={available.map((r) => ({ value: r._id, label: r.rawMaterialName, hint: r.rawMaterialCode }))}
                  onChange={(val) => {
                    const r = raws.data?.find((x) => x._id === val);
                    if (r) form.set('rawMaterials', [...v.rawMaterials, { rawMaterialId: r._id, rawMaterialName: r.rawMaterialName }]);
                  }}
                />
              </div>
            </div>
          </Field>
          <TagField form={form} name="toolRequirement" label="Tools & equipment" suggestions={['Leak tester', 'Weighing scale', 'Polariscope', 'Bag sealer', 'Torque tester']} placeholder="e.g. Leak tester" />
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Plus className="h-3 w-3" /> Press Enter or comma to add each tool.</p>
        </div>
      </FormSection>
    </FormShell>
  );
}

export default ManualJobInputForm;
