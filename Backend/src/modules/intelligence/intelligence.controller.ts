import { Controller, Get, Param, Query, Res } from '@nestjs/common';
import { ApiOkResponse, ApiParam, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import type { Response } from 'express';
import { RequirePermission } from '../../common/auth/access.decorators';
import { Session, type AuthSession } from '../../common/auth/session';
import { ForbiddenError } from '../../common/errors/app-errors';
import { ApiNotFound, ApiOp } from '../../common/swagger';
import { reportToCsv } from './export';
import { IntelligenceService, type Caller } from './intelligence.service';

class ReportQueryDto {
  @ApiPropertyOptional({ description: 'First day, YYYY-MM-DD (default: 29 days before `to`)' })
  @IsOptional()
  @IsString()
  from?: string;

  @ApiPropertyOptional({ description: 'Last day, YYYY-MM-DD, inclusive (default: today)' })
  @IsOptional()
  @IsString()
  to?: string;

  @ApiPropertyOptional({ description: 'previous (default) | last-year | none' })
  @IsOptional()
  @IsString()
  compare?: string;

  @ApiPropertyOptional({ description: 'Machine code' })
  @IsOptional()
  @IsString()
  machine?: string;

  @ApiPropertyOptional({ description: 'Product id' })
  @IsOptional()
  @IsString()
  product?: string;

  @ApiPropertyOptional({ description: 'General | Day | Night' })
  @IsOptional()
  @IsString()
  shift?: string;

  @ApiPropertyOptional({ description: 'Customer id' })
  @IsOptional()
  @IsString()
  customer?: string;

  @ApiPropertyOptional({ description: 'Supplier name' })
  @IsOptional()
  @IsString()
  supplier?: string;

  @ApiPropertyOptional({ description: 'Material code' })
  @IsOptional()
  @IsString()
  material?: string;

  @ApiPropertyOptional({ description: 'Inventory ageing: age limit in days' })
  @IsOptional()
  @IsString()
  ageLimit?: string;

  @ApiPropertyOptional({ description: 'Inventory ageing: non-moving after N days' })
  @IsOptional()
  @IsString()
  nonMovingDays?: string;

  @ApiPropertyOptional({ description: 'Replenishment: service level % (90, 95, 97.5, 98, 99)' })
  @IsOptional()
  @IsString()
  serviceLevel?: string;

  @ApiPropertyOptional({ description: 'Replenishment: ₹ per purchase order' })
  @IsOptional()
  @IsString()
  orderingCost?: string;

  @ApiPropertyOptional({ description: 'Replenishment: annual holding cost, % of unit value' })
  @IsOptional()
  @IsString()
  holdingRate?: string;

  @ApiPropertyOptional({ description: 'Capacity: planning horizon in days' })
  @IsOptional()
  @IsString()
  horizonDays?: string;

  @ApiPropertyOptional({ description: 'Capacity: working days per week' })
  @IsOptional()
  @IsString()
  workingDaysPerWeek?: string;

  @ApiPropertyOptional({ description: 'Capacity: history window for demonstrated rates (days)' })
  @IsOptional()
  @IsString()
  historyDays?: string;

  @ApiPropertyOptional({ description: 'Material requirements: consumption window (days)' })
  @IsOptional()
  @IsString()
  usageDays?: string;
}

class DataQualityQueryDto {
  @ApiPropertyOptional({ description: 'Window in days (7–365, default 90)' })
  @IsOptional()
  @IsString()
  days?: string;
}

const callerOf = (s: AuthSession): Caller => ({
  can: (p: string) => !!s.company?.permissions.has(p),
  companyName: s.company?.companyName ?? '',
});

/**
 * Reports & Manufacturing Intelligence. Every route needs `reports.view`; each report also needs view
 * access to every module it reads (and `reports.financial` for cost, margin and valuation reports).
 */
@ApiTags('Reports & intelligence')
@Controller('intelligence')
export class IntelligenceController {
  constructor(private readonly intelligence: IntelligenceService) {}

  @Get('catalog')
  @RequirePermission('reports.view')
  @ApiOp(
    'Report catalogue',
    'Every report with its availability, required inputs, limits, and whether the caller can open it.',
  )
  @ApiOkResponse({ description: '{ sections: [{ key, title, reports }], summary }' })
  catalog(@Session() s: AuthSession) {
    return this.intelligence.catalog(callerOf(s));
  }

  @Get('kpis')
  @RequirePermission('reports.view')
  @ApiOp(
    'KPI registry',
    'Definition of every KPI: formula, unit, inputs, aggregation, dimensions, thresholds and version.',
  )
  @ApiOkResponse({ description: '{ kpis }' })
  kpis() {
    return this.intelligence.kpis();
  }

  @Get('data-quality')
  @RequirePermission('reports.view')
  @ApiOp('Data quality checks', 'Checks over the records the reports use, limited to modules the caller can view.')
  @ApiOkResponse({ description: '{ days, from, checks, failing, issues }' })
  dataQuality(@Session() s: AuthSession, @Query() q: DataQualityQueryDto) {
    return this.intelligence.dataQuality(q.days, callerOf(s));
  }

  @Get('reports/:key')
  @RequirePermission('reports.view')
  @ApiParam({ name: 'key', description: 'Report key from the catalogue, e.g. machine-performance' })
  @ApiOp('Run a report', 'KPIs with comparison, tables, charts, findings with evidence, completeness and methodology.')
  @ApiOkResponse({ description: 'ReportResult' })
  @ApiNotFound('Report')
  report(@Session() s: AuthSession, @Param('key') key: string, @Query() q: ReportQueryDto) {
    return this.intelligence.report(key, { ...q }, callerOf(s));
  }

  @Get('reports/:key/export')
  @RequirePermission('reports.export')
  @ApiParam({ name: 'key', description: 'Report key' })
  @ApiOp(
    'Export a report as CSV',
    'Same query parameters as the report. Needs `reports.export` and the report’s own access.',
  )
  @ApiOkResponse({ description: 'text/csv (UTF-8 with BOM)' })
  @ApiNotFound('Report')
  async export(
    @Session() s: AuthSession,
    @Param('key') key: string,
    @Query() q: ReportQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const caller = callerOf(s);
    if (!caller.can('reports.view'))
      throw new ForbiddenError('Exporting a report also needs permission to view reports.', 'PERMISSION_DENIED');
    const result = await this.intelligence.report(key, { ...q }, caller);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${key}_${result.period.from}_${result.period.to}.csv"`);
    return reportToCsv(result, caller.companyName);
  }
}
