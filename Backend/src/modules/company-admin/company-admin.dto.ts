import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { PageQueryDto } from '../../common/pagination';
import { MODULE_KEYS, type ModuleKey } from '../access/catalog';

export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
/** PNG, JPEG or WebP data URL up to ~256 KB. SVG is refused (it can carry scripts). */
export const LOGO_PATTERN = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
export const LOGO_MAX_LENGTH = 350_000;

/** Company profile fields (without name and email) — shared by every company form. */
export class CompanyProfileFieldsDto {
  @ApiPropertyOptional({ example: 'Acme Plastics Private Limited' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  legalName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  @ApiPropertyOptional({ example: '27AAHCS4821K1Z3', description: '15-character GSTIN (empty to clear)' })
  @IsOptional()
  @IsString()
  @ValidateIf((o: CompanyProfileDto) => !!o.gstin)
  @Matches(GSTIN_PATTERN, { message: 'GSTIN must be 15 characters, e.g. 27AAHCS4821K1Z3' })
  gstin?: string;

  @ApiPropertyOptional({ example: 'AAHCS4821K' })
  @IsOptional()
  @IsString()
  @ValidateIf((o: CompanyProfileDto) => !!o.pan)
  @Matches(PAN_PATTERN, { message: 'PAN must be 10 characters, e.g. AAHCS4821K' })
  pan?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  city?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  state?: string;

  @ApiPropertyOptional({ default: 'India' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  country?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(20)
  postalCode?: string;

  @ApiPropertyOptional({ example: 'PET preforms and closures' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  industry?: string;
}

/** Profile update: every field optional (Company Admin settings, Super Admin edit). */
export class CompanyProfileDto extends CompanyProfileFieldsDto {
  @ApiPropertyOptional({ example: 'Acme Plastics' })
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'Company name is required' })
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail({}, { message: 'Enter a valid email address' })
  @MaxLength(254)
  email?: string;
}

export class CompanySettingsDto extends CompanyProfileDto {
  @ApiPropertyOptional({ description: 'PNG/JPEG/WebP data URL, at most 256 KB; empty string removes the logo' })
  @IsOptional()
  @IsString()
  @MaxLength(LOGO_MAX_LENGTH, { message: 'The logo must be smaller than 256 KB' })
  @ValidateIf((o: CompanySettingsDto) => !!o.logo)
  @Matches(LOGO_PATTERN, { message: 'The logo must be a PNG, JPEG or WebP image' })
  logo?: string;

  @ApiPropertyOptional({ minimum: 1, maximum: 12, description: 'First month of the financial year (4 = April)' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(12)
  financialYearStartMonth?: number;

  @ApiPropertyOptional({ example: 'INR' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z]{3}$/, { message: 'Currency must be a 3-letter code, e.g. INR' })
  currency?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  gstRegistered?: boolean;

  @ApiPropertyOptional({ minimum: 0, maximum: 28 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(28)
  defaultGstRate?: number;

  @ApiPropertyOptional({ example: 'INV', description: 'Invoice numbers look like INV-2026-0001' })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z0-9][A-Z0-9/]{0,9}$/, { message: 'Use 1–10 capital letters, digits or /' })
  invoicePrefix?: string;

  @ApiPropertyOptional({ minimum: 3, maximum: 8 })
  @IsOptional()
  @IsInt()
  @Min(3)
  @Max(8)
  invoiceNumberPadding?: number;

  @ApiPropertyOptional({
    enum: ['CALENDAR', 'FINANCIAL'],
    description: 'Restart the invoice series each calendar or financial year',
  })
  @IsOptional()
  @IsIn(['CALENDAR', 'FINANCIAL'])
  invoiceYearBasis?: 'CALENDAR' | 'FINANCIAL';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  invoiceTerms?: string;

  @ApiPropertyOptional({ description: 'Free-form preferences (e.g. default units)' })
  @IsOptional()
  @IsObject()
  preferences?: Record<string, unknown>;
}

export class ModuleRequestDto {
  @ApiProperty({ enum: MODULE_KEYS, isArray: true })
  @IsArray()
  @ArrayMinSize(1, { message: 'Choose at least one module' })
  @ArrayMaxSize(20)
  @IsIn(MODULE_KEYS, { each: true })
  moduleKeys!: ModuleKey[];

  @ApiPropertyOptional({ description: 'Why the company needs them (shown to the NeuraOps team)' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  reason?: string;
}

export class RoleDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: 'Role name is required' })
  @MaxLength(60)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  description?: string;

  @ApiPropertyOptional({ isArray: true, example: ['sales.view', 'sales.create'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  permissions?: string[];
}

export class InviteEmployeeDto {
  @ApiProperty()
  @IsEmail({}, { message: 'Enter a valid email address' })
  @MaxLength(254)
  email!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'Name is required' })
  @MaxLength(120)
  name!: string;

  @ApiProperty({ description: 'Role id of this company' })
  @IsString()
  @Matches(/^[a-f0-9]{24}$/, { message: 'Choose a role' })
  roleId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  jobTitle?: string;
}

export class UpdateEmployeeDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(80)
  jobTitle?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^[a-f0-9]{24}$/, { message: 'Choose a role' })
  roleId?: string;
}

export class AuditQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ description: 'Only actions by this user' })
  @IsOptional()
  @Matches(/^[a-f0-9]{24}$/)
  actorId?: string;

  @ApiPropertyOptional({ example: 'employee.invited' })
  @IsOptional()
  @IsString()
  @MaxLength(80)
  action?: string;

  @ApiPropertyOptional({ description: 'ISO date' })
  @IsOptional()
  @Type(() => Date)
  from?: Date;

  @ApiPropertyOptional({ description: 'ISO date' })
  @IsOptional()
  @Type(() => Date)
  to?: Date;
}
