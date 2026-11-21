import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../../common/auth/access.decorators';
import { companyOf, Session, type AuthSession } from '../../common/auth/session';
import { ForbiddenError } from '../../common/errors/app-errors';
import { ObjectIdPipe as ParseIdPipe } from '../../common/pipes/object-id.pipe';
import { ApiNotFound, ApiOp, ApiValidationErrors } from '../../common/swagger';
import {
  ActionDto,
  CauseDto,
  CheckSheetQueryDto,
  ConcludeWhyDto,
  CreateProjectDto,
  DecisionDto,
  DismissDto,
  MeasurementDto,
  MemberDto,
  NoteDto,
  ParetoQueryDto,
  PChartQueryDto,
  PriorityOverrideDto,
  ProblemQueryDto,
  SettingsDto,
  StageDto,
  TargetDto,
  UpdateProjectDto,
  VerifiedBenefitDto,
  WhyChainDto,
} from './operations.dto';
import { OperationsService, type Caller } from './operations.service';
import { ProjectsService } from './projects.service';

const callerOf = (s: AuthSession): Caller => ({
  can: (p: string) => !!s.company?.permissions.has(p),
  userId: s.userId,
  email: s.email,
});

const requireApprove = (c: Caller) => {
  if (!c.can('operations.approve'))
    throw new ForbiddenError('This needs the Operations Intelligence: Approve permission.', 'PERMISSION_DENIED');
};

/**
 * Operations Intelligence: deterministic problem detection, prioritisation, Pareto, framework readiness and
 * the continuous improvement register. No AI is involved anywhere. Every figure also needs view access to
 * the module it comes from (and `reports.financial` for money).
 */
@ApiTags('Operations intelligence')
@Controller('operations')
export class OperationsController {
  constructor(
    private readonly ops: OperationsService,
    private readonly projects: ProjectsService,
  ) {}

  @Get('overview')
  @RequirePermission('operations.view')
  @ApiOp(
    'Operations dashboard',
    'Open problems by priority and category, projects by stage, actions, benefits and data quality.',
  )
  @ApiOkResponse({ description: '{ problems, projects, actions, benefits, dataQuality }' })
  overview(@Session() s: AuthSession) {
    return this.ops.overview(callerOf(s));
  }

  @Get('frameworks')
  @RequirePermission('operations.view')
  @ApiOp(
    'Framework readiness',
    'The 26 frameworks with readiness, reason, data used and missing, and this company’s data coverage.',
  )
  frameworks() {
    return this.ops.frameworks();
  }

  @Get('measures')
  @RequirePermission('operations.view')
  @ApiOp('Measurable KPIs', 'KPIs a project can be measured on, with the dimensions each can be cut by.')
  measures(@Session() s: AuthSession) {
    return this.ops.measures(callerOf(s));
  }

  @Get('people')
  @RequirePermission('operations.view')
  @ApiOp('Company members', 'Active members, for project owners, action owners and RACI.')
  people(@Session() s: AuthSession) {
    return this.ops.people(companyOf(s));
  }

  // ── Problems ──

  @Post('problems/scan')
  @RequirePermission('operations.manage')
  @HttpCode(HttpStatus.OK)
  @ApiOp(
    'Run problem detection',
    'Runs every enabled rule on current data and records the signals as problems (deduplicated).',
  )
  scan(@Session() s: AuthSession) {
    return this.ops.scan(callerOf(s));
  }

  @Get('problems')
  @RequirePermission('operations.view')
  @ApiOp(
    'Problems',
    'Problems the caller may see, highest priority first. Default: open (detected, validated, in project).',
  )
  problems(@Session() s: AuthSession, @Query() q: ProblemQueryDto) {
    return this.ops.problems(q, callerOf(s));
  }

  @Get('problems/:id')
  @RequirePermission('operations.view')
  @ApiNotFound('Problem')
  problem(@Session() s: AuthSession, @Param('id', ParseIdPipe) id: string) {
    return this.ops.problem(id, callerOf(s));
  }

