import { Module } from '@nestjs/common';
import { DefectTypesController } from './defect-types.controller';
import { DefectTypesService } from './defect-types.service';
import { ProductionController } from './production.controller';
import { ProductionService } from './production.service';

@Module({
  controllers: [ProductionController, DefectTypesController],
  providers: [ProductionService, DefectTypesService],
})
export class ProductionModule {}
