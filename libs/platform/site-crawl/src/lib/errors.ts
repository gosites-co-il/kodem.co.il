export class InvalidSiteUrlError extends Error {
  constructor(url: string) {
    super(`Not an address this source can read: ${url || '(empty)'}`);
    this.name = 'InvalidSiteUrlError';
  }
}

/** Merge needs a paid plan. */
export class SiteCrawlModeNotAllowedError extends Error {
  constructor() {
    super('This plan can only replace the pages');
    this.name = 'SiteCrawlModeNotAllowedError';
  }
}

export class TooManyPagesError extends Error {
  constructor(readonly max: number) {
    super(`This plan can read ${max} pages in one crawl`);
    this.name = 'TooManyPagesError';
  }
}

/** The owner must confirm that an external page is theirs, or that they may use it. */
export class SiteRightsNotConfirmedError extends Error {
  constructor() {
    super('The right to use the page was not confirmed');
    this.name = 'SiteRightsNotConfirmedError';
  }
}
