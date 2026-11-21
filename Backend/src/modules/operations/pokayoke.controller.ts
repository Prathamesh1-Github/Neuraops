import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../../common/auth/access.decorators';
import { Session, type AuthSession } from '../../common/auth/session';
import { ObjectIdPipe as ParseIdPipe } from '../../common/pipes/object-id.pipe';
import { ApiNotFound, ApiOp, ApiValidationErrors } from '../../common/swagger';
import { PokaQueryDto, PokaVerifyDto, PokaYokeDto } from './pokayoke.dto';
import { PokaYokeService } from './pokayoke.service';
import type { Caller } from './operations.service';

const callerOf = (s: AuthSession): Caller => ({
  can: (p: string) => !!s.company?.permissions.has(p),
  userId: s.userId,
  email: s.email,
});

/** Poka-Yoke proposals. Verification: `operations.approve` with evidence (owner decision OI-10). */
@ApiTags('Operations intelligence')
@Controller('operations/poka-yoke')
export class PokaYokeController {
  constructor(private readonly poka: PokaYokeService) {}

  @Get()
  @RequirePermission('operations.view')
  @ApiOp('Poka-Yoke proposals', 'Newest first. Filters: status, fmeaItemId, projectId.')
  list(@Query() q: PokaQueryDto) {
    return this.poka.list(q);
  }

  @Get(':id')
  @RequirePermission('operations.view')
  @ApiOp(
    'Poka-Yoke proposal',
    'With recorded scrap and defect rates before vs during the trial (evidence, not a verdict).',
  )
  @ApiNotFound('Poka-Yoke proposal')
  get(@Session() s: AuthSession, @Param('id', ParseIdPipe) id: string) {
    return this.poka.get(id, callerOf(s));
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('operations.manage')
  @ApiOp(
    'Propose a Poka-Yoke',
    '`title`, `description`, `kind` (prevention | detection), `method` (contact | fixed_value | motion_step) and optional links. Numbered PY-0001…',
  )
  @ApiValidationErrors()
  create(@Session() s: AuthSession, @Body() dto: PokaYokeDto) {
    return this.poka.create(dto, callerOf(s));
  }

  @Patch(':id')
  @RequirePermission('operations.manage')
  @ApiOp(
    'Edit or move a proposal',
    'Status proposed ⇄ trial (needs trialFrom), → rejected (needs rejectionReason), rejected → proposed. Verified proposals cannot change.',
  )
  @ApiValidationErrors()
  @ApiNotFound('Poka-Yoke proposal')
  update(@Session() s: AuthSession, @Param('id', ParseIdPipe) id: string, @Body() dto: PokaYokeDto) {
    return this.poka.update(id, dto, callerOf(s));
  }

  @Post(':id/verify')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('operations.approve')
  @ApiOp(
    'Verify a proposal on trial',
    'Approvers only; `evidence` is mandatory and kept with the record and the audit log.',
  )
  @ApiValidationErrors()
  @ApiNotFound('Poka-Yoke proposal')
  verify(@Session() s: AuthSession, @Param('id', ParseIdPipe) id: string, @Body() dto: PokaVerifyDto) {
    return this.poka.verify(id, dto, callerOf(s));
  }
}
