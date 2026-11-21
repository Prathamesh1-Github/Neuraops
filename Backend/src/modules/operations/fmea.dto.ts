import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { FMEA_STATUSES } from './fmea';

const ID = /^[a-f0-9]{24}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TEXT = 4000;
const SHORT = 500;

export class FmeaRatingDto {
  @ApiPropertyOptional({ enum: ['initial', 'revised'], description: 'initial (default) or revised (after the action)' })
  @IsOptional()
  @IsIn(['initial', 'revised'])
  stage?: 'initial' | 'revised';

  @ApiPropertyOptional({ minimum: 1, maximum: 10 }) @IsInt() @Min(1) @Max(10) severity!: number;
  @ApiPropertyOptional({ minimum: 1, maximum: 10 }) @IsInt() @Min(1) @Max(10) occurrence!: number;
  @ApiPropertyOptional({ minimum: 1, maximum: 10 }) @IsInt() @Min(1) @Max(10) detection!: number;

  @ApiPropertyOptional({ description: 'Why these ratings (kept with the assessment)' })
  @IsString()
  @MaxLength(TEXT)
  rationale!: string;
}

export class FmeaItemDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(SHORT) processStep?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(SHORT) function?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(TEXT) failureMode?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(TEXT) effect?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(TEXT) cause?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(TEXT) preventionControls?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(TEXT) detectionControls?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(TEXT) recommendedAction?: string | null;
  @ApiPropertyOptional() @IsOptional() @Matches(ID) actionOwnerUserId?: string | null;
  @ApiPropertyOptional({ description: 'YYYY-MM-DD' }) @IsOptional() @Matches(DAY) actionDueDate?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(TEXT) actionTaken?: string | null;
  @ApiPropertyOptional({ enum: FMEA_STATUSES })
  @IsOptional()
  @IsIn(FMEA_STATUSES)
  status?: (typeof FMEA_STATUSES)[number];
  @ApiPropertyOptional() @IsOptional() @Matches(ID) problemId?: string | null;
  @ApiPropertyOptional() @IsOptional() @Matches(ID) projectId?: string | null;
  @ApiPropertyOptional({ description: 'Links occurrence evidence from defect lines' })
  @IsOptional()
  @Matches(ID)
  defectTypeId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50) machineCode?: string | null;
  @ApiPropertyOptional() @IsOptional() @Matches(ID) productId?: string | null;

  @ApiPropertyOptional({ type: FmeaRatingDto, description: 'Optional initial assessment on create' })
  @IsOptional()
  @ValidateNested()
  @Type(() => FmeaRatingDto)
  initial?: FmeaRatingDto;
}

export class FmeaQueryDto {
  @ApiPropertyOptional({ description: 'Comma list of statuses; default all' })
  @IsOptional()
  @IsString()
  status?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(ID) projectId?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(ID) problemId?: string;
}
