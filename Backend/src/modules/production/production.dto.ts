import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { Shifts } from '../../common/enums';
import {
  DateField,
  EnumField,
  IdField,
  NestedArrayField,
  NumberField,
  StringField,
} from '../../common/validation/fields';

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
}

export class DaysQueryDto {
  @ApiPropertyOptional({ description: 'Window in days (1–365)' })
  @IsOptional()
  @IsString()
  days?: string;
}
