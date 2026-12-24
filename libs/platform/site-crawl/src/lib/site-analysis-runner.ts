import { SiteCrawlRepository } from '@kodem/database';
import { SiteAnalysisService } from './site-analysis.service';

const RENEW_EVERY_MS = 30_000;

/** Analyzes published crawls one at a time. Several instances can work together: the database hands them out. */
export class SiteAnalysisRunner {
  private readonly repo: Pick<SiteCrawlRepository, 'claimAnalysis' | 'renewAnalysis' | 'finishAnalysis'>;
  private readonly analysis: Pick<SiteAnalysisService, 'analyze'>;

  constructor(
    deps: {
      repo?: Pick<SiteCrawlRepository, 'claimAnalysis' | 'renewAnalysis' | 'finishAnalysis'>;
      analysis?: Pick<SiteAnalysisService, 'analyze'>;
    } = {},
  ) {
    this.repo = deps.repo ?? new SiteCrawlRepository();
    this.analysis = deps.analysis ?? new SiteAnalysisService();
  }

  /** One crawl. False when none waits. */
  async step(shutdown: AbortSignal): Promise<boolean> {
    if (shutdown.aborted) return false;
    const job = await this.repo.claimAnalysis();
    if (!job) return false;
    const renewal = setInterval(() => void this.repo.renewAnalysis(job).catch(() => undefined), RENEW_EVERY_MS);
    try {
      const status = await this.analysis.analyze(job, shutdown);
      if (status) await this.repo.finishAnalysis(job, status);
    } finally {
      clearInterval(renewal);
    }
    return true;
  }
}
