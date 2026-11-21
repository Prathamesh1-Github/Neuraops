import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../../common/auth/access.decorators';
import { Session, type AuthSession } from '../../common/auth/session';
import { ObjectIdPipe as ParseIdPipe } from '../../common/pipes/object-id.pipe';
import { ApiNotFound, ApiOp, ApiValidationErrors } from '../../common/swagger';
import { FmeaItemDto, FmeaQueryDto, FmeaRatingDto } from './fmea.dto';
import { FmeaService } from './fmea.service';
import type { Caller } from './operations.service';

const callerOf = (s: AuthSession): Caller => ({
  can: (p: string) => !!s.company?.permissions.has(p),
  userId: s.userId,
  email: s.email,
});

/**
 * FMEA register. Risk method: traditional RPN (S × O × D), not AIAG & VDA 2019 Action Priority (owner
 * decision OI-9). Ratings are entered by people, append-only and stored with their method and version.
 */
@ApiTags('Operations intelligence')
@Controller('operations/fmea')
export class FmeaController {
  constructor(private readonly fmea: FmeaService) {}

  @Get()
  @RequirePermission('operations.view')
  @ApiOp(
    'FMEA register',
    'Items with their current assessment, open first, ranked by RPN. Filters: status, projectId, problemId.',
  )
  list(@Query() q: FmeaQueryDto) {
    return this.fmea.list(q);
  }

  @Get(':id')
  @RequirePermission('operations.view')
  @ApiOp(
    'FMEA item',
    'With the full assessment history and, when a defect type is linked, recorded occurrence evidence.',
  )
  @ApiNotFound('FMEA item')
  get(@Session() s: AuthSession, @Param('id', ParseIdPipe) id: string) {
    return this.fmea.get(id, callerOf(s));
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('operations.manage')
  @ApiOp('Add an FMEA item', 'Optional `initial` assessment. Numbered FMEA-0001, FMEA-0002…')
  @ApiValidationErrors()
  create(@Session() s: AuthSession, @Body() dto: FmeaItemDto) {
    return this.fmea.create(dto, callerOf(s));
  }

  @Patch(':id')
  @RequirePermission('operations.manage')
  @ApiOp('Edit an FMEA item or change its status', 'Closed items must be reopened (status) before other edits.')
  @ApiValidationErrors()
  @ApiNotFound('FMEA item')
  update(@Session() s: AuthSession, @Param('id', ParseIdPipe) id: string, @Body() dto: FmeaItemDto) {
    return this.fmea.update(id, dto, callerOf(s));
  }

  @Post(':id/ratings')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('operations.manage')
  @ApiOp(
    'Add an assessment',
    'Severity, occurrence and detection 1–10 with a rationale. Append-only; stored with the method, its version and the result at the time.',
  )
  @ApiValidationErrors()
  @ApiNotFound('FMEA item')
  rate(@Session() s: AuthSession, @Param('id', ParseIdPipe) id: string, @Body() dto: FmeaRatingDto) {
    return this.fmea.rate(id, dto, callerOf(s));
  }
}
