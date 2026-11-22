import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString } from 'class-validator';
import { DefectDispositions, Shifts } from '../../common/enums';
import {
  DateField,
  EnumField,
  IdField,
  NestedArrayField,
  NumberField,
  StringField,
} from '../../common/validation/fields';

/** Optional classification of some of the entry's scrap or rework units (owner decision OI-7). */
export class ProductionDefectDto {
  @IdField({ description: 'Defect type (GET /defect-types)' }) defectTypeId?: string | null;
  @EnumField(DefectDispositions, { description: 'Scrap (default) or Rework' }) disposition?: string | null;
  @NumberField({ description: 'Units with this defect' }) quantity?: number | null;
}

/** Optional reason for some of the entry's downtime and changeover minutes (owner decision D9). */
export class ProductionDowntimeDto {
  @IdField({ description: 'Downtime reason (GET /downtime-reasons)' }) reasonId?: string | null;
  @NumberField({ description: 'Minutes stopped for this reason' }) minutes?: number | null;
  @StringField() note?: string | null;
}

export class ChangeoverActivityDto {
  @StringField() description?: string | null;
  @NumberField() minutes?: number | null;
  @StringField({ trim: true, lower: true }, { description: 'internal (machine stopped) | external (machine running)' })
  kind?: string | null;
}

/** Changeover detail (owner decision D11). */
export class ProductionChangeoverDto {
  @IdField({ description: 'Product before the change' }) fromProductId?: string | null;
  @IdField({ description: 'Product after the change' }) toProductId?: string | null;
  @NumberField({ description: 'internal + external' }) totalMinutes?: number | null;
  @NumberField({ description: 'Machine stopped' }) internalMinutes?: number | null;
  @NumberField({ description: 'Done while the machine runs' }) externalMinutes?: number | null;
  @NestedArrayField(() => ChangeoverActivityDto, { description: 'Optional; must add up to internal and external' })
  activities?: ChangeoverActivityDto[] | null;
}

/** One machine's entry for a shift. Times in minutes; idealCycleTime in seconds per unit. */
export class ProductionDto {
  @StringField({ trim: true, upper: true }, { description: 'Machine code', example: 'IMM-01' }) machineId?:
    string | null;
  @IdField({ description: 'Product made (optional)' }) productId?: string | null;
  @DateField() productionDate?: Date | null;
  @EnumField(Shifts) shift?: string | null;
  @StringField() operatorName?: string | null;

  @NumberField() availableMachineTime?: number | null;
  @NumberField() plannedProductionTime?: number | null;
  @NumberField() totalDowntime?: number | null;
  @NumberField() changeoverTime?: number | null;
  @NumberField() idealCycleTime?: number | null;

  @NumberField() totalUnitsProduced?: number | null;
  @NumberField() scrapUnits?: number | null;
  @NumberField() reworkUnits?: number | null;

  @NestedArrayField(() => ProductionDefectDto, {
    description:
      'Optional defect lines. Σ Scrap lines ≤ scrapUnits, Σ Rework lines ≤ reworkUnits; the rest stays "not classified". On update, omit to keep the saved lines, send [] to clear them.',
  })
  defects?: ProductionDefectDto[] | null;

  @NestedArrayField(() => ProductionDowntimeDto, {
    description:
      'Optional downtime reason lines. Σ minutes ≤ totalDowntime + changeoverTime; the rest stays unclassified. On update, omit to keep the saved lines, send [] to clear them.',
  })
  downtimes?: ProductionDowntimeDto[] | null;

  @NestedArrayField(() => ProductionChangeoverDto, {
    description:
      'Optional changeover detail. Σ internal minutes ≤ changeoverTime; total = internal + external. On update, omit to keep, [] to clear.',
  })
  changeovers?: ProductionChangeoverDto[] | null;
}

/** PUT /production/:id. `reason` is required when the entry is a unified run (owner decision D8 Q6). */
export class UpdateProductionDto extends ProductionDto {
  @StringField(
    { trim: true },
    { description: 'Why the times were changed. Required for unified runs; ignored for machine daily entries.' },
  )
  reason?: string | null;
}

export class ProductionBatchDto {
  @NestedArrayField(() => ProductionDto, { description: 'All machines for a shift — saved together or not at all' })
  entries?: ProductionDto[] | null;
}

/** Date-range filter shared by the production lists. Dates are local calendar days, inclusive. */
export class DateRangeQueryDto {
  @ApiPropertyOptional({ description: 'From date (inclusive), e.g. 2026-11-01' })
  @IsOptional()
  @IsString()
  from?: string;

  @ApiPropertyOptional({ description: 'To date (inclusive)' })
  @IsOptional()
  @IsString()
  to?: string;
}

export class ProductionQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ description: 'Machine code (case-insensitive)' })
  @IsOptional()
  @IsString()
  machineId?: string;

  @ApiPropertyOptional({ description: 'true = also list records replaced by a correction (D8), marked supersededAt' })
  @IsOptional()
  @IsIn(['true', 'false'])
  includeCorrected?: string;
}

export class DaysQueryDto {
  @ApiPropertyOptional({ description: 'Window in days (1–365)' })
  @IsOptional()
  @IsString()
  days?: string;
}
