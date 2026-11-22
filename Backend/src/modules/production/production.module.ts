import { Module } from '@nestjs/common';
import { ProductProductionModule } from '../product-production/product-production.module';
import { DefectTypesController } from './defect-types.controller';
import { DefectTypesService } from './defect-types.service';
import { DowntimeReasonsController } from './downtime-reasons.controller';
import { DowntimeReasonsService } from './downtime-reasons.service';
import { ProductionCorrectionService } from './production-correction.service';
import { ProductionHistoryService } from './production-history.service';
import { ProductionRunService } from './production-run.service';
import { ProductionController } from './production.controller';
import { ProductionService } from './production.service';

@Module({
  imports: [ProductProductionModule],
  controllers: [ProductionController, DefectTypesController, DowntimeReasonsController],
  providers: [
    ProductionService,
    DefectTypesService,
    DowntimeReasonsService,
    ProductionHistoryService,
    ProductionRunService,
    ProductionCorrectionService,
  ],
})
export class ProductionModule {}
