import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import { ModuleAccess, RequirePermission } from '../../common/auth/access.decorators';
import { ApiOp, ApiValidationErrors } from '../../common/swagger';
import { StringField } from '../../common/validation/fields';
import { PilotReadinessService } from './pilot-readiness.service';

export class PilotSignoffDto {
  @StringField({ trim: true }, { description: 'What was reviewed (required, ≤ 1,000 characters)' })
  note?: string | null;

  @ApiPropertyOptional({ description: 'Must be true: the signer confirms operational readiness' })
  @IsOptional()
  @IsBoolean()
  operationalReadiness?: boolean;

  @ApiPropertyOptional({ description: 'Must be true: no critical production workflow defect is open' })
  @IsOptional()
  @IsBoolean()
  noCriticalDefects?: boolean;
}

/** D8 slice 7 (owner decision 2026-11-25): the pilot exit verification and the Production Manager's sign-off. */
@ApiTags('Production pilot verification')
@ModuleAccess('production')
@Controller('production-readiness')
export class PilotReadinessController {
  constructor(private readonly readiness: PilotReadinessService) {}

  @Get()
  @RequirePermission('production.view')
  @ApiOp(
    'Pilot verification report (D8)',
    'Pilot companies: every check that must pass before a Super Admin may move the company to unified production recording, computed now, with the latest sign-off; and the sign-off history. Counts only.',
  )
  report() {
    return this.readiness.report();
  }

  @Post('signoff')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('production.signoff')
  @ApiOp(
    'Sign off the pilot verification (D8)',
    'Production Manager or Company Admin: records that the report was reviewed and approved, with a note and two confirmations (operational readiness; no open critical workflow defect). Pilot companies only; refused (409) unless every other check passes now. Append-only, audited.',
  )
  @ApiValidationErrors()
  signoff(@Body() dto: PilotSignoffDto) {
    return this.readiness.signoff(dto);
  }
}
