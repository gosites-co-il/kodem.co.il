import { BeforeApplicationShutdown, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { SiteAnalysisRunner } from '@kodem/platform/site-crawl';
import { BackgroundLoop } from './background-loop';
import { runsJob } from './worker-jobs';

/**
 * Turns crawled pages into business facts. It runs beside the event processor, not
 * in the crawler, and in its own loop: customers never wait for it.
 */
@Injectable()
export class SiteAnalysisJob implements OnModuleInit, BeforeApplicationShutdown {
  private readonly logger = new Logger(SiteAnalysisJob.name);
  private readonly runner = new SiteAnalysisRunner();
  private readonly loop = new BackgroundLoop((shutdown) => this.runner.step(shutdown), this.logger);

  onModuleInit() {
    if (!runsJob('events')) return;
    this.logger.log('Site analysis started');
    this.loop.start();
  }

  beforeApplicationShutdown(): void {
    this.loop.stop();
  }
}
