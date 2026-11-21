import { Module } from '@nestjs/common';
import { IntelligenceModule } from '../intelligence/intelligence.module';
import { FmeaController } from './fmea.controller';
import { FmeaService } from './fmea.service';
import { OperationsController } from './operations.controller';
import { OperationsService } from './operations.service';
import { ProjectsService } from './projects.service';

/** Operations Intelligence (docs/OPERATIONS_INTELLIGENCE_PLAN.md). Deterministic; no AI dependency. */
@Module({
  imports: [IntelligenceModule],
  controllers: [OperationsController, FmeaController],
  providers: [OperationsService, ProjectsService, FmeaService],
})
export class OperationsModule {}
