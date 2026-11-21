import { Module } from '@nestjs/common';
import { IntelligenceModule } from '../intelligence/intelligence.module';
import { OperationsController } from './operations.controller';
import { OperationsService } from './operations.service';
import { ProjectsService } from './projects.service';

/** Operations Intelligence (docs/OPERATIONS_INTELLIGENCE_PLAN.md). Deterministic; no AI dependency. */
@Module({
  imports: [IntelligenceModule],
  controllers: [OperationsController],
  providers: [OperationsService, ProjectsService],
})
export class OperationsModule {}