  @Post('problems/:id/validate')
  @RequirePermission('operations.manage')
  @HttpCode(HttpStatus.OK)
  @ApiOp('Validate a problem', 'A person confirms the detected problem is real.')
  validate(@Session() s: AuthSession, @Param('id', ParseIdPipe) id: string, @Body() dto: NoteDto) {
    return this.ops.validate(id, dto, callerOf(s));
  }

  @Post('problems/:id/dismiss')
  @RequirePermission('operations.manage')
  @HttpCode(HttpStatus.OK)
  @ApiOp('Dismiss a problem', 'With a reason; the same signal is suppressed for the chosen number of days.')
  @ApiValidationErrors()
  dismiss(@Session() s: AuthSession, @Param('id', ParseIdPipe) id: string, @Body() dto: DismissDto) {
    return this.ops.dismiss(id, dto, callerOf(s));
  }

  @Post('problems/:id/resolve')
  @RequirePermission('operations.manage')
  @HttpCode(HttpStatus.OK)
  @ApiOp('Resolve a problem without a project', 'For problems fixed directly; a note is required.')
  resolve(@Session() s: AuthSession, @Param('id', ParseIdPipe) id: string, @Body() dto: NoteDto) {
    return this.ops.resolve(id, dto, callerOf(s));
  }

  @Post('problems/:id/priority')
  @RequirePermission('operations.approve')
  @HttpCode(HttpStatus.OK)
  @ApiOp('Override the priority', 'Management sets the level with a rationale; null returns to the calculated level.')
  priority(@Session() s: AuthSession, @Param('id', ParseIdPipe) id: string, @Body() dto: PriorityOverrideDto) {
    return this.ops.overridePriority(id, dto, callerOf(s));
  }

  // ── Pareto ──

  @Get('pareto/measures')
  @RequirePermission('operations.view')
  paretoMeasures(@Session() s: AuthSession) {
    return this.ops.paretoMeasures(callerOf(s));
  }

  @Get('pareto')
  @RequirePermission('operations.view')
  @ApiOp(
    'Pareto analysis',
    'Rank a loss by a dimension for a period, with shares, cumulative shares, ABC class and comparison.',
  )
  pareto(@Session() s: AuthSession, @Query() q: ParetoQueryDto) {
    return this.ops.pareto(q, callerOf(s));
  }

  // ── Quality ──

  @Get('quality/check-sheet')
  @RequirePermission('operations.view')
  @ApiOp(
    'Defect check sheet',
    'Tally of defect-line quantities by defect type × day, machine, shift or product, with the units no line classifies. Needs production.view.',
  )
  checkSheet(@Session() s: AuthSession, @Query() q: CheckSheetQueryDto) {
    return this.ops.checkSheet(q, callerOf(s));
  }

  @Get('smed')
  @RequirePermission('operations.view')
  @ApiOp(
    'SMED changeover analysis',
    'Changeovers recorded with detail, per machine and product transition: count, internal/external minutes, best internal time and gap to it. Query: from, to, machine. Needs production.view and machines.view.',
  )
  smed(@Session() s: AuthSession, @Query() q: CheckSheetQueryDto) {
    return this.ops.smed(q, callerOf(s));
  }

  @Get('quality/p-chart')
  @RequirePermission('operations.view')
  @ApiOp(
    'Scrap p-chart',
    'Scrap fraction per machine entry with varying 3σ control limits (p or Laney p′), Western Electric signals and, for one product, its defect tolerance as a separate specification line. Needs production.view.',
  )
  pChart(@Session() s: AuthSession, @Query() q: PChartQueryDto) {
    return this.ops.pChart(q, callerOf(s));
  }

  // ── Settings ──

  @Get('settings')
  @RequirePermission('operations.view')
  @ApiOp(
    'Detection and priority settings',
    'Rule parameters and priority weights in force (defaults merged with company overrides).',
  )
  settings() {
    return this.ops.settingsView();
  }

