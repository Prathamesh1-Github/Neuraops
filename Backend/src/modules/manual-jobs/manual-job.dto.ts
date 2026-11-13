import { CostTypes, JobTypes } from '../../common/enums';
import {
  EnumField,
  IdField,
  NestedArrayField,
  NumberField,
  StringArrayField,
  StringField,
} from '../../common/validation/fields';

export class ManualJobMaterialDto {
  @IdField({ description: 'Existing line id (kept when re-sent)' }) _id?: string | null;
  @IdField({ description: 'Raw material id' }) rawMaterialId?: string | null;
  @StringField({}) rawMaterialName?: string | null;
}

export class ManualJobDto {
  @StringField() jobName?: string | null;
  @StringField() department?: string | null;
  @EnumField(JobTypes) jobType?: string | null;
  @StringField() jobDescription?: string | null;
  @NumberField({ description: 'Minutes per unit' }) expectedTimePerUnit?: number | null;
  @NestedArrayField(() => ManualJobMaterialDto) rawMaterials?: ManualJobMaterialDto[] | null;
  @StringArrayField() toolRequirement?: string[] | null;
  @EnumField(CostTypes) costType?: string | null;
  @NumberField({ description: '₹ per job / per unit / per hour depending on costType' }) costRate?: number | null;
}
