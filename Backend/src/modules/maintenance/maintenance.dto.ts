import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { JOB_STATUSES, JOB_TYPES } from './maintenance.rules';

const ID = /^[a-f0-9]{24}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const TEXT = 4000;

export class MaintenanceJobDto {
  @ApiPropertyOptional({ description: 'Machine code' }) @IsOptional() @IsString() @MaxLength(50) machineId?: string;
  @ApiPropertyOptional({
    enum: JOB_TYPES,
    description: 'breakdown and request: anyone who can report; preventive and inspection: manage',
  })
  @IsOptional()
  @IsIn(JOB_TYPES)
  type?: (typeof JOB_TYPES)[number];
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) title?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(TEXT) description?: string | null;
  @ApiPropertyOptional() @IsOptional() @Matches(ID) assignedToUserId?: string | null;
  @ApiPropertyOptional({ description: 'YYYY-MM-DD' }) @IsOptional() @Matches(DAY) plannedDate?: string | null;
}

export class MaintenanceActionDto {
  @ApiPropertyOptional({ description: 'Planned date (plan)' }) @IsOptional() @Matches(DAY) plannedDate?: string;
  @ApiPropertyOptional({ description: 'Work done (complete)' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT)
  workDone?: string;
  @ApiPropertyOptional({ description: 'Reason (reject, cancel) or approval note' })
  @IsOptional()
  @IsString()
  @MaxLength(TEXT)
  note?: string;
}

export class ReleaseDto {
  @ApiPropertyOptional({ description: 'Inspection done before releasing the machine (required)' })
  @IsString()
  @MaxLength(TEXT)
  inspection!: string;
}

export class MaintenanceQueryDto {
  @ApiPropertyOptional({ description: 'Comma list of statuses; default all' })
  @IsOptional()
  @IsString()
  status?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50) machine?: string;
}

export { JOB_STATUSES };