  @Put('settings')
  @RequirePermission('operations.configure')
  @ApiValidationErrors()
  updateSettings(@Session() s: AuthSession, @Body() dto: SettingsDto) {
    return this.ops.updateSettings(dto, callerOf(s));
  }

  // ── KPI targets ──

  @Get('targets')
  @RequirePermission('operations.view')
  @ApiOp('KPI targets', 'Company targets in force with the KPI over the last 30 days (shared calculation).')
  targets(@Session() s: AuthSession) {
    return this.ops.targets(callerOf(s));
  }

  @Post('targets')
  @RequirePermission('operations.configure')
  @HttpCode(HttpStatus.OK)
  @ApiOp('Set or clear a KPI target', 'Adds a row to the target history (never overwritten); null clears it. Audited.')
  @ApiValidationErrors()
  setTarget(@Session() s: AuthSession, @Body() dto: TargetDto) {
    return this.ops.setTarget(dto, callerOf(s));
  }

  // ── Improvement register ──

  @Get('projects')
  @RequirePermission('operations.view')
  @ApiOp('Continuous improvement register')
  listProjects(@Session() s: AuthSession, @Query('stage') stage?: string) {
    return this.projects.list(stage, callerOf(s));
  }

  @Post('projects')
  @RequirePermission('operations.manage')
  @ApiOp('Create an improvement project', 'Manually, or from a validated problem (pre-fills scope, KPI, frameworks).')
  @ApiValidationErrors()
  createProject(@Session() s: AuthSession, @Body() dto: CreateProjectDto) {
    return this.projects.create(dto, callerOf(s));
  }

  @Get('projects/:id')
  @RequirePermission('operations.view')
  @ApiNotFound('Improvement project')
  project(@Session() s: AuthSession, @Param('id', ParseIdPipe) id: string) {
    return this.projects.get(id, callerOf(s));
  }

  @Patch('projects/:id')
  @RequirePermission('operations.manage')
  @ApiValidationErrors()
  updateProject(@Session() s: AuthSession, @Param('id', ParseIdPipe) id: string, @Body() dto: UpdateProjectDto) {
    return this.projects.update(id, dto, callerOf(s));
  }

  @Post('projects/:id/stage')
  @RequirePermission('operations.manage')
  @HttpCode(HttpStatus.OK)
  @ApiOp('Move the project to another stage', 'Stage gates apply; approval stages need operations.approve.')
  stage(@Session() s: AuthSession, @Param('id', ParseIdPipe) id: string, @Body() dto: StageDto) {
    return this.projects.changeStage(id, dto, callerOf(s));
  }

  @Post('projects/:id/measurements')
  @RequirePermission('operations.manage')
  @ApiOp(
    'Measure the project KPI',
    'Baseline, check or monitoring measurement with the shared calculation. Append-only.',
  )
  measure(@Session() s: AuthSession, @Param('id', ParseIdPipe) id: string, @Body() dto: MeasurementDto) {
    return this.projects.measure(id, dto, callerOf(s));
  }

  @Post('projects/:id/decision')
  @RequirePermission('operations.approve')
  @HttpCode(HttpStatus.OK)
  decision(@Session() s: AuthSession, @Param('id', ParseIdPipe) id: string, @Body() dto: DecisionDto) {
    return this.projects.decide(id, dto, callerOf(s));
  }

  @Post('projects/:id/verified-benefit')
  @RequirePermission('operations.approve')
  @HttpCode(HttpStatus.OK)
  verifiedBenefit(@Session() s: AuthSession, @Param('id', ParseIdPipe) id: string, @Body() dto: VerifiedBenefitDto) {
    const c = callerOf(s);
    requireApprove(c);
    return this.projects.verifyBenefit(id, dto, c);
  }

