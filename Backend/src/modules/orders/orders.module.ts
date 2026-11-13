import { Module } from '@nestjs/common';
import { OrderFinanceService } from './order-finance.service';
import { CustomerInsightsController, OrdersController } from './orders.controller';
import { OrdersService } from './orders.service';

@Module({
  controllers: [OrdersController, CustomerInsightsController],
  providers: [OrdersService, OrderFinanceService],
  exports: [OrderFinanceService],
})
export class OrdersModule {}
