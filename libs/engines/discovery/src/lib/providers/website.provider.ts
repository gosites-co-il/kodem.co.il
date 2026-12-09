import type {
  BusinessFact,
  DiscoveryAsset,
  DiscoveryProvider,
  ProviderDiscoveryResult,
  ProviderFetchContext,
} from '@kodem/contracts';
import {
  extractBrandLogoUrl,
  extractCleanVisibleExcerpt,
  extractEmails,
  extractJsonLd,
  extractLinks,
  extractListItems,
  extractMetaTags,
  extractOfferHeadings,
  extractOpenGraph,
  extractPhones,
  extractTitle,
  extractVisibleText,
} from '../infrastructure/html-extractor';
import { extractFactsFromJsonLd } from '../infrastructure/json-ld-extractor';
import {
  detectSocialAssets,
  findInternalPages,
} from '../infrastructure/social-detector';
import { resolvePath } from '../infrastructure/url-utils';
import { inferIndustryFromSignals } from '../infrastructure/industry-inference';
import { appendFact, createFact } from '../domain/fact-utils';
import {
  decodedPath,
  extractFaqFromHtml,
  extractMainText,
  extractPricesFromHtml,
  isFaqPath,
  isPricingPath,
  policyKindForPath,
} from '../infrastructure/knowledge-extractor';

export class WebsiteProvider implements DiscoveryProvider {
  readonly assetType = 'WEBSITE' as const;
  readonly priority = 100;

  async discover(
    asset: DiscoveryAsset,
    context: ProviderFetchContext,
  ): Promise<ProviderDiscoveryResult> {
    const facts: BusinessFact[] = [];
    const assets: DiscoveryAsset[] = [];
    const html = await context.fetchText(asset.url);

    if (!html) {
      return { facts, assets };
    }

    const meta = extractMetaTags(html);
    const og = extractOpenGraph(html);
    const title = extractTitle(html);
    const jsonLd = extractJsonLd(html);
    const links = extractLinks(html, asset.url);
    const factOptions = { assetId: asset.id, assetType: asset.type };

    const description =
      og['og:description'] ?? meta['description'] ?? meta['twitter:description'];
    const businessName = og['og:site_name'] ?? title;

    appendFact(
      facts,
      createFact('website', asset.url, 'website', 1, {
        ...factOptions,
        verified: true,
      }),
    );

    appendFact(
      facts,
      createFact('businessName', businessName, 'open_graph', 0.78, factOptions),
    );

    appendFact(
      facts,
      createFact('description', description, 'open_graph', 0.76, factOptions),
    );

    if (!description) {
      const intro = extractCleanVisibleExcerpt(html);
      if (intro.length > 40) {
        appendFact(
          facts,
          createFact('description', intro, 'website', 0.55, factOptions),
        );
      }
    }

    {
      const logoUrl = extractBrandLogoUrl(html, asset.url);
      const fromOg = Boolean(og['og:image']?.trim());
      appendFact(
        facts,
        createFact(
          'logo',
          logoUrl,
          fromOg ? 'open_graph' : 'website',
          fromOg ? 0.74 : 0.55,
          factOptions,
        ),
      );
    }

    appendFact(
      facts,
      createFact('language', og['og:locale'] ?? meta['language'], 'website', 0.6, factOptions),
    );

    if (meta['keywords']) {
      const keywords = meta['keywords']
        .split(/[,،|]/)
        .map((k) => k.trim())
        .filter((k) => k.length >= 2);
      if (keywords.length > 0) {
        appendFact(
          facts,
          createFact('keywords', keywords, 'website', 0.68, factOptions),
        );
      }
    }

    const industryHint = inferIndustryFromSignals(
      title,
      meta['keywords'],
      description ?? extractVisibleText(html).slice(0, 300),
    );
    if (industryHint) {
      appendFact(
        facts,
        createFact('industry', industryHint, 'website', 0.58, factOptions),
      );
    }

    facts.push(
      ...extractFactsFromJsonLd(jsonLd, asset.id, asset.type),
    );

    const emails = extractEmails(html);
    if (emails.length > 0) {
      appendFact(
        facts,
        createFact('emails', emails, 'regex', 0.72, {
          assetId: asset.id,
          assetType: asset.type,
        }),
      );
    }

    const phones = extractPhones(html);
    if (phones.length > 0) {
      appendFact(
        facts,
        createFact('phones', phones, 'regex', 0.68, {
          assetId: asset.id,
          assetType: asset.type,
        }),
      );
    }

    const offers = extractOfferHeadings(html, businessName);

    assets.push(...detectSocialAssets(links, asset.id, asset.depth + 1));

    const internalPages = findInternalPages(links, asset.url);
    for (const pageUrl of internalPages) {
      const pageAssets = await this.scanInternalPage(pageUrl, asset, context, facts);
      assets.push(...pageAssets);
    }

    await this.scanRobotsAndSitemap(asset, context, facts, assets);

    if (offers.length > 0 && !facts.some((fact) => fact.field === 'services')) {
      appendFact(
        facts,
        createFact('services', offers, 'website', 0.62, factOptions),
      );
    }

    return { facts, assets };
  }

