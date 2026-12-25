import { BeforeApplicationShutdown, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { SiteExportService, createPageStore } from '@kodem/platform/site-crawl';
import { BackgroundLoop } from './background-loop';
import { runsJob } from './worker-jobs';

/** Copies active website pages to files, when a storage is configured. */
@Injectable()
export class SiteExportJob implements OnModuleInit, BeforeApplicationShutdown {
  private readonly logger = new Logger(SiteExportJob.name);
  private loop?: BackgroundLoop;

  onModuleInit() {
    const store = runsJob('events') ? createPageStore() : null;
    if (!store) return;
    const service = new SiteExportService({ store });
    this.logger.log('Site export started');
    this.loop = new BackgroundLoop((shutdown) => service.exportNext(shutdown), this.logger);
    this.loop.start();
  }

  beforeApplicationShutdown(): void {
    this.loop?.stop();
  }
}
