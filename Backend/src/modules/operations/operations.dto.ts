import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { STAGES } from './lifecycle';

const ID = /^[a-f0-9]{24}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TEXT = 4000;

export const PROBLEM_STATUSES = ['detected', 'validated', 'in_project', 'resolved', 'dismissed'] as const;
export const METHODOLOGIES = ['pdca', 'dmaic', 'a3', 'quick_fix'] as const;
export const MEASUREMENT_KINDS = ['baseline', 'check', 'monitor'] as const;
export const ACTION_STATUSES = ['open', 'in_progress', 'done', 'cancelled'] as const;
export const CAUSE_STATUSES = ['suspected', 'investigating', 'verified', 'rejected'] as const;
export const CAUSE_CATEGORIES = ['man', 'machine', 'method', 'material', 'measurement', 'environment'] as const;
export const DECISIONS = ['adopt', 'adapt', 'abandon'] as const;
export const RACI = ['responsible', 'accountable', 'consulted', 'informed'] as const;
export const PDCA_PHASES = ['plan', 'do', 'check', 'act'] as const;

export class ProblemQueryDto {
  @ApiPropertyOptional({ description: 'Comma-separated statuses (default: open ones)' })
  @IsOptional()
  @IsString()
  status?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  category?: string;
}

export class NoteDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(TEXT)
  note?: string;
}

export class DismissDto {
  @ApiPropertyOptional({ description: 'Why this is not a problem (required)' })
  @IsString()
  @MaxLength(TEXT)
  reason!: string;

  @ApiPropertyOptional({ description: 'Suppress the same signal for N days (0–365, default 30)' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  suppressDays?: number;
}

export class PriorityOverrideDto {
  @ApiPropertyOptional({ description: '1 critical · 2 high · 3 medium · 4 low; null removes the override' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(4)
  level?: number | null;

  @ApiPropertyOptional({ description: 'Why (required)' })
  @IsString()
  @MaxLength(TEXT)
  rationale!: string;
}

export class CreateProjectDto {
  @ApiPropertyOptional({ description: 'Create from this validated problem (pre-fills scope, KPI and frameworks)' })
  @IsOptional()
  @Matches(ID, { message: 'Invalid problem id' })
  problemId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(TEXT)
  problemStatement?: string;

  @ApiPropertyOptional({ enum: METHODOLOGIES })
  @IsOptional()
  @IsIn(METHODOLOGIES)
  methodology?: (typeof METHODOLOGIES)[number];

  @ApiPropertyOptional({ description: 'KPI id from GET /operations/measures' })
  @IsOptional()
  @IsString()
  kpiId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  machineCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(ID, { message: 'Invalid product id' })
  productId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(60)
  materialCode?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  shift?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(ID, { message: 'Invalid user id' })
  ownerUserId?: string;
}

export class UpdateProjectDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) title?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(TEXT) problemStatement?: string;
  @ApiPropertyOptional({ enum: METHODOLOGIES })
  @IsOptional()
  @IsIn(METHODOLOGIES)
  methodology?: (typeof METHODOLOGIES)[number];
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @IsString({ each: true }) frameworks?: string[];
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) process?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) department?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) mould?: string | null;
  @ApiPropertyOptional({ description: 'Only before a baseline is recorded' }) @IsOptional() @IsString() kpiId?:
    string | null;
  @ApiPropertyOptional() @IsOptional() @IsNumber() targetValue?: number | null;
  @ApiPropertyOptional({ description: 'YYYY-MM-DD' }) @IsOptional() @Matches(DAY) targetDate?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(TEXT) hypothesis?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(TEXT) intervention?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(TEXT) dataQualityNote?: string | null;
  @ApiPropertyOptional({ description: '₹, an estimate' }) @IsOptional() @IsNumber() estimatedBenefit?: number | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(TEXT) estimatedBenefitNote?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(TEXT) standardisation?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(TEXT) lessonsLearned?: string | null;
  @ApiPropertyOptional() @IsOptional() @Matches(ID) ownerUserId?: string | null;
  @ApiPropertyOptional({ description: 'YYYY-MM-DD' }) @IsOptional() @Matches(DAY) startDate?: string | null;
}

