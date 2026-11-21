import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { POKA_KINDS, POKA_METHODS, POKA_STATUSES } from './pokayoke';

const ID = /^[a-f0-9]{24}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TEXT = 4000;

export class PokaYokeDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) title?: string;
  @ApiPropertyOptional({ description: 'The device or method and how it prevents or detects the error' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT)
  description?: string;
  @ApiPropertyOptional({ enum: POKA_KINDS }) @IsOptional() @IsIn(POKA_KINDS) kind?: (typeof POKA_KINDS)[number];
  @ApiPropertyOptional({ enum: POKA_METHODS, description: 'Shingo setting function' })
  @IsOptional()
  @IsIn(POKA_METHODS)
  method?: (typeof POKA_METHODS)[number];
  @ApiPropertyOptional({ enum: POKA_STATUSES, description: 'proposed | trial | rejected (verify separately)' })
  @IsOptional()
  @IsIn(POKA_STATUSES)
  status?: (typeof POKA_STATUSES)[number];
  @ApiPropertyOptional() @IsOptional() @Matches(ID) defectTypeId?: string | null;
  @ApiPropertyOptional() @IsOptional() @Matches(ID) fmeaItemId?: string | null;
  @ApiPropertyOptional() @IsOptional() @Matches(ID) projectId?: string | null;
  @ApiPropertyOptional() @IsOptional() @Matches(ID) problemId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50) machineCode?: string | null;
  @ApiPropertyOptional() @IsOptional() @Matches(ID) productId?: string | null;
  @ApiPropertyOptional({ description: 'YYYY-MM-DD' }) @IsOptional() @Matches(DAY) trialFrom?: string | null;
  @ApiPropertyOptional({ description: 'YYYY-MM-DD' }) @IsOptional() @Matches(DAY) trialTo?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(TEXT) testResult?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(TEXT) rejectionReason?: string | null;
}

export class PokaVerifyDto {
  @ApiPropertyOptional({ description: 'What showed the device works (required)' })
  @IsString()
  @MaxLength(TEXT)
  evidence!: string;
}

export class PokaQueryDto {
  @ApiPropertyOptional({ description: 'Comma list of statuses' }) @IsOptional() @IsString() status?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(ID) fmeaItemId?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(ID) projectId?: string;
}