  @Post('projects/:id/actions')
  @RequirePermission('operations.manage')
  addAction(@Session() s: AuthSession, @Param('id', ParseIdPipe) id: string, @Body() dto: ActionDto) {
    return this.projects.addAction(id, dto, callerOf(s));
  }

  @Patch('projects/:id/actions/:actionId')
  @RequirePermission('operations.manage')
  updateAction(
    @Session() s: AuthSession,
    @Param('id', ParseIdPipe) id: string,
    @Param('actionId', ParseIdPipe) actionId: string,
    @Body() dto: ActionDto,
  ) {
    return this.projects.updateAction(id, actionId, dto, callerOf(s));
  }

  @Post('projects/:id/causes')
  @RequirePermission('operations.manage')
  addCause(@Session() s: AuthSession, @Param('id', ParseIdPipe) id: string, @Body() dto: CauseDto) {
    return this.projects.addCause(id, dto, callerOf(s));
  }

  @Patch('projects/:id/causes/:causeId')
  @RequirePermission('operations.manage')
  updateCause(
    @Session() s: AuthSession,
    @Param('id', ParseIdPipe) id: string,
    @Param('causeId', ParseIdPipe) causeId: string,
    @Body() dto: CauseDto,
  ) {
    return this.projects.updateCause(id, causeId, dto, callerOf(s));
  }

  // ── 5 Whys ──

  @Post('projects/:id/whys')
  @RequirePermission('operations.manage')
  @ApiOp('Start a 5 Whys chain', 'From an observed effect; steps can be added now or later.')
  addWhyChain(@Session() s: AuthSession, @Param('id', ParseIdPipe) id: string, @Body() dto: WhyChainDto) {
    return this.projects.addWhyChain(id, dto, callerOf(s));
  }

  @Put('projects/:id/whys/:chainId')
  @RequirePermission('operations.manage')
  @ApiOp('Edit a 5 Whys chain', 'Replaces the effect and/or the steps. Refused once the chain is concluded.')
  updateWhyChain(
    @Session() s: AuthSession,
    @Param('id', ParseIdPipe) id: string,
    @Param('chainId', ParseIdPipe) chainId: string,
    @Body() dto: WhyChainDto,
  ) {
    return this.projects.updateWhyChain(id, chainId, dto, callerOf(s));
  }

  @Post('projects/:id/whys/:chainId/conclude')
  @RequirePermission('operations.manage')
  @ApiOp(
    'Conclude a 5 Whys chain',
    'Records the last answer as a suspected cause (verify it with evidence like any cause) and freezes the chain.',
  )
  concludeWhyChain(
    @Session() s: AuthSession,
    @Param('id', ParseIdPipe) id: string,
    @Param('chainId', ParseIdPipe) chainId: string,
    @Body() dto: ConcludeWhyDto,
  ) {
    return this.projects.concludeWhyChain(id, chainId, dto, callerOf(s));
  }

  @Delete('projects/:id/whys/:chainId')
  @RequirePermission('operations.manage')
  @ApiOp('Delete a 5 Whys chain that is not concluded')
  deleteWhyChain(
    @Session() s: AuthSession,
    @Param('id', ParseIdPipe) id: string,
    @Param('chainId', ParseIdPipe) chainId: string,
  ) {
    return this.projects.deleteWhyChain(id, chainId, callerOf(s));
  }

  @Post('projects/:id/members')
  @RequirePermission('operations.manage')
  addMember(@Session() s: AuthSession, @Param('id', ParseIdPipe) id: string, @Body() dto: MemberDto) {
    return this.projects.addMember(id, dto, callerOf(s));
  }

  @Delete('projects/:id/members/:memberId')
  @RequirePermission('operations.manage')
  removeMember(
    @Session() s: AuthSession,
    @Param('id', ParseIdPipe) id: string,
    @Param('memberId', ParseIdPipe) memberId: string,
  ) {
    return this.projects.removeMember(id, memberId, callerOf(s));
  }
}
