import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Matches } from 'class-validator';
import { IdField, NumberField, StringField } from '../../common/validation/fields';

export const ITEM_TYPES = ['raw', 'packaging', 'product'] as const;
export type ItemTypeParam = (typeof ITEM_TYPES)[number];

export class MovementQueryDto {
  @ApiPropertyOptional({ enum: ITEM_TYPES, description: 'With itemId: the stock card of one item' })
  @IsOptional()
  @IsIn(ITEM_TYPES)
  itemType?: ItemTypeParam;

  @ApiPropertyOptional({ description: 'Item id (material or product _id)' })
  @IsOptional()
  @Matches(/^[a-f0-9]{24}$/i, { message: 'Invalid value for itemId' })
  itemId?: string;

  @ApiPropertyOptional({ description: 'From date (inclusive), e.g. 2026-11-01' })
  @IsOptional()
  @IsString()
  from?: string;

  @ApiPropertyOptional({ description: 'To date (inclusive)' })
  @IsOptional()
  @IsString()
  to?: string;

  @ApiPropertyOptional({ description: 'Most recent N movements (1–1000, default 300)' })
  @IsOptional()
  @IsString()
  limit?: string;
}

/** A physical count: the counted quantity replaces the balance; the difference is the adjustment. */
export class StockAdjustmentDto {
  @ApiPropertyOptional({ enum: ITEM_TYPES })
  @IsOptional()
  @IsIn(ITEM_TYPES, { message: 'Choose raw, packaging or product' })
  itemType?: ItemTypeParam;

  @IdField({ description: 'Material or product _id' }) itemId?: string | null;
  @NumberField({ description: 'Quantity physically counted (in the item’s stock unit)' })
  countedQuantity?: number | null;
  @StringField({ trim: true }, { description: 'Why the stock differs (e.g. "Monthly count, bin B3")' })
  reason?: string | null;
}
