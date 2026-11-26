import { Module } from '@nestjs/common';
import { IntelligenceModule } from '../intelligence/intelligence.module';
import { InventoryModule } from '../inventory/inventory.module';
import { ProductProductionModule } from '../product-production/product-production.module';
import { DefectTypesController } from './defect-types.controller';
import { DefectTypesService } from './defect-types.service';
import { DowntimeReasonsController } from './downtime-reasons.controller';
import { DowntimeReasonsService } from './downtime-reasons.service';
import { PilotReadinessController } from './pilot-readiness.controller';
import { PilotReadinessService } from './pilot-readiness.service';
import { ProductionCorrectionService } from './production-correction.service';
import { ProductionHistoryService } from './production-history.service';
import { ProductionRunService } from './production-run.service';
import { ProductionController } from './production.controller';
import { ProductionService } from './production.service';

@Module({
  imports: [ProductProductionModule, InventoryModule, IntelligenceModule],
  controllers: [ProductionController, DefectTypesController, DowntimeReasonsController, PilotReadinessController],
  providers: [
    ProductionService,
    DefectTypesService,
    DowntimeReasonsService,
    ProductionHistoryService,
    ProductionRunService,
    ProductionCorrectionService,
    PilotReadinessService,
  ],
  exports: [PilotReadinessService],
})
export class ProductionModule {}
