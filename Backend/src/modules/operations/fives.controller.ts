import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RequirePermission } from '../../common/auth/access.decorators';
import { Session, type AuthSession } from '../../common/auth/session';
import { ObjectIdPipe } from '../../common/pipes/object-id.pipe';
import { ApiNotFound, ApiOp, ApiValidationErrors } from '../../common/swagger';
import { FiveSAuditDto, FiveSItemDto, FiveSService } from './fives.service';
import type { Caller } from './operations.service';

const callerOf = (s: AuthSession): Caller => ({
  can: (p: string) => !!s.company?.permissions.has(p),
  userId: s.userId,
  email: s.email,
});

/** 5S audits (owner decision D13): view, record (manage), customise the checklist (configure). */
@ApiTags('Operations intelligence')
@Controller('operations/5s')
export class FiveSController {
  constructor(private readonly fives: FiveSService) {}

  @Get('items')
  @RequirePermission('operations.view')
  @ApiOp('5S checklist', 'Creates the 20 standard items for the company if missing. Pillars, score scale and items.')
  items() {
    return this.fives.items();
  }

  @Post('items')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('operations.configure')
  @ApiOp('Add a company checklist item', '`pillar`, `text`. Scored like the standard items within its pillar.')
  @ApiValidationErrors()
  addItem(@Session() s: AuthSession, @Body() dto: FiveSItemDto) {
    return this.fives.addItem(dto, callerOf(s));
  }

  @Patch('items/:id')
  @RequirePermission('operations.configure')
  @ApiOp('Change a checklist item', 'Company items: text, pillar, active. Standard items: active only.')
  @ApiValidationErrors()
  @ApiNotFound('Checklist item')
  updateItem(@Session() s: AuthSession, @Param('id', ObjectIdPipe) id: string, @Body() dto: FiveSItemDto) {
    return this.fives.updateItem(id, dto, callerOf(s));
  }

  @Get('audits')
  @RequirePermission('operations.view')
  @ApiOp('5S audits', 'Newest first, with the trend per area. Filter: area.')
  list(@Query('area') area?: string) {
    return this.fives.list(area);
  }

  @Get('audits/:id')
  @RequirePermission('operations.view')
  @ApiNotFound('5S audit')
  get(@Param('id', ObjectIdPipe) id: string) {
    return this.fives.get(id);
  }

  @Post('audits')
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('operations.manage')
  @ApiOp(
    'Record a 5S audit',
    'Every active item scored 0–4 or null (N/A). Append-only; scored with method v1 and stored with it.',
  )
  @ApiValidationErrors()
  create(@Session() s: AuthSession, @Body() dto: FiveSAuditDto) {
    return this.fives.create(dto, callerOf(s));
  }
}
