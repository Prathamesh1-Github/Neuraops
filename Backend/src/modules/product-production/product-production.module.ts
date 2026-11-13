import { Module } from '@nestjs/common';
import { ProductProductionController } from './product-production.controller';
import { ProductProductionService } from './product-production.service';

@Module({
  controllers: [ProductProductionController],
  providers: [ProductProductionService],
  exports: [ProductProductionService],
})
export class ProductProductionModule {}
