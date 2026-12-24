import { BeforeApplicationShutdown, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { SiteAnalysisRunner } from '@kodem/platform/site-crawl';
import { runsJob } from './worker-jobs';

/**
 * Turns crawled pages into business facts. It runs beside the event processor, not
 * in the crawler, and in its own loop: customers never wait for it.
 */
@Injectable()
export class SiteAnalysisJob implements OnModuleInit, BeforeApplicationShutdown {
  private readonly logger = new Logger(SiteAnalysisJob.name);
  private readonly runner = new SiteAnalysisRunner();
  private readonly pollMs = Number(process.env['WORKER_POLL_MS'] ?? 2000);
  private readonly shutdown = new AbortController();
  private timer?: ReturnType<typeof setTimeout>;

  onModuleInit() {
    if (!runsJob('events')) return;
    this.logger.log('Site analysis started');
    void this.loop();
  }

  /** Does not wait for an AI answer: an analysis that was cut is started again elsewhere. */
  beforeApplicationShutdown(): void {
    this.shutdown.abort();
    clearTimeout(this.timer);
  }

  private async loop(): Promise<void> {
    let worked = false;
    try {
      worked = await this.runner.step(this.shutdown.signal);
    } catch (error) {
      this.logger.error(`Site analysis failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (this.shutdown.signal.aborted) return;
    this.timer = setTimeout(() => void this.loop(), worked ? 0 : this.pollMs);
  }
}