export class StageDto {
  @ApiPropertyOptional({ enum: STAGES })
  @IsIn(STAGES)
  to!: (typeof STAGES)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(TEXT)
  note?: string;
}

export class MeasurementDto {
  @ApiPropertyOptional({ enum: MEASUREMENT_KINDS })
  @IsIn(MEASUREMENT_KINDS)
  kind!: (typeof MEASUREMENT_KINDS)[number];

  @ApiPropertyOptional({ description: 'YYYY-MM-DD' })
  @Matches(DAY, { message: 'from must be a date like 2026-11-01' })
  from!: string;

  @ApiPropertyOptional({ description: 'YYYY-MM-DD, inclusive' })
  @Matches(DAY, { message: 'to must be a date like 2026-11-30' })
  to!: string;

  @ApiPropertyOptional({ description: 'Required when re-baselining' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT)
  reason?: string;
}

export class DecisionDto {
  @ApiPropertyOptional({ enum: DECISIONS })
  @IsIn(DECISIONS)
  decision!: (typeof DECISIONS)[number];

  @ApiPropertyOptional({ description: 'Why (required)' })
  @IsString()
  @MaxLength(TEXT)
  note!: string;
}

export class VerifiedBenefitDto {
  @ApiPropertyOptional({ description: '₹ per year (or as stated in the note)' })
  @IsNumber()
  amount!: number;

  @ApiPropertyOptional({ description: 'Evidence: how the figure was verified (required)' })
  @IsString()
  @MaxLength(TEXT)
  note!: string;
}

export class ActionDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) title?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(TEXT) description?: string | null;
  @ApiPropertyOptional({ enum: PDCA_PHASES }) @IsOptional() @IsIn(PDCA_PHASES) phase?: string | null;
  @ApiPropertyOptional() @IsOptional() @Matches(ID) ownerUserId?: string | null;
  @ApiPropertyOptional({ description: 'YYYY-MM-DD' }) @IsOptional() @Matches(DAY) dueDate?: string | null;
  @ApiPropertyOptional({ enum: ACTION_STATUSES })
  @IsOptional()
  @IsIn(ACTION_STATUSES)
  status?: (typeof ACTION_STATUSES)[number];
}

export class CauseDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(TEXT) description?: string;
  @ApiPropertyOptional({ enum: CAUSE_CATEGORIES }) @IsOptional() @IsIn(CAUSE_CATEGORIES) category?: string | null;
  @ApiPropertyOptional({ enum: CAUSE_STATUSES })
  @IsOptional()
  @IsIn(CAUSE_STATUSES)
  status?: (typeof CAUSE_STATUSES)[number];
  @ApiPropertyOptional({ description: 'Required to verify a cause' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT)
  evidence?: string | null;
}

/** Most chains reach a root cause in about five steps; more than this is usually a new chain. */
export const MAX_WHY_STEPS = 10;

export class WhyStepDto {
  @ApiPropertyOptional({ description: 'The answer to "why?" of the step before' })
  @IsString()
  @MaxLength(TEXT)
  answer!: string;

