import { Module } from '@nestjs/common';
import { ManualJobsController } from './manual-jobs.controller';
import { ManualJobsService } from './manual-jobs.service';

@Module({ controllers: [ManualJobsController], providers: [ManualJobsService] })
export class ManualJobsModule {}
