import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiParam, ApiTags } from '@nestjs/swagger';
import { ModuleAccess, RequirePermission } from '../../common/auth/access.decorators';
import { ObjectIdPipe } from '../../common/pipes/object-id.pipe';
import { ApiIdParam, ApiNotFound, ApiOp, ApiValidationErrors } from '../../common/swagger';
import { BulkDeliverDto, CancelOrderDto, CreateOrderDto, CreditNoteDto, DeliverDto, PaymentDto } from './order.dto';
import { OrdersService } from './orders.service';

@ApiTags('Orders')
@ModuleAccess('sales')
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  // Static paths first so they win over `/orders/:id`.
  @Get('in-progress')
  @ApiOp('Open orders', 'Customer and product populated; newest first.')
  @ApiOkResponse({ description: '{ orders }' })
  inProgress() {
    return this.orders.inProgress();
  }

  @Get('completed')
  @ApiOp('Completed and cancelled orders')
  @ApiOkResponse({ description: '{ orders }' })
  completed() {
    return this.orders.completed();
  }

  @Get('orders-by-product')
  @ApiOp('This month’s orders grouped by product', 'Revenue-weighted average price; fully cancelled orders excluded.')
  @ApiOkResponse({
    description:
      '{ orders: [{ productId, productName, totalOrders, totalQuantity, totalRevenue, sellingPrice, totalProductionCost }] }',
  })
  ordersByProduct() {
    return this.orders.ordersByProduct();
  }

  @Get('orders-by-customer')
  @ApiOp('This month’s orders grouped by customer and product')
  @ApiOkResponse({ description: '{ orders }' })
  ordersByCustomer() {
    return this.orders.ordersByCustomer();
  }

  @Get('status-metrics')
  @ApiOp('Order counts by status, average age of open orders, today vs yesterday')
  @ApiOkResponse({ description: '{ ordersByStatus, metrics }' })
  statusMetrics() {
    return this.orders.statusMetrics();
  }

  @Get('in-progress-metrics')
  @ApiOp('Open-order value and delays')
  @ApiOkResponse({ description: '{ totalOrders, totalValue, delayedOrders, onTimeDeliveries }' })
  inProgressMetrics() {
    return this.orders.inProgressMetrics();
  }

  @Get('customer-insights')
  @ApiOp('Customer activity and top customers by order value')
  @ApiOkResponse({ description: '{ activeCustomers, totalCustomers, avgOrderQuantity, avgOrderValue, topCustomers }' })
  customerInsights() {
    return this.orders.customerInsights();
  }

  @Get('sales-pipeline')
  @ApiOp('Order value by status (incl. GST)')
  @ApiOkResponse({ description: '{ pipelineMetrics, totalPipelineValue, openValue }' })
  salesPipeline() {
    return this.orders.salesPipeline();
  }

  @Put('bulk-deliver')
  @ApiOp(
    'Apply deliveries, payments and credit notes to several orders',
    'One transaction: if any line fails, nothing is saved.',
  )
  @ApiOkResponse({ description: '{ success, message, summary }' })
  @ApiValidationErrors()
  bulkDeliver(@Body() body: BulkDeliverDto) {
    return this.orders.bulkUpdate(body.updates);
  }

  @Put('deliver/:id')
  @ApiOp('Deliver units against an order', 'Reduces finished-goods and packaging stock and raises a tax invoice.')
  @ApiIdParam()
  @ApiOkResponse({ description: '{ message, order, invoice }' })
  @ApiValidationErrors()
  @ApiNotFound('Order')
  deliver(@Param('id', ObjectIdPipe) id: string, @Body() body: DeliverDto) {
    return this.orders.deliver(id, body.quantityDelivered ?? body.quantity);
  }

  @Put('complete/:id')
  @ApiOp('Deliver everything that remains')
  @ApiIdParam()
  @ApiOkResponse({ description: '{ message, order }' })
  @ApiValidationErrors()
  @ApiNotFound('Order')
  complete(@Param('id', ObjectIdPipe) id: string) {
    return this.orders.complete(id);
  }

  @Put('cancel/:id')
  @RequirePermission('sales.cancel')
  @ApiOp('Cancel the undelivered part of an order', 'Adds a cancellation credit note on the order and its ledger.')
  @ApiIdParam()
  @ApiOkResponse({ description: '{ message, order }' })
  @ApiValidationErrors()
  @ApiNotFound('Order')
  cancel(@Param('id', ObjectIdPipe) id: string, @Body() body: CancelOrderDto) {
    return this.orders.cancel(id, body?.notes);
  }

  @Post(':id/payments')
  @RequirePermission('sales.edit')
  @HttpCode(HttpStatus.CREATED)
  @ApiOp(
    'Record a customer payment',
    'Recorded on the order and its sales ledger; invoices are marked paid when settled.',
  )
  @ApiIdParam()
  @ApiCreatedResponse({ description: '{ message, order }' })
  @ApiValidationErrors()
  @ApiNotFound('Order')
  addPayment(@Param('id', ObjectIdPipe) id: string, @Body() body: PaymentDto) {
    return this.orders.addPayment(id, body);
  }

  @Post(':id/credit-notes')
  @RequirePermission('sales.edit')
  @HttpCode(HttpStatus.CREATED)
  @ApiOp('Add a credit note')
  @ApiIdParam()
  @ApiCreatedResponse({ description: '{ message, order }' })
  @ApiValidationErrors()
  @ApiNotFound('Order')
  addCreditNote(@Param('id', ObjectIdPipe) id: string, @Body() body: CreditNoteDto) {
    return this.orders.addCreditNote(id, body);
  }

  @Get('customer/:id')
  @ApiOp('Orders of one customer', 'Bare array, newest first; product populated (productName, sellingPrice).')
  @ApiParam({ name: 'id', description: 'Customer id' })
  @ApiOkResponse({ description: 'Order[]' })
  customerOrders(@Param('id') id: string) {
    return this.orders.customerOrders(id);
  }

  @Get(':id')
  @ApiOp('One order with its sales ledger and invoices')
  @ApiIdParam()
  @ApiOkResponse({ description: '{ order, invoices }' })
  @ApiNotFound('Order')
  getById(@Param('id', ObjectIdPipe) id: string) {
    return this.orders.getById(id);
  }

  @Get()
  @ApiOp('All orders', 'Customer and product populated; newest first.')
  @ApiOkResponse({ description: '{ orders }' })
  list() {
    return this.orders.list();
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOp(
    'Create a sales order',
    'Order number SO-YYYY-NNNN, GST and totals calculated; a sales ledger (receivable) opens; an advance is recorded if received. ' +
      'paymentTerms.creditPeriod defaults to the customer’s credit days.',
  )
  @ApiCreatedResponse({ description: '{ success, message, order, ledger }' })
  @ApiValidationErrors()
  create(@Body() body: CreateOrderDto) {
    return this.orders.create(body);
  }
}

@ApiTags('Customer insights')
@ModuleAccess('sales')
@Controller()
export class CustomerInsightsController {
  constructor(private readonly orders: OrdersService) {}

  @Get('customer-insights/churn')
  @ApiOp(
    'Churn and volume trend',
    'Churning = no order in 60 days; trend compares the last 30 days with the 30 before.',
  )
  @ApiOkResponse({
    description:
      '{ totalCustomers, churningCustomers, churningList, increasingVolume, decreasingVolume, retentionRate }',
  })
  churn() {
    return this.orders.churn();
  }

  @Get('customers/:id')
  @ApiOp('One customer (bare object)')
  @ApiIdParam()
  @ApiNotFound('Customer')
  customer(@Param('id', ObjectIdPipe) id: string) {
    return this.orders.customerById(id);
  }
}
