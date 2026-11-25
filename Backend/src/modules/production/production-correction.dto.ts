import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsObject, IsOptional } from 'class-validator';
import { Shifts } from '../../common/enums';
import {
  DateField,
  EnumField,
  IdField,
  NestedArrayField,
  NumberField,
  StringField,
} from '../../common/validation/fields';
import { ProductionChangeoverDto, ProductionDefectDto, ProductionDowntimeDto } from './production.dto';

/**
 * POST /production/:id/corrections (and /preview). Omitted fields keep the original run's values; defect, stop
 * and changeover lines are copied unless sent (send [] to clear). Owner decisions D8 Q1/Q2, slice 4 decisions 1–7.
 */
export class ProductionCorrectionDto {
  @StringField({ trim: true }, { description: 'Why the run is corrected (required, ≤ 500 characters)' })
  reason?: string | null;

  @ApiPropertyOptional({
    description:
      'Required (true) when the original or the corrected run is in a reporting period (month) before the current one',
  })
  @IsOptional()
  @IsBoolean()
  confirmPreviousPeriod?: boolean;

  @StringField(
    { trim: true },
    {
      description:
        "D8 slice 5: reason for taking the run's production order above its quantity (needs production.override)",
    },
  )
  orderOverrideReason?: string | null;

  @IdField({ description: 'Corrected product' }) productId?: string | null;
  @StringField({ trim: true, upper: true }, { description: 'Corrected machine code' }) machineId?: string | null;
  @DateField({ description: 'Corrected production date' }) productionDate?: Date | null;
  @EnumField(Shifts, { description: 'Corrected shift' }) shift?: string | null;
  @NumberField() totalUnitsProduced?: number | null;
  @NumberField() scrapUnits?: number | null;
  @NumberField() reworkUnits?: number | null;
  @NumberField({ description: 'Seconds per unit (sets OEE performance)' }) idealCycleTime?: number | null;

  @NestedArrayField(() => ProductionDefectDto, { description: 'Defect lines of the corrected run (default: copied)' })
  defects?: ProductionDefectDto[] | null;
  @NestedArrayField(() => ProductionDowntimeDto, { description: 'Stop-reason lines (default: copied)' })
  downtimes?: ProductionDowntimeDto[] | null;
  @NestedArrayField(() => ProductionChangeoverDto, { description: 'Changeover lines (default: copied)' })
  changeovers?: ProductionChangeoverDto[] | null;

  @ApiPropertyOptional({
    description:
      'Raw material actually used by the corrected run, by code. Default: the original actuals when product and total are unchanged, otherwise the BOM estimate.',
  })
  @IsOptional()
  @IsObject()
  actualMaterialUsed?: Record<string, unknown> | null;
}
