import { CostTypes, JobTypes } from '../../common/enums';
import { compact, type JsonObject } from '../../common/serialization/json';
import { newObjectId } from '../../common/utils/object-id';
import { RecordValidator, validateList } from '../../common/validation/record-validator';
import type { ManualJob, ManualJobRawMaterial, Prisma } from '../../generated/prisma/client';
import type { ManualJobDto, ManualJobMaterialDto } from './manual-job.dto';

export type ManualJobRow = ManualJob & { rawMaterials: ManualJobRawMaterial[] };

export interface ValidManualJob {
  data: Omit<Prisma.ManualJobUncheckedCreateInput, 'rawMaterials'>;
  materials: Array<Omit<Prisma.ManualJobRawMaterialCreateManyInput, 'manualJobId'>>;
}

export function validateManualJob(d: ManualJobDto): ValidManualJob {
  const v = new RecordValidator(d);
  const data = {
    jobName: v.requiredString('jobName', 'Job name is required'),
    department: v.requiredString('department', 'Department is required'),
    jobType: v.requiredEnum('jobType', JobTypes),
    jobDescription: v.optionalString('jobDescription'),
    expectedTimePerUnit: v.requiredNumber('expectedTimePerUnit', 'Expected time per unit is required', { min: 0 }),
    toolRequirement: v.stringList('toolRequirement'),
    costType: v.requiredEnum('costType', CostTypes),
    costRate: v.number('costRate', 0, { min: 0 }),
  };
  const materials = validateList(
    v,
    'rawMaterials',
    d.rawMaterials,
    (lv: RecordValidator<ManualJobMaterialDto>, line, position) => ({
      id: line._id ?? newObjectId(),
      rawMaterialId: lv.requiredId('rawMaterialId'),
      rawMaterialName: lv.requiredString('rawMaterialName'),
      position,
    }),
  );
  v.finish();
  return { data, materials };
}

export function manualJobToDraft(j: ManualJobRow): ManualJobDto {
  return {
    jobName: j.jobName,
    department: j.department,
    jobType: JobTypes.toApi(j.jobType),
    jobDescription: j.jobDescription,
    expectedTimePerUnit: j.expectedTimePerUnit,
    rawMaterials: [...j.rawMaterials]
      .sort((a, b) => a.position - b.position)
      .map((m) => ({ _id: m.id, rawMaterialId: m.rawMaterialId, rawMaterialName: m.rawMaterialName })),
    toolRequirement: j.toolRequirement,
    costType: CostTypes.toApi(j.costType),
    costRate: j.costRate,
  };
}

export function serializeManualJob(j: ManualJobRow): JsonObject {
  const draft = manualJobToDraft(j);
  return compact({
    _id: j.id,
    ...draft,
    rawMaterials: (draft.rawMaterials ?? []).map((m) => ({
      rawMaterialId: m.rawMaterialId,
      rawMaterialName: m.rawMaterialName,
      _id: m._id,
    })),
    createdAt: j.createdAt,
    updatedAt: j.updatedAt,
  });
}
