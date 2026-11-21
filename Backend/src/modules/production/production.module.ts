import { Module } from '@nestjs/common';
import { DefectTypesController } from './defect-types.controller';
import { DefectTypesService } from './defect-types.service';
import { DowntimeReasonsController } from './downtime-reasons.controller';
import { DowntimeReasonsService } from './downtime-reasons.service';
import { ProductionHistoryService } from './production-history.service';
import { ProductionController } from './production.controller';
import { ProductionService } from './production.service';

@Module({
  controllers: [ProductionController, DefectTypesController, DowntimeReasonsController],
  providers: [ProductionService, DefectTypesService, DowntimeReasonsService, ProductionHistoryService],
})
export class ProductionModule {}
