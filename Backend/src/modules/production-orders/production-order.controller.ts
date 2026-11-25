import { Body, Controller, Get, HttpCode, HttpStatus, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { ModuleAccess, RequirePermission } from '../../common/auth/access.decorators';
import { Session, type AuthSession } from '../../common/auth/session';
import { BadRequestError } from '../../common/errors/app-errors';
import { ObjectIdPipe } from '../../common/pipes/object-id.pipe';
import { ApiNotFound, ApiOp, ApiValidationErrors } from '../../common/swagger';
import {
  OpenOrdersQueryDto,
  ProductionOrderActionDto,
  ProductionOrderDto,
  ProductionOrderNoteDto,
  ProductionOrderQueryDto,
} from './production-order.dto';
import { ORDER_ACTIONS, type OrderAction } from './production-order.rules';
import { ProductionOrderService, type OrderCaller } from './production-order.service';

const callerOf = (s: AuthSession): OrderCaller => ({
  can: (p: string) => !!s.company?.permissions.has(p),
  userId: s.userId,
  email: s.email,
});

/**
 * Production orders (D8 slice 5; plan decision Q5: `production.plan` on the production module, no new module).
 * Pilot and unified companies only. Reading needs `production.view`; every change needs `production.plan`.
 */
@ApiTags('Production orders')
@ModuleAccess('production')
@Controller('production-orders')
export class ProductionOrderController {
  constructor(private readonly orders: ProductionOrderService) {}

  @Get()
  @RequirePermission('production.view')
  @ApiOp(
    'Production orders',
    'Filters: status (comma list), productId, customerId, q (number, product, customer, reference), overdue. Sort: number, plannedEndDate, priority, status, createdAt, completion; dir asc|desc. page, pageSize (≤ 200). Each order has its progress (ordered, planned, produced, good, scrap, rework, remaining, overproduction, completion).',
  )
  list(@Query() q: ProductionOrderQueryDto) {
    return this.orders.list(q);
  }

  @Get('open')
  @RequirePermission('production.view')
  @ApiOp(
    'Orders open for runs',
    'Released and in-progress orders (optionally of one product), for the run entry screen.',
  )
  open(@Query() q: OpenOrdersQueryDto) {
    return this.orders.open(q);
  }

  @Get(':id')
  @RequirePermission('production.view')
  @ApiOp(
    'Production order',
    'The order with progress, active runs, OEE of its runs, material used vs BOM, material cost, authorised overruns, history and the actions allowed now.',
  )
  @ApiNotFound('Production order')
  get(@Param('id', ObjectIdPipe) id: string) {
    return this.orders.get(id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequirePermission('production.plan')
  @ApiOp('Create a production order', 'Draft order numbered PO-<year>-0001. Product and quantity required.')
  @ApiValidationErrors()
  create(@Session() s: AuthSession, @Body() dto: ProductionOrderDto) {
    return this.orders.create(dto, callerOf(s));
  }

  @Patch(':id')
  @RequirePermission('production.plan')
  @ApiOp(
    'Edit a production order',
    'Draft/planned: every field. Released/in progress: reference, quantities (never below the good units made), priority, dates, notes. Closed orders: none. Recorded with before/after.',
  )
  @ApiValidationErrors()
  @ApiNotFound('Production order')
  update(@Session() s: AuthSession, @Param('id', ObjectIdPipe) id: string, @Body() dto: ProductionOrderDto) {
    return this.orders.update(id, dto, callerOf(s));
  }

  @Post(':id/notes')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('production.plan')
  @ApiOp('Add a note', 'Adds a note to the order history (any status).')
  @ApiNotFound('Production order')
  note(@Session() s: AuthSession, @Param('id', ObjectIdPipe) id: string, @Body() dto: ProductionOrderNoteDto) {
    return this.orders.addNote(id, dto.note, callerOf(s));
  }

  @Post(':id/:action')
  @HttpCode(HttpStatus.OK)
  @RequirePermission('production.plan')
  @ApiOp(
    'Move a production order',
    'plan (draft → planned; needs dates), release (planned → released), unrelease (released → planned; no runs), complete (in progress → completed; good ≥ ordered), close (in progress → partially completed; reason), cancel (draft/planned/released → cancelled; reason; no runs). Released → in progress happens when the first run is saved.',
  )
  @ApiValidationErrors()
  @ApiNotFound('Production order')
  act(
    @Session() s: AuthSession,
    @Param('id', ObjectIdPipe) id: string,
    @Param('action') action: string,
    @Body() dto: ProductionOrderActionDto,
  ) {
    if (!(action in ORDER_ACTIONS)) throw new BadRequestError(`Unknown action ${action}`, { action: 'Unknown' });
    return this.orders.act(id, action as OrderAction, dto, callerOf(s));
  }
}
