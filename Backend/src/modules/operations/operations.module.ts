import { Module } from '@nestjs/common';
import { IntelligenceModule } from '../intelligence/intelligence.module';
import { FmeaController } from './fmea.controller';
import { FmeaService } from './fmea.service';
import { FiveSController } from './fives.controller';
import { FiveSService } from './fives.service';
import { PokaYokeController } from './pokayoke.controller';
import { PokaYokeService } from './pokayoke.service';
import { OperationsController } from './operations.controller';
import { OperationsService } from './operations.service';
import { ProjectsService } from './projects.service';

/** Operations Intelligence (docs/OPERATIONS_INTELLIGENCE_PLAN.md). Deterministic; no AI dependency. */
@Module({
  imports: [IntelligenceModule],
  controllers: [OperationsController, FmeaController, PokaYokeController, FiveSController],
  providers: [OperationsService, ProjectsService, FmeaService, PokaYokeService, FiveSService],
})
export class OperationsModule {}
