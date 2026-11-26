import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put, Query } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ModuleAccess, RequirePermission } from '../../common/auth/access.decorators';
import { Session, type AuthSession } from '../../common/auth/session';
import { ObjectIdPipe } from '../../common/pipes/object-id.pipe';
import { ApiIdParam, ApiNotFound, ApiOp, ApiValidationErrors } from '../../common/swagger';
import {
  DaysQueryDto,
  ProductionBatchDto,
  ProductionDto,
  ProductionQueryDto,
  UpdateProductionDto,
} from './production.dto';
import { ProductionCorrectionDto } from './production-correction.dto';
import { ProductionCorrectionService } from './production-correction.service';
import { ProductionHistoryService } from './production-history.service';
import { ProductionRunBatchDto, ProductionRunPreviewDto, ProductionRunService } from './production-run.service';
import { ProductionService } from './production.service';

/** The signed-in user, with a permission check (D8 slice 5: production.override). */
const callerOf = (s: AuthSession) => ({
  userId: s.userId,
  email: s.email,
  can: (p: string) => !!s.company?.permissions.has(p),
});

@ApiTags('Machine production (OEE)')
@ModuleAccess('production')
@Controller('production')
export class ProductionController {
  constructor(
    private readonly production: ProductionService,
    private readonly history: ProductionHistoryService,
    private readonly runs: ProductionRunService,
    private readonly corrections: ProductionCorrectionService,
  ) {}

  @Get('summary')
  @ApiOp(
    'Production summary',
    'Daily OEE trend, per-machine aggregates, latest vs previous production day. Default window 14 days.',
  )
  @ApiOkResponse({ description: '{ days, overall, trend, perMachine, latest, previous }' })
  summary(@Query() q: DaysQueryDto) {
    return this.production.summary(q.days);
  }

  @Get('recording-mode')
  @ApiOp(
    'Production recording mode (D8)',
    'legacy | pilot | unified. Changed only by a Super Admin. In unified mode also lists the machine-made products (machineMadeProductIds), whose production is recorded with the run entry only.',
  )
  recordingMode() {
    return this.runs.mode();
  }

  @Post('runs')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('production.create')
  @ApiOp(
    'Save production runs (D8)',
    'Pilot and unified companies only. Each run writes the machine entry and the stock record with the same quantities, linked, in one transaction with the whole batch. `idempotencyKey` makes retries safe: the same key and content returns the saved result (replayed: true); the same key with different content is refused (409).',
  )
  @ApiValidationErrors()
  createRuns(@Session() s: AuthSession, @Body() body: ProductionRunBatchDto) {
    return this.runs.create(body, callerOf(s));
  }

  @Post('runs/preview')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('production.create')
  @ApiOp(
    'Preview production runs before saving (D8)',
    'Pilot and unified companies only. Read-only and informational: raw materials and components consumed, finished goods added, stock before and after, shortages, and the overlap or double-posting refusals the save would give. Nothing is saved or locked; saving recalculates and validates everything again.',
  )
  @ApiOkResponse({ description: '{ runs, materials, products, shortages, problems, warnings, canSave, note }' })
  @ApiValidationErrors()
  previewRuns(@Session() s: AuthSession, @Body() body: ProductionRunPreviewDto) {
    return this.runs.preview(body, callerOf(s));
  }

  @Get('history-links')
  @ApiOp(
    'Historical run links (D8)',
    'How many product entries are linked to their machine entry, how many are exact matches not yet linked, and every unmatched entry with the reason. Review only: linking is done by the command-line tool after a backup.',
  )
  historyLinks() {
    return this.history.review();
  }

  @Get('latest')
  @ApiOp('Entries from the most recent production day')
  @ApiOkResponse({ description: '{ latestProductions }' })
  latest() {
    return this.production.latest();
  }

  @Get('machineaverage')
  @ApiOp('All-time aggregated OEE per machine', 'Response is a bare array.')
  @ApiOkResponse({ description: '[{ machineId, entries, availability, performance, quality, oee, … }]' })
  machineAverage() {
    return this.production.machineAverage();
  }

  @Post('batch')
  @HttpCode(HttpStatus.CREATED)
  @ApiOp(
    'Save a shift for several machines',
    'All entries are saved in one transaction — if any fails, nothing is saved.',
  )
  @ApiCreatedResponse({ description: '{ message, productions }' })
  @ApiValidationErrors()
  createBatch(@Body() body: ProductionBatchDto) {
    return this.production.createBatch(body.entries);
  }

