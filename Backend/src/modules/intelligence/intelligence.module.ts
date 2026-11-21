import { Module } from '@nestjs/common';
import { IntelligenceController } from './intelligence.controller';
import { IntelligenceService } from './intelligence.service';

/** Reports & Manufacturing Intelligence (see MANUFACTURING_INTELLIGENCE.md). Read-only: no tables of its own yet. */
@Module({ controllers: [IntelligenceController], providers: [IntelligenceService], exports: [IntelligenceService] })
export class IntelligenceModule {}
