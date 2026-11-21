import { compact, type JsonObject } from '../../common/serialization/json';
import { BooleanField, StringField } from '../../common/validation/fields';
import { RecordValidator } from '../../common/validation/record-validator';
import type { DefectType, Prisma } from '../../generated/prisma/client';

/**
 * Defect-type master: the company's list of defects (short shot, flash, sink mark…) that operators can use
 * to classify the scrap and rework of a machine entry. Classification is optional (owner decision OI-7).
 */
export class DefectTypeDto {
  @StringField({ trim: true, upper: true }, { description: 'Short code, unique in the company', example: 'SHORT' })
  code?: string | null;
  @StringField({ trim: true }, { example: 'Short shot' }) name?: string | null;
  @StringField({ trim: true }, { description: 'Free grouping, e.g. Visual, Dimensional, Functional' })
  category?: string | null;
  @StringField({ trim: true }) description?: string | null;
  @BooleanField({ description: 'Inactive types stay on past entries but cannot be used on new lines' })
  active?: boolean | null;
}

export function validateDefectType(d: DefectTypeDto): Prisma.DefectTypeUncheckedCreateInput {
  const v = new RecordValidator(d);
  const data = {
    code: v.requiredString('code', 'Code is required'),
    name: v.requiredString('name', 'Name is required'),
    category: v.optionalString('category'),
    description: v.optionalString('description'),
    active: v.boolean('active', true),
  };
  if (data.code && data.code.length > 20) v.invalidate('code', 'Use at most 20 characters');
  if (data.code && !/^[A-Z0-9][A-Z0-9_-]*$/.test(data.code)) v.invalidate('code', 'Use letters, digits, - and _ only');
  v.finish();
  return data;
}

export function defectTypeToDraft(t: DefectType): DefectTypeDto {
  return { code: t.code, name: t.name, category: t.category, description: t.description, active: t.active };
}

export function serializeDefectType(t: DefectType & { _count?: { lines: number } }): JsonObject {
  return compact({
    _id: t.id,
    ...defectTypeToDraft(t),
    usedOnLines: t._count?.lines,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  });
}
