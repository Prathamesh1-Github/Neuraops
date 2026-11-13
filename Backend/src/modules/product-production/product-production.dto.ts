import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsObject, IsOptional } from 'class-validator';
import { Shifts } from '../../common/enums';
import {
  DateField,
  EnumField,
  IdField,
  NestedArrayField,
  NumberField,
  StringField,
} from '../../common/validation/fields';

export class ProductProductionDto {
  @IdField({ description: 'Product produced' }) productId?: string | null;
  @StringField({ trim: true, upper: true }, { description: 'Machine code (optional, not validated — as before)' })
  machineId?: string | null;
  @DateField() productionDate?: Date | null;
  @EnumField(Shifts) shift?: string | null;
  @NumberField() totalUnitsProduced?: number | null;
  @NumberField() scrapUnits?: number | null;
  @NumberField() reworkUnits?: number | null;

  @ApiPropertyOptional({
    description: 'Actual usage per raw-material code; codes not given use the BOM estimate',
    type: 'object',
    additionalProperties: { type: 'number' },
    example: { 'RM-PET-001': 1785.2 },
  })
  @IsOptional()
  @IsObject({ message: 'Must be an object of material code → quantity' })
  actualMaterialUsed?: Record<string, unknown> | null;

  @StringField() notes?: string | null;
}

export class ProductProductionBatchDto {
  @NestedArrayField(() => ProductProductionDto, {
    description: 'The whole day — saved together or not at all. Lines with 0 units are ignored.',
  })
  entries?: ProductProductionDto[] | null;
}
