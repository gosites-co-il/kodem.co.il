import type { Workspace } from '@kodem/contracts';
import { SiteCrawlRepository } from '@kodem/database';
import { InvalidSiteUrlError } from './errors';
import { publicPageUrl } from './public-page-url';

/** A home page or its language. Any other path may be one business on a site of many, like a social profile. */
const HOME_PATH = /^\/(?:[a-z]{2}|home|index\.\w+)?$/i;

/** Asks for the crawl that a new customer gets without doing anything. SiteCrawlScheduler starts it. */
export class FirstCrawl {
  constructor(private readonly repo: SiteCrawlRepository = new SiteCrawlRepository()) {}

  /** Safe to repeat. False when there is nothing to crawl, or it was already asked for. */
  async request(
    { id, websiteUrl, setupData }: Pick<Workspace, 'id' | 'websiteUrl' | 'setupData'>,
    now = new Date(),
  ): Promise<boolean> {
    if (setupData?.guest || !setupData?.businessApproved) return false;
    const home = homeOf(websiteUrl ?? '');
    if (!home) return false;
    return this.repo.requestFirstCrawl({ workspaceId: id, baseUrl: home.href, host: home.hostname }, now);
  }
}

function homeOf(websiteUrl: string): URL | null {
  try {
    const url = new URL(publicPageUrl(websiteUrl));
    return HOME_PATH.test(url.pathname) ? new URL('/', url) : null;
  } catch (error) {
    if (error instanceof InvalidSiteUrlError) return null;
    throw error;
  }
}
