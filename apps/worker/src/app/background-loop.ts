import type { Logger } from '@nestjs/common';

/** Repeats a unit of work in the background, and rests when there was none or it failed. */
export class BackgroundLoop {
  private readonly shutdown = new AbortController();
  private timer?: ReturnType<typeof setTimeout>;

  constructor(
    private readonly step: (shutdown: AbortSignal) => Promise<boolean>,
    private readonly logger: Logger,
    private readonly idleMs = Number(process.env['WORKER_POLL_MS'] ?? 2000),
  ) {}

  start(): void {
    void this.run();
  }

  /** Does not wait for the unit in work: its lease ends and it is started again. */
  stop(): void {
    this.shutdown.abort();
    clearTimeout(this.timer);
  }

  private async run(): Promise<void> {
    let worked = false;
    try {
      worked = await this.step(this.shutdown.signal);
    } catch (error) {
      this.logger.error(error instanceof Error ? error.message : String(error));
    }
    if (this.shutdown.signal.aborted) return;
    this.timer = setTimeout(() => void this.run(), worked ? 0 : this.idleMs);
  }
}