  @ApiPropertyOptional({ description: 'What shows this answer is true (record, measurement, observation)' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT)
  evidence?: string | null;
}

export class WhyChainDto {
  @ApiPropertyOptional({ description: 'The observed effect the chain starts from' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT)
  effect?: string;

  @ApiPropertyOptional({ type: [WhyStepDto], description: 'Replaces the steps in order' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_WHY_STEPS)
  @ValidateNested({ each: true })
  @Type(() => WhyStepDto)
  steps?: WhyStepDto[];
}

export class ConcludeWhyDto {
  @ApiPropertyOptional({ enum: CAUSE_CATEGORIES, description: 'Fishbone category of the recorded cause' })
  @IsOptional()
  @IsIn(CAUSE_CATEGORIES)
  category?: string | null;
}

export class MemberDto {
  @ApiPropertyOptional()
  @Matches(ID, { message: 'Invalid user id' })
  userId!: string;

  @ApiPropertyOptional({ enum: RACI })
  @IsIn(RACI)
  role!: (typeof RACI)[number];
}

export class ParetoQueryDto {
  @ApiPropertyOptional({ description: 'Measure key from GET /operations/pareto/measures' })
  @IsString()
  measure!: string;

  @ApiPropertyOptional({ description: 'Dimension, e.g. machine, product, shift, material, customer, reason, loss' })
  @IsString()
  by!: string;

  @ApiPropertyOptional() @IsOptional() @IsString() from?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() to?: string;
  @ApiPropertyOptional({ description: 'previous (default) | last-year | none' })
  @IsOptional()
  @IsString()
  compare?: string;
}

/** Shared filters of the quality views (machine entries). */
class QualityFilterDto {
  @ApiPropertyOptional({ description: 'From day (inclusive), e.g. 2026-11-01; default: 30 days before `to`' })
  @IsOptional()
  @IsString()
  from?: string;

  @ApiPropertyOptional({ description: 'To day (inclusive); default today' })
  @IsOptional()
  @IsString()
  to?: string;

  @ApiPropertyOptional({ description: 'Machine code' }) @IsOptional() @IsString() @MaxLength(50) machine?: string;

  @ApiPropertyOptional({ description: 'Product id' })
  @IsOptional()
  @Matches(ID, { message: 'Invalid product' })
  product?: string;
}

export class CheckSheetQueryDto extends QualityFilterDto {
  @ApiPropertyOptional({ description: 'Columns: day (default) | machine | shift | product' })
  @IsOptional()
  @IsString()
  by?: string;

  @ApiPropertyOptional({ description: 'scrap (default) | rework | all' })
  @IsOptional()
  @IsString()
  disposition?: string;
}

export class PChartQueryDto extends QualityFilterDto {
  @ApiPropertyOptional({ description: 'p (default) | laney' }) @IsOptional() @IsString() method?: string;

  @ApiPropertyOptional({ description: 'Baseline start day; with baselineTo, limits come from this period only' })
  @IsOptional()
  @Matches(DAY, { message: 'Use a date like 2026-11-01' })
  baselineFrom?: string;

  @ApiPropertyOptional({ description: 'Baseline end day (inclusive)' })
  @IsOptional()
  @Matches(DAY, { message: 'Use a date like 2026-11-01' })
  baselineTo?: string;
}

export class RuleSettingDto {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() enabled?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsObject() params?: Record<string, number>;
}

export class SettingsDto {
  @ApiPropertyOptional({ description: '{ ruleKey: { enabled, params } }' })
  @IsOptional()
  @IsObject()
  rules?: Record<string, RuleSettingDto>;

  @ApiPropertyOptional({ description: '{ factorKey: weight }' })
  @IsOptional()
  @IsObject()
  weights?: Record<string, number>;

  @ApiPropertyOptional({ description: '₹ that scores full on the financial factor' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1000)
  financialReference?: number;

  @ApiPropertyOptional({ description: 'Reset these rule keys (and "priority") to the defaults' })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  reset?: string[];
}

export class TargetDto {
  @ApiPropertyOptional({ description: 'KPI id from GET /operations/measures' })
  @IsString()
  kpiId!: string;

  @ApiPropertyOptional({ description: 'Machine code (optional scope)' })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  machineCode?: string;

  @ApiPropertyOptional({ description: 'Product id (optional scope)' })
  @IsOptional()
  @Matches(ID, { message: 'Invalid product id' })
  productId?: string;

  @ApiPropertyOptional({ description: 'Target in the KPI unit; null clears the target' })
  @IsOptional()
  @IsNumber()
  target?: number | null;

  @ApiPropertyOptional({ description: 'Why (required)' })
  @IsString()
  @MaxLength(TEXT)
  reason!: string;
}
