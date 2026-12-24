import { BeforeApplicationShutdown, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { SiteCrawlRunner } from '@kodem/platform/site-crawl';
import { runsJob } from './worker-jobs';

const OTHERS_IDLE_FACTOR = 5;

/** Runs the website crawls. Its instances share the work through the database. */
@Injectable()
export class SiteCrawlJob implements OnModuleInit, BeforeApplicationShutdown {
  private readonly logger = new Logger(SiteCrawlJob.name);
  private readonly runner = new SiteCrawlRunner();
  private readonly scanners = Math.max(1, Number(process.env['SITE_CRAWL_SCANNERS'] ?? 8) || 8);
  private readonly idleMs = Number(process.env['WORKER_POLL_MS'] ?? 2000);
  private readonly shutdown = new AbortController();
  private readonly sleeping = new Set<() => void>();
  private loops: Promise<void>[] = [];

  onModuleInit() {
    if (!runsJob('crawl')) return;
    this.logger.log(`Site crawler started (${this.scanners} scanners)`);
    this.loops = Array.from({ length: this.scanners }, (_, index) => this.loop(index === 0));
  }

  /** Stops waiting and gives unfinished pages back to the queue. */
  async beforeApplicationShutdown(): Promise<void> {
    this.shutdown.abort();
    this.wakeAll();
    await Promise.all(this.loops);
  }

  /**
   * When there is no work, the first loop looks for it and wakes the others. They look
   * too, less often, for when the first one is held up by a slow site.
   */
  private async loop(first: boolean): Promise<void> {
    while (!this.shutdown.signal.aborted) {
      let worked = false;
      try {
        worked = await this.runner.step(this.shutdown.signal);
      } catch (error) {
        this.logger.error(`Crawl step failed: ${error instanceof Error ? error.message : String(error)}`);
      }
      if (worked) this.wakeAll();
      else if (!this.shutdown.signal.aborted) await this.sleep(first ? this.idleMs : this.idleMs * OTHERS_IDLE_FACTOR);
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => wake(), ms);
      const wake = () => {
        clearTimeout(timer);
        this.sleeping.delete(wake);
        resolve();
      };
      this.sleeping.add(wake);
    });
  }

  private wakeAll(): void {
    for (const wake of [...this.sleeping]) wake();
  }
}
