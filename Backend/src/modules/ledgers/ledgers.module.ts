import { Module } from '@nestjs/common';
import { OrdersModule } from '../orders/orders.module';
import { InvoicesService } from './invoices.service';
import { LedgersController } from './ledgers.controller';
import { PurchaseLedgersService } from './purchase-ledgers.service';
import { SalesLedgersService } from './sales-ledgers.service';

@Module({
  imports: [OrdersModule],
  controllers: [LedgersController],
  providers: [SalesLedgersService, PurchaseLedgersService, InvoicesService],
})
export class LedgersModule {}
