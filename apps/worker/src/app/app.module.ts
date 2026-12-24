import { Module } from '@nestjs/common';
import { WorkerController } from './worker.controller';
import { EventProcessorService } from './event-processor.service';
import { PlatformCleanupJob } from './platform-cleanup.job';
import { SiteAnalysisJob } from './site-analysis.job';
import { SiteCrawlJob } from './site-crawl.job';

@Module({
  controllers: [WorkerController],
  providers: [EventProcessorService, PlatformCleanupJob, SiteAnalysisJob, SiteCrawlJob],
})
export class AppModule {}