  private async scanInternalPage(
    pageUrl: string,
    asset: DiscoveryAsset,
    context: ProviderFetchContext,
    facts: BusinessFact[],
  ): Promise<DiscoveryAsset[]> {
    const discoveredAssets: DiscoveryAsset[] = [];
    const html = await context.fetchText(pageUrl);
    if (!html) {
      return discoveredAssets;
    }

    const path = decodedPath(pageUrl);
    const text = extractVisibleText(html);
    const listItems = extractListItems(html);
    const pageLinks = extractLinks(html, pageUrl);
    const options = { assetId: asset.id, assetType: asset.type };

    // Knowledge for the agent. FAQ markup is only trusted on FAQ pages (menus
    // and widgets use <details> too); prices on offering pages.
    if (isFaqPath(path)) {
      appendFact(facts, createFact('faqs', nonEmpty(extractFaqFromHtml(html)), 'website', 0.75, options));
    }
    if (isPricingPath(path) || path.includes('service') || path.includes('product') || path.includes('שירות')) {
      appendFact(
        facts,
        createFact('pricing', nonEmpty(extractPricesFromHtml(html)), 'website', isPricingPath(path) ? 0.75 : 0.6, options),
      );
    }
    const policyKind = policyKindForPath(path);
    const policyText = policyKind ? extractMainText(html) : '';
    if (policyKind && policyText.length > 40) {
      appendFact(
        facts,
        createFact('policies', [{ kind: policyKind, text: policyText.slice(0, 1200) }], 'website', 0.6, options),
      );
    }

    if (path.includes('about') || path.includes('אודות')) {
      appendFact(
        facts,
        createFact('description', text.slice(0, 500), 'website', 0.7, {
          assetId: asset.id,
          assetType: asset.type,
        }),
      );
    }

    if (path.includes('contact') || path.includes('קשר')) {
      const emails = extractEmails(html);
      const phones = extractPhones(html);
      if (emails.length > 0) {
        appendFact(
          facts,
          createFact('emails', emails, 'website', 0.82, {
            assetId: asset.id,
            assetType: asset.type,
          }),
        );
      }
      if (phones.length > 0) {
        appendFact(
          facts,
          createFact('phones', phones, 'website', 0.8, {
            assetId: asset.id,
            assetType: asset.type,
          }),
        );
      }
    }

    if (path.includes('service') || path.includes('שירות')) {
      const services = listItems.length > 0 ? listItems : extractHeadingItems(html);
      if (services.length > 0) {
        appendFact(
          facts,
          createFact('services', services, 'website', 0.75, {
            assetId: asset.id,
            assetType: asset.type,
          }),
        );
      }
    }

    if (path.includes('product') || path.includes('מוצר')) {
      const products = listItems.length > 0 ? listItems : extractHeadingItems(html);
      if (products.length > 0) {
        appendFact(
          facts,
          createFact('products', products, 'website', 0.75, {
            assetId: asset.id,
            assetType: asset.type,
          }),
        );
      }
    }

    facts.push(
      ...extractFactsFromJsonLd(extractJsonLd(html), asset.id, asset.type),
    );

    discoveredAssets.push(
      ...detectSocialAssets(pageLinks, asset.id, asset.depth + 1),
    );

    return discoveredAssets;
  }

  private async scanRobotsAndSitemap(
    asset: DiscoveryAsset,
    context: ProviderFetchContext,
    facts: BusinessFact[],
    assets: DiscoveryAsset[],
  ): Promise<void> {
    const robotsUrl = resolvePath(asset.url, '/robots.txt');
    if (robotsUrl) {
      const robots = await context.fetchText(robotsUrl);
      if (robots) {
        appendFact(
          facts,
          createFact('externalLinks', [robotsUrl], 'robots', 0.5, {
            assetId: asset.id,
            assetType: asset.type,
          }),
        );

        const sitemapMatch = robots.match(/^sitemap:\s*(.+)$/im);
        if (sitemapMatch?.[1]) {
          const sitemapUrl = sitemapMatch[1].trim();
          const sitemap = await context.fetchText(sitemapUrl);
          if (sitemap) {
            appendFact(
              facts,
              createFact('externalLinks', [sitemapUrl], 'sitemap', 0.55, {
                assetId: asset.id,
                assetType: asset.type,
              }),
            );
            const sitemapLinks = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/gi)].map(
              (m) => m[1],
            );
            assets.push(
              ...detectSocialAssets(sitemapLinks, asset.id, asset.depth + 1),
            );
          }
        }
      }
    }
  }
}

function extractHeadingItems(html: string): string[] {
  const items: string[] = [];
  const pattern = /<h[2-4][^>]*>([\s\S]*?)<\/h[2-4]>/gi;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(html)) !== null) {
    const text = extractVisibleText(match[1]);
    if (text.length >= 3 && text.length <= 80) {
      items.push(text);
    }
  }

  return [...new Set(items)].slice(0, 15);
}

function nonEmpty<T>(values: T[]): T[] | undefined {
  return values.length > 0 ? values : undefined;
}
