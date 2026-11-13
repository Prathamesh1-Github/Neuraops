import { Module } from '@nestjs/common';
import { ProductCostService } from './product-cost.service';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';

@Module({
  controllers: [ProductsController],
  providers: [ProductsService, ProductCostService],
  exports: [ProductCostService],
})
export class ProductsModule {}
