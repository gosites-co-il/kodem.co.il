import { extractPage, isPageAddress, isSameSite, normalizePageUrl, parseSitemap } from '@kodem/engines/site-crawl';
import type { SiteFetcher } from './site-fetcher';

const MAX_NESTED_SITEMAPS = 20;
const MAX_XML_BYTES = 10 * 1024 * 1024;
const MAX_URLS = 5000;

export interface DiscoveryResult {
  urls: { url: string; title?: string }[];
  /** False when the list may miss pages. */
  complete: boolean;
}

/** Lists the pages of a site from its sitemap, or from its home page. Stores nothing. */
export async function discoverPages(
  baseUrl: string,
  fetcher: SiteFetcher,
  signal: AbortSignal,
): Promise<DiscoveryResult> {
  const home = new URL('/', baseUrl).href;
  const found = new Map<string, { url: string; title?: string }>([[home, { url: home }]]);
  let complete = true;

  try {
    const rules = await fetcher.robots(new URL(home).origin, signal);
    if ('blocked' in rules) return { urls: [], complete: false };

    const add = (raw: string, base: string) => {
      const url = normalizePageUrl(raw, base);
      if (!url || found.has(url) || !isSameSite(url, home) || !isPageAddress(url) || !rules.isAllowed(url)) return;
      if (found.size >= MAX_URLS) complete = false;
      else found.set(url, { url });
    };

    const roots = rules.sitemaps.length ? rules.sitemaps : [new URL('/sitemap.xml', home).href];
    const queue = [...new Set(roots)].slice(0, MAX_NESTED_SITEMAPS);
    const seen = new Set(queue);
    let nested = 0;
    let bytesLeft = MAX_XML_BYTES;
    let hasSitemap = false;

    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      const page = URL.canParse(next) && bytesLeft > 0 ? await fetcher.fetchPage(next, signal, { maxBytes: bytesLeft }) : null;
      const sitemap = page?.ok ? parseSitemap(page.body) : null;
      if (!page?.ok || !sitemap) {
        complete = false;
        continue;
      }
      bytesLeft -= Buffer.byteLength(page.body);
      if (sitemap.kind === 'pages') {
        hasSitemap ||= sitemap.urls.length > 0;
        for (const url of sitemap.urls) add(url, page.url);
        continue;
      }
      for (const url of sitemap.urls) {
        if (seen.has(url)) continue;
        if (nested >= MAX_NESTED_SITEMAPS) {
          complete = false;
          break;
        }
        nested += 1;
        seen.add(url);
        queue.push(url);
      }
    }

    if (!hasSitemap) {
      complete = false;
      const page = await fetcher.fetchPage(home, signal);
      if (page.ok) {
        const { title, links } = extractPage(page.body, page.url);
        if (title) found.set(home, { url: home, title });
        for (const link of links) add(link, page.url);
      }
    }
  } catch (error) {
    if (!signal.aborted) throw error;
    complete = false;
  }
  return { urls: [...found.values()], complete };
}
