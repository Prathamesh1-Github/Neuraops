import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { PageQueryDto } from '../../common/pagination';
import { CompanyProfileFieldsDto } from '../company-admin/company-admin.dto';

const STATUSES = ['INVITED', 'ONBOARDING', 'ACTIVE', 'SUSPENDED', 'ARCHIVED'] as const;

export class CompanyListQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: STATUSES })
  @IsOptional()
  @IsIn(STATUSES)
  status?: (typeof STATUSES)[number];

  @ApiPropertyOptional({ enum: ['createdAt', 'name', 'status'], default: 'createdAt' })
  @IsOptional()
  @IsIn(['createdAt', 'name', 'status'])
  sort?: 'createdAt' | 'name' | 'status';
}

export class CreateCompanyDto extends CompanyProfileFieldsDto {
  @ApiProperty({ example: 'Acme Plastics' })
  @IsString()
  @IsNotEmpty({ message: 'Company name is required' })
  @MaxLength(120)
  name!: string;

  @ApiProperty({ example: 'accounts@acme-plastics.example' })
  @IsEmail({}, { message: 'Enter a valid business email' })
  @MaxLength(254)
  email!: string;

  @ApiProperty({ example: 'Priya Sharma' })
  @IsString()
  @IsNotEmpty({ message: 'Company Admin name is required' })
  @MaxLength(120)
  adminName!: string;

  @ApiProperty({ example: 'priya@acme-plastics.example' })
  @IsEmail({}, { message: 'Enter a valid email for the Company Admin' })
  @MaxLength(254)
  adminEmail!: string;
}

export class CompanyStatusDto {
  @ApiProperty({ enum: ['activate', 'suspend', 'reactivate', 'archive', 'unarchive'] })
  @IsIn(['activate', 'suspend', 'reactivate', 'archive', 'unarchive'])
  action!: 'activate' | 'suspend' | 'reactivate' | 'archive' | 'unarchive';

  @ApiPropertyOptional({ description: 'Required to suspend or archive; shown to the company' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

/** D8 rollout of the unified production recording, per company. */
export class ProductionRecordingModeDto {
  @ApiProperty({ enum: ['legacy', 'pilot', 'unified'] })
  @IsIn(['legacy', 'pilot', 'unified'])
  mode!: 'legacy' | 'pilot' | 'unified';

  @ApiProperty({ description: 'Why the mode changes (kept in the audit log)' })
  @IsString()
  @MaxLength(500)
  reason!: string;
}

export class InviteAdminDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'Name is required' })
  @MaxLength(120)
  name!: string;

  @ApiProperty()
  @IsEmail({}, { message: 'Enter a valid email address' })
  @MaxLength(254)
  email!: string;
}

export class CompanyModuleChangeDto {
  @ApiProperty({ enum: ['grant', 'suspend', 'restore', 'revoke'] })
  @IsIn(['grant', 'suspend', 'restore', 'revoke'])
  action!: 'grant' | 'suspend' | 'restore' | 'revoke';

  @ApiPropertyOptional({ description: 'Required to suspend or revoke; shown to the company' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class ModuleRequestQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'] })
  @IsOptional()
  @IsIn(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'])
  status?: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^[a-f0-9]{24}$/)
  companyId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  moduleKey?: string;
}

export class DecideRequestsDto {
  @ApiProperty({ isArray: true, description: 'Module request ids (bulk)' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @Matches(/^[a-f0-9]{24}$/, { each: true })
  requestIds!: string[];

  @ApiProperty({ enum: ['approve', 'reject'] })
  @IsIn(['approve', 'reject'])
  decision!: 'approve' | 'reject';

  @ApiPropertyOptional({ description: 'Shown to the company. Required to reject (the rejection reason).' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  decisionNote?: string;

  @ApiPropertyOptional({ description: 'Internal note, only visible to Super Admins' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  internalNote?: string;
}

export class UpdateModuleDto {
  @ApiPropertyOptional({ description: 'Off = no company can use it (entitlements are kept)' })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ description: 'Off = hidden from the module catalogue companies see' })
  @IsOptional()
  @IsBoolean()
  isVisible?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}

export class InvitationQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: ['PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED'] })
  @IsOptional()
  @IsIn(['PENDING', 'ACCEPTED', 'REVOKED', 'EXPIRED'])
  state?: 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';

  @ApiPropertyOptional({ enum: ['COMPANY_ADMIN', 'EMPLOYEE'] })
  @IsOptional()
  @IsIn(['COMPANY_ADMIN', 'EMPLOYEE'])
  kind?: 'COMPANY_ADMIN' | 'EMPLOYEE';
}

export class EmailQueryDto extends PageQueryDto {
  @ApiPropertyOptional({
    enum: ['QUEUED', 'SENT', 'DELIVERED', 'DELAYED', 'BOUNCED', 'COMPLAINED', 'FAILED', 'SKIPPED'],
  })
  @IsOptional()
  @IsIn(['QUEUED', 'SENT', 'DELIVERED', 'DELAYED', 'BOUNCED', 'COMPLAINED', 'FAILED', 'SKIPPED'])
  status?: 'QUEUED' | 'SENT' | 'DELIVERED' | 'DELAYED' | 'BOUNCED' | 'COMPLAINED' | 'FAILED' | 'SKIPPED';
}

export class AuditPlatformQueryDto extends PageQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^[a-f0-9]{24}$/)
  companyId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^[a-f0-9]{24}$/)
  actorId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  action?: string;
}
