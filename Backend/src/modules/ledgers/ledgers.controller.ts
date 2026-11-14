import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put } from '@nestjs/common';
import { ApiCreatedResponse, ApiOkResponse, ApiParam, ApiTags } from '@nestjs/swagger';
import { ModuleAccess, RequirePermission } from '../../common/auth/access.decorators';
import { ObjectIdPipe } from '../../common/pipes/object-id.pipe';
import { ApiIdParam, ApiNotFound, ApiOp, ApiValidationErrors } from '../../common/swagger';
import { CreatePurchaseLedgerDto, InvoiceStatusDto, LedgerPaymentDto } from './ledger.dto';
import { InvoicesService } from './invoices.service';
import { PurchaseLedgersService } from './purchase-ledgers.service';
import { SalesLedgersService } from './sales-ledgers.service';

@ApiTags('Ledgers & invoices')
@ModuleAccess('ledgers')
@Controller('financial')
export class LedgersController {
  constructor(
    private readonly sales: SalesLedgersService,
    private readonly purchases: PurchaseLedgersService,
    private readonly invoices: InvoicesService,
  ) {}

  @Get('overview')
  @ApiOp('Financial dashboard', 'Receivable/payable, overdue amounts, aging buckets, last 6 months, top debtors.')
  @ApiOkResponse({ description: '{ receivable, payable, netPosition, …, monthly, topDebtors }' })
  overview() {
    return this.invoices.overview();
  }

  // ── Sales ledger (receivables) ──
  @Get('sales-ledger/active')
  @ApiOp('Receivables with an outstanding balance', 'Earliest due first; order populated with an orderInfo summary.')
  @ApiOkResponse({ description: '{ success, ledgers }' })
  activeSalesLedgers() {
    return this.sales.active();
  }

  @Get('sales-ledger')
  @ApiOp('All receivables', 'Newest first; order populated with an orderInfo summary.')
  @ApiOkResponse({ description: '{ success, ledgers }' })
  salesLedgers() {
    return this.sales.list();
  }

  @Post('sales-ledger')
  @ApiOp('Not supported', 'Always 400 — sales ledgers are created with each order.')
  @ApiValidationErrors()
  createSalesLedger() {
    return this.sales.create();
  }

  @Get('sales-ledger/:id')
  @ApiOp('One receivable')
  @ApiIdParam()
  @ApiOkResponse({ description: '{ success, ledger }' })
  @ApiNotFound('Sales ledger')
  salesLedger(@Param('id', ObjectIdPipe) id: string) {
    return this.sales.get(id);
  }

  @Put('sales-ledger/:id')
  @ApiOp(
    'Record a customer payment against a receivable',
    'Body: `{ payment: { amount, mode, transactionId, date, notes } }` or the payment fields directly.',
  )
  @ApiIdParam()
  @ApiOkResponse({ description: '{ success, message, ledger, order }' })
  @ApiValidationErrors()
  @ApiNotFound('Sales ledger')
  paySalesLedger(@Param('id', ObjectIdPipe) id: string, @Body() body: LedgerPaymentDto) {
    return this.sales.addPayment(id, body.payment ?? body);
  }

  // ── Purchase ledger (payables) ──
  @Get('purchase-ledger')
  @ApiOp('All payables', 'Earliest due first.')
  @ApiOkResponse({ description: '{ success, ledgers }' })
  purchaseLedgers() {
    return this.purchases.list();
  }

  @Post('purchase-ledger')
  @HttpCode(HttpStatus.CREATED)
  @ApiOp('Create a manual payable', 'GRNs open payables automatically; use this for services etc.')
  @ApiCreatedResponse({ description: '{ success, ledger }' })
  @ApiValidationErrors()
  createPurchaseLedger(@Body() body: CreatePurchaseLedgerDto) {
    return this.purchases.create(body);
  }

  @Get('purchase-ledger/:id')
  @ApiOp('One payable (GRN populated)')
  @ApiIdParam()
  @ApiOkResponse({ description: '{ success, ledger }' })
  @ApiNotFound('Purchase ledger')
  purchaseLedger(@Param('id', ObjectIdPipe) id: string) {
    return this.purchases.get(id);
  }

  @Put('purchase-ledger/:id')
  @ApiOp('Record a supplier payment', 'Body: `{ payment: {...} }` or the payment fields directly.')
  @ApiIdParam()
  @ApiOkResponse({ description: '{ success, message, ledger }' })
  @ApiValidationErrors()
  @ApiNotFound('Purchase ledger')
  payPurchaseLedger(@Param('id', ObjectIdPipe) id: string, @Body() body: LedgerPaymentDto) {
    return this.purchases.addPayment(id, body.payment ?? body);
  }

  // ── Invoices ──
  @Get('invoice/order/:orderId')
  @RequirePermission('invoicing.view')
  @ApiOp('Invoices of one order', 'Oldest first.')
  @ApiParam({ name: 'orderId', description: 'Order id' })
  @ApiOkResponse({ description: '{ success, invoices }' })
  invoicesByOrder(@Param('orderId') orderId: string) {
    return this.invoices.byOrder(orderId);
  }

  @Put('invoice/:id/status')
  @RequirePermission('invoicing.edit')
  @ApiOp('Change an invoice status', 'Draft, Issued, Paid or Cancelled.')
  @ApiIdParam()
  @ApiOkResponse({ description: '{ success, invoice }' })
  @ApiValidationErrors()
  @ApiNotFound('Invoice')
  invoiceStatus(@Param('id', ObjectIdPipe) id: string, @Body() body: InvoiceStatusDto) {
    return this.invoices.updateStatus(id, body.status);
  }

  @Get('invoice')
  @RequirePermission('invoicing.view')
  @ApiOp('All invoices', 'Newest first; order, customer and products populated.')
  @ApiOkResponse({ description: '{ success, invoices }' })
  allInvoices() {
    return this.invoices.list();
  }

  @Post('invoice')
  @RequirePermission('invoicing.create')
  @ApiOp('Not supported', 'Always 400 — invoices are raised when a delivery is recorded.')
  @ApiValidationErrors()
  createInvoice() {
    return this.invoices.create();
  }

  @Get('invoice/:id')
  @RequirePermission('invoicing.view')
  @ApiOp('One invoice', 'Order, customer, products and sales ledger populated.')
  @ApiIdParam()
  @ApiOkResponse({ description: '{ success, invoice }' })
  @ApiNotFound('Invoice')
  invoice(@Param('id', ObjectIdPipe) id: string) {
    return this.invoices.get(id);
  }
}