  @Get()
  @ApiOp(
    'List production entries',
    'Newest first. Product is populated (productName, productId). Records replaced by a correction (D8) are left out unless includeCorrected=true; they carry supersededAt and supersededById.',
  )
  @ApiOkResponse({ description: '{ productions }' })
  list(@Query() q: ProductionQueryDto) {
    return this.production.list(q);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOp(
    'Save one production entry',
    'Run time, good units, availability, performance, quality, OEE and capacity are calculated.',
  )
  @ApiCreatedResponse({ description: '{ message: "Production entry saved", productionData }' })
  @ApiValidationErrors()
  create(@Body() body: ProductionDto) {
    return this.production.create(body);
  }

  @Post(':id/corrections/preview')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('production.correct')
  @ApiOp(
    'Preview a correction of a linked run (D8)',
    'Runs the correction in a transaction that is always rolled back: changed fields, before/after, the net stock effect per item, the reporting periods (and whether confirmation is needed) and the saved finance records to review — or the refusal (canCorrect: false). Writes nothing.',
  )
  @ApiIdParam()
  @ApiOkResponse({
    description:
      '{ canCorrect, changedFields, before, after, stockEffect, periods, financeReview } | { canCorrect: false, refusal }',
  })
  @ApiValidationErrors()
  @ApiNotFound('Production entry')
  previewCorrection(
    @Session() s: AuthSession,
    @Param('id', ObjectIdPipe) id: string,
    @Body() body: ProductionCorrectionDto,
  ) {
    return this.corrections.preview(id, body, callerOf(s));
  }

  @Post(':id/corrections')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('production.correct')
  @ApiOp(
    'Correct a linked run (D8)',
    '`:id` is the machine entry of a linked run (unified or history-linked). The original machine entry and stock record are kept and marked superseded; a new linked pair holds the corrected product, machine, date, shift, quantities or ideal cycle time; stock is reversed and re-posted in the same transaction and checked on the net effect; the correction is recorded and audited. `reason` is required; `confirmPreviousPeriod: true` is required when a previous reporting period is touched (409 PREVIOUS_PERIOD_CONFIRMATION_REQUIRED otherwise). 409 for an unlinked entry or one already corrected.',
  )
  @ApiIdParam()
  @ApiCreatedResponse({
    description: '{ message, correctionId, changedFields, before, after, stockEffect, periods, financeReview }',
  })
  @ApiValidationErrors()
  @ApiNotFound('Production entry')
  correct(@Session() s: AuthSession, @Param('id', ObjectIdPipe) id: string, @Body() body: ProductionCorrectionDto) {
    return this.corrections.correct(id, body, callerOf(s));
  }

  @Get(':id/corrections')
  @ApiOp(
    'Correction history of a run (D8)',
    'Every correction in the chain of this record (original → corrections → current record), with reason, changed fields, before/after, stock effect, periods, who and when.',
  )
  @ApiIdParam()
  @ApiOkResponse({ description: '{ productionId, currentProductionId, recordedVia, corrected, corrections }' })
  @ApiNotFound('Production entry')
  correctionHistory(@Param('id', ObjectIdPipe) id: string) {
    return this.corrections.history(id);
  }

  @Put(':id')
  @ApiOp(
    'Update a production entry',
    'On a production run saved with the run entry (D8) only the operator, times and defect/stop/changeover lines change, a `reason` is required and the change is audited with before/after values; quantities, identity and ideal cycle time need a correction.',
  )
  @ApiIdParam()
  @ApiOkResponse({ description: '{ message: "Production entry updated", productionData }' })
  @ApiValidationErrors()
  @ApiNotFound('Production entry')
  update(@Param('id', ObjectIdPipe) id: string, @Body() body: UpdateProductionDto) {
    return this.production.update(id, body);
  }

  @Delete(':id')
  @ApiOp('Delete a production entry', 'Refused (409) for a production run saved with the run entry (D8).')
  @ApiIdParam()
  @ApiOkResponse({ description: '{ message: "Production entry deleted" }' })
  @ApiNotFound('Production entry')
  remove(@Param('id', ObjectIdPipe) id: string) {
    return this.production.remove(id);
  }
}
