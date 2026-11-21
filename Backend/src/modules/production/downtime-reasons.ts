import { compact, type JsonObject } from '../../common/serialization/json';
import { BooleanField, StringField } from '../../common/validation/fields';
import { RecordValidator } from '../../common/validation/record-validator';
import type { DowntimeReason, Prisma } from '../../generated/prisma/client';

/**
 * Downtime reasons (owner decision D9, 2026-11-21). Every company has these seven standard reasons; it may
 * deactivate them but not rename or delete them, and adds its own. `planned` marks scheduled stops (TPM
 * separates planned from unplanned loss); companies can change it.
 */
export const STANDARD_DOWNTIME_REASONS: ReadonlyArray<{ code: string; name: string; planned: boolean }> = [
  { code: 'BREAKDOWN', name: 'Breakdown', planned: false },
  { code: 'MOULD_CHANGE', name: 'Mould change', planned: true },
  { code: 'MATERIAL', name: 'Material shortage', planned: false },
  { code: 'NO_OPERATOR', name: 'No operator', planned: false },
  { code: 'POWER', name: 'Power cut', planned: false },
  { code: 'QUALITY_HOLD', name: 'Quality hold', planned: false },
  { code: 'PLANNED_MAINT', name: 'Planned maintenance', planned: true },
];

export class DowntimeReasonDto {
  @StringField({ trim: true, upper: true }, { description: 'Short code, unique in the company', example: 'DRYER' })
  code?: string | null;
  @StringField({ trim: true }, { example: 'Dryer alarm' }) name?: string | null;
  @BooleanField({ description: 'Planned (scheduled) stop rather than a loss' }) planned?: boolean | null;
  @StringField({ trim: true }) description?: string | null;
  @BooleanField({ description: 'Inactive reasons stay on past entries but cannot be chosen on new lines' })
  active?: boolean | null;
}

export function validateDowntimeReason(
  d: DowntimeReasonDto,
  existing: Pick<DowntimeReason, 'code' | 'name' | 'standard'> | null,
): Prisma.DowntimeReasonUncheckedCreateInput {
  const v = new RecordValidator(d);
  const data = {
    code: v.requiredString('code', 'Code is required'),
    name: v.requiredString('name', 'Name is required'),
    planned: v.boolean('planned', false),
    description: v.optionalString('description'),
    active: v.boolean('active', true),
  };
  if (data.code && data.code.length > 20) v.invalidate('code', 'Use at most 20 characters');
  if (data.code && !/^[A-Z0-9][A-Z0-9_-]*$/.test(data.code)) v.invalidate('code', 'Use letters, digits, - and _ only');
  if (existing?.standard) {
    if (data.code !== existing.code) v.invalidate('code', 'A standard reason keeps its code');
    if (data.name !== existing.name) v.invalidate('name', 'A standard reason keeps its name');
  }
  v.finish();
  return data;
}

export function downtimeReasonToDraft(r: DowntimeReason): DowntimeReasonDto {
  return { code: r.code, name: r.name, planned: r.planned, description: r.description, active: r.active };
}

export function serializeDowntimeReason(r: DowntimeReason & { _count?: { lines: number } }): JsonObject {
  return compact({
    _id: r.id,
    ...downtimeReasonToDraft(r),
    standard: r.standard,
    usedOnLines: r._count?.lines,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  });
}
